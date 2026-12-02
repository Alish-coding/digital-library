from pathlib import PureWindowsPath

from django.db import transaction

from catalog import draft_repository as repository
from catalog.access import ManagementAccessError, managed_collections, managed_resources, require_management
from catalog.models import Resource
from catalog.services import record_audit_event


def invalid(field, message):
    error = ManagementAccessError(422, "INVALID_INPUT", message)
    error.fields = {field: message}
    return error


def get_draft_options(actor):
    try:
        collections = managed_collections(actor, "resources.add_resource")
    except ManagementAccessError as error:
        if error.status != 403:
            raise
        collections = managed_collections(actor, "resources.change_resource")
    return repository.catalog_options(collections)


def find_book(books, resource_id):
    book = books.filter(pk=resource_id).first()
    if book is None:
        raise ManagementAccessError(404, "NOT_FOUND", "The requested item was not found.")
    return book


def title_key(value):
    return " ".join((value or "").casefold().split())


def isbn_key(value):
    return "".join((value or "").replace("-", "").split())


def warning_candidates(books):
    return [(pk, title_key(title), isbn_key(isbn)) for pk, title, isbn in
            books.order_by().values_list("pk", "title", "isbn")]


def book_data(book, candidates):
    title = title_key(book.title)
    isbn = isbn_key(book.isbn)
    warnings = []
    if title and any(pk != book.pk and other and (title in other or other in title)
                     for pk, other, _ in candidates):
        warnings.append("A similar title exists.")
    if isbn and any(pk != book.pk and isbn == other for pk, _, other in candidates):
        warnings.append("A similar ISBN exists.")
    pending = next(iter(book.pending_files), None)
    version = pending or book.current_file_version
    stored = version.stored_file if version else None
    job = getattr(version, "processing_job", None)
    return {
        "id": book.pk, "governing_collection_id": book.governing_collection_id,
        "title": book.title, "category_id": book.category_id, "language": book.language,
        "author_ids": [link.author_id for link in book.author_links.all()],
        "publisher_id": book.publisher_id, "publication_year": book.publication_year,
        "calendar": book.calendar, "tag_ids": sorted(tag.pk for tag in book.tags.all()),
        "isbn": book.isbn, "description": book.description, "keywords": book.keywords,
        "access_policy_id": book.access_policy_id, "status": book.status, "version": book.version,
        "pending_file_version_id": pending.pk if pending else None,
        "current_file_version_id": book.current_file_version_id,
        "file_type": stored.file_type if stored else None,
        "file_name": PureWindowsPath(stored.original_name).name if stored else None,
        "size_bytes": stored.size_bytes if stored else None,
        "processing_status": job.status if job else None, "warnings": warnings,
    }


def detail(books, resource_id):
    book = find_book(repository.load_book_details(books), resource_id)
    return book_data(book, warning_candidates(books))


def list_managed_books(actor, page, page_size):
    books = managed_resources(actor, "resources.view_resource")
    count = books.count()
    pages = (count + page_size - 1) // page_size
    if page > max(1, pages):
        raise invalid("page", "Select an existing page.")
    start = (page - 1) * page_size
    rows = repository.load_book_details(books[start:start + page_size])
    candidates = warning_candidates(books) if count else []
    return {"data": [book_data(book, candidates) for book in rows],
            "pagination": {"page": page, "page_size": page_size, "total_count": count, "total_pages": pages}}


def save_metadata(book, changes):
    for field, message in repository.invalid_catalog_fields(changes):
        raise invalid(field, message)
    for field, value in changes.items():
        if field not in ("author_ids", "tag_ids"):
            setattr(book, field, value)
    if (book.publication_year is None) != (book.calendar is None):
        raise invalid("calendar", "Set or clear the publication year and calendar together.")
    repository.save_book(book, changes)


@transaction.atomic
def create_resource_draft(actor, data):
    permission = "resources.add_resource"
    require_management(actor, permission, data["governing_collection_id"])
    policy = repository.approved_public_policy()
    if policy is None:
        raise ManagementAccessError(409, "INVALID_STATE", "The approved public policy is unavailable.")
    book = Resource(access_policy=policy)
    save_metadata(book, data)
    record_audit_event(actor, "create_draft", "resource", book.pk, "success")
    return detail(managed_resources(actor, permission), book.pk)


@transaction.atomic
def update_resource(actor, resource_id, patch, expected_version):
    permission = "resources.change_resource"
    books = managed_resources(actor, permission)
    book = find_book(books.select_for_update(), resource_id)
    if "governing_collection_id" in patch:
        require_management(actor, permission, patch["governing_collection_id"])
    if book.version != expected_version:
        raise ManagementAccessError(409, "STALE_VERSION", "This book has changed. Refresh it and try again.")
    if book.status != Resource.Status.DRAFT:
        raise ManagementAccessError(409, "INVALID_STATE", "Only drafts can be edited.")
    book.version += 1
    save_metadata(book, patch)
    record_audit_event(actor, "update_draft", "resource", book.pk, "success")
    return detail(books, book.pk)
