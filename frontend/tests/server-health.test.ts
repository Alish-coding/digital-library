import assert from "node:assert/strict";
import { test } from "node:test";

import { serverIsHealthy } from "../lib/server-health.ts";

test("uses the same-origin health URL and recognizes a healthy response", async () => {
  const healthy = await serverIsHealthy(async (url, options) => {
    assert.equal(url, "/api/v1/health");
    assert.equal(options?.cache, "no-store");
    return Response.json({ data: { status: "ok" } });
  });

  assert.equal(healthy, true);
});

test("treats a failed HTTP response as unhealthy", async () => {
  assert.equal(await serverIsHealthy(async () => new Response(null, { status: 503 })), false);
});

test("treats an unexpected response body as unhealthy", async () => {
  assert.equal(await serverIsHealthy(async () => Response.json(null)), false);
});
