import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AccountPermissionsContext } from "../components/admin/AccountPermissions.tsx";
import AddBookLink from "../components/admin/AddBookLink.tsx";
import ResourceFilePanel from "../components/admin/ResourceFilePanel.tsx";
import ResourcePublishPanel from "../components/admin/ResourcePublishPanel.tsx";
import examples from "../mocks/admin/examples.json" with { type: "json" };
import type { AdminResource } from "../types/admin.ts";

const readOnlyPermissions = ["resources.view_resource"];
const readyDraft = examples.confirm_file.response.body.data as AdminResource;
const pendingDraft = examples.refresh_pending.response.body.data as AdminResource;
const emptyDraft = examples.create_minimal_draft.response.body.data as AdminResource;
const noop = () => {};
const callbacks = { onChange: noop, onBusyChange: noop, onConflict: noop };

function renderForAccount(element: ReactElement, permissions: string[]) {
  return renderToStaticMarkup(
    createElement(AccountPermissionsContext.Provider, { value: permissions }, element),
  );
}

function publishPanel() {
  return createElement(ResourcePublishPanel, { resource: readyDraft, onReload: noop, ...callbacks });
}

test("a read-only librarian cannot see Publish on a ready draft", () => {
  const html = renderForAccount(publishPanel(), readOnlyPermissions);
  assert.doesNotMatch(html, /<button[^>]*>انتشار کتاب<\/button>/);
});

test("a librarian with only view and publish permissions sees an enabled Publish button", () => {
  const permissions = [...readOnlyPermissions, "resources.publish_resource"];
  const html = renderForAccount(publishPanel(), permissions);
  assert.match(html, /<button(?![^>]*\bdisabled\b=)[^>]*>انتشار کتاب<\/button>/);
});

test("Add Book requires the account's add permission", () => {
  const link = createElement(AddBookLink, { className: "", children: "افزودن کتاب جدید" });
  assert.doesNotMatch(renderForAccount(link, readOnlyPermissions), /<a\b/);
  assert.match(renderForAccount(link, [...readOnlyPermissions, "resources.add_resource"]), /href="\/admin\/resources\/new"/);
});

test("upload and confirmation require the account's upload permission", () => {
  const upload = createElement(ResourceFilePanel, { resource: emptyDraft, ...callbacks });
  const confirm = createElement(ResourceFilePanel, { resource: pendingDraft, ...callbacks });
  const uploadPermissions = [...readOnlyPermissions, "resources.upload_file"];

  assert.doesNotMatch(renderForAccount(upload, readOnlyPermissions), /<button[^>]*>بارگذاری فایل<\/button>/);
  assert.match(renderForAccount(upload, uploadPermissions), /<button[^>]*>بارگذاری فایل<\/button>/);
  const readOnlyFile = renderForAccount(confirm, readOnlyPermissions);
  assert.match(readOnlyFile, /فایل در انتظار تأیید است/);
  assert.doesNotMatch(readOnlyFile, /<button[^>]*>تأیید فایل<\/button>/);
  assert.match(renderForAccount(confirm, uploadPermissions), /<button[^>]*>تأیید فایل<\/button>/);
});
