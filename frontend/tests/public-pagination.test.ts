import assert from "node:assert/strict";
import { test } from "node:test";

import {
  formatPublicPagination,
  type PublicCatalogPage,
} from "../lib/public-catalog.ts";

const pagination: PublicCatalogPage["pagination"] = {
  page: 2,
  page_size: 20,
  total_count: 21,
  total_pages: 2,
};

test("formats current page and server-provided total pages", () => {
  assert.equal(formatPublicPagination(pagination), "صفحهٔ ۲ از ۲");
});

test("formats an empty catalog without implying a nonexistent page", () => {
  assert.equal(
    formatPublicPagination({ ...pagination, page: 1, total_count: 0, total_pages: 0 }),
    "هیچ صفحه‌ای برای نمایش وجود ندارد",
  );
});
