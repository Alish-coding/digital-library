"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { useAuth } from "../../auth-provider";

export default function ManageResourcesPage() {
  const router = useRouter();
  const { user, loading } = useAuth();
  const canManage = user?.roles.some((role) => role === "librarian" || role === "admin") ?? false;

  useEffect(() => {
    if (loading) return;
    if (!user) router.replace("/login");
    else if (!canManage) router.replace("/");
  }, [canManage, loading, router, user]);

  if (loading || !canManage) return <p role="status">در حال بررسی دسترسی…</p>;

  return (
    <>
      <h1>مدیریت کتاب‌ها</h1>
      <p>فهرست کتاب‌ها و فرم ثبت پیش‌نویس در اسپرینت اول به این صفحه اضافه می‌شوند.</p>
    </>
  );
}
