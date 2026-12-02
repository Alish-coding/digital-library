from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.test import SimpleTestCase, TestCase

from catalog.models import Category, Collection


class CatalogModelTests(SimpleTestCase):
    def test_names_are_used_as_display_labels(self):
        self.assertEqual(str(Collection(name="مجموعهٔ عمومی")), "مجموعهٔ عمومی")
        self.assertEqual(str(Category(name="تاریخ")), "تاریخ")

    def test_names_are_required_in_model_validation(self):
        for model in (Collection, Category):
            with self.subTest(model=model.__name__):
                with self.assertRaises(ValidationError) as error:
                    model().full_clean(validate_constraints=False)
                self.assertIn("name", error.exception.message_dict)


class CatalogPersistenceTests(TestCase):
    def test_new_records_get_ids_and_start_at_version_one(self):
        collection = Collection.objects.create(name="مجموعهٔ عمومی")
        category = Category.objects.create(name="تاریخ")

        collection.refresh_from_db()
        category.refresh_from_db()
        self.assertGreater(collection.pk, 0)
        self.assertGreater(category.pk, 0)
        self.assertEqual(collection.name, "مجموعهٔ عمومی")
        self.assertEqual(category.name, "تاریخ")
        self.assertEqual(collection.version, 1)
        self.assertEqual(category.version, 1)
        self.assertEqual(collection.description, "")

    def test_database_rejects_empty_names_and_zero_versions(self):
        for model in (Collection, Category):
            for invalid_fields in ({"name": ""}, {"name": "History", "version": 0}):
                with self.subTest(model=model.__name__, fields=invalid_fields):
                    with self.assertRaises(IntegrityError), transaction.atomic():
                        model.objects.create(**invalid_fields)
