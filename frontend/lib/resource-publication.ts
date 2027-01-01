import type { AdminResource, DraftOptions } from "../types/admin";

export function getPublicationErrors(
  resource: AdminResource,
  categories?: DraftOptions["categories"],
) {
  const errors: string[] = [];

  if (!resource.title?.trim()) errors.push("عنوان کتاب را وارد کنید.");
  if (!resource.language?.trim()) errors.push("زبان کتاب را مشخص کنید.");
  if (
    resource.category_id === null ||
    resource.category_id < 1 ||
    (categories && !categories.some(({ id }) => id === resource.category_id))
  ) {
    errors.push("دسته‌بندی معتبر انتخاب کنید.");
  }
  if (
    resource.current_file_version_id === null ||
    (resource.file_type !== "pdf" && resource.file_type !== "epub")
  ) {
    errors.push("ابتدا فایل کتاب را تأیید کنید.");
  }
  if (resource.pending_file_version_id !== null) {
    errors.push("فایل در انتظار تأیید است.");
  }
  if (resource.access_policy_id < 1) {
    errors.push("سیاست دسترسی کتاب معتبر نیست.");
  }

  return errors;
}
