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
