from catalog.models import AuditEvent, ProcessingJob


def enqueue_file_processing(file_version_id: int) -> int:
    """Return the single job ID for this version, within the caller's transaction."""
    job, _ = ProcessingJob.objects.get_or_create(file_version_id=file_version_id)
    return job.pk


def record_audit_event(actor, action: str, target_type: str, target_id: int, outcome: str) -> None:
    """Append an event using stable action and target codes, within the caller's transaction."""
    AuditEvent.objects.create(
        actor=actor,
        action=action,
        target_type=target_type,
        target_id=target_id,
        outcome=outcome,
    )
