
"use client";

import { useState } from "react";
import { useAccountPermissions } from "./AccountPermissions";

import {
  publishResource,
  getManagedResource,
} from "../../lib/admin-api";

import type { AdminResource, DraftOptions } from "../../types/admin";
import { ApiError, getApiErrorCode, getPanelErrorMessage } from "../../lib/api-client";
import { getPublicationErrors } from "../../lib/resource-publication";

interface ResourcePublishPanelProps {
  resource: AdminResource;
  categories?: DraftOptions["categories"];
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
  categories,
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

  const [intent, setIntent] = useState<PublishIntent | null>(null);

  const hasPublishPermission = useAccountPermissions()?.includes("resources.publish_resource") ?? false;
  const isPublished = resource.status === "published";

  const errors = getPublicationErrors(resource, categories);

  const canPublish =
    hasPublishPermission &&
    !isPublished &&
    errors.length === 0 &&
    !isPublishing &&
    !disabled &&
    !hasConflict;

  async function handlePublish() {
    if (!canPublish) {
      return;
    }

    let currentIntent = intent;
    if (
      !currentIntent ||
      currentIntent.resourceId !== resource.id ||
      currentIntent.version !== resource.version
    ) {
      const confirmed = window.confirm(
        "آخرین اطلاعات ذخیره‌شده کتاب منتشر خواهد شد. تغییرات ذخیره‌نشده منتشر نمی‌شوند و پس از انتشار امکان ویرایش وجود ندارد. ادامه می‌دهید؟"
      );

      if (!confirmed) {
        return;
      }

      currentIntent = {
        resourceId: resource.id,
        version: resource.version,
        key: crypto.randomUUID(),
      };
      setIntent(currentIntent);
    }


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
      setIntent(null);
    } catch (error) {
      const code = getApiErrorCode(error);

      if (
        (error instanceof ApiError && error.status === 409) ||
        code === "STALE_VERSION" ||
        code === "IDEMPOTENCY_CONFLICT" ||
        code === "INVALID_STATE"
      ) {
        setHasConflict(true);
        setIntent(null);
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
        setError(getPanelErrorMessage(error, "اطلاعات کتاب برای انتشار کامل نیست."));

        setIntent(null);
      } else {
        setError(getPanelErrorMessage(error, "انتشار ناموفق بود. لطفاً دوباره تلاش کنید."));
      }
    } finally {
      setIsPublishing(false);
      onBusyChange(false);
    }
  }

  if (!isPublished && !hasPublishPermission) return null;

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
                : error && !hasConflict && intent?.version === resource.version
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
