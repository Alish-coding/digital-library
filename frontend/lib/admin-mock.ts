
import examples from "../mocks/admin/examples.json" with { type: "json" };

import type {
  AdminResource,
  PaginatedResponse,
  DraftOptions,
  FileType,
} from "../types/admin";

import type { DraftInput } from "../types/draft";

const STORAGE_KEY = "library_mock_resources";
const PAGE_SIZE = 20;

function readResources(): AdminResource[] {
  const saved = sessionStorage.getItem(STORAGE_KEY);

  if (saved) {
    return JSON.parse(saved) as AdminResource[];
  }

  return structuredClone(
    examples.management_list.response.body.data
  ) as AdminResource[];
}

function saveResources(resources: AdminResource[]) {
  sessionStorage.setItem(
    STORAGE_KEY,
    JSON.stringify(resources)
  );
}

export async function listManagedResources(
  page: number = 1
): Promise<PaginatedResponse<AdminResource>> {
  const resources = readResources();
  const totalCount = resources.length;
  const totalPages = Math.ceil(totalCount / PAGE_SIZE);

  if (
    !Number.isInteger(page) ||
    page < 1 ||
    page > Math.max(1, totalPages)
  ) {
    throw new Error("Invalid page");
  }

  const start = (page - 1) * PAGE_SIZE;

  return {
    data: resources.slice(start, start + PAGE_SIZE),
    pagination: {
      page,
      page_size: PAGE_SIZE,
      total_count: totalCount,
      total_pages: totalPages,
    },
  };
}

export async function getDraftOptions(): Promise<DraftOptions> {
  return structuredClone(
    examples.catalog.response.body.data
  );
}

function normalizeTitle(title: string | null) {
  return (title || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function normalizeIsbn(isbn: string | null) {
  return (isbn || "").replace(/[\s-]/g, "");
}

function getWarnings(
  resource: AdminResource,
  resources: AdminResource[]
): string[] {
  const warnings: string[] = [];

  const others = resources.filter(
    (item) => item.id !== resource.id
  );

  const title = normalizeTitle(resource.title);
  const isbn = normalizeIsbn(resource.isbn);

  if (
    title &&
    others.some((item) => {
      const existing = normalizeTitle(item.title);

      return (
        existing &&
        (existing.includes(title) || title.includes(existing))
      );
    })
  ) {
    warnings.push("کتابی با عنوان مشابه وجود دارد.");
  }

  if (
    isbn &&
    others.some(
      (item) => normalizeIsbn(item.isbn) === isbn
    )
  ) {
    warnings.push("کتابی با شابک مشابه وجود دارد.");
  }

  return warnings;
}

function validateDraft(input: DraftInput) {
  const options: DraftOptions = examples.catalog.response.body.data;

  if (
    !options.collections.some(
      (item) => item.id === input.governing_collection_id
    )
  ) {
    throw new Error("Invalid collection");
  }

  if (
    (input.publication_year != null) !==
    (input.calendar != null)
  ) {
    throw new Error("Invalid publication date");
  }

  if (
    input.publication_year != null &&
    (
      !Number.isSafeInteger(input.publication_year) ||
      input.publication_year < 1
    )
  ) {
    throw new Error("Invalid publication year");
  }

  if (
    input.calendar != null &&
    input.calendar !== "jalali" &&
    input.calendar !== "gregorian"
  ) {
    throw new Error("Invalid calendar");
  }

  if ((input.title?.length ?? 0) > 500) {
    throw new Error("Invalid title");
  }

  if ((input.isbn?.length ?? 0) > 32) {
    throw new Error("Invalid ISBN");
  }

  if ((input.language?.length ?? 0) > 12) {
    throw new Error("Invalid language");
  }

  if (
    input.publisher_id != null &&
    !options.publishers.some(
      (item) => item.id === input.publisher_id
    )
  ) {
    throw new Error("Invalid publisher");
  }

  if (
    input.category_id != null &&
    !options.categories.some(
      (item) => item.id === input.category_id
    )
  ) {
    throw new Error("Invalid category");
  }

  if (
    !input.author_ids?.every(
      (id) => options.authors.some((item) => item.id === id)
    ) && input.author_ids
  ) {
    throw new Error("Invalid author");
  }

  if (
    !input.tag_ids?.every(
      (id) => options.tags.some((item) => item.id === id)
    ) && input.tag_ids
  ) {
    throw new Error("Invalid tag");
  }
}

export async function createResource(
  input: DraftInput
): Promise<AdminResource> {
  validateDraft(input);

  const resources = readResources();

  const nextId =
    Math.max(0, ...resources.map((item) => item.id)) + 1;

  const resource: AdminResource = {
    ...structuredClone(
      examples.create_minimal_draft.response.body.data
    ) as AdminResource,

    id: nextId,
    governing_collection_id: input.governing_collection_id,
    title: input.title ?? null,
    author_ids: input.author_ids ?? [],
    publisher_id: input.publisher_id ?? null,
    publication_year: input.publication_year ?? null,
    calendar: input.calendar ?? null,
    language: input.language ?? null,
    category_id: input.category_id ?? null,
    tag_ids: input.tag_ids ?? [],
    isbn: input.isbn ?? null,
    description: input.description ?? "",
    keywords: input.keywords ?? [],
    warnings: [],
  };

  resource.warnings = getWarnings(resource, resources);

  saveResources([resource, ...resources]);

  return resource;
}

export async function getManagedResource(
  id: number
): Promise<AdminResource> {
  const resource = readResources().find(
    (item) => item.id === id
  );

  if (!resource) {
    throw new Error("NOT_FOUND");
  }

  return resource;
}

export async function updateResource(
  id: number,
  input: Partial<DraftInput> & {
    expected_version: number;
  }
): Promise<AdminResource> {
  const resources = readResources();

  const resource = resources.find(
    (item) => item.id === id
  );

  if (!resource) {
    throw new Error("NOT_FOUND");
  }

  if (resource.status !== "draft") {
    throw new Error("INVALID_STATE");
  }

  if (resource.version !== input.expected_version) {
    throw new Error("STALE_VERSION");
  }

  const { expected_version, ...changes } = input;

  const updatedResource: AdminResource = {
    ...resource,
    ...changes,
    version: expected_version + 1,
  };

  validateDraft(updatedResource);

  updatedResource.warnings = getWarnings(
    updatedResource,
    resources
  );

  saveResources(
    resources.map((item) =>
      item.id === id ? updatedResource : item
    )
  );

  return updatedResource;
}

const FILE_HASH_KEY = "library_mock_file_hashes";

function hasExpectedFileHeader(bytes: ArrayBuffer, type: FileType) {
  const decoder = new TextDecoder();
  if (type === "pdf") {
    return decoder.decode(bytes.slice(0, 5)) === "%PDF-";
  }

  // An EPUB starts with an uncompressed ZIP entry named mimetype.
  const header = new DataView(bytes);
  const mimeType = "application/epub+zip";
  return (
    bytes.byteLength >= 38 + mimeType.length &&
    header.getUint32(0, true) === 0x04034b50 &&
    header.getUint16(8, true) === 0 &&
    header.getUint32(18, true) === mimeType.length &&
    header.getUint16(26, true) === 8 &&
    header.getUint16(28, true) === 0 &&
    decoder.decode(bytes.slice(30, 38)) === "mimetype" &&
    decoder.decode(bytes.slice(38, 38 + mimeType.length)) === mimeType
  );
}

export async function getUploadLimits() {
  const { max_file_bytes, file_types } = examples.upload_limits.response.body.data;
  return {
    max_file_bytes,
    file_types: file_types.filter((type): type is FileType => type === "pdf" || type === "epub"),
  };
}

export async function uploadResourceFile(
  id: number,
  file: File
) {
  const limits = await getUploadLimits();

  if (file.size > limits.max_file_bytes) {
    throw new Error("FILE_TOO_LARGE");
  }

  const extension = file.name.match(/\.([^.]+)$/)?.[1].toLowerCase();

  if (extension !== "pdf" && extension !== "epub") {
    throw new Error("UNSUPPORTED_FILE");
  }

  if (!limits.file_types.includes(extension)) {
    throw new Error("UNSUPPORTED_FILE");
  }

  const bytes = await file.arrayBuffer();
  if (!hasExpectedFileHeader(bytes, extension)) {
    throw new Error("UNSUPPORTED_FILE");
  }

  const hashBuffer = await crypto.subtle.digest(
    "SHA-256",
    bytes
  );

  const hash = Array.from(new Uint8Array(hashBuffer))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

  const hashes: string[] = JSON.parse(
    sessionStorage.getItem(FILE_HASH_KEY) || "[]"
  );

  const resources = readResources();

  const resource = resources.find(
    (item) => item.id === id
  );

  if (!resource) {
    throw new Error("NOT_FOUND");
  }

  if (
    resource.status !== "draft" ||
    resource.current_file_version_id !== null
  ) {
    throw new Error("INVALID_STATE");
  }

  if (hashes.includes(hash)) {
    throw new Error("DUPLICATE_FILE");
  }

  if (resource.pending_file_version_id !== null) {
    throw new Error("UPLOAD_PENDING");
  }

  const fileVersionId =
    Math.max(
      0,
      ...resources.flatMap((item) => [
        item.pending_file_version_id ?? 0,
        item.current_file_version_id ?? 0,
      ])
    ) + 1;

  const updatedResource: AdminResource = {
    ...resource,
    pending_file_version_id: fileVersionId,
    file_type: extension,
    file_name: file.name,
    size_bytes: file.size,
    processing_status: "pending",
  };

  saveResources(
    resources.map((item) =>
      item.id === id ? updatedResource : item
    )
  );

  sessionStorage.setItem(
    FILE_HASH_KEY,
    JSON.stringify([...hashes, hash])
  );

  return {
    file_version_id: fileVersionId,
    processing_job_id: fileVersionId,
    processing_status: "pending" as const,
    state: "pending" as const,
  };
}

export async function confirmFileVersion(
  id: number,
  fileVersionId: number,
  expectedVersion: number
): Promise<AdminResource> {
  const resources = readResources();

  const resource = resources.find(
    (item) => item.id === id
  );

  if (!resource) {
    throw new Error("NOT_FOUND");
  }

  if (resource.status !== "draft") {
    throw new Error("INVALID_STATE");
  }

  if (resource.version !== expectedVersion) {
    throw new Error("STALE_VERSION");
  }

  if (
    resource.pending_file_version_id !== fileVersionId
  ) {
    throw new Error("NOT_FOUND");
  }

  const updatedResource: AdminResource = {
    ...resource,
    pending_file_version_id: null,
    current_file_version_id: fileVersionId,
    version: resource.version + 1,
  };

  saveResources(
    resources.map((item) =>
      item.id === id ? updatedResource : item
    )
  );

  return updatedResource;
}

const PUBLISH_KEY = "library_mock_publish_records";

interface PublishRecord {
  resourceId: number;
  expectedVersion: number;
  response: AdminResource;
}

export function getPublicationErrors(
  resource: AdminResource
): string[] {
  const errors: string[] = [];
  const catalog = examples.catalog.response.body.data;

  if (!resource.title?.trim()) {
    errors.push("عنوان کتاب را وارد کنید.");
  }

  if (!resource.language?.trim()) {
    errors.push("زبان کتاب را مشخص کنید.");
  }

  if (
    !catalog.categories.some(
      (item) => item.id === resource.category_id
    )
  ) {
    errors.push("دسته‌بندی معتبر انتخاب کنید.");
  }

  if (
    resource.current_file_version_id === null ||
    (resource.file_type !== "pdf" && resource.file_type !== "epub")
  ) {
    errors.push("ابتدا فایل کتاب را تأیید کنید.");
  }

  if (resource.pending_file_version_id !== null) {
    errors.push("فایل در انتظار تأیید است.");
  }

  const approvedPolicy =
    examples.create_minimal_draft.response.body.data.access_policy_id;

  if (resource.access_policy_id !== approvedPolicy) {
    errors.push("سیاست دسترسی کتاب معتبر نیست.");
  }

  return errors;
}

export async function publishResource(
  id: number,
  expectedVersion: number,
  key: string
): Promise<AdminResource> {
  const resources = readResources();
  const resource = resources.find((item) => item.id === id);

  if (!resource) {
    throw new Error("NOT_FOUND");
  }

  const uuidPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  if (
    !uuidPattern.test(key) ||
    !Number.isSafeInteger(expectedVersion) ||
    expectedVersion < 1
  ) {
    throw new Error("INVALID_INPUT");
  }

  const records: Record<string, PublishRecord> = JSON.parse(
    sessionStorage.getItem(PUBLISH_KEY) || "{}"
  );

  const previous = records[key];

  if (previous) {
    if (
      previous.resourceId !== id ||
      previous.expectedVersion !== expectedVersion
    ) {
      throw new Error("IDEMPOTENCY_CONFLICT");
    }

    return structuredClone(previous.response);
  }

  if (resource.version !== expectedVersion) {
    throw new Error("STALE_VERSION");
  }

  if (resource.status !== "draft") {
    throw new Error("INVALID_STATE");
  }

  if (getPublicationErrors(resource).length > 0) {
    throw new Error("INVALID_INPUT");
  }

  const publishedResource: AdminResource = {
    ...resource,
    status: "published",
    version: resource.version + 1,
  };

  saveResources(
    resources.map((item) =>
      item.id === id ? publishedResource : item
    )
  );

  records[key] = {
    resourceId: id,
    expectedVersion,
    response: publishedResource,
  };

  sessionStorage.setItem(PUBLISH_KEY, JSON.stringify(records));

  return publishedResource;
}
