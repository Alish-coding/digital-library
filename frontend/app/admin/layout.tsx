
import type { Metadata } from "next";
import Link from "next/link";
import AddBookLink from "../../components/admin/AddBookLink";
import { AccountPermissionsProvider } from "../../components/admin/AccountPermissions";
import "./librarian.css";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "پنل کتابدار | کتابخانه دیجیتال",
};

export default function AdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const panel = (
    <div
      lang="fa"
      dir="rtl"
      className="librarian-panel min-h-screen bg-slate-100 text-slate-900"
    >
      <div className="flex flex-col md:flex-row">

        <aside className="w-full border-l bg-white p-6 md:min-h-screen md:w-64">

          <h1 className="mb-2 text-xl font-bold">
            کتابخانه دیجیتال
          </h1>

          <p className="mb-8 text-sm text-gray-500">
            پنل کتابدار
          </p>

          <nav className="space-y-2">

            <Link
              href="/admin/resources"
              className="block rounded-lg p-3 hover:bg-blue-50 hover:text-blue-600"
            >
              مدیریت منابع
            </Link>

            <AddBookLink
              className="block rounded-lg p-3 hover:bg-blue-50 hover:text-blue-600"
            >
              افزودن کتاب جدید
            </AddBookLink>

          </nav>
        </aside>

        <div className="min-w-0 flex-1 p-8">
          {children}
        </div>

      </div>
    </div>
  );

  return <AccountPermissionsProvider>{panel}</AccountPermissionsProvider>;
}
