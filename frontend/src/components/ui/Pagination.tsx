import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLanguage } from "../../lib/locale";

export type PaginationProps = {
  page: number;
  pageCount: number;
  pageSize: number;
  total: number;
  from: number;
  to: number;
  onPage: (page: number) => void;
  onPageSize: (pageSize: number) => void;
  sizes?: number[];
};

function getPages(page: number, count: number): (number | "…")[] {
  if (count <= 7) return Array.from({ length: count }, (_, index) => index + 1);
  const pages: (number | "…")[] = [1];
  const start = Math.max(2, page - 1);
  const end = Math.min(count - 1, page + 1);
  if (start > 2) pages.push("…");
  for (let current = start; current <= end; current += 1) pages.push(current);
  if (end < count - 1) pages.push("…");
  pages.push(count);
  return pages;
}

export function Pagination({
  page,
  pageCount,
  pageSize,
  total,
  from,
  to,
  onPage,
  onPageSize,
  sizes = [10, 20, 30, 50],
}: PaginationProps) {
  const { isEnglish } = useLanguage();
  if (total === 0) return null;

  const buttonClass =
    "inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <nav
      aria-label={isEnglish ? "Pagination" : "ترقيم الصفحات"}
      className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-4 py-3 text-sm"
    >
      <p className="text-slate-700">
        {isEnglish ? "Showing" : "عرض"} <b dir="ltr">{from}–{to}</b> {isEnglish ? "of" : "من"} <b>{total}</b>
      </p>
      <div className="flex items-center gap-1">
        <button
          type="button"
          className={buttonClass}
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
          {isEnglish ? "Previous" : "السابق"}
        </button>
        <span className="px-2 text-slate-700 sm:hidden">
          {isEnglish ? `Page ${page} of ${pageCount}` : `صفحة ${page} من ${pageCount}`}
        </span>
        <div className="hidden items-center gap-1 sm:flex">
          {getPages(page, pageCount).map((current, index) =>
            current === "…" ? (
              <span key={`ellipsis-${index}`} className="px-1 text-slate-500" aria-hidden="true">
                …
              </span>
            ) : (
              <button
                key={current}
                type="button"
                aria-current={current === page ? "page" : undefined}
                aria-label={isEnglish ? `Page ${current}` : `الصفحة ${current}`}
                className={`${buttonClass} ${
                  current === page
                    ? "border-blue-700 bg-blue-700 text-white hover:bg-blue-700"
                    : ""
                }`}
                onClick={() => onPage(current)}
              >
                {current}
              </button>
            ),
          )}
        </div>
        <button
          type="button"
          className={buttonClass}
          disabled={page >= pageCount}
          onClick={() => onPage(page + 1)}
        >
          {isEnglish ? "Next" : "التالي"}
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <label className="flex items-center gap-2 text-slate-700">
        {isEnglish ? "Rows per page" : "عدد الصفوف"}
        <select
          value={pageSize}
          onChange={(event) => onPageSize(Number(event.target.value))}
          className="min-h-11 rounded-lg border border-slate-300 bg-white px-2 text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
        >
          {sizes.map((size) => (
            <option key={size} value={size}>{size}</option>
          ))}
        </select>
      </label>
    </nav>
  );
}
