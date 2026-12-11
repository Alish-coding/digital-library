from hashlib import sha256

from django.db import IntegrityError, transaction
from django.test import TestCase

from catalog.models import AuditEvent, Collection, FileVersion, ProcessingJob, Resource, StoredFile, User
from catalog.services import enqueue_file_processing, record_audit_event


class ProcessingAndAuditTests(TestCase):
    def setUp(self):
        collection = Collection.objects.create(name="Public collection")
        self.resource = Resource.objects.create(governing_collection=collection)
        stored_file = StoredFile.objects.create(
            sha256=sha256(b"sample").hexdigest(),
            file_type=StoredFile.Type.PDF,
            size_bytes=6,
            original_name="sample.pdf",
        )
        self.file_version = FileVersion.objects.create(
            resource=self.resource, stored_file=stored_file, number=1,
        )
        self.actor = User.objects.create_user(username="librarian")

    def test_enqueue_returns_same_pending_job_on_retry(self):
        job_id = enqueue_file_processing(self.file_version.pk)

        self.assertEqual(enqueue_file_processing(self.file_version.pk), job_id)
        self.assertEqual(self.file_version.processing_job.pk, job_id)
        self.assertEqual(self.file_version.processing_job.status, ProcessingJob.Status.PENDING)
        with self.assertRaises(IntegrityError), transaction.atomic():
            ProcessingJob.objects.create(file_version=self.file_version)

    def test_audit_history_survives_actor_deletion(self):
        record_audit_event(self.actor, "confirm_file", "file_version", self.file_version.pk, "success")

        event = AuditEvent.objects.get()
        self.assertEqual(event.actor_id, self.actor.pk)
        self.assertEqual(event.action, "confirm_file")
        self.assertEqual(event.target_type, "file_version")
        self.assertEqual(event.target_id, self.file_version.pk)
        self.assertEqual(event.outcome, AuditEvent.Outcome.SUCCESS)
        self.assertIsNotNone(event.created_at)

        self.actor.delete()
        event.refresh_from_db()
        self.assertIsNone(event.actor_id)

    def test_job_and_audit_event_roll_back_with_the_callers_changes(self):
        with transaction.atomic():
            enqueue_file_processing(self.file_version.pk)
            record_audit_event(self.actor, "upload_file", "file_version", self.file_version.pk, "success")
            transaction.set_rollback(True)

        self.assertFalse(ProcessingJob.objects.exists())
        self.assertFalse(AuditEvent.objects.exists())

    def test_invalid_audit_outcome_is_rejected(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            record_audit_event(self.actor, "upload_file", "file_version", self.file_version.pk, "unknown")
