import { apiRequest, ApiError } from "./api-client.ts";
import * as mock from "./admin-mock.ts";
import type {
  AdminResource,
  DraftOptions,
  FileType,
  PaginatedResponse,
} from "../types/admin";
import type { DraftInput } from "../types/draft";

const adminPath = "/api/v1/admin";
const resourcesPath = `${adminPath}/resources`;
const useMocks =
  process.env.NODE_ENV === "development" &&
  process.env.NEXT_PUBLIC_USE_MOCKS === "true";

type VersionedDraftInput = Partial<DraftInput> & { expected_version: number };

interface UploadLimits {
  max_file_bytes: number;
  file_types: FileType[];
}

interface UploadedFile {
  file_version_id: number;
  processing_job_id: number;
  processing_status: "pending";
  state: "pending";
}

async function request<T extends { data: unknown }>(path: string, options?: RequestInit) {
  const response = await apiRequest<T>(path, options);
  if (response?.data === undefined) {
    throw new ApiError(0, "INVALID_RESPONSE", "Expected API data.");
  }
  return response;
}

async function requestData<T>(path: string, options?: RequestInit) {
  return (await request<{ data: T }>(path, options)).data;
}

export async function getCurrentAccountPermissions(): Promise<string[]> {
  if (useMocks) return mock.getDemoAccountPermissions();

  const account = await requestData<{ system_permissions?: string[] }>("/api/v1/users/me");
  return Array.isArray(account?.system_permissions) ? account.system_permissions : [];
}

export function listManagedResources(page = 1): Promise<PaginatedResponse<AdminResource>> {
  if (useMocks) return mock.listManagedResources(page);
  return request<PaginatedResponse<AdminResource>>(`${resourcesPath}?page=${page}&page_size=20`);
}

export function getDraftOptions(): Promise<DraftOptions> {
  if (useMocks) return mock.getDraftOptions();
  return requestData<DraftOptions>(`${adminPath}/catalog`);
}

export function createResource(input: DraftInput): Promise<AdminResource> {
  if (useMocks) return mock.createResource(input);
  return requestData<AdminResource>(resourcesPath, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function getManagedResource(id: number): Promise<AdminResource> {
  if (useMocks) return mock.getManagedResource(id);
  return requestData<AdminResource>(`${resourcesPath}/${id}`);
}

export function updateResource(id: number, input: VersionedDraftInput): Promise<AdminResource> {
  if (useMocks) return mock.updateResource(id, input);
  return requestData<AdminResource>(`${resourcesPath}/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function getUploadLimits(): Promise<UploadLimits> {
  if (useMocks) return mock.getUploadLimits();
  return requestData<UploadLimits>(`${adminPath}/upload-limits`);
}

export function uploadResourceFile(id: number, file: File): Promise<UploadedFile> {
  if (useMocks) return mock.uploadResourceFile(id, file);
  const body = new FormData();
  body.set("file", file);
  return requestData<UploadedFile>(`${resourcesPath}/${id}/files`, {
    method: "POST",
    body,
  });
}

export function confirmFileVersion(
  id: number,
  fileVersionId: number,
  expectedVersion: number,
): Promise<AdminResource> {
  if (useMocks) return mock.confirmFileVersion(id, fileVersionId, expectedVersion);
  return requestData<AdminResource>(`${resourcesPath}/${id}/files/${fileVersionId}/confirm`, {
    method: "POST",
    body: JSON.stringify({ expected_version: expectedVersion }),
  });
}

export function publishResource(
  id: number,
  expectedVersion: number,
  key: string,
): Promise<AdminResource> {
  if (useMocks) return mock.publishResource(id, expectedVersion, key);
  return requestData<AdminResource>(`${resourcesPath}/${id}/publish`, {
    method: "POST",
    headers: { "Idempotency-Key": key },
    body: JSON.stringify({ expected_version: expectedVersion }),
  });
}
