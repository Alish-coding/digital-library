
export type ResourceStatus = "draft" | "published";

export type FileType = "pdf" | "epub";

export type CalendarType = "jalali" | "gregorian";

export interface AdminResource {
  id: number;
  governing_collection_id: number;
  title: string | null;
  author_ids: number[];
  publisher_id: number | null;
  publication_year: number | null;
  calendar: CalendarType | null;
  language: string | null;
  category_id: number | null;
  tag_ids: number[];
  isbn: string | null;
  description: string;
  keywords: string[];
  access_policy_id: number;
  status: ResourceStatus;
  version: number;
  pending_file_version_id: number | null;
  current_file_version_id: number | null;
  file_type: FileType | null;
  file_name: string | null;
  size_bytes: number | null;
  processing_status: "pending" | null;
  warnings: string[];
}

export interface Pagination {
  page: number;
  page_size: number;
  total_count: number;
  total_pages: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  pagination: Pagination;
}
export interface CatalogItem {
  id: number;
  name: string;
}

export interface DraftOptions {
  authors: CatalogItem[];
  publishers: CatalogItem[];
  categories: CatalogItem[];
  tags: CatalogItem[];
  collections: CatalogItem[];
}