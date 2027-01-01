
"use client";

import { useEffect, useState } from "react";

import AddBookLink from "../../../components/admin/AddBookLink";
import ResourceTable from "../../../components/admin/ResourceTable";
import { listManagedResources } from "../../../lib/admin-api";
import { getPanelErrorMessage } from "../../../lib/api-client";
import type { AdminResource, Pagination } from "../../../types/admin";

export default function ResourcesPage() {
  const [resources, setResources] = useState<AdminResource[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState<Pagination | null>(null);

  useEffect(() => {
    let isActive = true;

    listManagedResources(page)
      .then((response) => {
        if (isActive) {
          setResources(response.data);
          setPagination(response.pagination);
        }
      })
      .catch((error: unknown) => {
        if (isActive) {
          setError(getPanelErrorMessage(error, "دریافت اطلاعات منابع ناموفق بود."));
        }
      })
      .finally(() => {
        if (isActive) {
          setIsLoading(false);
        }
      });

    return () => {
      isActive = false;
    };
  }, [attempt, page]);

  function handleRetry() {
    setError(null);
    setIsLoading(true);
    setAttempt((previous) => previous + 1);
  }

  function handlePageChange(newPage: number) {
    if (!pagination) return;

    if (
      newPage < 1 ||
      newPage > pagination.total_pages ||
      newPage === page
    ) {
      return;
    }

    setError(null);
    setIsLoading(true);
    setPage(newPage);
  }

  return (
    <section>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold">
          مدیریت منابع
        </h1>

        <AddBookLink
          className="rounded-lg bg-blue-600 px-4 py-2 text-white"
        >
          افزودن کتاب جدید
        </AddBookLink>
      </div>

      {isLoading ? (
        <div
          role="status"
          className="rounded-xl border border-gray-200 bg-white p-12 text-center"
        >
          <p className="animate-pulse text-gray-500">
            در حال دریافت اطلاعات...
          </p>
        </div>
      ) : error ? (
        <div className="rounded-xl border border-gray-200 bg-white p-12 text-center">
          <h2 className="text-lg font-bold text-red-600">
            خطا در دریافت اطلاعات
          </h2>

          <p role="alert" className="mt-2 text-sm text-gray-500">
            {error} لطفاً دوباره تلاش کنید.
          </p>

          <button
            type="button"
            onClick={handleRetry}
            className="mt-6 rounded-lg bg-blue-600 px-4 py-2 text-white hover:bg-blue-700"
          >
            تلاش مجدد
          </button>
        </div>
      ) : (
        <>
          <ResourceTable resources={resources} />

          {pagination && pagination.total_pages > 0 && (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
              <p className="text-sm text-gray-500">
                تعداد کل منابع: {pagination.total_count}
              </p>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => handlePageChange(page - 1)}
                  disabled={page <= 1}
                  className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  صفحه قبل
                </button>

                <span className="text-sm text-gray-600">
                  صفحه {page} از {pagination.total_pages}
                </span>

                <button
                  type="button"
                  onClick={() => handlePageChange(page + 1)}
                  disabled={page >= pagination.total_pages}
                  className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  صفحه بعد
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
