
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

import {
  createResource,
  getDraftOptions,
} from "../../../../lib/admin-api";

import type {
  AdminResource,
  DraftOptions,
} from "../../../../types/admin";

import type { DraftInput } from "../../../../types/draft";

const inputClass =
  "w-full rounded-lg border border-gray-300 bg-white p-3 outline-none focus:border-blue-500 disabled:bg-gray-50";

const labelClass =
  "mb-2 block text-sm font-medium";

export default function NewResourcePage() {
  const [options, setOptions] =
    useState<DraftOptions | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [attempt, setAttempt] = useState(0);

  const [savedResource, setSavedResource] =
    useState<AdminResource | null>(null);

  useEffect(() => {
    let isActive = true;

    getDraftOptions()
      .then((response) => {
        if (isActive) {
          setOptions(response);
        }
      })
      .catch(() => {
        if (isActive) {
          setError("دریافت اطلاعات فرم ناموفق بود.");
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
  }, [attempt]);

  function handleRetry() {
    setError(null);
    setIsLoading(true);
    setAttempt((previous) => previous + 1);
  }

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (isSaving || savedResource || !options) {
      return;
    }

    setSaveError(null);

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
      !options.collections.some(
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

    if (
      calendar &&
      calendar !== "jalali" &&
      calendar !== "gregorian"
    ) {
      setSaveError("نوع تقویم معتبر نیست.");
      return;
    }

    const input: DraftInput = {
      governing_collection_id: collectionId,

      title: getValue("title") || null,
      language: getValue("language") || null,

      author_ids: formData
        .getAll("author_ids")
        .map(Number),

      publisher_id: getNumber("publisher_id"),
      category_id: getNumber("category_id"),

      tag_ids: formData
        .getAll("tag_ids")
        .map(Number),

      publication_year: year,

      calendar:
        calendar === "jalali" ||
        calendar === "gregorian"
          ? calendar
          : null,

      isbn: getValue("isbn") || null,

      keywords: getValue("keywords")
        .split(/[,،]/)
        .map((item) => item.trim())
        .filter(Boolean),

      description: getValue("description"),
    };

    setIsSaving(true);

    try {
      const resource = await createResource(input);
      setSavedResource(resource);
    } catch {
      setSaveError(
        "ذخیره کتاب ناموفق بود. لطفاً دوباره تلاش کنید."
      );
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold">
          افزودن کتاب جدید
        </h1>

        <Link
          href="/admin/resources"
          className="text-sm text-blue-600 hover:underline"
        >
          بازگشت به فهرست
        </Link>
      </div>

      {isLoading && (
        <p role="status" className="mb-4 text-gray-500">
          در حال دریافت اطلاعات فرم...
        </p>
      )}

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4">
          <p role="alert" className="text-red-600">
            {error}
          </p>

          <button
            type="button"
            onClick={handleRetry}
            className="mt-2 text-blue-600"
          >
            تلاش مجدد
          </button>
        </div>
      )}

      {savedResource && (
        <div
          role="status"
          className="mb-6 rounded-xl border border-green-200 bg-green-50 p-5"
        >
          <h2 className="font-bold text-green-800">
            پیش‌نویس کتاب با موفقیت ذخیره شد.
          </h2>

          <p className="mt-2 text-sm text-green-700">
            شناسه کتاب: {savedResource.id}
          </p>

          {savedResource.warnings.map((warning, index) => (
            <p
              key={index}
              className="mt-2 text-sm text-amber-800"
            >
              {warning}
            </p>
          ))}

          <Link
            href="/admin/resources"
            className="mt-4 inline-block text-blue-600 hover:underline"
          >
            مشاهده فهرست کتاب‌ها
          </Link>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-gray-200 bg-white p-6"
      >
        <fieldset
          disabled={
            isLoading ||
            isSaving ||
            !!error ||
            !!savedResource
          }
          className="space-y-6"
        >
          <h2 className="text-lg font-bold">
            اطلاعات اولیه کتاب
          </h2>

          <div>
            <label htmlFor="title" className={labelClass}>
              عنوان کتاب
            </label>

            <input
              id="title"
              name="title"
              type="text"
              maxLength={500}
              placeholder="عنوان کتاب را وارد کنید"
              className={inputClass}
            />
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            <div>
              <label
                htmlFor="collection"
                className={labelClass}
              >
                مجموعه کتاب *
              </label>

              <select
                id="collection"
                name="governing_collection_id"
                defaultValue=""
                required
                disabled={!options?.collections.length}
                className={inputClass}
              >
                <option value="">انتخاب مجموعه</option>

                {options?.collections.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>

              {options?.collections.length === 0 && (
                <p className="mt-2 text-sm text-gray-500">
                  مجموعه‌ای در دسترس نیست.
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="language"
                className={labelClass}
              >
                زبان
              </label>

              <select
                id="language"
                name="language"
                defaultValue=""
                className={inputClass}
              >
                <option value="">انتخاب زبان</option>
                <option value="fa">فارسی</option>
                <option value="en">انگلیسی</option>
                <option value="ar">عربی</option>
              </select>
            </div>
          </div>

          <fieldset>
            <legend className={labelClass}>
              نویسندگان
            </legend>

            <div className="space-y-3 rounded-lg border border-gray-300 p-4">
              {options?.authors.map((item) => (
                <label
                  key={item.id}
                  className="flex items-center gap-2 text-sm"
                >
                  <input
                    type="checkbox"
                    name="author_ids"
                    value={item.id}
                  />

                  {item.name}
                </label>
              ))}

              {options?.authors.length === 0 && (
                <p className="text-sm text-gray-500">
                  نویسنده‌ای در دسترس نیست.
                </p>
              )}
            </div>
          </fieldset>

          <div className="grid gap-6 md:grid-cols-2">
            <div>
              <label
                htmlFor="category"
                className={labelClass}
              >
                دسته‌بندی
              </label>

              <select
                id="category"
                name="category_id"
                defaultValue=""
                disabled={!options?.categories.length}
                className={inputClass}
              >
                <option value="">انتخاب دسته‌بندی</option>

                {options?.categories.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="publisher"
                className={labelClass}
              >
                ناشر
              </label>

              <select
                id="publisher"
                name="publisher_id"
                defaultValue=""
                disabled={!options?.publishers.length}
                className={inputClass}
              >
                <option value="">انتخاب ناشر</option>

                {options?.publishers.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>

              {options?.publishers.length === 0 && (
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
              {options?.tags.map((item) => (
                <label
                  key={item.id}
                  className="flex items-center gap-2 text-sm"
                >
                  <input
                    type="checkbox"
                    name="tag_ids"
                    value={item.id}
                  />

                  {item.name}
                </label>
              ))}

              {options?.tags.length === 0 && (
                <p className="text-sm text-gray-500">
                  برچسبی در دسترس نیست.
                </p>
              )}
            </div>
          </fieldset>

          <div className="border-t border-gray-200 pt-6">
            <h2 className="mb-6 text-lg font-bold">
              اطلاعات انتشار کتاب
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
                  placeholder="مثلاً 1403"
                  className={inputClass}
                />
              </div>

              <div>
                <label
                  htmlFor="calendar"
                  className={labelClass}
                >
                  نوع تقویم
                </label>

                <select
                  id="calendar"
                  name="calendar"
                  defaultValue=""
                  className={inputClass}
                >
                  <option value="">انتخاب تقویم</option>
                  <option value="jalali">شمسی</option>
                  <option value="gregorian">میلادی</option>
                </select>
              </div>
            </div>

            <p className="mt-3 text-xs text-gray-500">
              سال انتشار و نوع تقویم باید با هم وارد شوند.
            </p>
          </div>

          <div>
            <label htmlFor="isbn" className={labelClass}>
              شابک (ISBN)
            </label>

            <input
              id="isbn"
              name="isbn"
              type="text"
              dir="ltr"
              maxLength={32}
              placeholder="ISBN"
              className={inputClass}
            />
          </div>

          <div>
            <label
              htmlFor="keywords"
              className={labelClass}
            >
              کلمات کلیدی
            </label>

            <input
              id="keywords"
              name="keywords"
              type="text"
              placeholder="تاریخ، ایران، فرهنگ"
              className={inputClass}
            />

            <p className="mt-2 text-xs text-gray-500">
              کلمات کلیدی را با ویرگول جدا کنید.
            </p>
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
              placeholder="توضیحات مربوط به کتاب را وارد کنید..."
              className={inputClass}
            />
          </div>
        </fieldset>

        {saveError && (
          <p
            role="alert"
            className="mt-6 rounded-lg bg-red-50 p-4 text-sm text-red-600"
          >
            {saveError}
          </p>
        )}

        <div className="mt-8 flex gap-3 border-t border-gray-200 pt-6">
          <button
            type="submit"
            disabled={
              isLoading ||
              isSaving ||
              !!error ||
              !!savedResource ||
              !options?.collections.length
            }
            className="rounded-lg bg-blue-600 px-5 py-3 text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSaving
              ? "در حال ذخیره..."
              : "ذخیره پیش‌نویس"}
          </button>

          <Link
            href="/admin/resources"
            className="rounded-lg border border-gray-300 px-5 py-3"
          >
            {savedResource ? "بازگشت به فهرست" : "انصراف"}
          </Link>
        </div>
      </form>
    </section>
  );
}
