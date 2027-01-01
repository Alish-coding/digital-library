type ErrorFields = Record<string, string>;

interface ErrorBody {
  error?: {
    code: string;
    message: string;
    fields?: ErrorFields;
  };
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields?: ErrorFields;

  constructor(status: number, code: string, message: string, fields?: ErrorFields) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export function getApiErrorCode(error: unknown) {
  if (error instanceof ApiError) return error.code;
  return error instanceof Error ? error.message : "";
}

export function getPanelErrorMessage(error: unknown, fallback: string) {
  switch (getApiErrorCode(error)) {
    case "AUTH_REQUIRED":
      return "برای ادامه، وارد حساب کتابدار شوید.";
    case "FORBIDDEN":
      return "حساب شما مجوز انجام این عملیات را ندارد.";
    case "CSRF_FAILED":
      return "اعتبار درخواست پایان یافته است. دوباره تلاش کنید.";
    case "RATE_LIMITED":
      return "تعداد درخواست‌ها زیاد است. کمی صبر کنید و دوباره تلاش کنید.";
    case "NOT_FOUND":
      return "کتاب موردنظر پیدا نشد.";
    case "INVALID_INPUT":
      if (error instanceof ApiError && error.fields) {
        return Object.values(error.fields).join(" ") || fallback;
      }
      return fallback;
    default:
      return fallback;
  }
}

let csrfToken: string | undefined;
let csrfRequest: Promise<string> | undefined;

export async function initializeCsrf() {
  if (!csrfRequest) {
    csrfRequest = apiRequest<{ data: { csrf_token: string } }>("/api/v1/auth/csrf")
      .then((response) => {
        const token = response?.data?.csrf_token;
        if (!token) {
          throw new ApiError(0, "INVALID_RESPONSE", "Missing CSRF token.");
        }
        csrfToken = token;
        return token;
      })
      .finally(() => {
        csrfRequest = undefined;
      });
  }

  return csrfRequest;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T | undefined> {
  const headers = new Headers(options.headers);
  const method = options.method?.toUpperCase() ?? "GET";
  const isWrite = !["GET", "HEAD", "OPTIONS"].includes(method);

  headers.set("Accept", "application/json");
  if (typeof options.body === "string" && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  if (isWrite) {
    headers.set("X-CSRFToken", csrfToken ?? await initializeCsrf());
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...options,
      method,
      headers,
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "Could not reach the API.");
  }

  if (response.status === 204) return undefined;

  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const error = (body as ErrorBody | null | undefined)?.error;
    if (error?.code === "CSRF_FAILED") csrfToken = undefined;
    throw new ApiError(
      response.status,
      error?.code ?? "HTTP_ERROR",
      error?.message ?? "The API request failed.",
      error?.fields,
    );
  }

  if (body === undefined || body === null) {
    throw new ApiError(response.status, "INVALID_RESPONSE", "Expected an API response.");
  }

  return body as T;
}
