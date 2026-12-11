import type { AdminResource, DraftOptions } from "../types/admin";
import type { DraftInput } from "../types/draft";

export function readDraftForm(form: FormData, options: DraftOptions) {
  function value(name: string) {
    return String(form.get(name) ?? "").trim();
  }

  function number(name: string) {
    const text = value(name);
    return text ? Number(text) : null;
  }

  const collectionId = number("governing_collection_id");
  if (collectionId === null || !options.collections.some(({ id }) => id === collectionId)) {
    return { error: "لطفاً مجموعه کتاب را انتخاب کنید." };
  }

  const year = number("publication_year");
  const calendar = value("calendar") || null;
  if (calendar !== null && calendar !== "jalali" && calendar !== "gregorian") {
    return { error: "نوع تقویم معتبر نیست." };
  }
  if ((year !== null) !== (calendar !== null)) {
    return { error: "سال انتشار و نوع تقویم باید با هم وارد شوند." };
  }
  if (year !== null && (!Number.isSafeInteger(year) || year < 1)) {
    return { error: "سال انتشار معتبر نیست." };
  }

  const input: DraftInput = {
    governing_collection_id: collectionId,
    title: value("title") || null,
    language: value("language") || null,
    author_ids: form.getAll("author_ids").map(Number),
    publisher_id: number("publisher_id"),
    category_id: number("category_id"),
    tag_ids: form.getAll("tag_ids").map(Number),
    publication_year: year,
    calendar,
    isbn: value("isbn") || null,
    keywords: value("keywords").split(/[,،]/).map((text) => text.trim()).filter(Boolean),
    description: value("description"),
  };
  return { input };
}

export function getDraftChanges(input: DraftInput, resource: AdminResource): Partial<DraftInput> {
  const changes = Object.entries(input).filter(([field, value]) => {
    const saved = resource[field as keyof DraftInput];
    if (Array.isArray(value) && Array.isArray(saved)) {
      if (field === "keywords") return value.join("، ") !== saved.join("، ");
      return (
        value.length !== saved.length ||
        value.some((id) => !saved.some((existing) => existing === id))
      );
    }
    return value !== saved;
  });
  return Object.fromEntries(changes);
}
