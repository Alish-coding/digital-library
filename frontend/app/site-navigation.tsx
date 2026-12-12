"use client";

import Link from "next/link";
import { useState } from "react";

import { useAuth } from "./auth-provider";

export default function SiteNavigation() {
  const { user, loading, error, logout } = useAuth();
  const [logoutPending, setLogoutPending] = useState(false);
  const [logoutError, setLogoutError] = useState("");

  async function handleLogout() {
    setLogoutPending(true);
    setLogoutError("");
    try {
      await logout();
    } catch {
      setLogoutError("خروج انجام نشد. دوباره تلاش کنید.");
    } finally {
      setLogoutPending(false);
    }
  }

  return (
    <>
      <nav aria-label="منوی اصلی">
        <Link href="/">خانه</Link>
        {!loading && user?.roles.some((role) => role === "librarian" || role === "admin") && (
          <Link href="/admin/resources">مدیریت کتاب‌ها</Link>
        )}
        {!loading && !user && (
          <>
            <Link href="/login">ورود</Link>
            <Link href="/register">ثبت‌نام</Link>
          </>
        )}
        {!loading && user && (
          <>
            <span aria-label="کاربر واردشده">{user.username}</span>
            <button type="button" onClick={handleLogout} disabled={logoutPending}>
              {logoutPending ? "در حال خروج…" : "خروج"}
            </button>
          </>
        )}
      </nav>
      {loading && <p role="status">در حال بررسی وضعیت ورود…</p>}
      {error && <p role="alert">{error}</p>}
      {logoutError && <p role="alert">{logoutError}</p>}
    </>
  );
}
