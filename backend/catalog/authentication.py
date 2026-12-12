"""Session authentication and account DTO helpers for the Sprint 1 API."""

from django.contrib.auth import authenticate, login as django_login, logout as django_logout
from django.contrib.auth.models import Group
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.middleware.csrf import rotate_token

from catalog.models import User


class DuplicateUsernameError(Exception):
    """Raised when an account already uses the requested username."""


class RegistrationValidationError(Exception):
    """Raised with safe, field-specific account validation messages."""

    def __init__(self, fields: dict[str, str]):
        super().__init__("Registration input is invalid.")
        self.fields = fields


_PERMISSION_CODES = (
    ("catalog.add_resource", "resources.add_resource"),
    ("catalog.change_resource", "resources.change_resource"),
    ("catalog.view_resource", "resources.view_resource"),
    ("catalog.upload_file", "resources.upload_file"),
    ("catalog.publish_resource", "resources.publish_resource"),
)


def _validation_fields(error: ValidationError) -> dict[str, str]:
    if hasattr(error, "message_dict"):
        return {
            name: "; ".join(str(message) for message in messages)
            for name, messages in error.message_dict.items()
        }
    return {"body": "; ".join(str(message) for message in error.messages)}


def register_user(data: dict[str, str]) -> User:
    """Create a password-hashed account with only the public ``user`` role."""
    username = data["username"].strip()
    email = data["email"].strip()
    first_name = data.get("first_name", "").strip()
    last_name = data.get("last_name", "").strip()
    password = data["password"]

    user = User(
        username=username,
        email=email,
        first_name=first_name,
        last_name=last_name,
    )
    fields: dict[str, str] = {}
    if not username:
        fields["username"] = "Enter a username."
    if not email:
        fields["email"] = "Enter an email address."

    try:
        user.full_clean(exclude=["password"], validate_unique=False)
    except ValidationError as error:
        fields.update(_validation_fields(error))

    try:
        validate_password(password, user)
    except ValidationError as error:
        fields["password"] = "; ".join(str(message) for message in error.messages)

    if fields:
        raise RegistrationValidationError(fields)

    try:
        with transaction.atomic():
            if User.objects.filter(username=user.username).exists():
                raise DuplicateUsernameError

            user.set_password(password)
            user.save(force_insert=True)
            user_group, _ = Group.objects.get_or_create(name="user")
            user.groups.add(user_group)
    except IntegrityError as error:
        # Close the race between the pre-check and the database unique constraint.
        if User.objects.filter(username=user.username).exists():
            raise DuplicateUsernameError from error
        raise

    return user


def login_user(request, username: str, password: str) -> User | None:
    """Authenticate through Django and establish a rotated session/CSRF token."""
    user = authenticate(request, username=username, password=password)
    if user is None or not user.is_active:
        return None
    django_login(request, user)
    return user


def logout_user(request) -> None:
    """Flush the session and rotate the CSRF secret after logout."""
    django_logout(request)
    rotate_token(request)


def serialize_user(user: User) -> dict:
    """Return the shared contract shape without password or session internals."""
    group_names = set(user.groups.values_list("name", flat=True))
    roles: list[str] = []
    if user.is_superuser:
        roles.append("admin")
    if "librarian" in group_names:
        roles.append("librarian")
    if "user" in group_names or not roles:
        roles.append("user")

    django_permissions = user.get_all_permissions()
    system_permissions = [
        public_code
        for django_code, public_code in _PERMISSION_CODES
        if django_code in django_permissions
    ]

    return {
        "id": user.pk,
        "username": user.username,
        "email": user.email,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "is_active": user.is_active,
        "roles": roles,
        "system_permissions": system_permissions,
    }
