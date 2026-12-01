from django.contrib.auth.models import AbstractUser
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
