
import Link from "next/link";
import type { AdminResource } from "../../types/admin";

interface ResourceTableProps {
  resources: AdminResource[];
}

function getLanguageName(language: string | null) {
  if (language === "fa") return "فارسی";
  if (language === "en") return "انگلیسی";
  if (language === "ar") return "عربی";

  return language || "نامشخص";
}

export default function ResourceTable({
  resources,
}: ResourceTableProps) {

  if (resources.length === 0) {
    return (
      <div className="rounded-xl border border-gray-200 bg-white p-12 text-center">
        <h2 className="text-lg font-bold text-gray-800">
          هنوز کتابی ثبت نشده است
        </h2>

        <p className="mt-2 text-sm text-gray-500">
          برای شروع، اولین کتاب را به کتابخانه اضافه کنید.
        </p>

        <Link
          href="/admin/resources/new"
          className="mt-6 inline-block rounded-lg bg-blue-600 px-4 py-2 text-white hover:bg-blue-700"
        >
          افزودن اولین کتاب
        </Link>
      </div>
    );
  }
  return (
    <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
      <table className="w-full text-right text-sm">
        <thead className="bg-gray-50 text-gray-600">
          <tr className="border-b border-gray-200">
            <th className="p-4">شناسه</th>
            <th className="p-4">عنوان</th>
            <th className="p-4">زبان</th>
            <th className="p-4">وضعیت</th>
            <th className="p-4">نوع فایل</th>
            <th className="p-4">عملیات</th>
          </tr>
        </thead>

        <tbody>
          {resources.map((resource) => (
            <tr
              key={resource.id}
              className="border-b border-gray-100 transition-colors hover:bg-gray-50"
            >
              <td className="p-4">
                {resource.id}
              </td>

              <td className="p-4 font-medium">
                {resource.title || "بدون عنوان"}
              </td>

              <td className="p-4">
                {getLanguageName(resource.language)}
              </td>

              <td className="p-4">
                <span
                  className={`rounded-full px-3 py-1 text-xs font-medium ${
                    resource.status === "draft"
                      ? "bg-amber-100 text-amber-800"
                      : "bg-green-100 text-green-800"
                  }`}
                >
                  {resource.status === "draft"
                    ? "پیش‌نویس"
                    : "منتشر شده"}
                </span>
              </td>

              <td className="p-4">
                {resource.file_type
                  ? resource.file_type.toUpperCase()
                  : "بدون فایل"}
              </td>

              <td className="p-4">
                <Link
                  href={`/admin/resources/${resource.id}`}
                  className="font-medium text-blue-600 hover:underline"
                >
                  {resource.status === "draft"
                    ? "ویرایش"
                    : "مشاهده"}
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
