"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import {
  getPublicErrorMessage,
  loadPublicResource,
  type PublicResource,
} from "../../../lib/public-catalog";

function ResourceDetails({ resource }: { resource: PublicResource }) {
  const authors = resource.authors.length ? resource.authors.join("، ") : "ثبت نشده";
  const year = resource.publication_year === null
    ? "ثبت نشده"
    : `${resource.publication_year}${resource.calendar === "jalali" ? " (هجری شمسی)" : resource.calendar === "gregorian" ? " (میلادی)" : ""}`;

  return (
    <article>
      <h1>{resource.title}</h1>
      <dl>
        <dt>نویسنده</dt><dd>{authors}</dd>
        <dt>ناشر</dt><dd>{resource.publisher ?? "ثبت نشده"}</dd>
        <dt>سال انتشار</dt><dd>{year}</dd>
        <dt>زبان</dt><dd>{resource.language ?? "ثبت نشده"}</dd>
        <dt>دسته‌بندی</dt><dd>{resource.category ?? "ثبت نشده"}</dd>
        <dt>قالب</dt><dd>{resource.file_type?.toUpperCase() ?? "ثبت نشده"}</dd>
        <dt>وضعیت دسترسی</dt><dd>عمومی</dd>
      </dl>
      {resource.description && (
        <section aria-labelledby="resource-description-heading">
          <h2 id="resource-description-heading">دربارهٔ کتاب</h2>
          <p>{resource.description}</p>
        </section>
      )}
      {resource.keywords.length > 0 && <p>کلیدواژه‌ها: {resource.keywords.join("، ")}</p>}
      {resource.tags.length > 0 && <p>برچسب‌ها: {resource.tags.join("، ")}</p>}
      {resource.isbn && <p>شابک: {resource.isbn}</p>}
    </article>
  );
}

export default function ResourceDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const [resource, setResource] = useState<PublicResource | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    setLoading(true);
    setErrorMessage("");

    void loadPublicResource(id, controller.signal)
      .then((result) => {
        if (current) setResource(result);
      })
      .catch((error: unknown) => {
        if (current) {
          setResource(null);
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
  }, [id]);

  return (
    <section aria-live="polite">
      {loading && <p role="status">در حال بارگذاری جزئیات کتاب…</p>}
      {!loading && errorMessage && <p role="alert">{errorMessage}</p>}
      {!loading && resource && <ResourceDetails resource={resource} />}
      <p><Link href="/">بازگشت به فهرست کتاب‌ها</Link></p>
    </section>
  );
}
