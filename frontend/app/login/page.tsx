"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { useAuth } from "../auth-provider";
import { ApiRequestError, apiRequest, initializeCsrf } from "../../lib/api-client";
import { getPostLoginPath } from "../../lib/auth-routing";

function fieldMessage(error: unknown, field: string): string {
  if (!(error instanceof ApiRequestError)) return "";
  const value = error.fields?.[field];
  return typeof value === "string" ? value : "";
}

function requestMessage(error: unknown): string {
  if (!(error instanceof ApiRequestError)) return "ورود انجام نشد. دوباره تلاش کنید.";
  if (error.status === 0) return "اتصال به سرور برقرار نشد. اتصال خود را بررسی کنید.";
  if (error.status >= 500 || error.code === "INVALID_RESPONSE") {
    return "سرور نتوانست درخواست را کامل کند. کمی بعد دوباره تلاش کنید.";
  }
  return error.message;
}

export default function LoginPage() {
  const router = useRouter();
  const { user, loading: sessionLoading, refreshUser } = useAuth();
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [usernameError, setUsernameError] = useState("");
  const [passwordError, setPasswordError] = useState("");

  useEffect(() => {
    if (!sessionLoading && user) router.replace(getPostLoginPath(user));
  }, [router, sessionLoading, user]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setErrorMessage("");
    setUsernameError("");
    setPasswordError("");

    const form = new FormData(event.currentTarget);
    try {
      await apiRequest("/api/v1/auth/login", {
        method: "POST",
        body: {
          username: String(form.get("username") ?? "").trim(),
          password: String(form.get("password") ?? ""),
        },
      });
      await initializeCsrf({ forceRefresh: true });
      const currentUser = await refreshUser();
      if (!currentUser) {
        setErrorMessage("ورود تأیید نشد. دوباره تلاش کنید.");
        return;
      }
      router.replace(getPostLoginPath(currentUser));
    } catch (requestError) {
      setErrorMessage(requestMessage(requestError));
      setUsernameError(fieldMessage(requestError, "username"));
      setPasswordError(fieldMessage(requestError, "password"));
    } finally {
      setPending(false);
    }
  }

  if (sessionLoading) return <p role="status">در حال بررسی وضعیت ورود…</p>;
  if (user) return <p role="status">در حال انتقال…</p>;

  return (
    <section aria-labelledby="login-heading">
      <h1 id="login-heading">ورود به حساب کاربری</h1>
      <form onSubmit={submit} aria-busy={pending}>
        <label htmlFor="username">نام کاربری</label>
        <input id="username" name="username" autoComplete="username" required />
        {usernameError && <p role="alert">{usernameError}</p>}

        <label htmlFor="password">گذرواژه</label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
        {passwordError && <p role="alert">{passwordError}</p>}

        {errorMessage && <p role="alert">{errorMessage}</p>}
        <button type="submit" disabled={pending}>
          {pending ? "در حال ورود…" : "ورود"}
        </button>
      </form>
      <p>حساب ندارید؟ <Link href="/register">ثبت‌نام کنید</Link></p>
    </section>
  );
}
