"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import {
  getPublicErrorMessage,
  formatPublicPagination,
  loadPublicCatalog,
  type PublicCatalogPage,
  type PublicResource,
} from "../lib/public-catalog";

const MAX_QUERY_LENGTH = 200;

function ResourceCard({ resource }: { resource: PublicResource }) {
  const metadata = [
    resource.authors.length ? resource.authors.join("، ") : null,
    resource.publication_year === null ? null : `${resource.publication_year}${resource.calendar === "jalali" ? " (هجری شمسی)" : resource.calendar === "gregorian" ? " (میلادی)" : ""}`,
    resource.file_type?.toUpperCase() ?? null,
  ].filter((value): value is string => Boolean(value));

  return (
    <li>
      <article aria-labelledby={`resource-${resource.id}`}>
        <h2 id={`resource-${resource.id}`}>
          <Link href={`/resources/${resource.id}`}>{resource.title}</Link>
        </h2>
        {metadata.length > 0 && <p>{metadata.join(" · ")}</p>}
        {resource.publisher && <p>ناشر: {resource.publisher}</p>}
        {resource.category && <p>دسته‌بندی: {resource.category}</p>}
        {resource.description && <p>{resource.description}</p>}
      </article>
    </li>
  );
}

export default function HomePage() {
  const [queryInput, setQueryInput] = useState("");
  const [query, setQuery] = useState("");
  const [pageNumber, setPageNumber] = useState(1);
  const [catalog, setCatalog] = useState<PublicCatalogPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [queryError, setQueryError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    setLoading(true);
    setErrorMessage("");

    void loadPublicCatalog(query, pageNumber, controller.signal)
      .then((result) => {
        if (current) setCatalog(result);
      })
      .catch((error: unknown) => {
        if (current) {
          setCatalog(null);
          setErrorMessage(getPublicErrorMessage(error));
        }
      })
      .finally(() => {
        if (current) setLoading(false);
      });

    return () => {
      current = false;
      controller.abort();
    };
  }, [pageNumber, query]);

  function submitSearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (queryInput.length > MAX_QUERY_LENGTH) {
      setQueryError("عبارت جست‌وجو نباید بیش از ۲۰۰ نویسه باشد.");
      return;
    }
    setQueryError("");
    setPageNumber(1);
    setQuery(queryInput.trim());
  }

  const pagination = catalog?.pagination;

  return (
    <section aria-labelledby="catalog-heading">
      <h1 id="catalog-heading">کتابخانه دیجیتال</h1>
      <p>کتاب‌های منتشرشده و در دسترس عموم را جست‌وجو کنید.</p>

      <form onSubmit={submitSearch} role="search" aria-busy={loading}>
        <label htmlFor="catalog-query">جست‌وجوی عنوان، نویسنده یا موضوع</label>
        <input
          id="catalog-query"
          name="q"
          type="search"
          value={queryInput}
          maxLength={MAX_QUERY_LENGTH}
          onChange={(event) => setQueryInput(event.target.value)}
          aria-describedby={queryError ? "catalog-query-error" : undefined}
        />
        {queryError && <p id="catalog-query-error" role="alert">{queryError}</p>}
        <button type="submit" disabled={loading && queryInput.trim() === query}>
          جست‌وجو
        </button>
      </form>

      {loading && <p role="status">در حال بارگذاری کتاب‌ها…</p>}
      {errorMessage && <p role="alert">{errorMessage}</p>}

      {!loading && !errorMessage && catalog && (
        <>
          <p aria-live="polite">
            {pagination?.total_count ?? 0} کتاب
            {query ? ` برای «${query}»` : " در فهرست عمومی"}
          </p>
          {catalog.data.length === 0 ? (
            <p role="status">
              {query ? "نتیجه‌ای برای این عبارت پیدا نشد." : "هنوز کتاب عمومی منتشر نشده است."}
            </p>
          ) : (
            <ul aria-label="فهرست کتاب‌های عمومی">
              {catalog.data.map((resource) => (
                <ResourceCard key={resource.id} resource={resource} />
              ))}
            </ul>
          )}

          <nav aria-label="صفحه‌بندی فهرست کتاب‌ها">
            <button
              type="button"
              onClick={() => setPageNumber((currentPage) => currentPage - 1)}
              disabled={!pagination || pagination.page <= 1 || loading}
            >
              صفحهٔ قبل
            </button>
            <span aria-live="polite">
              {pagination ? formatPublicPagination(pagination) : "در حال دریافت اطلاعات صفحه…"}
            </span>
            <button
              type="button"
              onClick={() => setPageNumber((currentPage) => currentPage + 1)}
              disabled={!pagination || pagination.page >= pagination.total_pages || loading}
            >
              صفحهٔ بعد
            </button>
          </nav>
        </>
      )}
    </section>
  );
}
