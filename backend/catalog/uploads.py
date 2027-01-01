"""Private upload validation and transaction-safe persistence for Sprint 1."""

from __future__ import annotations

import logging
import ntpath
import posixpath
import stat
import tempfile
import zipfile
from dataclasses import dataclass
from hashlib import sha256
from pathlib import PurePosixPath
from typing import BinaryIO
from uuid import UUID, uuid4
from xml.etree import ElementTree
from urllib.parse import unquote, urlsplit

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.core.files import File
from django.core.files.storage import FileSystemStorage
from django.db import IntegrityError, transaction
from django.db.models import Max
from pypdf import PdfReader

from catalog.access import ManagementAccessError, require_management
from catalog.models import (
    AuditEvent,
    FileVersion,
    Resource,
    StoredFile,
    User,
)
from catalog.services import enqueue_file_processing, record_audit_event


logger = logging.getLogger(__name__)

DEFAULT_MAX_UPLOAD_BYTES = 50 * 1024 * 1024
MAX_SPOOL_MEMORY_BYTES = 8 * 1024 * 1024
READ_CHUNK_BYTES = 64 * 1024
MAX_EPUB_EXPANDED_BYTES = 200 * 1024 * 1024
MAX_EPUB_ENTRIES = 2_000
MAX_EPUB_CONTAINER_BYTES = 2 * 1024 * 1024
MAX_EPUB_PACKAGE_BYTES = 5 * 1024 * 1024
SUPPORTED_FILE_TYPES = ("pdf", "epub")


class UploadError(Exception):
    """An expected, safe-to-return upload validation or conflict failure."""

    def __init__(
        self,
        status: int,
        code: str,
        message: str,
        fields: dict[str, str] | None = None,
    ):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.fields = fields


class PrivateFileSystemStorage(FileSystemStorage):
    """Filesystem storage that never creates an accessible media URL."""

    @property
    def base_url(self):
        return None


@dataclass
class ValidatedFile:
    file_type: str
    size_bytes: int
    sha256: str
    original_name: str
    content: BinaryIO

    def close(self) -> None:
        self.content.close()


def _upload_error(status: int, code: str, message: str) -> UploadError:
    return UploadError(status, code, message)


def _safe_display_name(filename: str, file_type: str) -> str:
    leaf = (filename or "").replace("\\", "/").rsplit("/", 1)[-1]
    printable = "".join(character for character in leaf if character.isprintable()).strip()
    return (printable or f"upload.{file_type}")[:255]


def _detect_extension(filename: str) -> str:
    leaf = (filename or "").replace("\\", "/").rsplit("/", 1)[-1]
    extension = PurePosixPath(leaf).suffix.lower()
    if extension not in {".pdf", ".epub"}:
        raise _upload_error(
            415,
            "UNSUPPORTED_FILE",
            "The file type or content is invalid.",
        )
    return extension[1:]


def _validate_pdf(stream: BinaryIO) -> None:
    try:
        header = stream.read(1024)
        if b"%PDF-" not in header:
            raise _upload_error(
                415,
                "UNSUPPORTED_FILE",
                "The file type or content is invalid.",
            )
        stream.seek(0)
        reader = PdfReader(stream, strict=True)
        if reader.is_encrypted and not reader.decrypt(""):
            raise _upload_error(
                415,
                "UNSUPPORTED_FILE",
                "The file type or content is invalid.",
            )
        if len(reader.pages) < 1:
            raise _upload_error(
                415,
                "UNSUPPORTED_FILE",
                "The file type or content is invalid.",
            )
        # Force page-tree access so truncated or unreadable page objects fail here,
        # rather than being accepted solely because the header looks like a PDF.
        for page in reader.pages:
            _ = page.mediabox
    except UploadError:
        raise
    except Exception as error:
        raise _upload_error(
            415,
            "UNSUPPORTED_FILE",
            "The file type or content is invalid.",
        ) from error
    finally:
        stream.seek(0)


def _local_xml_name(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _safe_epub_path(path: str) -> bool:
    drive, _ = ntpath.splitdrive(path)
    if (
        not path
        or "\x00" in path
        or "\\" in path
        or path.startswith("/")
        or drive
    ):
        return False
    normalized = posixpath.normpath(path)
    if normalized in {"", ".", ".."} or normalized.startswith("../"):
        return False
    pure_path = PurePosixPath(path)
    return not pure_path.is_absolute() and ".." not in pure_path.parts


def _read_small_member(archive: zipfile.ZipFile, name: str, maximum: int) -> bytes:
    try:
        info = archive.getinfo(name)
        if info.file_size > maximum or info.flag_bits & 0x1:
            raise _upload_error(
                415,
                "UNSUPPORTED_FILE",
                "The file type or content is invalid.",
            )
        with archive.open(info, "r") as member:
            content = member.read(maximum + 1)
        if len(content) > maximum or len(content) != info.file_size:
            raise _upload_error(
                415,
                "UNSUPPORTED_FILE",
                "The file type or content is invalid.",
            )
        return content
    except UploadError:
        raise
    except Exception as error:
        raise _upload_error(
            415,
            "UNSUPPORTED_FILE",
            "The file type or content is invalid.",
        ) from error


def _validate_epub(stream: BinaryIO) -> None:
    try:
        stream.seek(0)
        with zipfile.ZipFile(stream, "r") as archive:
            entries = archive.infolist()
            if not entries or len(entries) > MAX_EPUB_ENTRIES:
                raise _upload_error(
                    415,
                    "UNSUPPORTED_FILE",
                    "The file type or content is invalid.",
                )

            entry_names: set[str] = set()
            entry_files: set[str] = set()
            declared_expanded_bytes = 0
            for info in entries:
                if (
                    not _safe_epub_path(info.filename)
                    or info.filename in entry_names
                    or info.flag_bits & 0x1
                ):
                    raise _upload_error(
                        415,
                        "UNSUPPORTED_FILE",
                        "The file type or content is invalid.",
                    )
                entry_names.add(info.filename)
                unix_mode = (info.external_attr >> 16) & 0o170000
                if stat.S_ISLNK(unix_mode):
                    raise _upload_error(
                        415,
                        "UNSUPPORTED_FILE",
                        "The file type or content is invalid.",
                    )
                if not info.is_dir():
                    entry_files.add(info.filename)
                    declared_expanded_bytes += info.file_size
                    if declared_expanded_bytes > MAX_EPUB_EXPANDED_BYTES:
                        raise _upload_error(
                            413,
                            "FILE_TOO_LARGE",
                            "The expanded EPUB archive is larger than the allowed limit.",
                        )

            if (
                entries[0].filename != "mimetype"
                or entries[0].compress_type != zipfile.ZIP_STORED
                or "META-INF/container.xml" not in entry_names
            ):
                raise _upload_error(
                    415,
                    "UNSUPPORTED_FILE",
                    "The file type or content is invalid.",
                )

            mimetype = _read_small_member(archive, "mimetype", 64)
            if mimetype != b"application/epub+zip":
                raise _upload_error(
                    415,
                    "UNSUPPORTED_FILE",
                    "The file type or content is invalid.",
                )
            container_bytes = _read_small_member(
                archive,
                "META-INF/container.xml",
                MAX_EPUB_CONTAINER_BYTES,
            )
            try:
                container = ElementTree.fromstring(container_bytes)
            except ElementTree.ParseError as error:
                raise _upload_error(
                    415,
                    "UNSUPPORTED_FILE",
                    "The file type or content is invalid.",
                ) from error
            if _local_xml_name(container.tag) != "container":
                raise _upload_error(
                    415,
                    "UNSUPPORTED_FILE",
                    "The file type or content is invalid.",
                )

            rootfiles = [
                element
                for element in container.iter()
                if _local_xml_name(element.tag) == "rootfile"
            ]
            package_path = next(
                (element.get("full-path") for element in rootfiles if element.get("full-path")),
                None,
            )
            if (
                not package_path
                or not _safe_epub_path(package_path)
                or package_path not in entry_names
                or not package_path.lower().endswith(".opf")
            ):
                raise _upload_error(
                    415,
                    "UNSUPPORTED_FILE",
                    "The file type or content is invalid.",
                )

            package_bytes = _read_small_member(
                archive,
                package_path,
                MAX_EPUB_PACKAGE_BYTES,
            )
            try:
                package = ElementTree.fromstring(package_bytes)
            except ElementTree.ParseError as error:
                raise _upload_error(
                    415,
                    "UNSUPPORTED_FILE",
                    "The file type or content is invalid.",
                ) from error
            if _local_xml_name(package.tag) != "package":
                raise _upload_error(
                    415,
                    "UNSUPPORTED_FILE",
                    "The file type or content is invalid.",
                )
            package_children = {
                _local_xml_name(child.tag): child
                for child in package
            }
            required_sections = ("metadata", "manifest", "spine")
            if not all(
                name in package_children and list(package_children[name])
                for name in required_sections
            ):
                raise _upload_error(
                    415,
                    "UNSUPPORTED_FILE",
                    "The file type or content is invalid.",
                )

            manifest_items: dict[str, str] = {}
            for item in package_children["manifest"]:
                if _local_xml_name(item.tag) != "item":
                    raise _upload_error(
                        415,
                        "UNSUPPORTED_FILE",
                        "The file type or content is invalid.",
                    )
                item_id = item.get("id")
                href = item.get("href")
                if not item_id or not href or item_id in manifest_items:
                    raise _upload_error(
                        415,
                        "UNSUPPORTED_FILE",
                        "The file type or content is invalid.",
                    )
                manifest_items[item_id] = href

            spine_items = list(package_children["spine"])
            if not spine_items or any(
                _local_xml_name(item.tag) != "itemref" for item in spine_items
            ):
                raise _upload_error(
                    415,
                    "UNSUPPORTED_FILE",
                    "The file type or content is invalid.",
                )

            package_directory = posixpath.dirname(package_path)
            for spine_item in spine_items:
                item_id = spine_item.get("idref")
                href = manifest_items.get(item_id or "")
                if not href:
                    raise _upload_error(
                        415,
                        "UNSUPPORTED_FILE",
                        "The file type or content is invalid.",
                    )
                parsed_href = urlsplit(href)
                href_path = unquote(parsed_href.path)
                drive, _ = ntpath.splitdrive(href_path)
                if (
                    parsed_href.scheme
                    or parsed_href.netloc
                    or not href_path
                    or href_path.startswith("/")
                    or "\\" in href_path
                    or "\x00" in href_path
                    or drive
                ):
                    raise _upload_error(
                        415,
                        "UNSUPPORTED_FILE",
                        "The file type or content is invalid.",
                    )
                chapter_path = posixpath.normpath(
                    posixpath.join(package_directory, href_path)
                )
                if (
                    not _safe_epub_path(chapter_path)
                    or chapter_path not in entry_files
                ):
                    raise _upload_error(
                        415,
                        "UNSUPPORTED_FILE",
                        "The file type or content is invalid.",
                    )

            # Stream every member once under a total expanded-size bound. This
            # checks each ZIP CRC without extracting untrusted paths to disk.
            actual_expanded_bytes = 0
            for info in entries:
                if info.is_dir():
                    continue
                actual_member_bytes = 0
                with archive.open(info, "r") as member:
                    while True:
                        chunk = member.read(READ_CHUNK_BYTES)
                        if not chunk:
                            break
                        actual_member_bytes += len(chunk)
                        actual_expanded_bytes += len(chunk)
                        if (
                            actual_member_bytes > info.file_size
                            or actual_expanded_bytes > MAX_EPUB_EXPANDED_BYTES
                        ):
                            raise _upload_error(
                                413,
                                "FILE_TOO_LARGE",
                                "The expanded EPUB archive is larger than the allowed limit.",
                            )
                if actual_member_bytes != info.file_size:
                    raise _upload_error(
                        415,
                        "UNSUPPORTED_FILE",
                        "The file type or content is invalid.",
                    )
    except UploadError:
        raise
    except (zipfile.BadZipFile, zipfile.LargeZipFile, ElementTree.ParseError, OSError, RuntimeError) as error:
        raise _upload_error(
            415,
            "UNSUPPORTED_FILE",
            "The file type or content is invalid.",
        ) from error
    finally:
        stream.seek(0)


def validate_uploaded_file(uploaded_file) -> ValidatedFile:
    """Stream, hash, type-check and parse a PDF/EPUB without trusting its MIME."""
    if uploaded_file is None:
        raise UploadError(
            422,
            "INVALID_INPUT",
            "Choose a file to upload.",
            {"file": "This field is required."},
        )

    filename = str(getattr(uploaded_file, "name", ""))
    file_type = _detect_extension(filename)
    max_bytes = int(getattr(settings, "MAX_UPLOAD_BYTES", DEFAULT_MAX_UPLOAD_BYTES))
    if max_bytes < 1:
        raise ImproperlyConfigured("MAX_UPLOAD_BYTES must be a positive integer.")

    declared_size = getattr(uploaded_file, "size", None)
    if declared_size is not None and declared_size > max_bytes:
        raise UploadError(
            413,
            "FILE_TOO_LARGE",
            "The file is larger than the upload limit.",
        )

    stream = tempfile.SpooledTemporaryFile(max_size=MAX_SPOOL_MEMORY_BYTES, mode="w+b")
    digest = sha256()
    total_size = 0
    try:
        for chunk in uploaded_file.chunks(chunk_size=READ_CHUNK_BYTES):
            total_size += len(chunk)
            if total_size > max_bytes:
                raise UploadError(
                    413,
                    "FILE_TOO_LARGE",
                    "The file is larger than the upload limit.",
                )
            digest.update(chunk)
            stream.write(chunk)

        if total_size == 0:
            raise UploadError(
                415,
                "UNSUPPORTED_FILE",
                "The file type or content is invalid.",
            )
        if declared_size is not None and declared_size != total_size:
            raise UploadError(
                415,
                "UNSUPPORTED_FILE",
                "The file type or content is invalid.",
            )

        stream.seek(0)
        if file_type == "pdf":
            _validate_pdf(stream)
        else:
            _validate_epub(stream)
        stream.seek(0)
        return ValidatedFile(
            file_type=file_type,
            size_bytes=total_size,
            sha256=digest.hexdigest(),
            original_name=_safe_display_name(filename, file_type),
            content=stream,
        )
    except Exception:
        stream.close()
        raise


def _delete_private_file(storage: FileSystemStorage, storage_name: str | None) -> None:
    if not storage_name:
        return
    try:
        storage.delete(storage_name)
    except Exception:
        # The key alone is sufficient for an operator to find the orphan later;
        # never log the uploaded bytes or any request-supplied file path.
        logger.exception("Private upload cleanup failed for storage_key=%s", storage_name)


def _write_private_file(storage: FileSystemStorage, validated: ValidatedFile) -> tuple[UUID, str]:
    for _ in range(3):
        storage_key = uuid4()
        intended_name = str(storage_key)
        validated.content.seek(0)
        try:
            saved_name = storage.save(intended_name, File(validated.content, name=validated.original_name))
        except Exception as error:
            if storage.exists(intended_name):
                _delete_private_file(storage, intended_name)
            raise ManagementAccessError(
                500,
                "SERVER_ERROR",
                "Private storage is unavailable.",
            ) from error
        if saved_name == intended_name:
            return storage_key, saved_name
        # FileSystemStorage appends a suffix on an unlikely UUID collision. The
        # database stores UUID keys, so remove that candidate and try a new UUID.
        _delete_private_file(storage, saved_name)
    raise ManagementAccessError(500, "SERVER_ERROR", "Private storage is unavailable.")


def _check_draft_upload_state(resource: Resource, *, allow_pending: bool = False) -> None:
    if resource.status != Resource.Status.DRAFT:
        raise ManagementAccessError(
            409,
            "INVALID_STATE",
            "Files can only be uploaded to a draft.",
        )
    if resource.current_file_version_id is not None:
        raise ManagementAccessError(
            409,
            "INVALID_STATE",
            "A confirmed file already exists for this draft.",
        )
    if not allow_pending and resource.file_versions.filter(state=FileVersion.State.PENDING).exists():
        raise ManagementAccessError(
            409,
            "UPLOAD_PENDING",
            "A file is already waiting for confirmation.",
        )


def _resource_for_upload(actor: User, resource_id: int) -> Resource:
    permission = "resources.upload_file"
    require_management(actor, permission)
    resource = Resource.objects.filter(pk=resource_id).first()
    if resource is None:
        raise ManagementAccessError(404, "NOT_FOUND", "The requested item was not found.")
    require_management(actor, permission, resource.governing_collection_id)
    _check_draft_upload_state(resource, allow_pending=True)
    return resource


def upload_resource_file(actor: User, resource_id: int, uploaded_file) -> dict:
    """Persist a validated upload and its pending job/audit atomically."""
    permission = "resources.upload_file"
    _resource_for_upload(actor, resource_id)
    validated = validate_uploaded_file(uploaded_file)
    storage = PrivateFileSystemStorage(
        location=settings.PRIVATE_MEDIA_ROOT,
        file_permissions_mode=0o600,
        directory_permissions_mode=0o700,
    )
    saved_name: str | None = None

    try:
        with transaction.atomic():
            resource = Resource.objects.select_for_update().filter(pk=resource_id).first()
            if resource is None:
                raise ManagementAccessError(404, "NOT_FOUND", "The requested item was not found.")
            require_management(actor, permission, resource.governing_collection_id)

            if StoredFile.objects.filter(sha256=validated.sha256).exists():
                raise UploadError(
                    409,
                    "DUPLICATE_FILE",
                    "This file has already been uploaded.",
                )
            _check_draft_upload_state(resource)

            storage_key, saved_name = _write_private_file(storage, validated)
            stored_file = StoredFile.objects.create(
                storage_key=storage_key,
                sha256=validated.sha256,
                file_type=validated.file_type,
                size_bytes=validated.size_bytes,
                original_name=validated.original_name,
            )
            last_number = resource.file_versions.aggregate(last=Max("number"))["last"] or 0
            file_version = FileVersion.objects.create(
                resource=resource,
                stored_file=stored_file,
                number=last_number + 1,
                created_by=actor,
                state=FileVersion.State.PENDING,
            )
            processing_job_id = enqueue_file_processing(file_version.pk)
            record_audit_event(
                actor,
                "upload_file",
                "file_version",
                file_version.pk,
                AuditEvent.Outcome.SUCCESS,
            )
            result = {
                "file_version_id": file_version.pk,
                "processing_job_id": processing_job_id,
                "processing_status": "pending",
                "state": "pending",
            }
    except IntegrityError as error:
        _delete_private_file(storage, saved_name)
        if StoredFile.objects.filter(sha256=validated.sha256).exists():
            raise UploadError(
                409,
                "DUPLICATE_FILE",
                "This file has already been uploaded.",
            ) from error
        if FileVersion.objects.filter(
            resource_id=resource_id,
            state=FileVersion.State.PENDING,
        ).exists():
            raise ManagementAccessError(
                409,
                "UPLOAD_PENDING",
                "A file is already waiting for confirmation.",
            ) from error
        raise
    except Exception:
        _delete_private_file(storage, saved_name)
        raise
    finally:
        validated.close()

    return result
