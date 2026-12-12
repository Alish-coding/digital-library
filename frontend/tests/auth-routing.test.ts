import assert from "node:assert/strict";
import { test } from "node:test";

import { getPostLoginPath } from "../lib/auth-routing.ts";
import type { ApiUser } from "../lib/api-client.ts";

function user(roles: ApiUser["roles"]): ApiUser {
  return {
    id: 1,
    username: "reader",
    email: "reader@example.test",
    first_name: "",
    last_name: "",
    is_active: true,
    roles,
    system_permissions: [],
  };
}

test("routes librarians to the existing librarian area", () => {
  assert.equal(getPostLoginPath(user(["librarian"])), "/admin/resources");
});

test("routes regular users to the public home page", () => {
  assert.equal(getPostLoginPath(user(["user"])), "/");
});

test("routes admins to the existing admin area", () => {
  assert.equal(getPostLoginPath(user(["admin"])), "/admin/resources");
});

test("does not trust unknown roles for privileged redirection", () => {
  assert.equal(getPostLoginPath(user([])), "/");
});
