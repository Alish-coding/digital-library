from django.test import Client, SimpleTestCase


class StarterApiTests(SimpleTestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True, HTTP_HOST="localhost")

    def test_health_returns_uncached_ok_response(self):
        response = self.client.get("/api/v1/health")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"data": {"status": "ok"}})
        self.assertEqual(response.headers["Cache-Control"], "private, no-store")

    def test_csrf_bootstrap_returns_token_and_http_only_cookie(self):
        response = self.client.get("/api/v1/auth/csrf")

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["data"]["csrf_token"])
        self.assertTrue(response.cookies["csrftoken"]["httponly"])
        self.assertEqual(response.headers["Cache-Control"], "private, no-store")

    def test_csrf_bootstrap_rejects_post(self):
        response = self.client.post("/api/v1/auth/csrf")

        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.headers["Cache-Control"], "private, no-store")
        self.assertEqual(response.json()["error"]["code"], "CSRF_FAILED")
