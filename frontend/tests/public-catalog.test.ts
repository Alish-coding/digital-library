import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";

import { ApiRequestError, logoutUser } from "../lib/api-client.ts";
import {
  buildPublicCatalogPath,
  loadPublicCatalog,
  loadPublicResource,
  parsePublicCatalogPage,
  type PublicResource,
} from "../lib/public-catalog.ts";

function mockFetch(t: TestContext, handler: typeof fetch) {
  t.mock.method(globalThis, "fetch", handler);
}

const resource: PublicResource = {
  id: 17,
  title: "تاریخ ایران",
  authors: ["نویسنده نمونه"],
  publisher: null,
  publication_year: null,
  calendar: null,
  language: "fa",
  category: "تاریخ",
  description: "شرح کتاب",
  keywords: ["ایران"],
  tags: [],
  isbn: null,
  file_type: "pdf",
  access_type: "public",
  permissions: { view: true, preview: false, read: false, download: false },
};

test("lists resources for a blank query and uses the API pagination contract", () => {
  assert.equal(buildPublicCatalogPath("  ", 1), "/api/v1/resources?page=1&page_size=20");
  assert.equal(
    buildPublicCatalogPath(" Iran ", 2, 10),
    "/api/v1/search?q=Iran&page=2&page_size=10",
  );
});

test("parses public resource rows and server pagination metadata", () => {
  assert.deepEqual(
    parsePublicCatalogPage({
      data: [resource],
      pagination: { page: 2, page_size: 1, total_count: 2, total_pages: 2 },
    }),
    {
      data: [resource],
      pagination: { page: 2, page_size: 1, total_count: 2, total_pages: 2 },
    },
  );
});

test("rejects malformed catalog response envelopes", () => {
  assert.throws(
    () => parsePublicCatalogPage({ data: [], pagination: { page: 1 } }),
    (error: unknown) => error instanceof ApiRequestError && error.code === "INVALID_RESPONSE",
  );
});

test("loads the list using the shared API client and forwards abort signals", async (t) => {
  const controller = new AbortController();
  mockFetch(t, async (input, init) => {
    assert.equal(input, "/api/v1/resources?page=1&page_size=20");
    assert.equal(init?.signal, controller.signal);
    assert.equal(init?.credentials, "same-origin");
    return Response.json({
      data: [resource],
      pagination: { page: 1, page_size: 20, total_count: 1, total_pages: 1 },
    });
  });

  const page = await loadPublicCatalog("", 1, controller.signal);
  assert.equal(page.data[0].id, 17);
});

test("loads public details and rejects unsafe resource identifiers before fetching", async (t) => {
  mockFetch(t, async (input) => {
    assert.equal(input, "/api/v1/resources/17");
    return Response.json({ data: resource });
  });
  assert.deepEqual(await loadPublicResource("17"), resource);

  let calls = 0;
  mockFetch(t, async () => {
    calls += 1;
    return Response.json({ data: resource });
  });
  await assert.rejects(
    loadPublicResource("../17"),
    (error: unknown) => error instanceof ApiRequestError && error.code === "INVALID_RESOURCE_ID",
  );
  assert.equal(calls, 0);
});

test("logout uses the shared client without sending an undocumented request body", async (t) => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  mockFetch(t, async (input, init) => {
    const url = String(input);
    calls.push({ url, init });
    if (url === "/api/v1/auth/csrf") {
      return Response.json({ data: { csrf_token: "fresh-csrf" } });
    }
    return new Response(null, { status: 204 });
  });

  assert.equal(await logoutUser(), undefined);
  const logout = calls.find(({ url }) => url === "/api/v1/auth/logout");
  assert.ok(logout);
  assert.equal(logout.init?.method, "POST");
  assert.equal(logout.init?.body, undefined);
  assert.equal(new Headers(logout.init?.headers).get("X-CSRFToken"), "fresh-csrf");
});
