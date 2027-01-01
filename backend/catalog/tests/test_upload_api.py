import json
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from uuid import uuid4
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile

from django.contrib.auth.models import Group, Permission
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase, override_settings
from django.utils import timezone
from pypdf import PdfWriter

from catalog.models import (
    AuditEvent,
    Category,
    Collection,
    FileVersion,
    LibrarianCollectionScope,
    ProcessingJob,
    Resource,
    StoredFile,
    User,
)
from catalog.uploads import PrivateFileSystemStorage, UploadError, validate_uploaded_file


def valid_pdf_bytes(page_count=1, *, encrypted=False):
    writer = PdfWriter()
    for _ in range(page_count):
        writer.add_blank_page(width=72, height=72)
    if encrypted:
        writer.encrypt("test-password")
    stream = BytesIO()
    writer.write(stream)
    return stream.getvalue()


def valid_epub_bytes(
    *,
    package_path="OEBPS/content.opf",
    extra_payload=b"chapter",
    include_chapter=True,
    spine_idref="chapter",
):
    archive_stream = BytesIO()
    container = (
        '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0">'
        '<rootfiles><rootfile full-path="'
        + package_path
        + '" media-type="application/oebps-package+xml"/></rootfiles></container>'
    ).encode()
    package = (
        '<package xmlns="http://www.idpf.org/2007/opf" '
        'xmlns:dc="http://purl.org/dc/elements/1.1/" version="3.0">'
        '<metadata><dc:title>Sample book</dc:title></metadata>'
        '<manifest><item id="chapter" href="chapter.xhtml" '
        'media-type="application/xhtml+xml"/></manifest>'
        '<spine><itemref idref="'
        + spine_idref
        + '"/></spine></package>'
    ).encode()
    with ZipFile(archive_stream, "w") as archive:
        archive.writestr("mimetype", b"application/epub+zip", compress_type=ZIP_STORED)
        archive.writestr("META-INF/container.xml", container, compress_type=ZIP_DEFLATED)
        archive.writestr(package_path, package, compress_type=ZIP_DEFLATED)
        if include_chapter:
            archive.writestr("OEBPS/chapter.xhtml", extra_payload, compress_type=ZIP_DEFLATED)
    return archive_stream.getvalue()


class UploadApiTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = Client(enforce_csrf_checks=True, HTTP_HOST="localhost")
        self.private_root = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(override_settings(PRIVATE_MEDIA_ROOT=self.private_root))

        self.collection = Collection.objects.create(name="History")
        self.other_collection = Collection.objects.create(name="Science")
        self.resource = Resource.objects.create(governing_collection=self.collection)
        self.other_resource = Resource.objects.create(governing_collection=self.collection)
        self.out_of_scope_resource = Resource.objects.create(
            governing_collection=self.other_collection
        )

        upload_permission = Permission.objects.get(
            content_type__app_label="catalog",
            content_type__model="resource",
            codename="upload_file",
        )
        self.librarian_group = Group.objects.create(name="librarian")
        self.librarian_group.permissions.add(upload_permission)
        self.librarian = User.objects.create_user(
            username="librarian-upload",
            email="librarian@example.test",
            password="Very-Strong-Test-Password-94",
        )
        self.librarian.groups.add(self.librarian_group)
        LibrarianCollectionScope.objects.create(
            librarian=self.librarian,
            collection=self.collection,
        )
        self.reader = User.objects.create_user(
            username="reader-upload",
            email="reader@example.test",
            password="Very-Strong-Test-Password-94",
        )
        self.reader.groups.add(Group.objects.get_or_create(name="user")[0])

    def login(self, user, password="Very-Strong-Test-Password-94"):
        initial_token = self.client.get("/api/v1/auth/csrf").json()["data"]["csrf_token"]
        response = self.client.post(
            "/api/v1/auth/login",
            data=json.dumps({"username": user.username, "password": password}),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=initial_token,
        )
        self.assertEqual(response.status_code, 200, response.content)
        return self.client.get("/api/v1/auth/csrf").json()["data"]["csrf_token"]

    def upload(self, resource_id, filename, content, token=None):
        headers = {}
        if token is not None:
            headers["HTTP_X_CSRFTOKEN"] = token
        return self.client.post(
            f"/api/v1/admin/resources/{resource_id}/files",
            {"file": SimpleUploadedFile(filename, content)},
            **headers,
        )

    def test_librarian_can_publish_a_private_upload_for_guest_search(self):
        self.librarian_group.permissions.add(*Permission.objects.filter(
            content_type__app_label="catalog",
            content_type__model="resource",
            codename__in=["add_resource", "publish_resource"],
        ))
        token = self.login(self.librarian)
        headers = {"HTTP_X_CSRFTOKEN": token, "content_type": "application/json"}
        title = "تاریخ کتابخانه"
        draft = self.client.post("/api/v1/admin/resources", {
            "governing_collection_id": self.collection.pk,
            "category_id": Category.objects.create(name="History").pk,
            "language": "fa",
            "title": title,
        }, **headers)
        self.assertEqual(draft.status_code, 201, draft.content)
        book = draft.json()["data"]
        path = f"/api/v1/admin/resources/{book['id']}"
        upload = self.upload(book["id"], "history.pdf", valid_pdf_bytes(), token)
        self.assertEqual(upload.status_code, 201, upload.content)
        file_id = upload.json()["data"]["file_version_id"]
        confirmed = self.client.post(
            f"{path}/files/{file_id}/confirm", {"expected_version": book["version"]}, **headers
        )
        self.assertEqual(confirmed.status_code, 200, confirmed.content)

        guest = Client(HTTP_HOST="localhost")
        search = "/api/v1/search"
        self.assertEqual(guest.get(search, {"q": title}).json()["data"], [])
        published = self.client.post(
            f"{path}/publish", {"expected_version": confirmed.json()["data"]["version"]},
            HTTP_IDEMPOTENCY_KEY=str(uuid4()), **headers
        )
        self.assertEqual(published.status_code, 200, published.content)
        results = guest.get(search, {"q": title}).json()["data"]
        self.assertEqual([item["id"] for item in results], [book["id"]])
        self.assertFalse(results[0]["permissions"]["download"])
        self.assertNotIn("storage_key", results[0])

    def test_upload_limits_require_permission_and_return_configured_limit(self):
        guest = self.client.get("/api/v1/admin/upload-limits")
        self.assertEqual(guest.status_code, 401)
        self.assertEqual(guest.json()["error"]["code"], "AUTH_REQUIRED")

        self.login(self.reader)
        reader = self.client.get("/api/v1/admin/upload-limits")
        self.assertEqual(reader.status_code, 403)
        self.assertEqual(reader.json()["error"]["code"], "FORBIDDEN")

        self.client = Client(enforce_csrf_checks=True, HTTP_HOST="localhost")
        self.login(self.librarian)
        response = self.client.get("/api/v1/admin/upload-limits")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json()["data"],
            {"max_file_bytes": 52_428_800, "file_types": ["pdf", "epub"]},
        )
        self.assertEqual(response["Cache-Control"], "private, no-store")

    def test_valid_pdf_upload_creates_private_pending_version_job_and_audit(self):
        token = self.login(self.librarian)
        content = valid_pdf_bytes()
        response = self.upload(
            self.resource.pk,
            "../../history.pdf",
            content,
            token,
        )

        self.assertEqual(response.status_code, 201, response.content)
        result = response.json()["data"]
        self.assertEqual(
            set(result),
            {"file_version_id", "processing_job_id", "processing_status", "state"},
        )
        self.assertEqual(result["processing_status"], "pending")
        self.assertEqual(result["state"], "pending")

        self.resource.refresh_from_db()
        version = FileVersion.objects.get(pk=result["file_version_id"])
        stored = version.stored_file
        job = ProcessingJob.objects.get(pk=result["processing_job_id"])
        audit = AuditEvent.objects.get()
        self.assertEqual(self.resource.version, 1)
        self.assertIsNone(self.resource.current_file_version_id)
        self.assertEqual((version.number, version.state), (1, FileVersion.State.PENDING))
        self.assertEqual((stored.file_type, stored.size_bytes), ("pdf", len(content)))
        self.assertEqual(stored.sha256, sha256(content).hexdigest())
        self.assertEqual(stored.original_name, "history.pdf")
        self.assertEqual(job.file_version_id, version.pk)
        self.assertEqual((audit.actor_id, audit.action, audit.target_type, audit.target_id, audit.outcome),
                         (self.librarian.pk, "upload_file", "file_version", version.pk, "success"))

        private_path = self.private_root / str(stored.storage_key)
        self.assertTrue(private_path.is_file())
        self.assertEqual(private_path.read_bytes(), content)
        self.assertNotIn("storage_key", result)
        private_storage = PrivateFileSystemStorage(location=self.private_root)
        with self.assertRaises(ValueError):
            private_storage.url(str(stored.storage_key))
        self.assertEqual(response["Cache-Control"], "private, no-store")

    def test_valid_epub_upload_is_detected_by_archive_contents(self):
        token = self.login(self.librarian)
        content = valid_epub_bytes()
        response = self.upload(self.resource.pk, "book.epub", content, token)

        self.assertEqual(response.status_code, 201, response.content)
        stored = StoredFile.objects.get()
        self.assertEqual(stored.file_type, "epub")
        self.assertEqual(stored.sha256, sha256(content).hexdigest())

    def test_epub_missing_spine_chapter_file_is_rejected(self):
        token = self.login(self.librarian)
        response = self.upload(
            self.resource.pk,
            "missing-chapter.epub",
            valid_epub_bytes(include_chapter=False),
            token,
        )

        self.assertEqual(response.status_code, 415)
        self.assertEqual(response.json()["error"]["code"], "UNSUPPORTED_FILE")
        self.assertEqual(StoredFile.objects.count(), 0)
        self.assertEqual(FileVersion.objects.count(), 0)
        self.assertEqual(list(self.private_root.iterdir()), [])

    def test_epub_spine_reference_without_manifest_item_is_rejected(self):
        token = self.login(self.librarian)
        response = self.upload(
            self.resource.pk,
            "missing-manifest-reference.epub",
            valid_epub_bytes(spine_idref="not-in-manifest"),
            token,
        )

        self.assertEqual(response.status_code, 415)
        self.assertEqual(response.json()["error"]["code"], "UNSUPPORTED_FILE")
        self.assertEqual(StoredFile.objects.count(), 0)
        self.assertEqual(FileVersion.objects.count(), 0)
        self.assertEqual(list(self.private_root.iterdir()), [])

    def test_bad_file_bytes_and_extension_mismatch_are_rejected_without_storage(self):
        token = self.login(self.librarian)
        invalid = self.upload(self.resource.pk, "broken.pdf", b"not a PDF", token)
        mismatch = self.upload(self.resource.pk, "book.pdf", valid_epub_bytes(), token)

        for response in (invalid, mismatch):
            self.assertEqual(response.status_code, 415)
            self.assertEqual(response.json()["error"]["code"], "UNSUPPORTED_FILE")
        self.assertEqual(StoredFile.objects.count(), 0)
        self.assertEqual(FileVersion.objects.count(), 0)
        self.assertEqual(list(self.private_root.iterdir()), [])

    def test_encrypted_pdf_and_path_traversing_epub_are_rejected(self):
        token = self.login(self.librarian)
        encrypted_pdf = self.upload(
            self.resource.pk,
            "encrypted.pdf",
            valid_pdf_bytes(encrypted=True),
            token,
        )
        traversing_epub = self.upload(
            self.resource.pk,
            "traversing.epub",
            valid_epub_bytes(package_path="../escape.opf"),
            token,
        )

        for response in (encrypted_pdf, traversing_epub):
            self.assertEqual(response.status_code, 415)
            self.assertEqual(response.json()["error"]["code"], "UNSUPPORTED_FILE")
        self.assertEqual(StoredFile.objects.count(), 0)
        self.assertEqual(list(self.private_root.iterdir()), [])

    @override_settings(MAX_UPLOAD_BYTES=100)
    def test_oversized_file_returns_413_before_private_storage(self):
        token = self.login(self.librarian)
        response = self.upload(self.resource.pk, "large.pdf", valid_pdf_bytes(), token)

        self.assertEqual(response.status_code, 413)
        self.assertEqual(response.json()["error"]["code"], "FILE_TOO_LARGE")
        self.assertEqual(StoredFile.objects.count(), 0)
        self.assertEqual(list(self.private_root.iterdir()), [])

    @patch("catalog.uploads.MAX_EPUB_EXPANDED_BYTES", 256)
    def test_oversized_expanded_epub_archive_is_rejected(self):
        token = self.login(self.librarian)
        response = self.upload(
            self.resource.pk,
            "expanded.epub",
            valid_epub_bytes(extra_payload=b"x" * 1024),
            token,
        )

        self.assertEqual(response.status_code, 413)
        self.assertEqual(response.json()["error"]["code"], "FILE_TOO_LARGE")
        self.assertEqual(StoredFile.objects.count(), 0)
        self.assertEqual(list(self.private_root.iterdir()), [])

    def test_duplicate_bytes_are_rejected_and_a_distinct_second_pending_file_is_blocked(self):
        token = self.login(self.librarian)
        content = valid_pdf_bytes()
        first = self.upload(self.resource.pk, "first.pdf", content, token)
        duplicate_same_resource = self.upload(self.resource.pk, "retry.pdf", content, token)
        duplicate_other_resource = self.upload(self.other_resource.pk, "same.pdf", content, token)
        pending_conflict = self.upload(
            self.resource.pk,
            "different.pdf",
            valid_pdf_bytes(page_count=2),
            token,
        )

        self.assertEqual(first.status_code, 201, first.content)
        self.assertEqual(duplicate_same_resource.status_code, 409)
        self.assertEqual(duplicate_same_resource.json()["error"]["code"], "DUPLICATE_FILE")
        self.assertEqual(duplicate_other_resource.status_code, 409)
        self.assertEqual(duplicate_other_resource.json()["error"]["code"], "DUPLICATE_FILE")
        self.assertEqual(pending_conflict.status_code, 409)
        self.assertEqual(pending_conflict.json()["error"]["code"], "UPLOAD_PENDING")
        self.assertEqual(StoredFile.objects.count(), 1)
        self.assertEqual(FileVersion.objects.count(), 1)
        self.assertEqual(ProcessingJob.objects.count(), 1)
        self.assertEqual(AuditEvent.objects.count(), 1)

    def test_upload_after_confirmation_is_rejected_as_invalid_state(self):
        content = valid_pdf_bytes()
        stored = StoredFile.objects.create(
            sha256=sha256(content).hexdigest(),
            file_type="pdf",
            size_bytes=len(content),
            original_name="confirmed.pdf",
        )
        confirmed = FileVersion.objects.create(
            resource=self.resource,
            stored_file=stored,
            number=1,
            created_by=self.librarian,
            state=FileVersion.State.CONFIRMED,
            confirmed_at=timezone.now(),
        )
        self.resource.current_file_version = confirmed
        self.resource.save(update_fields=["current_file_version"])

        token = self.login(self.librarian)
        response = self.upload(
            self.resource.pk,
            "replacement.pdf",
            valid_pdf_bytes(page_count=2),
            token,
        )

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["error"]["code"], "INVALID_STATE")
        self.assertEqual(FileVersion.objects.count(), 1)
        self.assertEqual(AuditEvent.objects.count(), 0)

    def test_reader_is_denied_and_out_of_scope_is_the_same_generic_404_as_missing(self):
        token = self.login(self.reader)
        denied = self.upload(self.resource.pk, "book.pdf", valid_pdf_bytes(), token)
        self.assertEqual(denied.status_code, 403)
        self.assertEqual(denied.json()["error"]["code"], "FORBIDDEN")

        self.client = Client(enforce_csrf_checks=True, HTTP_HOST="localhost")
        token = self.login(self.librarian)
        out_of_scope = self.upload(
            self.out_of_scope_resource.pk,
            "book.pdf",
            valid_pdf_bytes(),
            token,
        )
        missing = self.upload(999_999, "book.pdf", valid_pdf_bytes(), token)
        self.assertEqual(out_of_scope.status_code, 404)
        self.assertEqual(out_of_scope.json()["error"], missing.json()["error"])
        self.assertEqual(out_of_scope.json()["error"]["code"], "NOT_FOUND")
        self.assertEqual(FileVersion.objects.count(), 0)

    def test_upload_requires_multipart_and_exactly_one_file_field(self):
        token = self.login(self.librarian)
        json_body = self.client.post(
            f"/api/v1/admin/resources/{self.resource.pk}/files",
            data="{}",
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
        )
        extra_form_field = self.client.post(
            f"/api/v1/admin/resources/{self.resource.pk}/files",
            {
                "file": SimpleUploadedFile("book.pdf", valid_pdf_bytes()),
                "title": "must not be accepted as upload metadata",
            },
            HTTP_X_CSRFTOKEN=token,
        )

        for response in (json_body, extra_form_field):
            self.assertEqual(response.status_code, 422)
            self.assertEqual(response.json()["error"]["code"], "INVALID_INPUT")
        self.assertEqual(FileVersion.objects.count(), 0)

    def test_missing_csrf_is_rejected_before_upload_service_runs(self):
        self.login(self.librarian)
        with patch("config.api.create_resource_upload") as service:
            response = self.upload(self.resource.pk, "book.pdf", valid_pdf_bytes())

        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["error"]["code"], "CSRF_FAILED")
        service.assert_not_called()
        self.assertEqual(FileVersion.objects.count(), 0)

    def test_audit_failure_rolls_back_rows_and_removes_staged_private_bytes(self):
        token = self.login(self.librarian)
        with patch("catalog.uploads.record_audit_event", side_effect=RuntimeError("audit failed")):
            with self.assertLogs("config.api", level="ERROR"):
                response = self.upload(self.resource.pk, "book.pdf", valid_pdf_bytes(), token)

        self.assertEqual(response.status_code, 500)
        self.assertEqual(response.json()["error"]["code"], "SERVER_ERROR")
        self.assertEqual(StoredFile.objects.count(), 0)
        self.assertEqual(FileVersion.objects.count(), 0)
        self.assertEqual(ProcessingJob.objects.count(), 0)
        self.assertEqual(AuditEvent.objects.count(), 0)
        self.assertEqual(list(self.private_root.iterdir()), [])

    def test_validate_uploaded_file_reports_digest_and_closes_its_spool(self):
        content = valid_pdf_bytes()
        validated = validate_uploaded_file(SimpleUploadedFile("book.pdf", content))
        self.addCleanup(validated.close)

        self.assertEqual(validated.file_type, "pdf")
        self.assertEqual(validated.size_bytes, len(content))
        self.assertEqual(validated.sha256, sha256(content).hexdigest())
        self.assertEqual(validated.content.read(), content)

    @override_settings(MAX_UPLOAD_BYTES=100)
    def test_streaming_size_limit_does_not_trust_declared_upload_size(self):
        class SpoofedUpload:
            name = "oversized.pdf"
            size = 1

            def chunks(self, chunk_size=None):
                yield b"x" * 101

        with self.assertRaises(UploadError) as error:
            validate_uploaded_file(SpoofedUpload())

        self.assertEqual((error.exception.status, error.exception.code), (413, "FILE_TOO_LARGE"))
