from catalog.models import Collection, Resource


LIBRARIAN_GROUP = "librarian"
MANAGEMENT_PERMISSIONS = {
    "resources.add_resource": "catalog.add_resource",
    "resources.change_resource": "catalog.change_resource",
    "resources.view_resource": "catalog.view_resource",
    "resources.upload_file": "catalog.upload_file",
    "resources.publish_resource": "catalog.publish_resource",
}


class ManagementAccessError(Exception):
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status = status
        self.code = code


def managed_collections(actor, permission):
    """Check the account and action, then return the collections it may manage."""
    if actor is None or not actor.is_authenticated or not actor.is_active:
        raise ManagementAccessError(401, "AUTH_REQUIRED", "Sign in first.")

    django_permission = MANAGEMENT_PERMISSIONS.get(permission)
    if django_permission is not None:
        if actor.is_superuser:
            return Collection.objects.all()
        if actor.groups.filter(name=LIBRARIAN_GROUP).exists() and actor.has_perm(django_permission):
            return Collection.objects.filter(librarian_scopes__librarian=actor)

    raise ManagementAccessError(403, "FORBIDDEN", "You do not have permission to do this.")


def require_management(actor, permission, collection_id=None):
    """Check a management action and, when provided, its target collection."""
    collections = managed_collections(actor, permission)
    if collection_id is not None and not collections.filter(pk=collection_id).exists():
        raise ManagementAccessError(404, "NOT_FOUND", "The requested item was not found.")


def managed_resources(actor, permission):
    """Scope books before listing, counting, or looking up a management target."""
    collections = managed_collections(actor, permission)
    return Resource.objects.filter(governing_collection__in=collections).order_by("-pk")
