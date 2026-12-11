
"use client";

import { useRef, useState } from "react";

import {
  publishResource,
  getPublicationErrors,
  getManagedResource,
} from "../../lib/admin-api";

import type { AdminResource } from "../../types/admin";
import { getApiErrorCode } from "../../lib/api-client";

interface ResourcePublishPanelProps {
  resource: AdminResource;
  onChange: (resource: AdminResource) => void;
  onBusyChange: (busy: boolean) => void;
  onConflict: () => void;
  onReload: () => void;
  disabled?: boolean;
}

interface PublishIntent {
  resourceId: number;
  version: number;
  key: string;
}

export default function ResourcePublishPanel({
  resource,
  onChange,
  onBusyChange,
  onConflict,
  onReload,
  disabled = false,
}: ResourcePublishPanelProps) {
  const [isPublishing, setIsPublishing] = useState(false);
  const [error, setError] = useState("");
  const [hasConflict, setHasConflict] = useState(false);
  const [latestVersion, setLatestVersion] =
    useState<number | null>(null);

  const intent = useRef<PublishIntent | null>(null);

  const isPublished = resource.status === "published";

  const errors = getPublicationErrors(resource);

  const canPublish =
    !isPublished &&
    errors.length === 0 &&
    !isPublishing &&
    !disabled &&
    !hasConflict;

  async function handlePublish() {
    if (!canPublish) {
      return;
    }

    if (
      !intent.current ||
      intent.current.resourceId !== resource.id ||
      intent.current.version !== resource.version
    ) {
      const confirmed = window.confirm(
        "آخرین اطلاعات ذخیره‌شده کتاب منتشر خواهد شد. تغییرات ذخیره‌نشده منتشر نمی‌شوند و پس از انتشار امکان ویرایش وجود ندارد. ادامه می‌دهید؟"
      );

      if (!confirmed) {
        return;
      }

      intent.current = {
        resourceId: resource.id,
        version: resource.version,
        key: crypto.randomUUID(),
      };
    }

    const currentIntent = intent.current;

    setError("");
    setIsPublishing(true);
    onBusyChange(true);

    try {
      const updated = await publishResource(
        currentIntent.resourceId,
        currentIntent.version,
        currentIntent.key
      );

      onChange(updated);
      intent.current = null;
    } catch (error) {
      const code = getApiErrorCode(error);

      if (
        code === "STALE_VERSION" ||
        code === "IDEMPOTENCY_CONFLICT" ||
        code === "INVALID_STATE"
      ) {
        setHasConflict(true);
        onConflict();

        setError(
          "وضعیت یا نسخه کتاب تغییر کرده است. آخرین اطلاعات را دریافت و دوباره بررسی کنید."
        );

        try {
          const latest = await getManagedResource(
            resource.id
          );

          setLatestVersion(latest.version);
        } catch {
          setLatestVersion(null);
        }
      } else if (code === "INVALID_INPUT") {
        setError(
          "اطلاعات کتاب برای انتشار کامل نیست."
        );

        intent.current = null;
      } else {
        setError(
          "انتشار ناموفق بود. لطفاً دوباره تلاش کنید."
        );
      }
    } finally {
      setIsPublishing(false);
      onBusyChange(false);
    }
  }

  return (
    <section className="mt-6 rounded-xl border border-gray-200 bg-white p-6">
      <h2 className="mb-4 text-lg font-bold">
        انتشار کتاب
      </h2>

      {isPublished ? (
        <div
          role="status"
          className="rounded-lg border border-green-200 bg-green-50 p-4"
        >
          <p className="font-medium text-green-700">
            کتاب با موفقیت منتشر شده است.
          </p>

          <p className="mt-2 text-sm text-green-600">
            نسخه فعلی: {resource.version}
          </p>
        </div>
      ) : (
        <>
          <p className="mb-4 text-sm text-gray-500">
            قبل از انتشار، اطلاعات کتاب و فایل آن را
            بررسی و تغییرات خود را ذخیره کنید.
          </p>

          {errors.length > 0 ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
              <p className="mb-3 font-medium text-amber-800">
                موارد موردنیاز برای انتشار:
              </p>

              <ul className="list-inside list-disc space-y-2 text-sm text-amber-700">
                {errors.map((message) => (
                  <li key={message}>
                    {message}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="rounded-lg bg-green-50 p-4 text-sm text-green-700">
              تمام شرایط لازم برای انتشار کتاب فراهم است.
            </div>
          )}

          {error && (
            <div className="mt-4 rounded-lg bg-red-50 p-4">
              <p
                role="alert"
                className="text-sm text-red-600"
              >
                {error}
              </p>

              {hasConflict && latestVersion !== null && (
                <p className="mt-2 text-sm text-gray-600">
                  آخرین نسخه کتاب: {latestVersion}
                </p>
              )}
            </div>
          )}

          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handlePublish}
              disabled={!canPublish}
              className="rounded-lg bg-green-600 px-5 py-3 text-white hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isPublishing
                ? "در حال انتشار..."
                : error && !hasConflict
                  ? "تلاش مجدد"
                  : "انتشار کتاب"}
            </button>

            {hasConflict && (
              <button
                type="button"
                onClick={onReload}
                disabled={isPublishing}
                className="rounded-lg border border-gray-300 px-5 py-3"
              >
                دریافت آخرین نسخه
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
