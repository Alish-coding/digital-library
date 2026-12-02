from django.db.models import Prefetch

from catalog.models import AccessPolicy, Author, Category, FileVersion, Publisher, ResourceAuthor, Tag


def catalog_options(collections):
    tables = {
        "collections": collections,
        "authors": Author.objects.all(),
        "publishers": Publisher.objects.all(),
        "categories": Category.objects.all(),
        "tags": Tag.objects.all(),
    }
    return {key: list(rows.order_by("name", "pk").values("id", "name")) for key, rows in tables.items()}


def load_book_details(books):
    pending = FileVersion.objects.filter(state=FileVersion.State.PENDING).select_related(
        "stored_file", "processing_job",
    )
    return books.select_related(
        "current_file_version__stored_file", "current_file_version__processing_job",
    ).prefetch_related("author_links", "tags", Prefetch("file_versions", pending, to_attr="pending_files"))


def replace_authors(book, ids):
    book.author_links.all().delete()
    ResourceAuthor.objects.bulk_create([
        ResourceAuthor(resource=book, author_id=pk, position=position)
        for position, pk in enumerate(ids, start=1)
    ])

def approved_public_policy():
    return AccessPolicy.objects.filter(code="public-view", allows_public_view=True).first()


def invalid_catalog_fields(changes):
    for field, model in (("author_ids", Author), ("tag_ids", Tag)):
        if field in changes:
            ids = changes[field]
            if model.objects.filter(pk__in=ids).count() != len(ids):
                yield field, "Choose valid IDs without duplicates."
    for field, model in (("publisher_id", Publisher), ("category_id", Category)):
        pk = changes.get(field)
        if pk is not None and not model.objects.filter(pk=pk).exists():
            yield field, "Choose a valid catalog entry."


def save_book(book, changes):
    book.save()
    if "author_ids" in changes:
        replace_authors(book, changes["author_ids"])
    if "tag_ids" in changes:
        book.tags.set(changes["tag_ids"])
