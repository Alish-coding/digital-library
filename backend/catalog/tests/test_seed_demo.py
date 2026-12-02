from io import StringIO

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase, override_settings

from catalog.models import Author, Category, Collection, Publisher, Resource, ResourceAuthor, ResourceTag, Tag


class SeedDemoTests(TestCase):
    @override_settings(DEBUG=True)
    def test_seed_creates_the_starter_catalog_and_can_be_repeated(self):
        output = StringIO()
        call_command("seed_demo", stdout=output)
        book = Resource.objects.get()
        self.assertEqual(book.status, Resource.Status.DRAFT)
        self.assertEqual(book.language, "fa")
        self.assertEqual(book.category, Category.objects.get())
        self.assertEqual(book.publisher, Publisher.objects.get())
        self.assertQuerySetEqual(book.authors.all(), [Author.objects.get()])
        self.assertQuerySetEqual(book.tags.all(), [Tag.objects.get()])
        self.assertIn(f"Sample book: {book.pk}", output.getvalue())

        book.description = "Keep this local edit."
        book.save(update_fields=["description"])
        call_command("seed_demo", stdout=StringIO())
        book.refresh_from_db()

        self.assertEqual(book.description, "Keep this local edit.")
        self.assertEqual(Collection.objects.count(), 2)
        self.assertEqual(Resource.objects.count(), 1)
        self.assertEqual(ResourceAuthor.objects.count(), 1)
        self.assertEqual(ResourceTag.objects.count(), 1)

    @override_settings(DEBUG=False)
    def test_seed_requires_local_demo_settings(self):
        with self.assertRaisesMessage(CommandError, "Use seed_demo with local demo settings"):
            call_command("seed_demo")

        self.assertFalse(Collection.objects.exists())
