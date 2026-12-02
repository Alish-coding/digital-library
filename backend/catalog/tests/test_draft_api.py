from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

from django.db import connections
from django.test import TransactionTestCase

from catalog.access import ManagementAccessError


from unittest.mock import patch

from django.contrib.auth.models import Group, Permission
from django.test import Client, TestCase

from catalog.drafts import update_resource
from catalog.models import (
    AuditEvent, Author, Collection, FileVersion, LibrarianCollectionScope,
    ProcessingJob, Resource, StoredFile, Tag, User,
)

ROOT = "/api/v1/admin/resources"


class DraftApiTests(TestCase):
    def setUp(self):
        self.home = Collection.objects.create(name="History")
        self.other = Collection.objects.create(name="Science")
        self.user = User.objects.create_user(username="librarian")
        self.user.groups.add(Group.objects.create(name="librarian"))
        self.permissions = Permission.objects.filter(content_type__app_label="catalog",
            content_type__model="resource", codename__in=["view_resource", "add_resource", "change_resource"])
        self.user.user_permissions.set(self.permissions)
        LibrarianCollectionScope.objects.create(librarian=self.user, collection=self.home)
        self.client = Client(enforce_csrf_checks=True)
        self.client.force_login(self.user)
        self.token = self.client.get("/api/v1/auth/csrf").json()["data"]["csrf_token"]

    def create(self, **fields):
        data = {"governing_collection_id": self.home.pk, **fields}
        return self.client.post(ROOT, data, content_type="application/json", HTTP_X_CSRFTOKEN=self.token)

    def edit(self, pk, **fields):
        return self.client.patch(f"{ROOT}/{pk}", fields, content_type="application/json", HTTP_X_CSRFTOKEN=self.token)

    def test_scoped_choices_and_newest_first_pages(self):
        author = Author.objects.create(name="Author")
        self.assertEqual(self.client.get("/api/v1/admin/catalog").json()["data"], {
            "collections": [{"id": self.home.pk, "name": "History"}],
            "authors": [{"id": author.pk, "name": "Author"}], "categories": [], "publishers": [], "tags": [],
        })
        self.assertEqual(self.client.get(ROOT).json()["pagination"]["total_pages"], 0)
        Resource.objects.create(governing_collection=self.home)
        newer = Resource.objects.create(governing_collection=self.home)
        hidden = Resource.objects.create(governing_collection=self.other)
        page = self.client.get(ROOT, {"page_size": 1}).json()
        self.assertEqual(page["pagination"], {"page": 1, "page_size": 1, "total_count": 2, "total_pages": 2})
        self.assertEqual([row["id"] for row in page["data"]], [newer.pk])
        self.assertEqual(self.client.get(f"{ROOT}/{hidden.pk}").json(), self.client.get(f"{ROOT}/99999").json())
        self.assertEqual(self.client.get(f"{ROOT}/{hidden.pk}").status_code, 404)
        for query in ({"page_size": 101}, {"page": 3}, {"page": 0}):
            self.assertEqual(self.client.get(ROOT, query).status_code, 422)

    def test_pending_file_facts_are_private_and_can_survive_a_refresh(self):
        book = Resource.objects.create(governing_collection=self.home)
        stored = StoredFile.objects.create(sha256="a"*64, size_bytes=9, file_type="pdf", original_name="book.pdf")
        version = FileVersion.objects.create(resource=book, stored_file=stored, number=1)
        ProcessingJob.objects.create(file_version=version)
        row = self.client.get(f"{ROOT}/{book.pk}").json()["data"]
        self.assertEqual(row["pending_file_version_id"], version.pk)
        self.assertEqual((row["file_name"], row["size_bytes"], row["processing_status"]), ("book.pdf", 9, "pending"))
        self.assertNotIn("storage_key", row)
        self.assertIsNone(row["current_file_version_id"])

    def test_create_patch_stale_and_relationship_order(self):
        created = self.create()
        self.assertEqual(created.status_code, 201)
        book = created.json()["data"]
        self.assertEqual((book["title"], book["version"], book["status"]), (None, 1, "draft"))
        self.assertIsNotNone(book["access_policy_id"])
        authors = [Author.objects.create(name=name).pk for name in ("A", "B")]
        tag = Tag.objects.create(name="New")
        edited = self.edit(book["id"], expected_version=1, title="Original title", author_ids=authors[::-1],
                           tag_ids=[tag.pk], publication_year=1400, calendar="jalali").json()["data"]
        self.assertEqual((edited["version"], edited["author_ids"]), (2, authors[::-1]))
        self.assertEqual(self.edit(book["id"], expected_version=1, title="Stale").json()["error"]["code"],
                         "STALE_VERSION")
        row = self.edit(book["id"], expected_version=2, tag_ids=[], title=None).json()["data"]
        self.assertEqual((row["tag_ids"], row["title"], row["author_ids"]), ([], None, authors[::-1]))
        self.assertEqual(AuditEvent.objects.count(), 3)

    def test_warnings_do_not_leak_other_collections_or_block_saving(self):
        Resource.objects.create(governing_collection=self.other, title="History", isbn="12-34")
        row = self.create(title="  HISTORY  ", isbn="1234").json()["data"]
        self.assertEqual(row["warnings"], [])
        self.assertEqual(self.client.get(f"{ROOT}/{row['id']}").json()["data"]["warnings"], [])
        result = self.create(title="A history of books", isbn="12 34")
        self.assertEqual(result.status_code, 201)
        self.assertEqual(result.json()["data"]["warnings"], ["A similar title exists.", "A similar ISBN exists."])

    def test_invalid_changes_and_out_of_scope_moves_do_not_write(self):
        pk = self.create().json()["data"]["id"]
        for fields in ({"status": "published"}, {"calendar": "jalali"}, {"author_ids": [99999]},
                       {"publisher_id": 99999}, {"governing_collection_id": None}, {"keywords": None}, {"keywords": ["a\x00b"]}):
            with self.subTest(fields=fields):
                response = self.edit(pk, expected_version=1, **fields)
                self.assertEqual(response.status_code, 422)
                self.assertEqual(response.json()["error"]["code"], "INVALID_INPUT")
        self.assertEqual(self.edit(pk, expected_version=1, governing_collection_id=self.other.pk).status_code, 404)
        self.assertEqual(self.create(governing_collection_id=self.other.pk).status_code, 404)
        self.assertEqual(Resource.objects.get(pk=pk).version, 1)
        Resource.objects.filter(pk=pk).update(status="published")
        self.assertEqual(self.edit(pk, expected_version=1, title="Edit").json()["error"]["code"], "INVALID_STATE")

    def test_failed_audit_rolls_back_write(self):
        pk = self.create().json()["data"]["id"]
        with patch("catalog.drafts.record_audit_event", side_effect=RuntimeError("audit failure")):
            with self.assertRaises(RuntimeError):
                update_resource(self.user, pk, {"title": "Unsaved"}, 1)
        book = Resource.objects.get(pk=pk)
        self.assertEqual((book.title, book.version), (None, 1))

    def test_csrf_authentication_and_action_permissions(self):
        response = self.client.post(ROOT, {}, content_type="application/json")
        self.assertEqual((response.status_code, response.json()["error"]["code"]), (403, "CSRF_FAILED"))
        self.user.user_permissions.set(self.permissions.filter(codename="change_resource"))
        self.assertEqual(self.client.get("/api/v1/admin/catalog").status_code, 200)
        self.assertEqual(self.create().status_code, 403)
        self.assertEqual(self.client.get(ROOT).status_code, 403)
        self.client.logout()
        self.assertEqual(self.client.get(ROOT).json()["error"]["code"], "AUTH_REQUIRED")


class ConcurrentDraftEditTests(TransactionTestCase):
    def test_only_one_editor_can_save_the_same_version(self):
        actor = User.objects.create_superuser(username="admin")
        collection = Collection.objects.create(name="History")
        book = Resource.objects.create(governing_collection=collection)
        ready = Barrier(2)

        def edit_from_connection(title):
            try:
                editor = User.objects.get(pk=actor.pk)
                ready.wait(timeout=10)
                update_resource(editor, book.pk, {"title": title}, expected_version=1)
                return "saved"
            except ManagementAccessError as error:
                return error.code
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes = list(pool.map(edit_from_connection, ["First", "Second"]))
        self.assertCountEqual(outcomes, ["saved", "STALE_VERSION"])
        book.refresh_from_db()
        self.assertEqual(book.version, 2)
        self.assertEqual(AuditEvent.objects.filter(target_id=book.pk).count(), 1)
