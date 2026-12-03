from django.db.models import BooleanField, F, Func, Prefetch, Q, Value

from catalog.drafts import find_book, invalid
from catalog.models import Resource, ResourceAuthor


class KeywordContains(Func):
    """Match the literal query within one PostgreSQL JSON array element."""
    output_field = BooleanField()
    arity = 2

    def as_sql(self, compiler, connection, **extra_context):
        array, needle = self.get_source_expressions()
        array_sql, array_params = compiler.compile(array)
        needle_sql, needle_params = compiler.compile(needle)
        sql = (f"EXISTS (SELECT 1 FROM jsonb_array_elements_text({array_sql}) AS item(word) "
               f"WHERE strpos(upper(item.word), upper({needle_sql})) > 0)")
        return sql, (*array_params, *needle_params)


def filter_public_resources(actor, queryset):
    """Sprint 1 uses the same public metadata policy for every visitor."""
    return queryset.filter(status=Resource.Status.PUBLISHED, access_policy__allows_public_view=True)


def public_books(actor):
    return filter_public_resources(actor, Resource.objects.all()).select_related(
        "publisher", "category", "current_file_version__stored_file",
    ).prefetch_related(
        Prefetch("author_links", queryset=ResourceAuthor.objects.select_related("author")),
        "tags",
    ).order_by("-created_at", "-pk")


def public_data(book):
    version = book.current_file_version
    return {
        "id": book.pk, "title": book.title, "authors": [link.author.name for link in book.author_links.all()],
        "publisher": book.publisher.name if book.publisher else None, "publication_year": book.publication_year,
        "calendar": book.calendar, "language": book.language, "category": book.category.name if book.category else None,
        "description": book.description, "keywords": book.keywords, "tags": sorted(tag.name for tag in book.tags.all()),
        "isbn": book.isbn, "file_type": version.stored_file.file_type if version else None, "access_type": "public",
        "permissions": {"view": True, "preview": False, "read": False, "download": False},
    }


def get_public_resource(actor, resource_id):
    return public_data(find_book(public_books(actor), resource_id))


def search_resources(actor, query, page, page_size):
    query = query.strip()
    if len(query) > 200 or "\x00" in query:
        raise invalid("q", "Use a search term of up to 200 valid characters.")
    if page < 1 or not 1 <= page_size <= 100:
        raise invalid("page" if page < 1 else "page_size", "Use a positive page and a page size from 1 to 100.")
    books = public_books(actor)
    if query:
        books = books.filter(
            Q(title__icontains=query) | Q(authors__name__icontains=query)
            | Q(publisher__name__icontains=query) | Q(description__icontains=query)
            | Q(KeywordContains(F("keywords"), Value(query))),
        ).distinct()
    count = books.count()
    pages = (count + page_size - 1) // page_size
    if page > max(1, pages):
        raise invalid("page", "Select an existing page.")
    start = (page - 1) * page_size
    return {
        "data": [public_data(book) for book in books[start:start + page_size]],
        "pagination": {"page": page, "page_size": page_size, "total_count": count, "total_pages": pages},
    }
