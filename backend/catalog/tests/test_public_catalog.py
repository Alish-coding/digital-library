from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone

from catalog.models import (
    AccessPolicy, Author, Category, Collection, FileVersion, Publisher, Resource, ResourceAuthor, StoredFile, Tag, User,
)

API = "/api/v1"


class PublicCatalogTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        collection = Collection.objects.create(name="History")
        public = AccessPolicy.objects.get(code="public-view")
        common = {"governing_collection": collection, "access_policy": public}
        cls.book = Resource.objects.create(**common, title="Iran", language="fa", description="Chronicles",
            publisher=Publisher.objects.create(name="Press"), keywords=["تاریخ معاصر", "100%"],
            status="published", category=Category.objects.create(name="History"))
        for position, name in enumerate(["Writer B", "Writer A"], 1):
            ResourceAuthor.objects.create(resource=cls.book, author=Author.objects.create(name=name), position=position)
        cls.book.tags.add(Tag.objects.create(name="Tag"))
        stored = StoredFile.objects.create(sha256="a"*64, file_type="pdf", size_bytes=20, original_name="private.pdf")
        version = FileVersion.objects.create(resource=cls.book, number=1, stored_file=stored,
            state="confirmed", confirmed_at=timezone.now())
        cls.book.current_file_version = version
        cls.book.save()
        cls.draft = Resource.objects.create(**common, title="Hidden draft")
        cls.restricted = Resource.objects.create(governing_collection=collection, status="published",
            title="Hidden restricted", access_policy=AccessPolicy.objects.create(code="restricted"))
        cls.admin = User.objects.create_superuser(username="admin")

    def setUp(self):
        cache.delete("public-search:127.0.0.1")

    def test_guest_payload_and_private_fields(self):
        row = self.client.get(f"{API}/resources/{self.book.pk}").json()["data"]
        self.assertEqual(row, {
            "id": self.book.pk, "title": "Iran", "authors": ["Writer B", "Writer A"], "publisher": "Press",
            "publication_year": None, "calendar": None, "language": "fa", "category": "History",
            "description": "Chronicles", "keywords": ["تاریخ معاصر", "100%"], "tags": ["Tag"], "isbn": None,
            "file_type": "pdf", "access_type": "public",
            "permissions": {"view": True, "preview": False, "read": False, "download": False},
        })
        page = self.client.get(API + "/resources")
        self.assertEqual(page.json()["data"], [row])
        self.assertEqual(page["Cache-Control"], "private, no-store")

    def test_search_fields_literal_matching_and_no_duplicate_authors(self):
        for query in (" iRaN ", "writer", "ReSs", "roni", "معا", "%"):
            with self.subTest(q=query):
                result = self.client.get(API + "/search", {"q": query}).json()
                self.assertEqual([x["id"] for x in result["data"]], [self.book.pk])
                self.assertEqual(result["pagination"]["total_count"], 1)
        for query in ('["', "hidden"):
            result = self.client.get(API + "/search", {"q": query}).json()
            self.assertEqual(result["data"], [])
            self.assertEqual(result["pagination"]["total_pages"], 0)

    def test_hidden_and_missing_are_indistinguishable_even_for_admin(self):
        missing = self.client.get(f"{API}/resources/999999")
        for user in (None, self.admin):
            if user:
                self.client.force_login(user)
            for hidden in (self.draft, self.restricted):
                result = self.client.get(f"{API}/resources/{hidden.pk}")
                self.assertEqual(result.status_code, 404)
                self.assertEqual(result.json(), missing.json())
            self.assertEqual(self.client.get(API + "/resources").json()["pagination"]["total_count"], 1)

    def test_visibility_changes_on_next_request(self):
        self.assertEqual(self.client.get(API + "/search", {"q": "Iran"}).json()["pagination"]["total_count"], 1)
        AccessPolicy.objects.filter(pk=self.book.access_policy_id).update(allows_public_view=False)
        self.assertEqual(self.client.get(API + "/search", {"q": "Iran"}).json()["pagination"]["total_count"], 0)
        self.assertEqual(self.client.get(f"{API}/resources/{self.book.pk}").status_code, 404)

    def test_stable_order_and_pagination(self):
        second = Resource.objects.create(governing_collection_id=self.book.governing_collection_id,
            access_policy_id=self.book.access_policy_id, status="published", title="Second")
        Resource.objects.filter(pk=second.pk).update(created_at=self.book.created_at)
        for page, book in enumerate([second, self.book], 1):
            result = self.client.get(API + "/search", {"q": "  ", "page": page, "page_size": 1}).json()
            self.assertEqual([x["id"] for x in result["data"]], [book.pk])
            self.assertEqual(result["pagination"], {"page": page, "page_size": 1, "total_count": 2, "total_pages": 2})

    def test_invalid_queries_and_pages(self):
        for args in ({"q": "x"*201}, {"page": 0}, {"page": 2}, {"page_size": 101}, {"page": "abc"}):
            result = self.client.get(API + "/search", args)
            self.assertEqual((result.status_code, result.json()["error"]["code"]), (422, "INVALID_INPUT"))

    def test_search_rate_limit(self):
        import time
        cache.set("public-search:127.0.0.1", [time.time()] * 60, 60)
        result = self.client.get(API + "/search", {"q": "Iran"}, HTTP_X_FORWARDED_FOR="untrusted")
        self.assertEqual((result.status_code, result.json()["error"]["code"]), (429, "RATE_LIMITED"))
