
"use client";

import { useEffect, useState } from "react";

import {
  getUploadLimits,
  uploadResourceFile,
  confirmFileVersion,
  getManagedResource,
} from "../../lib/admin-api";

import type { AdminResource } from "../../types/admin";
import { getApiErrorCode } from "../../lib/api-client";

interface ResourceFilePanelProps {
  resource: AdminResource;
  onChange: (resource: AdminResource) => void;
  onBusyChange: (busy: boolean) => void;
  disabled?: boolean;
}

function getErrorMessage(error: unknown) {
  const code = getApiErrorCode(error);

  switch (code) {
    case "FILE_TOO_LARGE":
      return "حجم فایل بیشتر از حد مجاز است.";

    case "UNSUPPORTED_FILE":
      return "فرمت یا محتوای فایل معتبر نیست.";

    case "DUPLICATE_FILE":
      return "این فایل قبلاً ثبت شده است.";

    case "UPLOAD_PENDING":
      return "ابتدا فایل قبلی را تأیید کنید.";

    case "STALE_VERSION":
      return "نسخه کتاب تغییر کرده است. اطلاعات را دوباره دریافت کنید.";

    case "INVALID_STATE":
      return "امکان تغییر فایل این کتاب وجود ندارد.";

    default:
      return "عملیات ناموفق بود. دوباره تلاش کنید.";
  }
}

export default function ResourceFilePanel({
  resource,
  onChange,
  onBusyChange,
  disabled = false,
}: ResourceFilePanelProps) {
  const [file, setFile] = useState<File | null>(null);
  const [limits, setLimits] = useState<
    Awaited<ReturnType<typeof getUploadLimits>> | null
  >(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [attempt, setAttempt] = useState(0);

  const isPublished = resource.status === "published";

  const hasPendingFile =
    resource.pending_file_version_id !== null;

  const hasConfirmedFile =
    resource.current_file_version_id !== null;

  useEffect(() => {
    let isActive = true;

    getUploadLimits()
      .then((response) => {
        if (isActive) {
          setLimits(response);
        }
      })
      .catch(() => {
        if (isActive) {
          setError("دریافت محدودیت فایل ناموفق بود.");
        }
      });

    return () => {
      isActive = false;
    };
  }, [attempt]);

  async function handleUpload() {
    if (
      !file ||
      !limits ||
      isBusy ||
      disabled ||
      isPublished ||
      hasPendingFile ||
      hasConfirmedFile
    ) {
      return;
    }

    setError("");
    setSuccess("");
    setIsBusy(true);
    onBusyChange(true);

    try {
      await uploadResourceFile(resource.id, file);

      const updated = await getManagedResource(
        resource.id
      );

      onChange(updated);
      setFile(null);

      setSuccess(
        "فایل با موفقیت ثبت شد. اکنون آن را تأیید کنید."
      );
    } catch (error) {
      setError(getErrorMessage(error));
    } finally {
      setIsBusy(false);
      onBusyChange(false);
    }
  }

  async function handleConfirm() {
    if (
      resource.pending_file_version_id === null ||
      isBusy ||
      disabled ||
      isPublished
    ) {
      return;
    }

    setError("");
    setSuccess("");
    setIsBusy(true);
    onBusyChange(true);

    try {
      const updated = await confirmFileVersion(
        resource.id,
        resource.pending_file_version_id,
        resource.version
      );

      onChange(updated);

      setSuccess("فایل کتاب با موفقیت تأیید شد.");
    } catch (error) {
      setError(getErrorMessage(error));
    } finally {
      setIsBusy(false);
      onBusyChange(false);
    }
  }

  return (
    <div className="mt-6 rounded-xl border border-gray-200 bg-white p-6">
      <h2 className="mb-4 text-lg font-bold">
        فایل کتاب
      </h2>

      {limits && (
        <p className="mb-4 text-sm text-gray-500">
          فرمت‌های مجاز: PDF و EPUB
          {" | "}
          حداکثر حجم:{" "}
          {limits.max_file_bytes / 1024 / 1024}
          {" مگابایت (MiB)"}
        </p>
      )}

      {!limits && !error && (
        <p role="status" className="text-sm text-gray-500">
          در حال دریافت محدودیت فایل...
        </p>
      )}

      {!isPublished &&
        !hasPendingFile &&
        !hasConfirmedFile && (
          <div className="rounded-lg border-2 border-dashed border-gray-300 p-6">
            <label
              htmlFor="book-file"
              className="mb-3 block text-sm font-medium"
            >
              انتخاب فایل کتاب
            </label>

            <input
              id="book-file"
              type="file"
              accept=".pdf,.epub"
              disabled={isBusy || disabled || !limits}
              onChange={(event) =>
                setFile(event.target.files?.[0] ?? null)
              }
              className="block w-full text-sm"
            />

            {file && (
              <div className="mt-4 text-sm text-gray-600">
                <p>نام فایل: {file.name}</p>

                <p>
                  حجم فایل:{" "}
                  {(file.size / 1024 / 1024).toFixed(2)}
                  {" MiB"}
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={handleUpload}
              disabled={!file || !limits || isBusy || disabled}
              className="mt-5 rounded-lg bg-blue-600 px-4 py-2 text-white disabled:opacity-50"
            >
              {isBusy ? "در حال آپلود..." : "آپلود فایل"}
            </button>
          </div>
        )}

      {(hasPendingFile || hasConfirmedFile) && (
        <div className="rounded-lg border border-gray-200 p-4">
          <div className="space-y-2 text-sm">
            <p>نام فایل: {resource.file_name}</p>

            <p>
              نوع فایل:{" "}
              {resource.file_type?.toUpperCase()}
            </p>

            <p>
              حجم فایل:{" "}
              {((resource.size_bytes ?? 0) / 1024 / 1024)
                .toFixed(2)}
              {" MiB"}
            </p>
          </div>

          {hasPendingFile && (
            <>
              <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
                فایل در انتظار تأیید است.
              </p>

              <button
                type="button"
                onClick={handleConfirm}
                disabled={isBusy || disabled || isPublished}
                className="mt-4 rounded-lg bg-green-600 px-4 py-2 text-white disabled:opacity-50"
              >
                {isBusy
                  ? "در حال تأیید..."
                  : "تأیید فایل"}
              </button>
            </>
          )}

          {hasConfirmedFile && (
            <p className="mt-4 rounded-lg bg-green-50 p-3 text-sm text-green-700">
              فایل کتاب تأیید شده است.
            </p>
          )}

          {resource.processing_status === "pending" && (
            <p className="mt-3 text-sm text-gray-500">
              پردازش فایل در انتظار انجام است.
            </p>
          )}
        </div>
      )}

      {error && (
        <div className="mt-4 rounded-lg bg-red-50 p-3">
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>

          {!limits && (
            <button
              type="button"
              onClick={() => {
                setError("");
                setAttempt((previous) => previous + 1);
              }}
              className="mt-2 text-sm text-blue-600"
            >
              تلاش مجدد
            </button>
          )}
        </div>
      )}

      {success && (
        <p
          role="status"
          className="mt-4 rounded-lg bg-green-50 p-3 text-sm text-green-700"
        >
          {success}
        </p>
      )}
    </div>
  );
}
