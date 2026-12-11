"use client";

import { useEffect, useState } from "react";
import { useAccountPermissions } from "./AccountPermissions";
import {
  confirmFileVersion,
  getManagedResource,
  getUploadLimits,
  uploadResourceFile,
} from "../../lib/admin-api";
import { ApiError, getApiErrorCode, getPanelErrorMessage } from "../../lib/api-client";
import type { AdminResource } from "../../types/admin";

interface ResourceFilePanelProps {
  resource: AdminResource;
  onChange: (resource: AdminResource) => void;
  onBusyChange: (busy: boolean) => void;
  onConflict: () => void;
  disabled?: boolean;
}

function getErrorMessage(error: unknown) {
  switch (getApiErrorCode(error)) {
    case "FILE_TOO_LARGE":
      return "حجم فایل بیشتر از حد مجاز است.";
    case "UNSUPPORTED_FILE":
      return "فرمت یا محتوای فایل معتبر نیست.";
    case "DUPLICATE_FILE":
      return "این فایل قبلاً ثبت شده است.";
    case "UPLOAD_PENDING":
      return "این کتاب فایلی در انتظار تأیید دارد.";
    case "STALE_VERSION":
      return "نسخه کتاب تغییر کرده است. آخرین نسخه را دریافت کنید.";
    case "INVALID_STATE":
      return "وضعیت فعلی کتاب اجازهٔ تغییر فایل را نمی‌دهد.";
    default:
      return getPanelErrorMessage(error, "عملیات فایل ناموفق بود. دوباره تلاش کنید.");
  }
}

function needsFileRefresh(error: unknown) {
  return (
    ["UPLOAD_PENDING", "INVALID_STATE", "INVALID_RESPONSE"].includes(getApiErrorCode(error)) ||
    (error instanceof ApiError && (error.status === 0 || error.status >= 500))
  );
}

export default function ResourceFilePanel({
  resource,
  onChange,
  onBusyChange,
  onConflict,
  disabled = false,
}: ResourceFilePanelProps) {
  const [file, setFile] = useState<File | null>(null);
  const [limits, setLimits] = useState<Awaited<ReturnType<typeof getUploadLimits>> | null>(null);
  const [limitsError, setLimitsError] = useState("");
  const [limitsAttempt, setLimitsAttempt] = useState(0);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [needsRefresh, setNeedsRefresh] = useState(false);

  const canManageFile = useAccountPermissions()?.includes("resources.upload_file") ?? false;
  const isDraft = resource.status === "draft";
  const pendingId = resource.pending_file_version_id;
  const hasConfirmedFile = resource.current_file_version_id !== null;
  const canChooseFile = canManageFile && isDraft && pendingId === null && !hasConfirmedFile;
  const canConfirmFile = canManageFile && isDraft && pendingId !== null;

  useEffect(() => {
    if (!canChooseFile) return;

    let active = true;
    getUploadLimits()
      .then((response) => {
        if (active) setLimits(response);
      })
      .catch((error: unknown) => {
        if (active) {
          setLimitsError(getPanelErrorMessage(error, "دریافت محدودیت فایل ناموفق بود."));
        }
      });
    return () => { active = false; };
  }, [limitsAttempt, canChooseFile]);

  async function performFileAction(action: () => Promise<void>) {
    if (!canManageFile || isBusy || disabled) return;
    setError("");
    setSuccess("");
    setIsBusy(true);
    onBusyChange(true);
    try {
      await action();
    } finally {
      setIsBusy(false);
      onBusyChange(false);
    }
  }

  async function refreshFile() {
    try {
      const updated = await getManagedResource(resource.id);
      setNeedsRefresh(false);
      if (updated.version !== resource.version) {
        onConflict();
        setError("نسخه کتاب تغییر کرده است. آخرین نسخه را دریافت کنید.");
        return;
      }

      onChange(updated);
      if (updated.pending_file_version_id !== null) {
        setFile(null);
        setSuccess("فایل ثبت شده و آمادهٔ تأیید است.");
      }
    } catch (error) {
      setNeedsRefresh(true);
      setError(getPanelErrorMessage(error, "دریافت وضعیت فایل ناموفق بود."));
    }
  }

  async function handleUpload() {
    if (!file || !limits || !canChooseFile || needsRefresh) return;

    await performFileAction(async () => {
      const extension = file.name.match(/\.([^.]+)$/)?.[1].toLowerCase();
      if (!limits.file_types.some((type) => type === extension)) {
        setError("یکی از فرمت‌های مجاز را انتخاب کنید.");
        return;
      }
      if (file.size > limits.max_file_bytes) {
        setError("حجم فایل بیشتر از حد مجاز است.");
        return;
      }
      try {
        await uploadResourceFile(resource.id, file);
      } catch (error) {
        setNeedsRefresh(needsFileRefresh(error));
        setError(getErrorMessage(error));
        return;
      }
      await refreshFile();
    });
  }

  async function handleConfirm() {
    if (!canConfirmFile || needsRefresh) return;

    await performFileAction(async () => {
      try {
        const updated = await confirmFileVersion(resource.id, pendingId, resource.version);
        onChange(updated);
        setSuccess("فایل کتاب با موفقیت تأیید شد.");
      } catch (error) {
        const code = getApiErrorCode(error);
        if (code === "STALE_VERSION") {
          onConflict();
        } else {
          setNeedsRefresh(needsFileRefresh(error) || code === "NOT_FOUND");
        }
        setError(getErrorMessage(error));
      }
    });
  }

  return (
    <section className="mt-6 rounded-xl border border-gray-200 bg-white p-6">
      <h2 className="mb-4 text-lg font-bold">فایل کتاب</h2>

      {canChooseFile && limits && (
        <p className="mb-4 text-sm text-gray-500">
          فرمت‌های مجاز: {limits.file_types.map((type) => type.toUpperCase()).join("، ")}
          {" | "}
          حداکثر حجم: {limits.max_file_bytes / 1024 / 1024} MiB
        </p>
      )}

      {canChooseFile && !limits && !limitsError && (
        <p role="status" className="text-sm text-gray-500">در حال دریافت محدودیت فایل...</p>
      )}

      {canChooseFile && (
        <div className="rounded-lg border-2 border-dashed border-gray-300 p-6">
          <label htmlFor="book-file" className="mb-3 block text-sm font-medium">
            انتخاب فایل کتاب
          </label>
          <input
            id="book-file"
            type="file"
            accept={limits?.file_types.map((type) => "." + type).join(",")}
            disabled={isBusy || disabled || !limits || needsRefresh}
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              setError("");
            }}
            className="block w-full text-sm"
          />
          {file && (
            <p className="mt-4 text-sm text-gray-600">
              {file.name} ({file.size.toLocaleString("fa-IR")} بایت)
            </p>
          )}
          <button
            type="button"
            onClick={handleUpload}
            disabled={!file || !limits || isBusy || disabled || needsRefresh}
            className="mt-5 rounded-lg bg-blue-600 px-4 py-2 text-white disabled:opacity-50"
          >
            {isBusy && !needsRefresh ? "در حال بارگذاری..." : "بارگذاری فایل"}
          </button>
        </div>
      )}

      {(pendingId !== null || hasConfirmedFile) && (
        <div className="rounded-lg border border-gray-200 p-4">
          <div className="space-y-2 text-sm">
            <p>نام فایل: {resource.file_name}</p>
            <p>نوع فایل: {resource.file_type?.toUpperCase()}</p>
            {resource.size_bytes !== null && (
              <p>حجم فایل: {resource.size_bytes.toLocaleString("fa-IR")} بایت</p>
            )}
          </div>
          <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-800">
            {pendingId !== null ? "فایل در انتظار تأیید است." : "فایل کتاب تأیید شده است."}
          </p>
          {resource.processing_status === "pending" && (
            <p className="mt-3 text-sm text-gray-500">پردازش متن در انتظار انجام است.</p>
          )}
          {canConfirmFile && (
            <button
              type="button"
              onClick={handleConfirm}
              disabled={isBusy || disabled || needsRefresh}
              className="mt-4 rounded-lg bg-green-600 px-4 py-2 text-white disabled:opacity-50"
            >
              {isBusy && !needsRefresh ? "در حال تأیید..." : "تأیید فایل"}
            </button>
          )}
        </div>
      )}

      {canChooseFile && limitsError && (
        <div className="mt-4 rounded-lg bg-red-50 p-3">
          <p role="alert" className="text-sm text-red-600">{limitsError}</p>
          <button
            type="button"
            className="mt-2 text-sm text-blue-600"
            onClick={() => {
              setLimitsError("");
              setLimitsAttempt((previous) => previous + 1);
            }}
          >
            دریافت دوباره محدودیت فایل
          </button>
        </div>
      )}

      {canManageFile && (error || needsRefresh) && (
        <div className="mt-4 rounded-lg bg-red-50 p-3">
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          {needsRefresh && (
            <button
              type="button"
              disabled={isBusy || disabled}
              onClick={() => performFileAction(refreshFile)}
              className="mt-2 text-sm text-blue-600 disabled:opacity-50"
            >
              {isBusy ? "در حال دریافت وضعیت فایل..." : "دریافت وضعیت فایل"}
            </button>
          )}
        </div>
      )}

      {success && (
        <p role="status" className="mt-4 rounded-lg bg-green-50 p-3 text-sm text-green-700">
          {success}
        </p>
      )}
    </section>
  );
}
