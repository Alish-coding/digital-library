from django.test import Client, SimpleTestCase


class ApiErrorContractTests(SimpleTestCase):
    def test_csrf_failure_uses_contract_error_envelope(self):
        client = Client(enforce_csrf_checks=True, HTTP_HOST="localhost")
        response = client.post("/api/v1/auth/csrf")

        self.assertEqual(response.status_code, 403)
        self.assertEqual(
            response["Content-Type"].split(";")[0],
            "application/json",
        )

        body = response.json()
        self.assertEqual(set(body), {"error"})
        self.assertEqual(set(body["error"]), {"code", "message"})
        self.assertEqual(body["error"]["code"], "CSRF_FAILED")
        self.assertIsInstance(body["error"]["message"], str)
        self.assertTrue(body["error"]["message"])
