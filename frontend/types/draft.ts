
export interface DraftInput {
  governing_collection_id: number;
  title?: string | null;
  author_ids?: number[];
  publisher_id?: number | null;
  publication_year?: number | null;
  calendar?: "jalali" | "gregorian" | null;
  language?: string | null;
  category_id?: number | null;
  tag_ids?: number[];
  isbn?: string | null;
  description?: string;
  keywords?: string[];
}
