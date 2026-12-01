from django.db import IntegrityError, transaction
from django.db.models import ProtectedError
from django.test import TestCase

from catalog.models import Author, Collection, Publisher, Resource, ResourceAuthor, ResourceTag, Tag


class ResourceMetadataTests(TestCase):
    def setUp(self):
        collection = Collection.objects.create(name="Public collection")
        self.book = Resource.objects.create(governing_collection=collection)

    def test_book_stores_optional_publisher_ordered_authors_and_multiple_tags(self):
        publisher = Publisher.objects.create(name="انتشارات نمونه")
        first = Author.objects.create(name="نویسندهٔ اول")
        second = Author.objects.create(name="نویسندهٔ دوم")
        history = Tag.objects.create(name="تاریخ")
        iran = Tag.objects.create(name="ایران")

        self.book.publisher = publisher
        self.book.save(update_fields=["publisher"])
        self.book.authors.add(second, through_defaults={"position": 2})
        self.book.authors.add(first, through_defaults={"position": 1})
        self.book.tags.add(history, iran)
        self.book.refresh_from_db()

        self.assertEqual(self.book.publisher, publisher)
        self.assertEqual(
            list(self.book.author_links.values_list("author_id", flat=True)),
            [first.pk, second.pk],
        )
        self.assertCountEqual(self.book.tags.all(), [history, iran])

    def test_author_and_publisher_names_can_repeat_but_tag_names_cannot(self):
        for model in (Author, Publisher):
            with self.subTest(model=model.__name__):
                first = model.objects.create(name="Shared name")
                second = model.objects.create(name="Shared name")
                self.assertNotEqual(first.pk, second.pk)

        Tag.objects.create(name="History")
        with self.assertRaises(IntegrityError), transaction.atomic():
            Tag.objects.create(name="History")

    def test_database_rejects_duplicate_author_and_tag_links(self):
        author = Author.objects.create(name="Sample author")
        tag = Tag.objects.create(name="History")
        self.book.authors.add(author)
        self.book.tags.add(tag)

        with self.assertRaises(IntegrityError), transaction.atomic():
            ResourceAuthor.objects.create(resource=self.book, author=author, position=2)
        with self.assertRaises(IntegrityError), transaction.atomic():
            ResourceTag.objects.create(resource=self.book, tag=tag)

    def test_linked_catalog_entries_are_protected_from_deletion(self):
        author = Author.objects.create(name="Sample author")
        publisher = Publisher.objects.create(name="Sample publisher")
        tag = Tag.objects.create(name="History")
        self.book.authors.add(author)
        self.book.tags.add(tag)
        self.book.publisher = publisher
        self.book.save(update_fields=["publisher"])

        for entry in (author, publisher, tag):
            with self.subTest(entry=entry):
                with self.assertRaises(ProtectedError):
                    entry.delete()
