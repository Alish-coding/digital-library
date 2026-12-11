import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { beforeEach, test } from "node:test";
import examples from "../mocks/admin/examples.json" with { type: "json" };
import * as mock from "../lib/admin-mock.ts";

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
