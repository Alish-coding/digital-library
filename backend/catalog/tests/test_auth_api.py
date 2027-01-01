import json
from unittest.mock import patch

from django.contrib.auth.models import Group, Permission
from django.core.cache import cache
from django.test import Client, TestCase, override_settings

from catalog.access import ManagementAccessError, require_management
from catalog.authentication import register_user
from catalog.models import Collection, User


class AuthApiTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = Client(enforce_csrf_checks=True, HTTP_HOST="localhost")

    def csrf_token(self):
        response = self.client.get("/api/v1/auth/csrf")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["data"]["csrf_token"])
        self.assertTrue(response.cookies["csrftoken"]["httponly"])
        return response.json()["data"]["csrf_token"]

    def post_json(self, path, body, token=None):
        headers = {}
        if token is not None:
            headers["HTTP_X_CSRFTOKEN"] = token
        return self.client.post(
            path,
            data=json.dumps(body),
            content_type="application/json",
            **headers,
        )

    def register(self, username="reader-one", password="Very-Strong-Test-Password-94"):
        token = self.csrf_token()
        return self.post_json(
            "/api/v1/auth/register",
            {
                "username": username,
                "email": f"{username}@example.test",
                "password": password,
            },
            token,
        )

    def test_register_hashes_password_and_assigns_only_public_user_role(self):
        response = self.register()

        self.assertEqual(response.status_code, 201)
        body = response.json()["data"]
        user = User.objects.get(username="reader-one")
        self.assertNotEqual(user.password, "Very-Strong-Test-Password-94")
        self.assertTrue(user.check_password("Very-Strong-Test-Password-94"))
        self.assertEqual(body["roles"], ["user"])
        self.assertEqual(body["system_permissions"], [])
        self.assertEqual(body["first_name"], "")
        self.assertEqual(body["last_name"], "")
        self.assertNotIn("password", body)
        self.assertEqual(list(user.groups.values_list("name", flat=True)), ["user"])

    def test_registration_rejects_extra_role_fields(self):
        token = self.csrf_token()
        response = self.post_json(
            "/api/v1/auth/register",
            {
                "username": "cannot-promote",
                "email": "reader@example.test",
                "password": "Very-Strong-Test-Password-94",
                "role": "admin",
            },
            token,
        )

        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json()["error"]["code"], "INVALID_INPUT")
        self.assertIn("role", response.json()["error"]["fields"])
        self.assertFalse(User.objects.filter(username="cannot-promote").exists())

    def test_registration_rejects_weak_password(self):
        token = self.csrf_token()
        response = self.post_json(
            "/api/v1/auth/register",
            {"username": "weak-reader", "email": "weak@example.test", "password": "123"},
            token,
        )

        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json()["error"]["code"], "INVALID_INPUT")
        self.assertIn("password", response.json()["error"]["fields"])
        self.assertFalse(User.objects.filter(username="weak-reader").exists())

    def test_duplicate_username_returns_contract_error(self):
        first = self.register()
        self.assertEqual(first.status_code, 201)

        token = self.csrf_token()
        duplicate = self.post_json(
            "/api/v1/auth/register",
            {
                "username": "reader-one",
                "email": "other@example.test",
                "password": "Very-Strong-Test-Password-94",
            },
            token,
        )

        self.assertEqual(duplicate.status_code, 409)
        self.assertEqual(duplicate.json()["error"]["code"], "DUPLICATE_USERNAME")
        self.assertNotIn("fields", duplicate.json()["error"])

    def test_duplicate_username_after_normalization_returns_conflict(self):
        User.objects.create_user(
            username="readerone",
            email="readerone@example.test",
            password="Very-Strong-Test-Password-94",
        )

        token = self.csrf_token()
        response = self.post_json(
            "/api/v1/auth/register",
            {
                "username": "\uff52\uff45\uff41\uff44\uff45\uff52\uff4f\uff4e\uff45",
                "email": "normalized-duplicate@example.test",
                "password": "Very-Strong-Test-Password-94",
            },
            token,
        )

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["error"]["code"], "DUPLICATE_USERNAME")
        self.assertEqual(User.objects.filter(username="readerone").count(), 1)
    def test_registration_and_login_reject_missing_csrf_before_business_logic(self):
        registration = self.post_json(
            "/api/v1/auth/register",
            {
                "username": "no-token",
                "email": "no-token@example.test",
                "password": "Very-Strong-Test-Password-94",
            },
        )
        login = self.post_json("/api/v1/auth/login", {"username": "nobody", "password": "bad"})

        for response in (registration, login):
            self.assertEqual(response.status_code, 403)
            self.assertEqual(response.json()["error"]["code"], "CSRF_FAILED")
        self.assertFalse(User.objects.filter(username="no-token").exists())

    def test_bad_login_has_generic_credentials_error(self):
        self.register()
        token = self.csrf_token()
        response = self.post_json(
            "/api/v1/auth/login",
            {"username": "reader-one", "password": "incorrect-password"},
            token,
        )

        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json()["error"]["code"], "INVALID_CREDENTIALS")
        self.assertEqual(
            response.json()["error"]["message"],
            "The username or password is incorrect.",
        )

    def test_login_rotates_csrf_and_me_returns_session_roles_and_permissions(self):
        user = User.objects.create_user(
            username="librarian-one",
            email="librarian@example.test",
            password="Very-Strong-Test-Password-94",
        )
        librarian_group = Group.objects.create(name="librarian")
        upload_permission = Permission.objects.get(
            content_type__app_label="catalog",
            content_type__model="resource",
            codename="upload_file",
        )
        librarian_group.permissions.add(upload_permission)
        user.groups.add(librarian_group)

        old_token = self.csrf_token()
        old_cookie = self.client.cookies["csrftoken"].value
        login = self.post_json(
            "/api/v1/auth/login",
            {"username": "librarian-one", "password": "Very-Strong-Test-Password-94"},
            old_token,
        )

        self.assertEqual(login.status_code, 200)
        self.assertEqual(login.json()["data"]["roles"], ["librarian"])
        self.assertIn("resources.upload_file", login.json()["data"]["system_permissions"])
        self.assertNotEqual(self.client.cookies["csrftoken"].value, old_cookie)
        self.assertTrue(self.client.cookies["sessionid"].value)

        me = self.client.get("/api/v1/users/me")
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.json()["data"]["id"], user.pk)
        self.assertEqual(me.json()["data"]["roles"], ["librarian"])
        self.assertNotIn("password", me.json()["data"])

    def test_guest_me_returns_auth_required(self):
        response = self.client.get("/api/v1/users/me")

        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json()["error"]["code"], "AUTH_REQUIRED")
        self.assertEqual(response.json()["error"]["message"], "Sign in first.")

    def test_logout_rejects_missing_csrf_without_flushing_session(self):
        self.register()
        token = self.csrf_token()
        login = self.post_json(
            "/api/v1/auth/login",
            {"username": "reader-one", "password": "Very-Strong-Test-Password-94"},
            token,
        )
        self.assertEqual(login.status_code, 200)

        with patch("config.api.logout_user") as logout_user:
            response = self.client.post("/api/v1/auth/logout")

        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["error"]["code"], "CSRF_FAILED")
        logout_user.assert_not_called()
        self.assertEqual(self.client.get("/api/v1/users/me").status_code, 200)

    def test_logout_returns_empty_204_and_clears_session(self):
        self.register()
        token = self.csrf_token()
        login = self.post_json(
            "/api/v1/auth/login",
            {"username": "reader-one", "password": "Very-Strong-Test-Password-94"},
            token,
        )
        self.assertEqual(login.status_code, 200)
        fresh_token = self.csrf_token()

        logout = self.post_json("/api/v1/auth/logout", {}, fresh_token)

        self.assertEqual(logout.status_code, 204)
        self.assertEqual(logout.content, b"")
        self.assertEqual(self.client.get("/api/v1/users/me").status_code, 401)

    @override_settings(API_RATE_LIMITS={
        "auth_login": {"limit": 1, "window_seconds": 60},
        "auth_register": {"limit": 5, "window_seconds": 60},
    })
    def test_login_rate_limit_returns_429_contract_error(self):
        token = self.csrf_token()
        with patch("catalog.authentication.authenticate", return_value=None) as authenticate:
            first = self.post_json(
                "/api/v1/auth/login", {"username": "unknown", "password": "bad"}, token
            )
            second = self.post_json(
                "/api/v1/auth/login", {"username": "unknown", "password": "bad"}, token
            )

        self.assertEqual(first.status_code, 401)
        self.assertEqual(second.status_code, 429)
        self.assertEqual(second.json()["error"]["code"], "RATE_LIMITED")
        self.assertEqual(second.headers["Retry-After"], "60")
        self.assertEqual(authenticate.call_count, 1)

    def test_authenticated_reader_is_denied_by_ali_scope_guard(self):
        user = register_user(
            {
                "username": "scope-reader",
                "email": "scope-reader@example.test",
                "password": "Very-Strong-Test-Password-94",
            }
        )
        collection = Collection.objects.create(name="Auth test collection")
        token = self.csrf_token()
        response = self.post_json(
            "/api/v1/auth/login",
            {"username": user.username, "password": "Very-Strong-Test-Password-94"},
            token,
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.client.get("/api/v1/users/me").json()["data"]["roles"], ["user"])

        with self.assertRaises(ManagementAccessError) as denied:
            require_management(user, "resources.upload_file", collection.pk)

        self.assertEqual((denied.exception.status, denied.exception.code), (403, "FORBIDDEN"))
