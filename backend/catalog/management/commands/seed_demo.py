from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from catalog.models import Author, Category, Collection, Publisher, Resource, ResourceAuthor, ResourceTag, Tag


class Command(BaseCommand):
    help = "Create the starter catalog and a draft in a local demo database."

    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError("Use seed_demo with local demo settings (DJANGO_DEBUG=1).")

        with transaction.atomic():
            # Lock the unique demo tag so concurrent runs seed the catalog one at a time.
            tag, _ = Tag.objects.select_for_update().get_or_create(name="نمونهٔ اسپرینت اول")
            history, _ = Collection.objects.get_or_create(name="نمونهٔ اسپرینت اول - تاریخ")
            science, _ = Collection.objects.get_or_create(name="نمونهٔ اسپرینت اول - علوم")
            category, _ = Category.objects.get_or_create(name="تاریخ نمونه")
            author, _ = Author.objects.get_or_create(name="نویسندهٔ نمونهٔ اسپرینت اول")
            publisher, _ = Publisher.objects.get_or_create(name="ناشر نمونهٔ اسپرینت اول")
            book, created = Resource.objects.get_or_create(
                governing_collection=history,
                title="تاریخ ایران - پیش‌نویس نمونه",
                defaults={
                    "category": category,
                    "publisher": publisher,
                    "language": "fa",
                    "description": "پیش‌نویس الگویی برای آزمایش فرم کتابدار.",
                },
            )
            if created:
                ResourceAuthor.objects.create(resource=book, author=author)
                ResourceTag.objects.create(resource=book, tag=tag)

        self.stdout.write(f"Demo collections: {history.pk}, {science.pk}. Sample book: {book.pk}.")
