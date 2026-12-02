from django.contrib.auth.models import AnonymousUser, Group, Permission
from django.test import TestCase

from catalog.access import ManagementAccessError, managed_resources, require_management
from catalog.models import Collection, LibrarianCollectionScope, Resource, User


class ManagementAccessTests(TestCase):
    def setUp(self):
        self.group = Group.objects.create(name="librarian")
        self.history = Collection.objects.create(name="History")
        self.science = Collection.objects.create(name="Science")
        self.history_book = Resource.objects.create(governing_collection=self.history)
        self.science_book = Resource.objects.create(governing_collection=self.science)

    def grant(self, actor, *codenames):
        permissions = Permission.objects.filter(
            content_type__app_label="catalog", content_type__model="resource", codename__in=codenames,
        )
        self.assertEqual(permissions.count(), len(codenames))
        actor.user_permissions.add(*permissions)

    def librarian(self, username, collection):
        actor = User.objects.create_user(username=username)
        actor.groups.add(self.group)
        LibrarianCollectionScope.objects.create(librarian=actor, collection=collection)
        return actor

    def assert_access_error(self, status, code, actor, permission, collection_id=None):
        with self.assertRaises(ManagementAccessError) as error:
            require_management(actor, permission, collection_id)
        self.assertEqual((error.exception.status, error.exception.code), (status, code))
        return str(error.exception)

    def test_guest_and_inactive_accounts_are_rejected(self):
        inactive = User.objects.create_user(username="inactive", is_active=False, is_superuser=True)
        for actor in (None, AnonymousUser(), inactive):
            with self.subTest(actor=actor):
                self.assert_access_error(401, "AUTH_REQUIRED", actor, "resources.view_resource")

    def test_scope_and_permission_alone_do_not_make_a_librarian(self):
        actor = self.librarian("reader", self.history)
        actor.groups.remove(self.group)
        self.grant(actor, "view_resource")

        self.assert_access_error(403, "FORBIDDEN", actor, "resources.view_resource", self.history.pk)

    def test_two_librarians_have_separate_lists_and_write_targets(self):
        for username, collection, book, other_book in (
            ("history", self.history, self.history_book, self.science_book),
            ("science", self.science, self.science_book, self.history_book),
        ):
            with self.subTest(username=username):
                actor = self.librarian(username, collection)
                self.grant(actor, "view_resource", "change_resource")

                self.assertQuerySetEqual(managed_resources(actor, "resources.view_resource"), [book])
                require_management(actor, "resources.change_resource", book.governing_collection_id)
                hidden = self.assert_access_error(
                    404, "NOT_FOUND", actor, "resources.change_resource", other_book.governing_collection_id,
                )
                missing = self.assert_access_error(404, "NOT_FOUND", actor, "resources.change_resource", 0)
                self.assertEqual(hidden, missing)

    def test_management_list_returns_newest_in_scope_ids_first(self):
        actor = self.librarian("history", self.history)
        self.grant(actor, "view_resource")
        newer = Resource.objects.create(governing_collection=self.history)
        self.assertQuerySetEqual(
            managed_resources(actor, "resources.view_resource"), [newer, self.history_book],
        )

    def test_write_actions_require_their_specific_permission(self):
        actor = self.librarian("uploader", self.history)
        self.grant(actor, "upload_file")

        require_management(actor, "resources.upload_file", self.history.pk)
        self.assert_access_error(403, "FORBIDDEN", actor, "resources.publish_resource", self.history.pk)

    def test_revoked_scope_disappears_from_the_management_query(self):
        actor = self.librarian("former_history", self.history)
        self.grant(actor, "view_resource")
        require_management(actor, "resources.view_resource", self.history.pk)

        actor.collection_scopes.all().delete()

        self.assertFalse(managed_resources(actor, "resources.view_resource").exists())
        self.assert_access_error(404, "NOT_FOUND", actor, "resources.view_resource", self.history.pk)

    def test_superuser_can_manage_existing_collections_without_assignments(self):
        actor = User.objects.create_superuser(username="admin")

        require_management(actor, "resources.publish_resource", self.science.pk)
        self.assertEqual(managed_resources(actor, "resources.view_resource").count(), 2)
        self.assert_access_error(404, "NOT_FOUND", actor, "resources.view_resource", 0)
