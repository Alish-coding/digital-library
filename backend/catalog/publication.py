from hashlib import file_digest

from django.conf import settings
from django.core.files.storage import FileSystemStorage
from django.db import transaction
from django.utils import timezone

from catalog.access import ManagementAccessError, managed_resources
from catalog.drafts import detail, find_book
from catalog.models import FileVersion, PublicationReceipt, Resource, StoredFile
from catalog.services import record_audit_event


def check_draft(book, expected_version):
    if book.version != expected_version:
        raise ManagementAccessError(409, "STALE_VERSION", "This book has changed. Refresh it and try again.")
    if book.status != Resource.Status.DRAFT:
        raise ManagementAccessError(409, "INVALID_STATE", "This operation requires a draft.")


def stored_file_matches(stored):
    """Check that the private bytes still match the file validated by the upload service."""
    if stored.file_type not in StoredFile.Type.values:
        return False
    storage = FileSystemStorage(location=settings.PRIVATE_MEDIA_ROOT)
    key = str(stored.storage_key)
    try:
        if storage.size(key) != stored.size_bytes:
            return False
        with storage.open(key, "rb") as stream:
            return file_digest(stream, "sha256").hexdigest() == stored.sha256
    except FileNotFoundError:
        return False
    except OSError as error:
        raise ManagementAccessError(500, "SERVER_ERROR", "Private storage is unavailable.") from error


@transaction.atomic
def confirm_file_version(actor, resource_id, version_id, expected_version):
    books = managed_resources(actor, "resources.upload_file")
    book = find_book(books.select_for_update(), resource_id)
    check_draft(book, expected_version)
    version = book.file_versions.select_for_update().select_related("stored_file").filter(pk=version_id).first()
    if version is None:
        raise ManagementAccessError(404, "NOT_FOUND", "The requested item was not found.")
    if book.current_file_version_id or version.state != FileVersion.State.PENDING:
        raise ManagementAccessError(409, "INVALID_STATE", "Select the initial pending file.")
    if not stored_file_matches(version.stored_file):
        raise ManagementAccessError(409, "INVALID_STATE", "The pending file is unavailable or has changed.")

    version.state = FileVersion.State.CONFIRMED
    version.confirmed_at = timezone.now()
    version.save(update_fields=["state", "confirmed_at"])
    book.current_file_version = version
    book.version += 1
    book.save(update_fields=["current_file_version", "version", "updated_at"])
    record_audit_event(actor, "confirm_file", "file_version", version.pk, "success")
    return detail(books, book.pk)


def validate_resource_for_publication(resource):
    fields = {}
    if not (resource.title or "").strip():
        fields["title"] = "Enter a title."
    if not (resource.language or "").strip():
        fields["language"] = "Choose a language."
    if not resource.category_id:
        fields["category_id"] = "Choose a category."
    policy = resource.access_policy
    if not policy or policy.code != "public-view" or not policy.allows_public_view:
        fields["access_policy_id"] = "Select the approved public policy."
    version = resource.current_file_version
    if (not version or version.resource_id != resource.pk or version.state != FileVersion.State.CONFIRMED
            or not stored_file_matches(version.stored_file)):
        fields["current_file_version_id"] = "Confirm a valid file first."
    if fields:
        error = ManagementAccessError(422, "INVALID_INPUT", "The book is not ready to publish.")
        error.fields = fields
        raise error


@transaction.atomic
def publish_resource(actor, resource_id, expected_version, idempotency_key):
    books = managed_resources(actor, "resources.publish_resource")
    book = find_book(books.select_for_update(), resource_id)
    request_key = {"actor": actor, "resource": book, "key": idempotency_key}
    receipt = PublicationReceipt.objects.filter(**request_key).first()
    if receipt:
        if receipt.expected_version != expected_version:
            raise ManagementAccessError(409, "IDEMPOTENCY_CONFLICT", "Use a new key for a different request.")
        return receipt.response

    check_draft(book, expected_version)
    validate_resource_for_publication(book)
    book.status = Resource.Status.PUBLISHED
    book.version += 1
    book.save(update_fields=["status", "version", "updated_at"])
    record_audit_event(actor, "publish_resource", "resource", book.pk, "success")
    result = detail(books, book.pk)
    PublicationReceipt.objects.create(**request_key, expected_version=expected_version, response=result)
    return result
