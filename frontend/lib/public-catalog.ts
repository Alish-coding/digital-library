import { ApiRequestError, apiRequest } from "./api-client.ts";

export interface PublicResource {
  id: number;
  title: string;
  authors: string[];
  publisher: string | null;
  publication_year: number | null;
  calendar: "jalali" | "gregorian" | null;
  language: string | null;
  category: string | null;
  description: string;
  keywords: string[];
  tags: string[];
  isbn: string | null;
  file_type: "pdf" | "epub" | null;
  access_type: "public";
  permissions: {
    view: boolean;
    preview: boolean;
    read: boolean;
    download: boolean;
  };
}

export interface PublicCatalogPage {
  data: PublicResource[];
  pagination: {
    page: number;
    page_size: number;
    total_count: number;
    total_pages: number;
  };
}

export function formatPublicPagination(
  pagination: PublicCatalogPage["pagination"],
): string {
  if (pagination.total_pages === 0) return "هیچ صفحه‌ای برای نمایش وجود ندارد";
  const format = (value: number) => value.toLocaleString("fa-IR");
  return `صفحهٔ ${format(pagination.page)} از ${format(pagination.total_pages)}`;
}

const DEFAULT_PAGE_SIZE = 20;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isNullableInteger(value: unknown): value is number | null {
  return value === null || (Number.isSafeInteger(value) && Number(value) >= 0);
}

function isPublicResource(value: unknown): value is PublicResource {
  if (!isRecord(value) || !isRecord(value.permissions)) return false;
  const permissions = value.permissions;
  return Number.isSafeInteger(value.id)
    && Number(value.id) > 0
    && typeof value.title === "string"
    && isStringArray(value.authors)
    && isNullableString(value.publisher)
    && isNullableInteger(value.publication_year)
    && (value.calendar === null || value.calendar === "jalali" || value.calendar === "gregorian")
    && isNullableString(value.language)
    && isNullableString(value.category)
    && typeof value.description === "string"
    && isStringArray(value.keywords)
    && isStringArray(value.tags)
    && isNullableString(value.isbn)
    && (value.file_type === null || value.file_type === "pdf" || value.file_type === "epub")
    && value.access_type === "public"
    && typeof permissions.view === "boolean"
    && typeof permissions.preview === "boolean"
    && typeof permissions.read === "boolean"
    && typeof permissions.download === "boolean";
}

function invalidResponse(): ApiRequestError {
  return new ApiRequestError(
    200,
    "INVALID_RESPONSE",
    "The server returned an unexpected catalog response.",
  );
}

export function getPublicErrorMessage(error: unknown): string {
  if (!(error instanceof ApiRequestError)) {
    return "در بارگذاری اطلاعات کتاب خطایی رخ داد. دوباره تلاش کنید.";
  }
  if (error.status === 404) return "کتاب پیدا نشد";
  if (error.status === 0) {
    return "ارتباط با سرور برقرار نشد. اتصال خود را بررسی کنید.";
  }
  if (error.status === 422) {
    if (error.fields?.q) return "عبارت جست‌وجو معتبر نیست. آن را بررسی و دوباره تلاش کنید.";
    return "شماره صفحه معتبر نیست. دوباره تلاش کنید.";
  }
  if (error.status >= 500 || error.code === "INVALID_RESPONSE") {
    return "سرور نتوانست فهرست کتاب‌ها را بارگذاری کند. کمی بعد دوباره تلاش کنید.";
  }
  return error.message;
}

export function buildPublicCatalogPath(
  query: string,
  page: number,
  pageSize = DEFAULT_PAGE_SIZE,
): string {
  const params = new URLSearchParams();
  const normalizedQuery = query.trim();
  if (normalizedQuery) params.set("q", normalizedQuery);
  params.set("page", String(page));
  params.set("page_size", String(pageSize));
  const endpoint = normalizedQuery ? "/api/v1/search" : "/api/v1/resources";
  return `${endpoint}?${params.toString()}`;
}

export function parsePublicCatalogPage(value: unknown): PublicCatalogPage {
  if (!isRecord(value) || !Array.isArray(value.data) || !isRecord(value.pagination)) {
    throw invalidResponse();
  }
  const { page, page_size: pageSize, total_count: totalCount, total_pages: totalPages } = value.pagination;
  if (!Number.isSafeInteger(page) || Number(page) < 1
    || !Number.isSafeInteger(pageSize) || Number(pageSize) < 1
    || !Number.isSafeInteger(totalCount) || Number(totalCount) < 0
    || !Number.isSafeInteger(totalPages) || Number(totalPages) < 0
    || !value.data.every(isPublicResource)) {
    throw invalidResponse();
  }
  return {
    data: value.data,
    pagination: {
      page: Number(page),
      page_size: Number(pageSize),
      total_count: Number(totalCount),
      total_pages: Number(totalPages),
    },
  };
}

export async function loadPublicCatalog(
  query: string,
  page: number,
  signal?: AbortSignal,
): Promise<PublicCatalogPage> {
  const response = await apiRequest<unknown>(buildPublicCatalogPath(query, page), { signal });
  return parsePublicCatalogPage(response);
}

export async function loadPublicResource(
  id: string,
  signal?: AbortSignal,
): Promise<PublicResource> {
  if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) {
    throw new ApiRequestError(0, "INVALID_RESOURCE_ID", "Invalid resource identifier.");
  }
  const response = await apiRequest<unknown>(`/api/v1/resources/${encodeURIComponent(id)}`, { signal });
  if (!isRecord(response) || !isPublicResource(response.data)) throw invalidResponse();
  return response.data;
}
