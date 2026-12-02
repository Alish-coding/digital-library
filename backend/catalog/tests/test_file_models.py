from hashlib import sha256

from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.db.models import RestrictedError
from django.test import TestCase
from django.utils import timezone

from catalog.models import Collection, FileVersion, Resource, StoredFile


class FileModelTests(TestCase):
    def setUp(self):
        self.collection = Collection.objects.create(name="Public collection")
        self.book = Resource.objects.create(governing_collection=self.collection)

    def store_file(self, content):
        return StoredFile.objects.create(
            sha256=sha256(content).hexdigest(),
            file_type=StoredFile.Type.PDF,
            size_bytes=len(content),
            original_name="sample.pdf",
        )

    def test_storage_key_is_generated_and_duplicate_content_is_rejected(self):
        first = self.store_file(b"first sample")
        second = self.store_file(b"second sample")

        self.assertNotEqual(first.storage_key, second.storage_key)
        with self.assertRaises(IntegrityError), transaction.atomic():
            self.store_file(b"first sample")

    def test_only_one_pending_version_per_book(self):
        first = self.store_file(b"first sample")
        second = self.store_file(b"second sample")
        FileVersion.objects.create(resource=self.book, stored_file=first, number=1)

        with self.assertRaises(IntegrityError), transaction.atomic():
            FileVersion.objects.create(resource=self.book, stored_file=second, number=2)

    def test_only_confirmed_files_for_this_book_pass_model_validation(self):
        pending = FileVersion.objects.create(
            resource=self.book, stored_file=self.store_file(b"pending sample"), number=1,
        )
        other_book = Resource.objects.create(governing_collection=self.collection)
        other_confirmed = FileVersion.objects.create(
            resource=other_book, stored_file=self.store_file(b"other sample"), number=1,
            state=FileVersion.State.CONFIRMED, confirmed_at=timezone.now(),
        )

        for file in (pending, other_confirmed):
            with self.subTest(file_id=file.pk):
                self.book.current_file_version = file
                with self.assertRaises(ValidationError) as error:
                    self.book.full_clean()
                self.assertIn("current_file_version", error.exception.message_dict)
                for fields in (None, ["current_file_version"], ["current_file_version_id"]):
                    with self.assertRaises(ValidationError):
                        self.book.save(update_fields=fields)
                self.book.refresh_from_db()
                self.assertIsNone(self.book.current_file_version_id)

    def test_new_pending_file_keeps_current_file_and_history(self):
        current = FileVersion.objects.create(
            resource=self.book, stored_file=self.store_file(b"current sample"), number=1,
            state=FileVersion.State.CONFIRMED, confirmed_at=timezone.now(),
        )
        self.book.current_file_version = current
        self.book.full_clean()
        self.book.save(update_fields=["current_file_version"])

        pending = FileVersion.objects.create(
            resource=self.book, stored_file=self.store_file(b"new sample"), number=2,
        )
        self.book.refresh_from_db()

        self.assertEqual(self.book.current_file_version_id, current.pk)
        self.assertEqual(self.book.version, 1)
        self.assertEqual(pending.state, FileVersion.State.PENDING)
        with self.assertRaises(RestrictedError):
            current.delete()

    def test_confirmed_version_requires_confirmation_time(self):
        stored_file = self.store_file(b"sample")
        with self.assertRaises(IntegrityError), transaction.atomic():
            FileVersion.objects.create(
                resource=self.book, stored_file=stored_file, number=1,
                state=FileVersion.State.CONFIRMED,
            )
