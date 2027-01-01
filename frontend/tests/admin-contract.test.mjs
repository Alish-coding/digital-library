import assert from "node:assert/strict";
import { test } from "node:test";
import examples from "../mocks/admin/examples.json" with { type: "json" };
import * as api from "../lib/admin-api.ts";

test("the librarian client uses the handoff routes and request shapes", async (t) => {
  const file = new File(["%PDF-"], "valid.pdf", { type: "application/pdf" });
  const steps = [
    ["catalog", () => api.getDraftOptions()],
    ["management_list", () => api.listManagedResources(), { data: false }],
    ["create_full_draft", (request) => api.createResource(request.json)],
    ["edit_draft", (request) => api.updateResource(31, request.json)],
    ["upload_limits", () => api.getUploadLimits()],
    ["upload_pdf", () => api.uploadResourceFile(31, file)],
    ["refresh_pending", () => api.getManagedResource(31)],
    ["confirm_file", (request) => api.confirmFileVersion(31, 9, request.json.expected_version)],
    ["publish", (request) => api.publishResource(31, request.json.expected_version, request.headers["Idempotency-Key"])],
  ];
  let step = 0;
  const fetch = t.mock.method(globalThis, "fetch", async (path) => {
    if (path === "/api/v1/auth/csrf") {
      return Response.json({ data: { csrf_token: "fixture-token" } });
    }
    const [name] = steps[step++];
    const { response } = examples[name];
    return Response.json(response.body, { status: response.status });
  });

  for (const [name, run, envelope] of steps) {
    const { request, response } = examples[name];
    const expected = envelope?.data === false ? response.body : response.body.data;
    assert.deepEqual(await run(request), expected, name);

    const [path, options] = fetch.mock.calls.at(-1).arguments;
    assert.equal(path, request.path);
    assert.equal(options.method, request.method);
    assert.equal(options.credentials, "same-origin");
    assert.equal(options.cache, "no-store");
    if (request.method !== "GET") {
      assert.equal(options.headers.get("X-CSRFToken"), "fixture-token");
    }
    if (request.json) {
      assert.equal(options.headers.get("Content-Type"), "application/json");
      assert.deepEqual(JSON.parse(options.body), request.json);
    }
    if (request.multipart) {
      assert.equal(options.headers.has("Content-Type"), false);
      assert.equal(options.body.get("file"), file);
    }
    if (request.headers?.["Idempotency-Key"]) {
      assert.equal(options.headers.get("Idempotency-Key"), request.headers["Idempotency-Key"]);
    }

  }
  assert.equal(step, steps.length);
  assert.equal(fetch.mock.calls.filter(({ arguments: [path] }) => path.endsWith("/auth/csrf")).length, 1);
});

test("structured errors retain status, code, message and field details", async (t) => {
  const { response } = examples.publish_too_early;
  t.mock.method(globalThis, "fetch", async () =>
    Response.json(response.body, { status: response.status }),
  );
  await assert.rejects(api.getManagedResource(31), {
    status: response.status,
    ...response.body.error,
  });
});

test("the librarian client reads permissions from the current same-origin account", async (t) => {
  const permissions = ["resources.view_resource", "resources.publish_resource"];
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ data: { system_permissions: permissions } }),
  );

  assert.deepEqual(await api.getCurrentAccountPermissions(), permissions);
  const [path, options] = fetch.mock.calls[0].arguments;
  assert.equal(path, "/api/v1/users/me");
  assert.equal(options.method, "GET");
  assert.equal(options.credentials, "same-origin");
  assert.equal(options.cache, "no-store");
});
