from hashlib import sha256
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase, override_settings

from catalog.access import ManagementAccessError, managed_resources
from catalog.models import Collection, FileVersion, ProcessingJob, Resource, StoredFile, User


class SeedDemoTests(TestCase):
    def setUp(self):
        directory = self.enterContext(TemporaryDirectory())
        self.root = Path(directory)
        self.enterContext(override_settings(PRIVATE_MEDIA_ROOT=self.root))
        self.output = StringIO()

    def seed(self):
        call_command("seed_demo", stdout=self.output)

    @override_settings(DEBUG=True)
    def test_seed_creates_complete_samples_and_can_be_repeated(self):
        password = "strong-test-passphrase-demo-52"
        with patch.dict("os.environ", {"LIBRARY_DEMO_PASSWORD": password}):
            self.seed()

        draft = Resource.objects.get(status=Resource.Status.DRAFT)
        public = Resource.objects.get(status=Resource.Status.PUBLISHED, access_policy__allows_public_view=True)
        restricted = Resource.objects.get(status=Resource.Status.PUBLISHED, access_policy__allows_public_view=False)
        self.assertEqual(draft.language, "fa")
        self.assertEqual(draft.authors.count(), 1)
        self.assertEqual(draft.tags.count(), 1)
        self.assertIn(f"Sample book: {draft.pk}", self.output.getvalue())
        for book in (public, restricted):
            version = book.current_file_version
            self.assertEqual(version.state, FileVersion.State.CONFIRMED)
            stored_file = version.stored_file
            file_content = (self.root / str(stored_file.storage_key)).read_bytes()
            self.assertEqual(sha256(file_content).hexdigest(), stored_file.sha256)

        first = User.objects.get(username="demo_librarian")
        second = User.objects.get(username="demo_librarian_b")
        reader = User.objects.get(username="demo_reader")
        for user in (first, second, reader):
            self.assertTrue(user.check_password(password))
        self.assertQuerySetEqual(
            managed_resources(first, "resources.view_resource"), [draft, public], ordered=False,
        )
        self.assertQuerySetEqual(managed_resources(second, "resources.view_resource"), [restricted])
        with self.assertRaises(ManagementAccessError):
            managed_resources(reader, "resources.view_resource")

        draft.description = "Keep this local edit."
        draft.save(update_fields=["description"])
        with patch.dict("os.environ", {"LIBRARY_DEMO_PASSWORD": ""}):
            self.seed()

        draft.refresh_from_db()
        self.assertEqual(draft.description, "Keep this local edit.")
        self.assertEqual(Collection.objects.count(), 2)
        self.assertEqual(Resource.objects.count(), 3)
        self.assertEqual(User.objects.count(), 3)
        self.assertEqual(FileVersion.objects.count(), 2)
        self.assertEqual(ProcessingJob.objects.count(), 2)
        self.assertEqual(len(list(self.root.iterdir())), 2)

    @override_settings(DEBUG=True)
    def test_existing_unrelated_account_keeps_its_access_and_rolls_back_seed(self):
        user = User.objects.create_user(username="demo_reader", email="someone@example.test")
        with patch.dict("os.environ", {"LIBRARY_DEMO_PASSWORD": "strong-test-passphrase-demo-52"}):
            with self.assertRaisesMessage(CommandError, "Existing account demo_reader"):
                self.seed()

        self.assertQuerySetEqual(User.objects.all(), [user])
        self.assertFalse(user.groups.exists())
        self.assertFalse(Collection.objects.exists())

    @override_settings(DEBUG=True)
    def test_file_writes_are_cleaned_up_if_database_changes_roll_back(self):
        with patch.dict("os.environ", {"LIBRARY_DEMO_PASSWORD": "strong-test-passphrase-demo-52"}):
            with patch(
                "catalog.management.commands.seed_demo.enqueue_file_processing", side_effect=RuntimeError,
            ):
                with self.assertRaises(RuntimeError):
                    self.seed()

        self.assertFalse(Resource.objects.exists())
        self.assertFalse(StoredFile.objects.exists())
        self.assertFalse(any(self.root.iterdir()))

    @override_settings(DEBUG=True)
    def test_rerun_restores_a_missing_pdf_and_preserves_a_changed_pdf(self):
        with patch.dict("os.environ", {"LIBRARY_DEMO_PASSWORD": "strong-test-passphrase-demo-52"}):
            self.seed()
        stored = StoredFile.objects.get(original_name="demo-public.pdf")
        path = self.root / str(stored.storage_key)
        original = path.read_bytes()
        path.unlink()
        self.seed()
        self.assertEqual(path.read_bytes(), original)
        self.assertEqual(FileVersion.objects.count(), 2)

        path.write_bytes(b"local change")
        with self.assertRaisesMessage(CommandError, "has changed"):
            self.seed()
        self.assertEqual(path.read_bytes(), b"local change")

    @override_settings(DEBUG=True)
    def test_rerun_rejects_incomplete_publication_metadata(self):
        with patch.dict("os.environ", {"LIBRARY_DEMO_PASSWORD": "strong-test-passphrase-demo-52"}):
            self.seed()
        book = Resource.objects.get(status=Resource.Status.PUBLISHED, access_policy__allows_public_view=True)
        for status in (Resource.Status.DRAFT, Resource.Status.PUBLISHED):
            book.status = status
            book.language = " "
            book.save(update_fields=["language", "status"])
            with self.subTest(status=status), self.assertRaisesMessage(CommandError, "language and category"):
                self.seed()
            book.refresh_from_db()
            self.assertEqual(book.status, status)

    @override_settings(DEBUG=False)
    def test_seed_requires_local_demo_settings(self):
        with self.assertRaisesMessage(CommandError, "Use seed_demo with local demo settings"):
            self.seed()

        self.assertFalse(Collection.objects.exists())
