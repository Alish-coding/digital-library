from uuid import uuid4

from django.contrib.auth.models import AbstractUser
from django.core.exceptions import ValidationError
from django.db import models


class User(AbstractUser):
    """Project account model."""


class Collection(models.Model):
    """A group of books that can define a librarian's scope."""

    name = models.CharField(max_length=200)
    description = models.TextField(blank=True, default="")
    version = models.PositiveIntegerField(default=1)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=~models.Q(name=""), name="collection_name_not_empty"
            ),
            models.CheckConstraint(
                condition=models.Q(version__gte=1), name="collection_version_positive"
            ),
        ]

    def __str__(self):
        return self.name


class LibrarianCollectionScope(models.Model):
    """Assign a collection to an account whose librarian permissions are checked separately."""

    librarian = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="collection_scopes",
    )
    collection = models.ForeignKey(
        Collection, on_delete=models.CASCADE, related_name="librarian_scopes",
    )

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=("librarian", "collection"), name="librarian_collection_scope_unique",
            ),
        ]


class Category(models.Model):
    """A topic used to classify a book."""

    name = models.CharField(max_length=150)
    version = models.PositiveIntegerField(default=1)

    class Meta:
        verbose_name_plural = "categories"
        constraints = [
            models.CheckConstraint(
                condition=~models.Q(name=""), name="category_name_not_empty"
            ),
            models.CheckConstraint(
                condition=models.Q(version__gte=1), name="category_version_positive"
            ),
        ]

    def __str__(self):
        return self.name


class Author(models.Model):
    name = models.CharField(max_length=255, db_index=True)
    version = models.PositiveIntegerField(default=1)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=~models.Q(name=""), name="author_name_not_empty"),
            models.CheckConstraint(condition=models.Q(version__gte=1), name="author_version_positive"),
        ]

    def __str__(self):
        return self.name


class Publisher(models.Model):
    name = models.CharField(max_length=255)
    version = models.PositiveIntegerField(default=1)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=~models.Q(name=""), name="publisher_name_not_empty"),
            models.CheckConstraint(condition=models.Q(version__gte=1), name="publisher_version_positive"),
        ]

    def __str__(self):
        return self.name


class Tag(models.Model):
    name = models.CharField(max_length=100, unique=True)
    version = models.PositiveIntegerField(default=1)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=~models.Q(name=""), name="tag_name_not_empty"),
            models.CheckConstraint(condition=models.Q(version__gte=1), name="tag_version_positive"),
        ]

    def __str__(self):
        return self.name


class AccessPolicy(models.Model):
    """Control guest visibility of a published resource."""

    code = models.SlugField(max_length=32, unique=True)
    allows_public_view = models.BooleanField(default=False)


class Resource(models.Model):
    """A book whose metadata can be filled in while it is a draft."""

    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        PUBLISHED = "published", "Published"

    class Calendar(models.TextChoices):
        JALALI = "jalali", "Jalali"
        GREGORIAN = "gregorian", "Gregorian"

    governing_collection = models.ForeignKey(Collection, on_delete=models.PROTECT)
    category = models.ForeignKey(Category, on_delete=models.PROTECT, null=True, blank=True)
    publisher = models.ForeignKey(Publisher, on_delete=models.PROTECT, null=True, blank=True)
    access_policy = models.ForeignKey(AccessPolicy, on_delete=models.PROTECT, null=True, blank=True)
    authors = models.ManyToManyField(Author, through="ResourceAuthor", blank=True)
    tags = models.ManyToManyField(Tag, through="ResourceTag", blank=True)
    current_file_version = models.ForeignKey(
        "FileVersion", on_delete=models.RESTRICT, null=True, blank=True,
        related_name="+",
    )
    title = models.CharField(max_length=500, null=True, blank=True)
    language = models.CharField(max_length=12, null=True, blank=True)
    publication_year = models.PositiveIntegerField(null=True, blank=True)
    calendar = models.CharField(max_length=9, choices=Calendar.choices, null=True, blank=True)
    isbn = models.CharField(max_length=32, null=True, blank=True)
    description = models.TextField(blank=True, default="")
    keywords = models.JSONField(blank=True, default=list)
    status = models.CharField(max_length=9, choices=Status.choices, default=Status.DRAFT)
    version = models.PositiveIntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        permissions = [
            ("upload_file", "Can upload and confirm resource files"),
            ("publish_resource", "Can publish resources"),
        ]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(version__gte=1), name="resource_version_positive"
            ),
            models.CheckConstraint(
                condition=models.Q(status__in=("draft", "published")),
                name="resource_status_valid",
            ),
            models.CheckConstraint(
                condition=(
                    models.Q(publication_year__isnull=True, calendar__isnull=True)
                    | models.Q(
                        publication_year__isnull=False,
                        publication_year__gte=1,
                        calendar__isnull=False,
                        calendar__in=("jalali", "gregorian"),
                    )
                ),
                name="resource_publication_date_valid",
            ),
        ]

    def clean(self):
        super().clean()
        self.validate_current_file_version()

    def save(self, *args, **kwargs):
        update_fields = kwargs.get("update_fields")
        if update_fields is None or {"current_file_version", "current_file_version_id"}.intersection(update_fields):
            self.validate_current_file_version()
        return super().save(*args, **kwargs)

    def validate_current_file_version(self):
        if self.current_file_version_id is None:
            return
        if not FileVersion.objects.filter(
            pk=self.current_file_version_id,
            resource_id=self.pk,
            state=FileVersion.State.CONFIRMED,
        ).exists():
            raise ValidationError({
                "current_file_version": "Select a confirmed file version for this book."
            })


class ResourceAuthor(models.Model):
    """An author credit in a book's display order."""

    resource = models.ForeignKey(Resource, on_delete=models.CASCADE, related_name="author_links")
    author = models.ForeignKey(Author, on_delete=models.PROTECT)
    position = models.PositiveIntegerField(default=1)

    class Meta:
        ordering = ("position", "id")
        constraints = [
            models.UniqueConstraint(
                fields=("resource", "author"), name="resource_author_unique"
            ),
            models.CheckConstraint(
                condition=models.Q(position__gte=1), name="resource_author_position_positive"
            ),
        ]


class ResourceTag(models.Model):
    resource = models.ForeignKey(Resource, on_delete=models.CASCADE)
    tag = models.ForeignKey(Tag, on_delete=models.PROTECT)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=("resource", "tag"), name="resource_tag_unique"),
        ]


class StoredFile(models.Model):
    """Metadata for bytes kept in private storage."""

    class Type(models.TextChoices):
        PDF = "pdf", "PDF"
        EPUB = "epub", "EPUB"

    storage_key = models.UUIDField(default=uuid4, unique=True, editable=False)
    sha256 = models.CharField(max_length=64, unique=True)
    file_type = models.CharField(max_length=4, choices=Type.choices)
    size_bytes = models.PositiveBigIntegerField()
    original_name = models.CharField(max_length=255)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=models.Q(sha256__regex=r"^[0-9a-f]{64}$"),
                name="stored_file_sha256_valid",
            ),
            models.CheckConstraint(
                condition=models.Q(file_type__in=("pdf", "epub")),
                name="stored_file_type_valid",
            ),
            models.CheckConstraint(
                condition=models.Q(size_bytes__gt=0), name="stored_file_size_positive"
            ),
        ]


class FileVersion(models.Model):
    """A book's pending, confirmed, or rejected file."""

    class State(models.TextChoices):
        PENDING = "pending", "Pending"
        CONFIRMED = "confirmed", "Confirmed"
        REJECTED = "rejected", "Rejected"

    resource = models.ForeignKey(Resource, on_delete=models.CASCADE, related_name="file_versions")
    stored_file = models.ForeignKey(StoredFile, on_delete=models.PROTECT)
    number = models.PositiveIntegerField()
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    confirmed_at = models.DateTimeField(null=True, blank=True)
    state = models.CharField(max_length=9, choices=State.choices, default=State.PENDING)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=("resource", "number"), name="file_version_number_unique"),
            models.UniqueConstraint(
                fields=("resource",),
                condition=models.Q(state="pending"),
                name="file_version_one_pending_per_resource",
            ),
            models.CheckConstraint(
                condition=models.Q(number__gte=1), name="file_version_number_positive"
            ),
            models.CheckConstraint(
                condition=(
                    models.Q(state="confirmed", confirmed_at__isnull=False)
                    | models.Q(state__in=("pending", "rejected"), confirmed_at__isnull=True)
                ),
                name="file_version_state_and_confirmation_valid",
            ),
        ]


class ProcessingJob(models.Model):
    """Track the extraction work associated with a file version."""

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"

    file_version = models.OneToOneField(
        FileVersion, on_delete=models.CASCADE, related_name="processing_job",
    )
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.PENDING)
    created_at = models.DateTimeField(auto_now_add=True)


class AuditEvent(models.Model):
    """Record an operation without storing request contents or secrets."""

    class Outcome(models.TextChoices):
        SUCCESS = "success", "Success"
        DENIED = "denied", "Denied"
        FAILED = "failed", "Failed"

    actor = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True)
    action = models.CharField(max_length=64)
    target_type = models.CharField(max_length=64)
    target_id = models.PositiveBigIntegerField()
    outcome = models.CharField(max_length=16, choices=Outcome.choices)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [
            models.Index(fields=("target_type", "target_id", "created_at"), name="audit_event_target_time_idx"),
        ]
        constraints = [
            models.CheckConstraint(
                condition=(
                    ~models.Q(action="") & ~models.Q(target_type="") & models.Q(target_id__gt=0)
                ),
                name="audit_event_target_action_valid",
            ),
            models.CheckConstraint(
                condition=models.Q(outcome__in=("success", "denied", "failed")),
                name="audit_event_outcome_valid",
            ),
        ]


class PublicationReceipt(models.Model):
    """The first successful response for one librarian's publish request."""

    actor = models.ForeignKey(User, on_delete=models.CASCADE)
    resource = models.ForeignKey(Resource, on_delete=models.CASCADE)
    key = models.UUIDField()
    expected_version = models.PositiveIntegerField()
    response = models.JSONField()

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=("actor", "resource", "key"), name="unique_publication_request"),
        ]
