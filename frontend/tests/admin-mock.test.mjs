import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { beforeEach, test } from "node:test";
import examples from "../mocks/admin/examples.json" with { type: "json" };
import * as mock from "../lib/admin-mock.ts";
import * as publication from "../lib/resource-publication.ts";

beforeEach(() => {
  const storage = new Map();
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
  });
});

async function sampleFile(name) {
  const sample = new URL(`./fixtures/${name}`, import.meta.url);
  return new File([await readFile(sample)], name);
}

for (const name of ["valid.pdf", "valid.epub"]) {
  test(`an uploaded ${name} stays pending across reads and confirmation increments version`, async () => {
    const file = await sampleFile(name);
    const draft = await mock.createResource({ governing_collection_id: 2 });
    const upload = await mock.uploadResourceFile(draft.id, file);
    const pending = await mock.getManagedResource(draft.id);

    assert.equal(pending.pending_file_version_id, upload.file_version_id);
    assert.equal(pending.current_file_version_id, null);
    assert.equal(pending.version, draft.version);
    assert.equal(pending.processing_status, "pending");
    await assert.rejects(mock.confirmFileVersion(draft.id, upload.file_version_id, draft.version + 1), {
      message: "STALE_VERSION",
    });

    const confirmed = await mock.confirmFileVersion(draft.id, upload.file_version_id, pending.version);
    assert.equal(confirmed.pending_file_version_id, null);
    assert.equal(confirmed.current_file_version_id, upload.file_version_id);
    assert.equal(confirmed.version, draft.version + 1);
    assert.equal(confirmed.processing_status, "pending");
  });
}

test("invalid, duplicate, oversized and wrong-draft file operations follow the examples", async () => {
  const draft = await mock.createResource({ governing_collection_id: 2 });
  const another = await mock.createResource({ governing_collection_id: 2 });
  await assert.rejects(mock.uploadResourceFile(draft.id, await sampleFile("invalid.pdf")), {
    message: examples.bad_file.response.body.error.code,
  });
  await assert.rejects(mock.uploadResourceFile(draft.id, new File(["PK\x03\x04"], "zip.epub")), {
    message: examples.bad_file.response.body.error.code,
  });
  const oversized = new File([], "large.pdf");
  Object.defineProperty(oversized, "size", {
    value: examples.upload_limits.response.body.data.max_file_bytes + 1,
  });
  await assert.rejects(mock.uploadResourceFile(draft.id, oversized), {
    message: examples.too_big.response.body.error.code,
  });

  const file = await sampleFile("valid.pdf");
  const upload = await mock.uploadResourceFile(draft.id, file);
  await assert.rejects(mock.uploadResourceFile(another.id, file), {
    message: examples.duplicate_file.response.body.error.code,
  });
  await assert.rejects(mock.confirmFileVersion(another.id, upload.file_version_id, another.version), {
    message: examples.confirm_wrong_book.response.body.error.code,
  });
});

test("publishing blocks incomplete drafts and replays success with the original key", async () => {
  const { request } = examples.create_full_draft;
  const draft = await mock.createResource(request.json);
  const key = crypto.randomUUID();
  await assert.rejects(mock.publishResource(draft.id, draft.version, key), {
    message: examples.publish_too_early.response.body.error.code,
  });

  const uploaded = await mock.uploadResourceFile(draft.id, await sampleFile("valid.pdf"));
  const ready = await mock.confirmFileVersion(draft.id, uploaded.file_version_id, draft.version);
  await assert.rejects(mock.publishResource(ready.id, draft.version, key), { message: "STALE_VERSION" });

  const published = await mock.publishResource(ready.id, ready.version, key);
  assert.equal(published.status, "published");
  assert.equal(published.version, ready.version + 1);
  assert.equal(published.processing_status, "pending");
  assert.deepEqual(await mock.publishResource(ready.id, ready.version, key), published);
  await assert.rejects(mock.publishResource(ready.id, published.version, key), {
    message: "IDEMPOTENCY_CONFLICT",
  });
  assert.deepEqual(await mock.getManagedResource(ready.id), published);
});

test("publication readiness accepts the live category and policy IDs", () => {
  const fixture = examples.confirm_file.response.body.data;
  const resource = { ...fixture, category_id: 81, access_policy_id: 29 };
  assert.deepEqual(publication.getPublicationErrors(resource, [{ id: 81, name: "تاریخ" }]), []);
  assert.ok(publication.getPublicationErrors(resource, [{ id: 82, name: "علوم" }]).length);
});

test("older mock sessions preserve their drafts and publish keys", async () => {
  const resource = examples.publish.response.body.data;
  const key = examples.publish.request.headers["Idempotency-Key"];
  const expectedVersion = resource.version - 1;
  sessionStorage.setItem("library_mock_resources", JSON.stringify([resource]));
  sessionStorage.setItem("library_mock_publish_records", JSON.stringify({
    [key]: { resourceId: resource.id, expectedVersion, response: resource },
  }));
  await mock.createResource({ governing_collection_id: 2 });
  assert.deepEqual(await mock.publishResource(resource.id, expectedVersion, key), resource);
});
