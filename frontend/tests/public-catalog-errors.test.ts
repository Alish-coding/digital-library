import assert from "node:assert/strict";
import { test } from "node:test";

import { ApiRequestError } from "../lib/api-client.ts";
import { getPublicErrorMessage } from "../lib/public-catalog.ts";

test("maps a public detail 404 to the exact required Persian message", () => {
  assert.equal(getPublicErrorMessage(new ApiRequestError(404, "NOT_FOUND", "Missing")), "کتاب پیدا نشد");
});

test("distinguishes network, validation, and server failures in Persian", () => {
  assert.equal(getPublicErrorMessage(new ApiRequestError(0, "NETWORK_ERROR", "Unavailable")), "ارتباط با سرور برقرار نشد. اتصال خود را بررسی کنید.");
  assert.equal(getPublicErrorMessage(new ApiRequestError(422, "INVALID_INPUT", "Invalid", { fields: { page: "Bad page" } })), "شماره صفحه معتبر نیست. دوباره تلاش کنید.");
  assert.equal(getPublicErrorMessage(new ApiRequestError(500, "SERVER_ERROR", "Failed")), "سرور نتوانست فهرست کتاب‌ها را بارگذاری کند. کمی بعد دوباره تلاش کنید.");
});

test("preserves safe backend messages for other client errors", () => {
  assert.equal(getPublicErrorMessage(new ApiRequestError(429, "RATE_LIMITED", "Try again later.")), "Try again later.");
});
