export type ApiRole = "admin" | "librarian" | "user";

export interface ApiUser {
  id: number;
  username: string;
  email: string;
  first_name: string;
  last_name: string;
  is_active: boolean;
  roles: ApiRole[];
  system_permissions: string[];
}

export interface ApiSuccess<T> {
  data: T;
  [key: string]: unknown;
}

export type ApiFieldErrors = Record<string, unknown>;

export interface ApiErrorPayload {
  code?: string;
  message?: string;
  fields?: ApiFieldErrors;
  [key: string]: unknown;
}

export interface ApiRequestOptions extends Omit<RequestInit, "body"> {
  body?: BodyInit | Record<string, unknown> | unknown[] | null;
}

export interface ApiRequestErrorOptions {
  fields?: ApiFieldErrors;
  serverError?: ApiErrorPayload;
}

const API_PREFIX = "/api/v1";
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const GENERIC_ERROR_MESSAGE = "The request could not be completed. Please try again.";
const GENERIC_SERVER_ERROR_MESSAGE = "The server could not complete the request. Please try again.";

let csrfToken: string | null = null;
let csrfInitialization: Promise<string> | null = null;
let csrfGeneration = 0;

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields?: ApiFieldErrors;
  readonly serverError?: ApiErrorPayload;

  constructor(
    status: number,
    code: string,
    message: string,
    options: ApiRequestErrorOptions = {},
  ) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    this.code = code;
    this.fields = options.fields;
    this.serverError = options.serverError;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFormData(value: unknown): value is FormData {
  return typeof FormData !== "undefined" && value instanceof FormData;
}

function isJsonBody(value: unknown): value is Record<string, unknown> | unknown[] {
  if (typeof value !== "object" || value === null || isFormData(value)) return false;
  if (Array.isArray(value)) return true;
  if (typeof Blob !== "undefined" && value instanceof Blob) return false;
  if (typeof URLSearchParams !== "undefined" && value instanceof URLSearchParams) return false;
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return false;
  if (typeof ReadableStream !== "undefined" && value instanceof ReadableStream) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function validateApiPath(path: string): void {
  const pathname = path.split(/[?#]/, 1)[0];
  if (pathname !== API_PREFIX && !pathname.startsWith(`${API_PREFIX}/`)) {
    throw new ApiRequestError(
      0,
      "INVALID_API_PATH",
      `API paths must begin with ${API_PREFIX}.`,
    );
  }
}

function normalizeResponseError(response: Response, body: unknown): ApiRequestError {
  const envelope = isRecord(body) && isRecord(body.error) ? body.error : undefined;
  if (envelope) {
    const code = typeof envelope.code === "string" ? envelope.code : "HTTP_ERROR";
    const message = response.status >= 500
      ? GENERIC_SERVER_ERROR_MESSAGE
      : typeof envelope.message === "string" && envelope.message.trim()
        ? envelope.message
        : GENERIC_ERROR_MESSAGE;
    const fields = isRecord(envelope.fields) ? envelope.fields : undefined;
    return new ApiRequestError(response.status, code, message, {
      fields,
      serverError: envelope as ApiErrorPayload,
    });
  }

  const code = response.status >= 500 ? "SERVER_ERROR" : "HTTP_ERROR";
  const message = response.status >= 500
    ? GENERIC_SERVER_ERROR_MESSAGE
    : GENERIC_ERROR_MESSAGE;
  return new ApiRequestError(response.status, code, message);
}

async function readResponseBody(response: Response): Promise<unknown> {
  if (response.status === 204) return undefined;

  let text: string;
  try {
    text = await response.text();
  } catch {
    throw new ApiRequestError(
      response.status,
      "INVALID_RESPONSE",
      "The server returned a response that could not be read.",
    );
  }

  if (!text.trim()) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ApiRequestError(
      response.status,
      "INVALID_RESPONSE",
      "The server returned an unexpected response.",
    );
  }
}

function clearCsrfToken(): void {
  csrfGeneration += 1;
  csrfToken = null;
  csrfInitialization = null;
}

export async function apiRequest<T = unknown>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T | undefined> {
  validateApiPath(path);

  const method = (options.method ?? "GET").toUpperCase();
  const headers = new Headers(options.headers);
  let body: BodyInit | null | undefined = options.body as BodyInit | null | undefined;

  if (isJsonBody(options.body)) {
    body = JSON.stringify(options.body);
    if (!headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
  } else if (isFormData(options.body)) {
    body = options.body;
    headers.delete("Content-Type");
  }

  if (!SAFE_METHODS.has(method)) {
    const token = csrfToken ?? (await initializeCsrf());
    headers.set("X-CSRFToken", token);
  }

  const { body: _body, credentials: _credentials, ...requestOptions } = options;
  let response: Response;
  try {
    response = await fetch(path, {
      ...requestOptions,
      method,
      headers,
      body,
      credentials: "same-origin",
      cache: options.cache ?? "no-store",
    });
  } catch (cause) {
    const aborted = cause instanceof DOMException && cause.name === "AbortError";
    throw new ApiRequestError(
      0,
      aborted ? "REQUEST_ABORTED" : "NETWORK_ERROR",
      aborted
        ? "The request was cancelled."
        : "Unable to reach the server. Check your connection and try again.",
    );
  }

  let responseBody: unknown;
  try {
    responseBody = await readResponseBody(response);
  } catch (error) {
    if (error instanceof ApiRequestError) throw error;
    throw new ApiRequestError(
      response.status,
      "INVALID_RESPONSE",
      "The server returned an unexpected response.",
    );
  }

  if (!response.ok) {
    throw normalizeResponseError(response, responseBody);
  }

  if (method === "POST" && path.split(/[?#]/, 1)[0] === `${API_PREFIX}/auth/logout`) {
    clearCsrfToken();
  }

  return responseBody as T | undefined;
}

export interface InitializeCsrfOptions {
  forceRefresh?: boolean;
}

export async function initializeCsrf(
  options: InitializeCsrfOptions = {},
): Promise<string> {
  if (!options.forceRefresh && csrfToken) return csrfToken;
  if (!options.forceRefresh && csrfInitialization) return csrfInitialization;

  const generation = ++csrfGeneration;
  const request = apiRequest<ApiSuccess<{ csrf_token?: unknown }>>(
    `${API_PREFIX}/auth/csrf`,
    { method: "GET", cache: "no-store" },
  ).then((response) => {
    const token = isRecord(response) && isRecord(response.data)
      ? response.data.csrf_token
      : undefined;
    if (typeof token !== "string" || token.length === 0) {
      throw new ApiRequestError(
        200,
        "INVALID_RESPONSE",
        "The server did not provide a valid security token.",
      );
    }
    if (generation === csrfGeneration) csrfToken = token;
    return token;
  }).catch((error: unknown) => {
    if (generation === csrfGeneration) csrfToken = null;
    throw error;
  }).finally(() => {
    if (csrfInitialization === request) csrfInitialization = null;
  });

  csrfInitialization = request;
  return request;
}

export async function getCurrentUser(): Promise<ApiUser | null> {
  try {
    const response = await apiRequest<ApiSuccess<ApiUser>>(`${API_PREFIX}/users/me`);
    if (!isRecord(response) || !isRecord(response.data)) {
      throw new ApiRequestError(
        200,
        "INVALID_RESPONSE",
        "The server returned an unexpected user response.",
      );
    }
    return response.data as unknown as ApiUser;
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 401) return null;
    throw error;
  }
}

export async function logoutUser(): Promise<void> {
  await apiRequest(`${API_PREFIX}/auth/logout`, { method: "POST" });
}
