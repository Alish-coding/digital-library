import os
from hashlib import sha256
from pathlib import Path

from django.conf import settings
from django.contrib.auth.models import Group, Permission
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.files.base import ContentFile
from django.core.files.storage import FileSystemStorage
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from catalog.access import LIBRARIAN_GROUP, MANAGEMENT_PERMISSIONS
from catalog.models import (
    AccessPolicy, Author, Category, Collection, FileVersion, LibrarianCollectionScope,
    Publisher, Resource, ResourceAuthor, ResourceTag, StoredFile, Tag, User,
)
from catalog.services import enqueue_file_processing


FIXTURES = Path(__file__).resolve().parents[2] / "fixtures"


def seed_account(username, email, group, permissions=(), collection=None):
    user, created = User.objects.get_or_create(username=username, defaults={"email": email})
    scopes = {collection.pk} if collection else set()
    if not created:
        if (
            user.email != email or user.is_superuser or user.is_staff or not user.is_active
            or not user.has_usable_password()
            or set(user.groups.values_list("name", flat=True)) != {group.name}
            or set(user.collection_scopes.values_list("collection_id", flat=True)) != scopes
            or set(user.user_permissions.values_list("pk", flat=True)) != {p.pk for p in permissions}
        ):
            raise CommandError(f"Existing account {username} does not match the demo account.")
        return user

    password = os.getenv("LIBRARY_DEMO_PASSWORD")
    if not password:
        raise CommandError("Set LIBRARY_DEMO_PASSWORD before creating demo accounts.")
    try:
        validate_password(password, user)
    except ValidationError as error:
        raise CommandError("Choose a stronger LIBRARY_DEMO_PASSWORD.") from error
    user.set_password(password)
    user.save(update_fields=["password"])
    user.groups.add(group)
    user.user_permissions.add(*permissions)
    if collection:
        LibrarianCollectionScope.objects.create(librarian=user, collection=collection)
    return user


def seed_book(collection, title, policy, category, author, publisher, tag):
    book, created = Resource.objects.get_or_create(
        governing_collection=collection,
        title=title,
        defaults={
            "access_policy": policy,
            "category": category,
            "publisher": publisher,
            "language": "fa",
        },
    )
    if created:
        ResourceAuthor.objects.create(resource=book, author=author)
        ResourceTag.objects.create(resource=book, tag=tag)
    return book


def store_sample(storage, key, content, created_files):
    saved_key = storage.save(key, ContentFile(content))
    created_files.append(saved_key)
    if saved_key != key:
        raise CommandError("The demo file could not be stored under its private key.")


def publish_sample(book, actor, filename, storage, created_files):
    if not (book.language or "").strip() or not book.category_id:
        raise CommandError(f"Demo book {book.pk} needs a language and category for publication.")
    content = (FIXTURES / filename).read_bytes()
    digest = sha256(content).hexdigest()
    if book.status == Resource.Status.PUBLISHED:
        version = book.current_file_version
        if not version or version.resource_id != book.pk or version.state != FileVersion.State.CONFIRMED:
            raise CommandError(f"Demo book {book.pk} needs its own confirmed file.")
        stored_file = version.stored_file
        if (stored_file.sha256, stored_file.size_bytes, stored_file.file_type) != (
            digest, len(content), StoredFile.Type.PDF,
        ):
            raise CommandError(f"Demo book {book.pk} has unexpected file metadata.")
        key = str(stored_file.storage_key)
        try:
            with storage.open(key, "rb") as existing:
                if existing.read(len(content) + 1) != content:
                    raise CommandError(f"The stored demo file {filename} has changed.")
        except FileNotFoundError:
            store_sample(storage, key, content, created_files)
        enqueue_file_processing(version.pk)
        return
    if book.file_versions.exists():
        raise CommandError(f"Demo book {book.pk} already has a file version.")

    stored_file, created = StoredFile.objects.get_or_create(
        sha256=digest,
        defaults={
            "file_type": StoredFile.Type.PDF,
            "size_bytes": len(content),
            "original_name": filename,
        },
    )
    if not created:
        raise CommandError(f"The demo file {filename} is already registered for another upload.")

    store_sample(storage, str(stored_file.storage_key), content, created_files)

    file_version = FileVersion.objects.create(
        resource=book, stored_file=stored_file, number=1, created_by=actor,
        state=FileVersion.State.CONFIRMED, confirmed_at=timezone.now(),
    )
    enqueue_file_processing(file_version.pk)
    book.current_file_version = file_version
    book.status = Resource.Status.PUBLISHED
    book.save(update_fields=["current_file_version", "status", "updated_at"])


class Command(BaseCommand):
    help = "Create Sprint 1 sample books and accounts in a local demo database."

    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError("Use seed_demo with local demo settings (DJANGO_DEBUG=1).")

        storage = FileSystemStorage(
            location=settings.PRIVATE_MEDIA_ROOT,
            file_permissions_mode=0o600,
            directory_permissions_mode=0o700,
        )
        created_files = []
        try:
            with transaction.atomic():
                # Lock the unique demo tag so concurrent runs seed the catalog one at a time.
                tag, _ = Tag.objects.select_for_update().get_or_create(name="نمونهٔ اسپرینت اول")
                history, _ = Collection.objects.get_or_create(name="نمونهٔ اسپرینت اول - تاریخ")
                science, _ = Collection.objects.get_or_create(name="نمونهٔ اسپرینت اول - علوم")
                category, _ = Category.objects.get_or_create(name="تاریخ نمونه")
                author, _ = Author.objects.get_or_create(name="نویسندهٔ نمونهٔ اسپرینت اول")
                publisher, _ = Publisher.objects.get_or_create(name="ناشر نمونهٔ اسپرینت اول")

                librarian_group, _ = Group.objects.get_or_create(name=LIBRARIAN_GROUP)
                reader_group, _ = Group.objects.get_or_create(name="user")
                permissions = list(Permission.objects.filter(
                    content_type__app_label="catalog", content_type__model="resource",
                    codename__in=[permission.split(".")[1] for permission in MANAGEMENT_PERMISSIONS.values()],
                ))
                if len(permissions) != len(MANAGEMENT_PERMISSIONS):
                    raise CommandError("Run migrate before creating demo accounts.")
                first = seed_account(
                    "demo_librarian", "librarian@example.test", librarian_group, permissions, history,
                )
                second = seed_account(
                    "demo_librarian_b", "librarian-b@example.test", librarian_group, permissions, science,
                )
                reader = seed_account("demo_reader", "reader@example.test", reader_group)

                public_policy, _ = AccessPolicy.objects.get_or_create(
                    code="public-view", defaults={"allows_public_view": True},
                )
                restricted_policy, _ = AccessPolicy.objects.get_or_create(code="restricted")
                if not public_policy.allows_public_view or restricted_policy.allows_public_view:
                    raise CommandError("Existing access policies do not match the demo visibility rules.")

                draft = seed_book(
                    history, "تاریخ ایران - پیش‌نویس نمونه", public_policy, category, author, publisher, tag,
                )
                if draft.access_policy_id is None:
                    draft.access_policy = public_policy
                    draft.save(update_fields=["access_policy"])
                if draft.status != Resource.Status.DRAFT or draft.access_policy_id != public_policy.pk:
                    raise CommandError("Existing demo draft does not match the expected status or policy.")
                public = seed_book(
                    history, "تاریخ ایران - کتاب عمومی", public_policy, category, author, publisher, tag,
                )
                restricted = seed_book(
                    science, "علوم - کتاب محدود", restricted_policy, category, author, publisher, tag,
                )
                if public.access_policy_id != public_policy.pk or restricted.access_policy_id != restricted_policy.pk:
                    raise CommandError("Existing demo books do not match the expected access policies.")
                publish_sample(public, first, "demo-public.pdf", storage, created_files)
                publish_sample(restricted, second, "demo-restricted.pdf", storage, created_files)
        except Exception:
            for key in created_files:
                storage.delete(key)
            raise

        self.stdout.write(f"Demo collections: {history.pk}, {science.pk}. Sample book: {draft.pk}.")
        self.stdout.write(f"Public book: {public.pk}. Restricted book: {restricted.pk}.")
        self.stdout.write(f"Demo accounts: {first.username}, {second.username}, {reader.username}.")
