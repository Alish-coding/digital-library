"use client";

import { useState } from "react";

export default function HomePage() {
  const [status, setStatus] = useState("");
  const [checking, setChecking] = useState(false);

  async function checkServer() {
    setChecking(true);
    setStatus("در حال بررسی اتصال…");

    try {
      const response = await fetch("/api/v1/health", { cache: "no-store" });
      if (!response.ok) throw new Error("Health check failed");

      const result = await response.json();
      if (result.data?.status !== "ok") throw new Error("Unexpected response");

      setStatus("اتصال به Django برقرار است.");
    } catch {
      setStatus("اتصال برقرار نشد. بررسی کنید که Django اجرا شده باشد.");
    } finally {
      setChecking(false);
    }
  }

  return (
    <>
      <h1>کتابخانه دیجیتال</h1>
      <p>صفحهٔ آغاز پروژه. فهرست و جست‌وجوی کتاب‌ها در اسپرینت اول به این صفحه اضافه می‌شوند.</p>
      <button type="button" onClick={checkServer} disabled={checking}>
        بررسی اتصال به سرور
      </button>
      <p role="status">{status}</p>
    </>
  );
}
