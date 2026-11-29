import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "کتابخانه دیجیتال",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fa" dir="rtl">
      <body>
        <header>
          <nav aria-label="منوی اصلی">
            <Link href="/">خانه</Link>
            <Link href="/admin/resources">مدیریت کتاب‌ها</Link>
          </nav>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
