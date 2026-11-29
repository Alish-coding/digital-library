"use client";

import { useState } from "react";

import { serverIsHealthy } from "../lib/server-health";

const connectionError = "اتصال برقرار نشد. بررسی کنید که Django اجرا شده باشد.";

export default function HomePage() {
  const [status, setStatus] = useState("");
  const [checking, setChecking] = useState(false);

  async function checkServer() {
    setChecking(true);
    setStatus("در حال بررسی اتصال…");

    try {
      const healthy = await serverIsHealthy();
      setStatus(healthy ? "اتصال به Django برقرار است." : connectionError);
    } catch {
      setStatus(connectionError);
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
