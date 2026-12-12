"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { ApiRequestError, apiRequest, getCurrentUser, type ApiUser } from "../lib/api-client";

interface AuthContextValue {
  user: ApiUser | null;
  loading: boolean;
  error: string;
  refreshUser: () => Promise<ApiUser | null>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function messageFor(error: unknown): string {
  if (error instanceof ApiRequestError) {
    if (error.status === 0) return "اتصال به سرور برقرار نشد. وضعیت ورود دوباره بررسی می‌شود.";
    if (error.status >= 500 || error.code === "INVALID_RESPONSE") {
      return "سرور پاسخ معتبری نداد. وضعیت ورود را دوباره بررسی کنید.";
    }
    return error.message;
  }
  return "امکان بررسی وضعیت ورود وجود ندارد. دوباره تلاش کنید.";
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<ApiUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const refreshUser = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const currentUser = await getCurrentUser();
      setUser(currentUser);
      return currentUser;
    } catch (requestError) {
      setUser(null);
      setError(messageFor(requestError));
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const logout = useCallback(async () => {
    setError("");
    try {
      await apiRequest("/api/v1/auth/logout", { method: "POST", body: {} });
      setUser(null);
    } catch (requestError) {
      setError(messageFor(requestError));
      throw requestError;
    }
  }, []);

  const value = useMemo(
    () => ({ user, loading, error, refreshUser, logout }),
    [user, loading, error, refreshUser, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider.");
  return context;
}
