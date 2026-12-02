from typing import Annotated, Literal
from uuid import UUID

from django.http import JsonResponse
from ninja import Header, Router, Schema
from ninja.security import django_auth
from pydantic import ConfigDict, Field, field_validator

from catalog import drafts, publication
from catalog.access import managed_resources

router = Router(auth=django_auth)
Id = Annotated[int, Field(gt=0, le=2**63 - 1)]


class DraftInput(Schema):
    model_config = ConfigDict(extra="forbid", strict=True)
    title: Annotated[str, Field(max_length=500)] | None = None
    language: Annotated[str, Field(max_length=12)] | None = None
    isbn: Annotated[str, Field(max_length=32)] | None = None
    calendar: Literal["jalali", "gregorian"] | None = None
    publication_year: Annotated[int, Field(gt=0, le=2**31 - 1)] | None = None
    category_id: Id | None = None
    publisher_id: Id | None = None
    description: str = ""
    keywords: list[str] = Field(default_factory=list)
    author_ids: list[Id] = Field(default_factory=list)
    tag_ids: list[Id] = Field(default_factory=list)

    @field_validator("title", "language", "isbn", "description", "keywords")
    @classmethod
    def validate_database_text(cls, value):
        strings = value if isinstance(value, list) else [value]
        for text in strings:
            if text is not None:
                if "\x00" in text:
                    raise ValueError("Text cannot contain a null character.")
                try:
                    text.encode("utf-8")
                except UnicodeEncodeError as error:
                    raise ValueError("Use valid Unicode text.") from error
        return value


class CreateDraft(DraftInput):
    governing_collection_id: Id


class EditDraft(DraftInput):
    expected_version: Id
    governing_collection_id: Id | None = None


def require_json(request):
    if request.content_type != "application/json":
        raise drafts.invalid("body", "Send the request as JSON.")


def submitted_fields(request, payload):
    require_json(request)
    fields = payload.model_dump(exclude_unset=True, exclude={"expected_version"})
    if "governing_collection_id" in fields and fields["governing_collection_id"] is None:
        raise drafts.invalid("governing_collection_id", "Choose a collection.")
    return fields


@router.get("/catalog")
def catalog(request):
    return {"data": drafts.get_draft_options(request.user)}


@router.get("/resources")
def list_books(request, page: Annotated[int, Field(gt=0)] = 1,
               page_size: Annotated[int, Field(ge=1, le=100)] = 20):
    return drafts.list_managed_books(request.user, page, page_size)


@router.get("/resources/{resource_id}")
def book_details(request, resource_id: Id):
    books = managed_resources(request.user, "resources.view_resource")
    return {"data": drafts.detail(books, resource_id)}


@router.post("/resources")
def create_book(request, payload: CreateDraft):
    book = drafts.create_resource_draft(request.user, submitted_fields(request, payload))
    return JsonResponse({"data": book}, status=201)


@router.patch("/resources/{resource_id}")
def edit_book(request, resource_id: Id, payload: EditDraft):
    fields = submitted_fields(request, payload)
    return {"data": drafts.update_resource(request.user, resource_id, fields, payload.expected_version)}


class BookVersion(Schema):
    model_config = ConfigDict(extra="forbid", strict=True)
    expected_version: Id


@router.post("/resources/{resource_id}/files/{version_id}/confirm")
def confirm_file(request, resource_id: Id, version_id: Id, payload: BookVersion):
    require_json(request)
    return {"data": publication.confirm_file_version(request.user, resource_id, version_id, payload.expected_version)}


@router.post("/resources/{resource_id}/publish")
def publish_book(request, resource_id: Id, payload: BookVersion,
                 idempotency_key: UUID = Header(..., alias="Idempotency-Key")):
    require_json(request)
    return {"data": publication.publish_resource(request.user, resource_id, payload.expected_version, idempotency_key)}
