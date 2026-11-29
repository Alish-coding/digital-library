from django.test import SimpleTestCase

from catalog.models import User


class UserPasswordTests(SimpleTestCase):
    def test_password_is_hashed_and_only_correct_password_matches(self):
        user = User(username="demo-reader")
        password = "test-only-password"

        user.set_password(password)

        self.assertNotEqual(user.password, password)
        self.assertTrue(user.check_password(password))
        self.assertFalse(user.check_password("incorrect-password"))
