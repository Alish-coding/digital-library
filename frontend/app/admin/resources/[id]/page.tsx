"use client";

import Link from "next/link";
import ResourceFilePanel from "../../../../components/admin/ResourceFilePanel";
import ResourcePublishPanel from "../../../../components/admin/ResourcePublishPanel";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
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

import type { DraftInput } from "../../../../types/draft";
import { getApiErrorCode } from "../../../../lib/api-client";

const inputClass =
  "w-full rounded-lg border border-gray-300 bg-white p-3 outline-none focus:border-blue-500 disabled:bg-gray-50";

const labelClass =
  "mb-2 block text-sm font-medium";

function ResourceDetails() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);

  const [resource, setResource] =
    useState<AdminResource | null>(null);

  const [options, setOptions] =
    useState<DraftOptions | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isFileBusy, setIsFileBusy] = useState(false);
  const [isPublishBusy, setIsPublishBusy] = useState(false);

  const [error, setError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [success, setSuccess] = useState("");
  const [hasConflict, setHasConflict] = useState(false);

  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let isActive = true;

    Promise.all([
      getManagedResource(id),
      getDraftOptions(),
    ])
      .then(([book, catalog]) => {
        if (isActive) {
          setResource(book);
          setOptions(catalog);
        }
      })
      .catch(() => {
        if (isActive) {
          setError("دریافت اطلاعات کتاب ناموفق بود.");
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

    const formData = new FormData(event.currentTarget);

    function getValue(name: string) {
      return String(formData.get(name) ?? "").trim();
    }

    function getNumber(name: string) {
      const value = getValue(name);
      return value ? Number(value) : null;
    }

    const collectionId = getNumber("governing_collection_id");
    const year = getNumber("publication_year");
    const calendar = getValue("calendar");

    if (
      collectionId === null ||
      !options?.collections.some(
        (item) => item.id === collectionId
      )
    ) {
      setSaveError("لطفاً مجموعه کتاب را انتخاب کنید.");
      return;
    }

    if (
      (year !== null && !calendar) ||
      (year === null && calendar)
    ) {
      setSaveError(
        "سال انتشار و نوع تقویم باید با هم وارد شوند."
      );
      return;
    }

    if (
      year !== null &&
      (!Number.isSafeInteger(year) || year < 1)
    ) {
      setSaveError("سال انتشار معتبر نیست.");
      return;
    }

    const input: DraftInput = {
      governing_collection_id: collectionId,

      title: getValue("title") || null,
      language: getValue("language") || null,

      author_ids: formData.getAll("author_ids").map(Number),
      publisher_id: getNumber("publisher_id"),
      category_id: getNumber("category_id"),
      tag_ids: formData.getAll("tag_ids").map(Number),

      publication_year: year,

      calendar:
        calendar === "jalali" || calendar === "gregorian"
          ? calendar
          : null,

      isbn: getValue("isbn") || null,
      description: getValue("description"),

      keywords: getValue("keywords")
        .split(/[,،]/)
        .map((item) => item.trim())
        .filter(Boolean),
    };

    setIsSaving(true);

    try {
      const updated = await updateResource(id, {
        ...input,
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
        setSaveError("ذخیره تغییرات ناموفق بود.");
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

  if (error || !resource || !options) {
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

      <form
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
            <label htmlFor="title" className={labelClass}>
              عنوان کتاب
            </label>

            <input
              id="title"
              name="title"
              defaultValue={resource.title ?? ""}
              maxLength={500}
              className={inputClass}
            />
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            <div>
              <label htmlFor="collection" className={labelClass}>
                مجموعه کتاب *
              </label>

              <select
                id="collection"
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
              <label htmlFor="language" className={labelClass}>
                زبان
              </label>

              <input
                id="language"
                name="language"
                list="language-options"
                defaultValue={resource.language ?? ""}
                maxLength={12}
                className={inputClass}
              />

              <datalist id="language-options">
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
              <label htmlFor="category" className={labelClass}>
                دسته‌بندی
              </label>

              <select
                id="category"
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
              <label htmlFor="publisher" className={labelClass}>
                ناشر
              </label>

              <select
                id="publisher"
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
                  htmlFor="publication-year"
                  className={labelClass}
                >
                  سال انتشار
                </label>

                <input
                  id="publication-year"
                  name="publication_year"
                  type="number"
                  min={1}
                  step={1}
                  defaultValue={resource.publication_year ?? ""}
                  className={inputClass}
                />
              </div>

              <div>
                <label htmlFor="calendar" className={labelClass}>
                  نوع تقویم
                </label>

                <select
                  id="calendar"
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
            <label htmlFor="isbn" className={labelClass}>
              شابک
            </label>

            <input
              id="isbn"
              name="isbn"
              dir="ltr"
              maxLength={32}
              defaultValue={resource.isbn ?? ""}
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="keywords" className={labelClass}>
              کلمات کلیدی
            </label>

            <input
              id="keywords"
              name="keywords"
              defaultValue={resource.keywords.join("، ")}
              className={inputClass}
            />
          </div>

          <div>
            <label
              htmlFor="description"
              className={labelClass}
            >
              توضیحات کتاب
            </label>

            <textarea
              id="description"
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
      </form>

      <ResourceFilePanel
        key={`file-${resource.id}`}
        resource={resource}
        onChange={setResource}
        onBusyChange={setIsFileBusy}
        disabled={isSaving || hasConflict || isPublishBusy}
      />

      <ResourcePublishPanel
        key={`publish-${resource.id}`}
        resource={resource}
        onChange={setResource}
        onBusyChange={setIsPublishBusy}
        onConflict={() => setHasConflict(true)}
        onReload={handleReload}
        disabled={isSaving || isFileBusy || hasConflict}
      />
    </section>
  );
}

export default function ResourceDetailsPage() {
  return (
    <Suspense fallback={<p>در حال بارگذاری...</p>}>
      <ResourceDetails />
    </Suspense>
  );
}
