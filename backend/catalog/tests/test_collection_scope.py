from django.db import IntegrityError, transaction
from django.test import TestCase

from catalog.models import Collection, LibrarianCollectionScope, User


class LibrarianCollectionScopeTests(TestCase):
    def setUp(self):
        self.first = User.objects.create_user(username="first_librarian")
        self.second = User.objects.create_user(username="second_librarian")
        self.history = Collection.objects.create(name="History")
        self.science = Collection.objects.create(name="Science")

    def test_scopes_are_separate_for_each_account(self):
        LibrarianCollectionScope.objects.create(librarian=self.first, collection=self.history)
        LibrarianCollectionScope.objects.create(librarian=self.second, collection=self.science)

        self.assertQuerySetEqual(self.first.collection_scopes.values_list("collection_id", flat=True), [self.history.pk])
        self.assertQuerySetEqual(self.second.collection_scopes.values_list("collection_id", flat=True), [self.science.pk])

    def test_allows_multiple_collections_per_librarian_and_multiple_librarians_per_collection(self):
        LibrarianCollectionScope.objects.create(librarian=self.first, collection=self.history)
        LibrarianCollectionScope.objects.create(librarian=self.first, collection=self.science)
        LibrarianCollectionScope.objects.create(librarian=self.second, collection=self.history)

        self.assertEqual(self.first.collection_scopes.count(), 2)
        self.assertEqual(self.history.librarian_scopes.count(), 2)

    def test_rejects_duplicate_assignment(self):
        LibrarianCollectionScope.objects.create(librarian=self.first, collection=self.history)

        with self.assertRaises(IntegrityError), transaction.atomic():
            LibrarianCollectionScope.objects.create(librarian=self.first, collection=self.history)

    def test_removing_an_account_or_collection_removes_its_scopes(self):
        LibrarianCollectionScope.objects.create(librarian=self.first, collection=self.history)
        LibrarianCollectionScope.objects.create(librarian=self.second, collection=self.history)
        LibrarianCollectionScope.objects.create(librarian=self.second, collection=self.science)

        self.first.delete()
        self.science.delete()

        scope = LibrarianCollectionScope.objects.get()
        self.assertEqual(scope.librarian_id, self.second.pk)
        self.assertEqual(scope.collection_id, self.history.pk)
