"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { ApiRequestError, apiRequest } from "../../lib/api-client";

function fieldMessage(error: unknown, field: string): string {
  if (!(error instanceof ApiRequestError)) return "";
  const value = error.fields?.[field];
  return typeof value === "string" ? value : "";
}

function requestMessage(error: unknown): string {
  if (!(error instanceof ApiRequestError)) return "ثبت‌نام انجام نشد. دوباره تلاش کنید.";
  if (error.status === 0) return "اتصال به سرور برقرار نشد. اتصال خود را بررسی کنید.";
  if (error.status >= 500 || error.code === "INVALID_RESPONSE") {
    return "سرور نتوانست درخواست را کامل کند. کمی بعد دوباره تلاش کنید.";
  }
  return error.message;
}

export default function RegisterPage() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setErrorMessage("");
    setFieldErrors({});

    const form = new FormData(event.currentTarget);
    try {
      await apiRequest("/api/v1/auth/register", {
        method: "POST",
        body: {
          username: String(form.get("username") ?? "").trim(),
          email: String(form.get("email") ?? "").trim(),
          password: String(form.get("password") ?? ""),
        },
      });
      router.replace("/login");
    } catch (requestError) {
      setErrorMessage(requestMessage(requestError));
      setFieldErrors({
        username: fieldMessage(requestError, "username"),
        email: fieldMessage(requestError, "email"),
        password: fieldMessage(requestError, "password"),
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="register-heading">
      <h1 id="register-heading">ایجاد حساب کاربری</h1>
      <form onSubmit={submit} aria-busy={pending}>
        <label htmlFor="username">نام کاربری</label>
        <input id="username" name="username" autoComplete="username" required minLength={1} />
        {fieldErrors.username && <p role="alert">{fieldErrors.username}</p>}

        <label htmlFor="email">ایمیل</label>
        <input id="email" name="email" type="email" autoComplete="email" required />
        {fieldErrors.email && <p role="alert">{fieldErrors.email}</p>}

        <label htmlFor="password">گذرواژه</label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
        />
        {fieldErrors.password && <p role="alert">{fieldErrors.password}</p>}

        {errorMessage && <p role="alert">{errorMessage}</p>}
        <button type="submit" disabled={pending}>
          {pending ? "در حال ثبت‌نام…" : "ثبت‌نام"}
        </button>
      </form>
      <p>حساب دارید؟ <Link href="/login">وارد شوید</Link></p>
    </section>
  );
}
