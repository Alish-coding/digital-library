from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Barrier
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth.models import Group, Permission
from django.db import connections
from django.test import Client, TestCase, TransactionTestCase, override_settings

from catalog.access import ManagementAccessError
from catalog.models import (
    AccessPolicy, AuditEvent, Category, Collection, FileVersion, LibrarianCollectionScope,
    ProcessingJob, PublicationReceipt, Resource, StoredFile, User,
)
from catalog.publication import confirm_file_version, publish_resource


class PublicationFixtures:
    def setUp(self):
        super().setUp()
        root = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(override_settings(PRIVATE_MEDIA_ROOT=root))
        collection = Collection.objects.create(name="History")
        policy, _ = AccessPolicy.objects.get_or_create(code="public-view", defaults={"allows_public_view": True})
        self.book = Resource.objects.create(governing_collection=collection, access_policy=policy,
            title="History", language="fa", category=Category.objects.create(name="Books"))
        self.actor = User.objects.create_user(username="librarian")
        self.actor.groups.add(Group.objects.create(name="librarian"))
        self.actor.user_permissions.set(Permission.objects.filter(
            content_type__app_label="catalog", codename__in=["publish_resource", "upload_file"]))
        self.scope = LibrarianCollectionScope.objects.create(librarian=self.actor, collection=collection)
        content = (Path(__file__).resolve().parents[1] / "fixtures" / "demo-public.pdf").read_bytes()
        stored = StoredFile.objects.create(sha256=sha256(content).hexdigest(), size_bytes=len(content),
                                          file_type="pdf", original_name="sample.pdf")
        self.path = root / str(stored.storage_key)
        self.path.write_bytes(content)
        self.file = FileVersion.objects.create(resource=self.book, stored_file=stored, number=1, created_by=self.actor)
        ProcessingJob.objects.create(file_version=self.file)
        self.key = uuid4()


class PublicationApiTests(PublicationFixtures, TestCase):
    def setUp(self):
        super().setUp()
        self.client = Client(enforce_csrf_checks=True)
        self.client.force_login(self.actor)
        self.token = self.client.get("/api/v1/auth/csrf").json()["data"]["csrf_token"]
        self.root = f"/api/v1/admin/resources/{self.book.pk}"

    def post(self, path, expected, **headers):
        return self.client.post(self.root + path, {"expected_version": expected}, content_type="application/json",
                                HTTP_X_CSRFTOKEN=self.token, **headers)

    def confirm(self, expected=1):
        return self.post(f"/files/{self.file.pk}/confirm", expected)

    def publish(self, expected=2):
        return self.post("/publish", expected, HTTP_IDEMPOTENCY_KEY=str(self.key))

    def test_confirm_publish_and_replay_original_response(self):
        row = self.confirm().json()["data"]
        self.assertEqual((row["current_file_version_id"], row["pending_file_version_id"], row["version"]),
                         (self.file.pk, None, 2))
        self.assertEqual(row["processing_status"], "pending")
        self.file.refresh_from_db()
        self.assertIsNotNone(self.file.confirmed_at)
        first = self.publish().json()["data"]
        self.assertEqual((first["status"], first["version"]), ("published", 3))
        Resource.objects.filter(pk=self.book.pk).update(title="Later title")
        self.assertEqual(self.publish().json()["data"], first)
        self.assertEqual(self.publish(3).json()["error"]["code"], "IDEMPOTENCY_CONFLICT")
        self.assertEqual(AuditEvent.objects.filter(actor=self.actor).count(), 2)
        self.scope.delete()
        self.assertEqual(self.publish().status_code, 404)

    def test_incomplete_metadata_and_unconfirmed_file_are_reported_together(self):
        Resource.objects.filter(pk=self.book.pk).update(title=" ", language=None, category=None, access_policy=None)
        response = self.publish(1)
        self.assertEqual(response.status_code, 422)
        self.assertEqual(set(response.json()["error"]["fields"]),
                         {"title", "language", "category_id", "access_policy_id", "current_file_version_id"})
        self.assertFalse(PublicationReceipt.objects.exists())
        self.assertFalse(AuditEvent.objects.exists())

    def test_confirmation_rejects_foreign_file_stale_version_and_changed_bytes(self):
        other = Resource.objects.create(governing_collection=self.book.governing_collection)
        foreign = FileVersion.objects.create(resource=other, stored_file=self.file.stored_file, number=1)
        self.assertEqual(self.post(f"/files/{foreign.pk}/confirm", 1).status_code, 404)
        self.assertEqual(self.confirm(2).json()["error"]["code"], "STALE_VERSION")
        self.path.write_bytes(b"x" * self.path.stat().st_size)
        self.assertEqual(self.confirm().json()["error"]["code"], "INVALID_STATE")
        self.path.unlink()
        self.assertEqual(self.confirm().status_code, 409)
        self.file.refresh_from_db()
        self.assertEqual(self.file.state, FileVersion.State.PENDING)
        self.assertFalse(AuditEvent.objects.exists())

    def test_publish_rechecks_file_and_policy_after_confirmation(self):
        self.assertEqual(self.confirm().status_code, 200)
        restricted = AccessPolicy.objects.create(code="restricted")
        Resource.objects.filter(pk=self.book.pk).update(access_policy=restricted)
        self.path.unlink()
        response = self.publish()
        self.assertEqual(response.status_code, 422)
        self.assertEqual(set(response.json()["error"]["fields"]), {"current_file_version_id", "access_policy_id"})
        self.book.refresh_from_db()
        self.assertEqual(self.book.status, Resource.Status.DRAFT)

    def test_csrf_permission_and_key_are_required(self):
        self.assertEqual(self.client.post(self.root + "/publish", {}, content_type="application/json").status_code, 403)
        self.assertEqual(self.post("/publish", 1).status_code, 422)
        self.assertEqual(self.post("/publish", 1, HTTP_IDEMPOTENCY_KEY="invalid").status_code, 422)
        self.actor.user_permissions.clear()
        self.assertEqual(self.confirm().status_code, 403)
        self.assertEqual(self.publish(1).status_code, 403)

    def test_failures_roll_back_confirmation_and_publication(self):
        with patch("catalog.publication.record_audit_event", side_effect=RuntimeError):
            with self.assertRaises(RuntimeError):
                confirm_file_version(self.actor, self.book.pk, self.file.pk, 1)
        self.file.refresh_from_db()
        self.assertEqual(self.file.state, FileVersion.State.PENDING)
        self.assertEqual(self.confirm().status_code, 200)
        with patch.object(PublicationReceipt.objects, "create", side_effect=RuntimeError):
            with self.assertRaises(RuntimeError):
                publish_resource(self.actor, self.book.pk, 2, self.key)
        self.book.refresh_from_db()
        self.assertEqual((self.book.status, self.book.version), (Resource.Status.DRAFT, 2))
        self.assertEqual(AuditEvent.objects.count(), 1)
        self.assertEqual(self.publish().status_code, 200)


class ConcurrentPublicationTests(PublicationFixtures, TransactionTestCase):
    def race(self, operation):
        ready = Barrier(2)

        def run():
            try:
                actor = User.objects.get(pk=self.actor.pk)
                ready.wait(timeout=10)
                return operation(actor)
            except ManagementAccessError as error:
                return error.code
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(run) for _ in range(2)]
            return [future.result(timeout=15) for future in futures]

    def test_two_confirmations_and_two_identical_publications(self):
        results = self.race(lambda actor: confirm_file_version(actor, self.book.pk, self.file.pk, 1))
        self.assertCountEqual([row["version"] if isinstance(row, dict) else row for row in results],
                              [2, "STALE_VERSION"])
        first, replay = self.race(lambda actor: publish_resource(actor, self.book.pk, 2, self.key))
        self.assertEqual(first["version"], 3)
        self.assertEqual(replay, first)
        self.assertEqual(PublicationReceipt.objects.count(), 1)
        self.assertEqual(AuditEvent.objects.count(), 2)
