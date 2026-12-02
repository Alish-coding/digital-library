from django.db import IntegrityError, transaction
from django.db.models import ProtectedError
from django.test import TestCase

from catalog.models import Category, Collection, Resource


class ResourceModelTests(TestCase):
    def setUp(self):
        self.collection = Collection.objects.create(name="مجموعهٔ عمومی")

    def test_incomplete_draft_persists_with_only_a_collection(self):
        draft = Resource.objects.create(governing_collection=self.collection)
        draft.refresh_from_db()

        self.assertIsNone(draft.title)
        self.assertIsNone(draft.language)
        self.assertIsNone(draft.category_id)
        self.assertIsNone(draft.publisher_id)
        self.assertFalse(draft.authors.exists())
        self.assertFalse(draft.tags.exists())
        self.assertEqual(draft.governing_collection_id, self.collection.pk)
        self.assertEqual(draft.status, Resource.Status.DRAFT)
        self.assertEqual(draft.version, 1)
        self.assertEqual(draft.description, "")
        self.assertEqual(draft.keywords, [])

    def test_draft_keeps_its_title_and_related_category(self):
        category = Category.objects.create(name="تاریخ")
        draft = Resource.objects.create(
            governing_collection=self.collection,
            category=category,
            title="تاریخ ایران",
            language="fa",
            publication_year=1405,
            calendar=Resource.Calendar.JALALI,
            keywords=["ایران"],
        )
        draft.refresh_from_db()

        self.assertEqual(draft.title, "تاریخ ایران")
        self.assertEqual(draft.category, category)
        self.assertEqual(draft.publication_year, 1405)
        self.assertEqual(draft.calendar, Resource.Calendar.JALALI)
        self.assertEqual(draft.keywords, ["ایران"])

    def test_database_enforces_draft_constraints(self):
        cases = (
            {"governing_collection": None},
            {"version": 0},
            {"status": "unknown"},
            {"publication_year": 1405},
            {"calendar": Resource.Calendar.JALALI},
            {"publication_year": 0, "calendar": Resource.Calendar.JALALI},
            {"publication_year": 1405, "calendar": "unknown"},
        )
        for fields in cases:
            with self.subTest(fields=fields):
                data = {"governing_collection": self.collection, **fields}
                with self.assertRaises(IntegrityError), transaction.atomic():
                    Resource.objects.create(**data)

    def test_catalog_entries_in_use_cannot_be_deleted(self):
        category = Category.objects.create(name="History")
        Resource.objects.create(governing_collection=self.collection, category=category)

        with self.assertRaises(ProtectedError):
            self.collection.delete()
        with self.assertRaises(ProtectedError):
            category.delete()
