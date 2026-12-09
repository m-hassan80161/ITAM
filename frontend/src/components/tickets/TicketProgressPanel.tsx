import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { TicketProgressUpdate } from "../../lib/api";
import { ticketsApi } from "../../lib/ticketsApi";
import { useLanguage } from "../../lib/locale";
import { usePagination } from "../../hooks/usePagination";
import { Pagination } from "../ui/Pagination";

export function TicketProgressPanel({ ticketId }: { ticketId: string }) {
  const { isEnglish } = useLanguage();
  const text = (arabic: string, english: string) => isEnglish ? english : arabic;
  const [expanded, setExpanded] = useState(false);
  const [items, setItems] = useState<TicketProgressUpdate[]>([]);
  const [total, setTotal] = useState(0);
  const [content, setContent] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const pagination = usePagination(items, {
    storageKey: `ticket-progress-${ticketId}`,
    defaultSize: 10,
    total,
    serverSide: true,
    queryKey: `ticketProgress${ticketId}`,
  });
  const skip = (pagination.page - 1) * pagination.pageSize;

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data } = await ticketsApi.progress(ticketId, skip, pagination.pageSize);
      setItems(data.data);
      setTotal(data.total);
    } catch {
      setError(isEnglish
        ? "Unable to load the internal progress history."
        : "تعذر تحميل سجل التقدم الداخلي.");
    } finally {
      setLoading(false);
    }
  }, [isEnglish, pagination.pageSize, skip, ticketId]);

  useEffect(() => {
    if (expanded) void load();
  }, [expanded, load]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = content.trim();
    if (!trimmed) return;
    setSaving(true);
    setError("");
    try {
      await ticketsApi.addProgress(ticketId, trimmed);
      setContent("");
      setTotal((current) => current + 1);
      if (pagination.page !== 1) pagination.setPage(1);
      else await load();
    } catch {
      setError(text("تعذر حفظ تحديث التقدم.", "Unable to save the progress update."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="border-t border-slate-200 pt-3">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
        className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-indigo-800 hover:bg-indigo-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700"
      >
        {text("خطوات الحل والتقدم الداخلي", "Internal solution progress")}
        {expanded ? <ChevronUp className="h-4 w-4" aria-hidden="true" /> : <ChevronDown className="h-4 w-4" aria-hidden="true" />}
      </button>
      {expanded && (
        <div className="mt-3 space-y-3">
          {error && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">
              <span>{error}</span>
              <button type="button" onClick={() => void load()} className="min-h-10 rounded border border-red-300 bg-white px-3 font-medium">
                {text("إعادة المحاولة", "Retry")}
              </button>
            </div>
          )}
          {loading && (
            <div role="status" aria-live="polite" className="space-y-2">
              <div className="ui-skeleton h-12 w-full" />
              <div className="ui-skeleton h-12 w-4/5" />
              <span className="sr-only">{text("جارٍ تحميل سجل التقدم...", "Loading progress history...")}</span>
            </div>
          )}
          {!loading && !error && items.map((item) => (
            <article key={item.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span className="font-semibold text-slate-800">{item.authorName}</span>
                <time dateTime={item.createdAt} dir="ltr">
                  {new Date(item.createdAt).toLocaleString(isEnglish ? "en-GB" : "ar-EG")}
                </time>
              </div>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-800">{item.content}</p>
            </article>
          ))}
          {!loading && !error && total === 0 && (
            <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
              {text("لا توجد تحديثات تقدم بعد.", "No progress updates yet.")}
            </p>
          )}
          {!loading && !error && total > 0 && (
            <Pagination {...pagination} onPage={pagination.setPage} onPageSize={pagination.setPageSize} sizes={[10, 20, 30, 50]} />
          )}
          <form onSubmit={(event) => void submit(event)} className="space-y-2">
            <label htmlFor={`ticket-progress-${ticketId}`} className="block text-sm font-medium text-slate-700">
              {text("إضافة خطوة أو تحديث", "Add a step or update")}
            </label>
            <textarea
              id={`ticket-progress-${ticketId}`}
              value={content}
              onChange={(event) => setContent(event.target.value)}
              maxLength={4000}
              rows={3}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700"
            />
            <button type="submit" disabled={!content.trim() || saving} className="min-h-11 rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-50">
              {saving ? text("جارٍ الحفظ...", "Saving...") : text("حفظ التحديث", "Save update")}
            </button>
          </form>
        </div>
      )}
    </section>
  );
}
