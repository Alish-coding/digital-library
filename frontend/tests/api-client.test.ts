import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";

import {
  ApiRequestError,
  apiRequest,
  getCurrentUser,
  initializeCsrf,
  type ApiSuccess,
  type ApiUser,
} from "../lib/api-client.ts";

function mockFetch(
  t: TestContext,
  handler: typeof fetch,
) {
  t.mock.method(globalThis, "fetch", handler);
}

const sampleUser: ApiUser = {
  id: 8,
  username: "reader",
  email: "reader@example.test",
  first_name: "",
  last_name: "",
  is_active: true,
  roles: ["user"],
  system_permissions: [],
};

test("uses a relative API URL and same-origin credentials", async (t) => {
  mockFetch(t, async (input, init) => {
    assert.equal(input, "/api/v1/resources");
    assert.equal(init?.credentials, "same-origin");
    return Response.json({ data: [] });
  });

  const result = await apiRequest<ApiSuccess<unknown[]>>("/api/v1/resources");
  assert.deepEqual(result, { data: [] });
});

test("does not send a write when CSRF initialization fails", async (t) => {
  const calls: string[] = [];
  mockFetch(t, async (input) => {
    calls.push(String(input));
    return Response.json({ error: { code: "SERVER_ERROR", message: "Unavailable" } }, { status: 500 });
  });

  await assert.rejects(apiRequest("/api/v1/auth/logout", { method: "POST" }), ApiRequestError);
  assert.deepEqual(calls, ["/api/v1/auth/csrf"]);
});

test("bootstraps CSRF before a write and sends the token header", async (t) => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  mockFetch(t, async (input, init) => {
    const url = String(input);
    calls.push({ url, init });
    if (url === "/api/v1/auth/csrf") {
      return Response.json({ data: { csrf_token: "csrf-one" } });
    }
    return Response.json({ data: { ok: true } });
  });

  await apiRequest("/api/v1/auth/register", {
    method: "POST",
    body: { username: "reader" },
  });

  assert.deepEqual(calls.map(({ url }) => url), [
    "/api/v1/auth/csrf",
    "/api/v1/auth/register",
  ]);
  assert.equal(new Headers(calls[1].init?.headers).get("X-CSRFToken"), "csrf-one");
  assert.equal(calls[0].init?.credentials, "same-origin");
  assert.equal(calls[1].init?.credentials, "same-origin");
});

test("serializes JSON bodies, adds JSON content type, and preserves caller headers", async (t) => {
  mockFetch(t, async (input, init) => {
    if (input === "/api/v1/auth/csrf") {
      return Response.json({ data: { csrf_token: "csrf-json" } });
    }
    const headers = new Headers(init?.headers);
    if (input === "/api/v1/example") {
      assert.equal(headers.get("content-type"), "application/json");
      assert.equal(headers.get("x-request-id"), "test-123");
      assert.equal(init?.body, JSON.stringify({ username: "reader" }));
    } else {
      assert.equal(headers.get("content-type"), "application/problem+json");
    }
    return Response.json({ data: { accepted: true } });
  });

  await apiRequest("/api/v1/example", {
    method: "POST",
    headers: { "X-Request-Id": "test-123" },
    body: { username: "reader" },
  });
  await apiRequest("/api/v1/custom", {
    method: "POST",
    headers: { "Content-Type": "application/problem+json" },
    body: { username: "reader" },
  });
});

test("supports explicit CSRF refresh after login", async (t) => {
  let count = 0;
  mockFetch(t, async () => {
    count += 1;
    return Response.json({ data: { csrf_token: `csrf-${count}` } });
  });

  assert.equal(await initializeCsrf({ forceRefresh: true }), "csrf-1");
  assert.equal(await initializeCsrf({ forceRefresh: true }), "csrf-2");
  assert.equal(count, 2);
});

test("passes FormData through without setting multipart Content-Type", async (t) => {
  const form = new FormData();
  form.append("file", new Blob(["sample"]), "sample.pdf");
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  mockFetch(t, async (input, init) => {
    calls.push({ url: String(input), init });
    if (String(input) === "/api/v1/auth/csrf") {
      return Response.json({ data: { csrf_token: "csrf-upload" } });
    }
    return Response.json({ data: { uploaded: true } });
  });

  await apiRequest("/api/v1/admin/resources/8/files", {
    method: "POST",
    body: form,
  });

  const uploadCall = calls.find(({ url }) => url === "/api/v1/admin/resources/8/files");
  assert.ok(uploadCall);
  assert.equal(uploadCall.init?.body, form);
  assert.equal(new Headers(uploadCall.init?.headers).has("content-type"), false);
});

test("preserves successful JSON envelopes and returns undefined for HTTP 204", async (t) => {
  let parseCalls = 0;
  const noContent = new Response(null, { status: 204 });
  Object.defineProperty(noContent, "text", {
    value: async () => {
      parseCalls += 1;
      return "";
    },
  });
  let count = 0;
  mockFetch(t, async () => {
    count += 1;
    return count === 1
      ? Response.json({ data: { id: 8 } })
      : noContent;
  });

  assert.deepEqual(await apiRequest("/api/v1/users/me"), { data: { id: 8 } });
  assert.equal(await apiRequest("/api/v1/auth/logout"), undefined);
  assert.equal(parseCalls, 0);
});

test("preserves API status, code, message, and field errors", async (t) => {
  mockFetch(t, async () =>
    Response.json(
      {
        error: {
          code: "INVALID_INPUT",
          message: "Check the highlighted fields.",
          fields: { username: "This field is required." },
        },
      },
      { status: 422 },
    ),
  );

  await assert.rejects(
    apiRequest("/api/v1/auth/register", { method: "POST", body: {} }),
    (error: unknown) => {
      if (!(error instanceof ApiRequestError)) return false;
      assert.equal(error.status, 422);
      assert.equal(error.code, "INVALID_INPUT");
      assert.equal(error.message, "Check the highlighted fields.");
      assert.deepEqual(error.fields, { username: "This field is required." });
      return true;
    },
  );
});

test("keeps server error details available but uses a safe message for 500", async (t) => {
  mockFetch(t, async () =>
    Response.json(
      {
        error: {
          code: "SERVER_ERROR",
          message: "Traceback: private database details",
        },
      },
      { status: 500 },
    ),
  );

  await assert.rejects(apiRequest("/api/v1/resources"), (error: unknown) => {
    if (!(error instanceof ApiRequestError)) return false;
    assert.equal(error.status, 500);
    assert.equal(error.code, "SERVER_ERROR");
    assert.doesNotMatch(error.message, /Traceback|private database/i);
    assert.equal(error.serverError?.message, "Traceback: private database details");
    return true;
  });
});

test("normalizes network failures without exposing low-level details", async (t) => {
  mockFetch(t, async () => {
    throw new TypeError("socket C:\\private\\internal-stack-path");
  });

  await assert.rejects(
    apiRequest("/api/v1/resources"),
    (error: unknown) => {
      if (!(error instanceof ApiRequestError)) return false;
      assert.equal(error.status, 0);
      assert.equal(error.code, "NETWORK_ERROR");
      assert.doesNotMatch(error.message, /socket|internal-stack-path/i);
      return true;
    },
  );
});

test("handles non-JSON proxy errors safely", async (t) => {
  mockFetch(t, async () =>
    new Response("<html>private upstream stack trace</html>", {
      status: 502,
      headers: { "content-type": "text/html" },
    }),
  );

  await assert.rejects(
    apiRequest("/api/v1/resources"),
    (error: unknown) => {
      if (!(error instanceof ApiRequestError)) return false;
      assert.equal(error.status, 502);
      assert.equal(error.code, "INVALID_RESPONSE");
      assert.doesNotMatch(error.message, /private upstream stack trace/i);
      return true;
    },
  );
});

test("rejects absolute or non-API URLs before fetching", async (t) => {
  let calls = 0;
  mockFetch(t, async () => {
    calls += 1;
    return Response.json({ data: true });
  });

  await assert.rejects(apiRequest("https://backend.example/api/v1/users/me"), ApiRequestError);
  assert.equal(calls, 0);
});

test("getCurrentUser returns the documented user from the success envelope", async (t) => {
  mockFetch(t, async (input) => {
    assert.equal(input, "/api/v1/users/me");
    return Response.json({ data: sampleUser });
  });

  assert.deepEqual(await getCurrentUser(), sampleUser);
});

test("getCurrentUser treats 401 as a guest state", async (t) => {
  mockFetch(t, async () =>
    Response.json(
      { error: { code: "AUTH_REQUIRED", message: "Sign in first." } },
      { status: 401 },
    ),
  );

  assert.equal(await getCurrentUser(), null);
});
