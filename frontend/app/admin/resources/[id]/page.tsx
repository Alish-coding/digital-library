"use client";

import Link from "next/link";
import ResourceFilePanel from "../../../../components/admin/ResourceFilePanel";
import ResourcePublishPanel from "../../../../components/admin/ResourcePublishPanel";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useId, useState } from "react";
import type { FormEvent } from "react";

import {
  getManagedResource,
  getDraftOptions,
  updateResource,
} from "../../../../lib/admin-api";

import type {
  AdminResource,
  DraftOptions,
} from "../../../../types/admin";

import { getDraftChanges, readDraftForm } from "../../../../lib/draft-form";
import { getApiErrorCode, getPanelErrorMessage } from "../../../../lib/api-client";

const inputClass =
  "w-full rounded-lg border border-gray-300 bg-white p-3 outline-none focus:border-blue-500 disabled:bg-gray-50";

const labelClass =
  "mb-2 block text-sm font-medium";

function ResourceDetails({ id }: { id: number }) {
  const fieldId = useId();
  const [resource, setResource] =
    useState<AdminResource | null>(null);

  const [options, setOptions] =
    useState<DraftOptions | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isFileBusy, setIsFileBusy] = useState(false);
  const [isPublishBusy, setIsPublishBusy] = useState(false);

  const [error, setError] = useState("");
  const [catalogError, setCatalogError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [success, setSuccess] = useState("");
  const [hasConflict, setHasConflict] = useState(false);

  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let isActive = true;

    Promise.all([
      getManagedResource(id),
      getDraftOptions().catch((error: unknown) => {
        if (isActive) {
          setCatalogError(getPanelErrorMessage(error, "دریافت گزینه‌های ویرایش ناموفق بود."));
        }
        return null;
      }),
    ])
      .then(([book, catalog]) => {
        if (isActive) {
          setResource(book);
          setOptions(catalog);
        }
      })
      .catch((error: unknown) => {
        if (isActive) {
          setError(getPanelErrorMessage(error, "دریافت اطلاعات کتاب ناموفق بود."));
        }
      })
      .finally(() => {
        if (isActive) {
          setIsLoading(false);
        }
      });

    return () => {
      isActive = false;
    };
  }, [id, attempt]);

  function handleReload() {
    if (isSaving || isFileBusy || isPublishBusy) {
      return;
    }

    if (
      hasConflict &&
      !window.confirm(
        "با دریافت نسخه جدید، تغییرات ذخیره‌نشده حذف می‌شوند. ادامه می‌دهید؟"
      )
    ) {
      return;
    }

    setError("");
    setCatalogError("");
    setSaveError("");
    setSuccess("");
    setHasConflict(false);
    setIsLoading(true);
    setResource(null);
    setAttempt((previous) => previous + 1);
  }

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (
      !resource ||
      !options ||
      resource.status !== "draft" ||
      isSaving ||
      isFileBusy ||
      isPublishBusy ||
      hasConflict
    ) {
      return;
    }

    setSaveError("");
    setSuccess("");

    const parsed = readDraftForm(new FormData(event.currentTarget), options);
    if (!parsed.input) {
      setSaveError(parsed.error);
      return;
    }

    const changes = getDraftChanges(parsed.input, resource);
    if (Object.keys(changes).length === 0) {
      setSuccess("تغییری برای ذخیره وجود ندارد.");
      return;
    }

    setIsSaving(true);

    try {
      const updated = await updateResource(id, {
        ...changes,
        expected_version: resource.version,
      });

      setResource(updated);
      setSuccess("تغییرات کتاب با موفقیت ذخیره شد.");
    } catch (error) {
      if (getApiErrorCode(error) === "STALE_VERSION") {
        setHasConflict(true);

        setSaveError(
          "نسخه کتاب تغییر کرده است. قبل از ذخیره مجدد، آخرین نسخه را دریافت کنید."
        );
      } else {
        setSaveError(getPanelErrorMessage(error, "ذخیره تغییرات ناموفق بود."));
      }
    } finally {
      setIsSaving(false);
    }
  }

  if (isLoading) {
    return (
      <p role="status" className="text-gray-500">
        در حال دریافت اطلاعات کتاب...
      </p>
    );
  }

  if (error || !resource) {
    return (
      <div className="rounded-xl border bg-white p-6">
        <p role="alert" className="text-red-600">
          {error || "کتاب یافت نشد."}
        </p>

        <button
          type="button"
          onClick={handleReload}
          className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-white"
        >
          تلاش مجدد
        </button>

        <Link
          href="/admin/resources"
          className="mr-4 text-blue-600"
        >
          بازگشت به فهرست
        </Link>
      </div>
    );
  }

  const isPublished = resource.status === "published";

  return (
    <section>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold">
          جزئیات و ویرایش کتاب
        </h1>

        <Link
          href="/admin/resources"
          className="text-blue-600 hover:underline"
        >
          بازگشت به فهرست
        </Link>
      </div>

      <div className="mb-6 rounded-xl border border-gray-200 bg-white p-6">
        <h2 className="mb-4 text-xl font-bold">
          {resource.title || "کتاب بدون عنوان"}
        </h2>

        <div className="grid gap-4 text-sm md:grid-cols-3">
          <p>شناسه کتاب: {resource.id}</p>

          <p>نسخه: {resource.version}</p>

          <p>
            وضعیت:{" "}
            {isPublished ? "منتشر شده" : "پیش‌نویس"}
          </p>

          <p>
            نوع فایل:{" "}
            {resource.file_type?.toUpperCase() || "بدون فایل"}
          </p>

          <p>
            نام فایل: {resource.file_name || "بدون فایل"}
          </p>
        </div>
      </div>

      {resource.warnings.map((warning, index) => (
        <p
          key={index}
          className="mb-4 rounded-lg bg-amber-50 p-4 text-sm text-amber-800"
        >
          {warning}
        </p>
      ))}

      {isPublished && (
        <p className="mb-4 rounded-lg bg-gray-100 p-4">
          کتاب منتشر شده است و امکان ویرایش آن وجود ندارد.
        </p>
      )}

      {success && (
        <p
          role="status"
          className="mb-4 rounded-lg bg-green-50 p-4 text-green-700"
        >
          {success}
        </p>
      )}

      {catalogError && (
        <div className="mb-4 rounded-lg bg-red-50 p-4">
          <p role="alert" className="text-red-600">{catalogError}</p>
          <button type="button" onClick={handleReload} className="mt-2 text-blue-600">
            دریافت دوباره گزینه‌های ویرایش
          </button>
        </div>
      )}

      {options && <form
        key={`${resource.id}-${attempt}-${resource.status}`}
        onSubmit={handleSubmit}
        className="rounded-xl border border-gray-200 bg-white p-6"
      >
        <fieldset
          disabled={isSaving || isPublished || isFileBusy || isPublishBusy}
          className="space-y-6"
        >
          <h2 className="text-lg font-bold">
            اطلاعات کتاب
          </h2>

          <div>
            <label htmlFor={`${fieldId}-title`} className={labelClass}>
              عنوان کتاب
            </label>

            <input
              id={`${fieldId}-title`}
              name="title"
              defaultValue={resource.title ?? ""}
              maxLength={500}
              className={inputClass}
            />
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            <div>
              <label htmlFor={`${fieldId}-collection`} className={labelClass}>
                مجموعه کتاب *
              </label>

              <select
                id={`${fieldId}-collection`}
                name="governing_collection_id"
                defaultValue={resource.governing_collection_id}
                required
                className={inputClass}
              >
                <option value="">انتخاب مجموعه</option>

                {options.collections.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor={`${fieldId}-language`} className={labelClass}>
                زبان
              </label>

              <input
                id={`${fieldId}-language`}
                name="language"
                list={`${fieldId}-language-options`}
                defaultValue={resource.language ?? ""}
                maxLength={12}
                className={inputClass}
              />

              <datalist id={`${fieldId}-language-options`}>
                <option value="fa">فارسی</option>
                <option value="en">انگلیسی</option>
                <option value="ar">عربی</option>
              </datalist>
            </div>
          </div>

          <fieldset>
            <legend className={labelClass}>
              نویسندگان
            </legend>

            <div className="space-y-3 rounded-lg border border-gray-300 p-4">
              {options.authors.map((item) => (
                <label
                  key={item.id}
                  className="flex items-center gap-2 text-sm"
                >
                  <input
                    type="checkbox"
                    name="author_ids"
                    value={item.id}
                    defaultChecked={
                      resource.author_ids.includes(item.id)
                    }
                  />

                  {item.name}
                </label>
              ))}

              {options.authors.length === 0 && (
                <p className="text-gray-500">
                  نویسنده‌ای در دسترس نیست.
                </p>
              )}
            </div>
          </fieldset>

          <div className="grid gap-6 md:grid-cols-2">
            <div>
              <label htmlFor={`${fieldId}-category`} className={labelClass}>
                دسته‌بندی
              </label>

              <select
                id={`${fieldId}-category`}
                name="category_id"
                defaultValue={resource.category_id ?? ""}
                className={inputClass}
              >
                <option value="">انتخاب دسته‌بندی</option>

                {options.categories.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor={`${fieldId}-publisher`} className={labelClass}>
                ناشر
              </label>

              <select
                id={`${fieldId}-publisher`}
                name="publisher_id"
                defaultValue={resource.publisher_id ?? ""}
                className={inputClass}
              >
                <option value="">انتخاب ناشر</option>

                {options.publishers.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>

              {options.publishers.length === 0 && (
                <p className="mt-2 text-sm text-gray-500">
                  ناشری در دسترس نیست.
                </p>
              )}
            </div>
          </div>

          <fieldset>
            <legend className={labelClass}>
              برچسب‌ها
            </legend>

            <div className="space-y-3 rounded-lg border border-gray-300 p-4">
              {options.tags.map((item) => (
                <label
                  key={item.id}
                  className="flex items-center gap-2 text-sm"
                >
                  <input
                    type="checkbox"
                    name="tag_ids"
                    value={item.id}
                    defaultChecked={
                      resource.tag_ids.includes(item.id)
                    }
                  />

                  {item.name}
                </label>
              ))}

              {options.tags.length === 0 && (
                <p className="text-sm text-gray-500">
                  برچسبی در دسترس نیست.
                </p>
              )}
            </div>
          </fieldset>

          <div className="border-t border-gray-200 pt-6">
            <h2 className="mb-6 text-lg font-bold">
              اطلاعات انتشار
            </h2>

            <div className="grid gap-6 md:grid-cols-2">
              <div>
                <label
                  htmlFor={`${fieldId}-publication-year`}
                  className={labelClass}
                >
                  سال انتشار
                </label>

                <input
                  id={`${fieldId}-publication-year`}
                  name="publication_year"
                  type="number"
                  min={1}
                  step={1}
                  defaultValue={resource.publication_year ?? ""}
                  className={inputClass}
                />
              </div>

              <div>
                <label htmlFor={`${fieldId}-calendar`} className={labelClass}>
                  نوع تقویم
                </label>

                <select
                  id={`${fieldId}-calendar`}
                  name="calendar"
                  defaultValue={resource.calendar ?? ""}
                  className={inputClass}
                >
                  <option value="">انتخاب تقویم</option>
                  <option value="jalali">شمسی</option>
                  <option value="gregorian">میلادی</option>
                </select>
              </div>
            </div>
          </div>

          <div>
            <label htmlFor={`${fieldId}-isbn`} className={labelClass}>
              شابک
            </label>

            <input
              id={`${fieldId}-isbn`}
              name="isbn"
              dir="ltr"
              maxLength={32}
              defaultValue={resource.isbn ?? ""}
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor={`${fieldId}-keywords`} className={labelClass}>
              کلمات کلیدی
            </label>

            <input
              id={`${fieldId}-keywords`}
              name="keywords"
              defaultValue={resource.keywords.join("، ")}
              className={inputClass}
            />
          </div>

          <div>
            <label
              htmlFor={`${fieldId}-description`}
              className={labelClass}
            >
              توضیحات کتاب
            </label>

            <textarea
              id={`${fieldId}-description`}
              name="description"
              rows={5}
              defaultValue={resource.description ?? ""}
              className={inputClass}
            />
          </div>
        </fieldset>

        {saveError && (
          <p
            role="alert"
            className="mt-6 rounded-lg bg-red-50 p-4 text-red-600"
          >
            {saveError}
          </p>
        )}

        <div className="mt-8 flex gap-3 border-t border-gray-200 pt-6">
          {!isPublished && (
            <button
              type="submit"
              disabled={isSaving || hasConflict || isFileBusy || isPublishBusy}
              className="rounded-lg bg-blue-600 px-5 py-3 text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {isSaving
                ? "در حال ذخیره..."
                : "ذخیره تغییرات"}
            </button>
          )}

          {hasConflict && (
            <button
              type="button"
              onClick={handleReload}
              className="rounded-lg border border-gray-300 px-5 py-3"
            >
              دریافت آخرین نسخه
            </button>
          )}

          <Link
            href="/admin/resources"
            className="rounded-lg border border-gray-300 px-5 py-3"
          >
            بازگشت
          </Link>
        </div>
      </form>}

      <ResourceFilePanel
        key={`file-${resource.id}`}
        resource={resource}
        onChange={setResource}
        onBusyChange={setIsFileBusy}
        onConflict={() => setHasConflict(true)}
        disabled={isSaving || hasConflict || isPublishBusy}
      />

      <ResourcePublishPanel
        key={`publish-${resource.id}`}
        resource={resource}
        categories={options?.categories}
        onChange={setResource}
        onBusyChange={setIsPublishBusy}
        onConflict={() => setHasConflict(true)}
        onReload={handleReload}
        disabled={isSaving || isFileBusy || hasConflict}
      />
    </section>
  );
}

function ResourceRoute() {
  const { id } = useParams<{ id: string }>();
  const resourceId = Number(id);
  if (!/^\d+$/.test(id) || !Number.isSafeInteger(resourceId) || resourceId < 1) {
    return <p role="alert">کتاب موردنظر پیدا نشد.</p>;
  }
  return <ResourceDetails key={resourceId} id={resourceId} />;
}

export default function ResourceDetailsPage() {
  return (
    <Suspense fallback={<p>در حال بارگذاری...</p>}>
      <ResourceRoute />
    </Suspense>
  );
}
