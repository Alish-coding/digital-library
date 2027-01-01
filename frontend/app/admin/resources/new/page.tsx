
"use client";

import Link from "next/link";
import { useAccountPermissions } from "../../../../components/admin/AccountPermissions";
import { useEffect, useId, useState } from "react";
import type { FormEvent } from "react";

import {
  createResource,
  getDraftOptions,
} from "../../../../lib/admin-api";

import type {
  AdminResource,
  DraftOptions,
} from "../../../../types/admin";

import { getPanelErrorMessage } from "../../../../lib/api-client";
import { readDraftForm } from "../../../../lib/draft-form";

const inputClass =
  "w-full rounded-lg border border-gray-300 bg-white p-3 outline-none focus:border-blue-500 disabled:bg-gray-50";

const labelClass =
  "mb-2 block text-sm font-medium";

export default function NewResourcePage() {
  const fieldId = useId();
  const permissions = useAccountPermissions();
  const canAddBook = permissions?.includes("resources.add_resource") ?? false;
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
    if (!canAddBook) return;

    let isActive = true;

    getDraftOptions()
      .then((response) => {
        if (isActive) {
          setOptions(response);
        }
      })
      .catch((error: unknown) => {
        if (isActive) {
          setError(getPanelErrorMessage(error, "دریافت اطلاعات فرم ناموفق بود."));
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
  }, [attempt, canAddBook]);

  function handleRetry() {
    setError(null);
    setIsLoading(true);
    setAttempt((previous) => previous + 1);
  }

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (!canAddBook || isSaving || savedResource || !options) {
      return;
    }

    setSaveError(null);

    const parsed = readDraftForm(new FormData(event.currentTarget), options);
    if (!parsed.input) {
      setSaveError(parsed.error);
      return;
    }

    setIsSaving(true);

    try {
      const resource = await createResource(parsed.input);
      setSavedResource(resource);
    } catch (error) {
      setSaveError(getPanelErrorMessage(
        error,
        "ذخیره کتاب ناموفق بود. لطفاً دوباره تلاش کنید.",
      ));
    } finally {
      setIsSaving(false);
    }
  }

  if (permissions === null) {
    return <p role="status">در حال بررسی مجوزهای حساب...</p>;
  }

  if (!canAddBook) {
    return <p role="alert">حساب شما مجوز افزودن کتاب ندارد.</p>;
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
            href={`/admin/resources/${savedResource.id}`}
            className="mt-4 inline-block text-blue-600 hover:underline"
          >
            ادامه به جزئیات و بارگذاری فایل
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
            <label htmlFor={`${fieldId}-title`} className={labelClass}>
              عنوان کتاب
            </label>

            <input
              id={`${fieldId}-title`}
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
                htmlFor={`${fieldId}-collection`}
                className={labelClass}
              >
                مجموعه کتاب *
              </label>

              <select
                id={`${fieldId}-collection`}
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
                htmlFor={`${fieldId}-language`}
                className={labelClass}
              >
                زبان
              </label>

              <input
                id={`${fieldId}-language`}
                name="language"
                list={`${fieldId}-language-options`}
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
                htmlFor={`${fieldId}-category`}
                className={labelClass}
              >
                دسته‌بندی
              </label>

              <select
                id={`${fieldId}-category`}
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
                htmlFor={`${fieldId}-publisher`}
                className={labelClass}
              >
                ناشر
              </label>

              <select
                id={`${fieldId}-publisher`}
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
                  placeholder="مثلاً 1403"
                  className={inputClass}
                />
              </div>

              <div>
                <label
                  htmlFor={`${fieldId}-calendar`}
                  className={labelClass}
                >
                  نوع تقویم
                </label>

                <select
                  id={`${fieldId}-calendar`}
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
            <label htmlFor={`${fieldId}-isbn`} className={labelClass}>
              شابک (ISBN)
            </label>

            <input
              id={`${fieldId}-isbn`}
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
              htmlFor={`${fieldId}-keywords`}
              className={labelClass}
            >
              کلمات کلیدی
            </label>

            <input
              id={`${fieldId}-keywords`}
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
              htmlFor={`${fieldId}-description`}
              className={labelClass}
            >
              توضیحات کتاب
            </label>

            <textarea
              id={`${fieldId}-description`}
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
