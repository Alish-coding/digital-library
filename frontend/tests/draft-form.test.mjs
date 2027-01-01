import assert from "node:assert/strict";
import { test } from "node:test";
import examples from "../mocks/admin/examples.json" with { type: "json" };
import * as draftForm from "../lib/draft-form.ts";

const { readDraftForm, getDraftChanges } = draftForm;
const catalog = examples.catalog.response.body.data;

test("the draft form accepts the collection by itself", () => {
  const form = new FormData();
  assert.ok(readDraftForm(form, catalog).error);
  form.set("governing_collection_id", "2");
  assert.deepEqual(readDraftForm(form, catalog).input, {
    governing_collection_id: 2,
    title: null,
    language: null,
    author_ids: [],
    publisher_id: null,
    category_id: null,
    tag_ids: [],
    publication_year: null,
    calendar: null,
    isbn: null,
    keywords: [],
    description: "",
  });
});

test("the form uses catalog IDs, and provides year and calendar together", () => {
  const form = new FormData();
  form.set("governing_collection_id", "2");
  form.set("publication_year", "1403");
  assert.ok(readDraftForm(form, catalog).error);
  form.set("calendar", "jalali");
  form.append("author_ids", "5");
  form.set("category_id", "3");
  form.set("keywords", "تاریخ، ایران");
  const { input } = readDraftForm(form, catalog);
  assert.deepEqual(input.author_ids, [5]);
  assert.equal(input.category_id, 3);
  assert.equal(input.publication_year, 1403);
  assert.equal(input.calendar, "jalali");
  assert.deepEqual(input.keywords, ["تاریخ", "ایران"]);
});

test("an edit sends changed fields, including explicitly cleared values", () => {
  const resource = examples.create_full_draft.response.body.data;
  assert.deepEqual(getDraftChanges({
    governing_collection_id: resource.governing_collection_id,
    title: null,
    author_ids: [],
    category_id: resource.category_id,
    language: resource.language,
  }, resource), { title: null, author_ids: [] });
});
