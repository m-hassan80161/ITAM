import { useEffect, useState } from "react";
import { DeviceMovement, inventoryApi } from "../lib/api";
import { useLanguage } from "../lib/locale";
import { usePagination } from "../hooks/usePagination";
import { Pagination } from "./ui/Pagination";

export function DeviceMovementHistory({ deviceId }: { deviceId: string }) {
  const { isEnglish } = useLanguage();
  const t = (ar: string, en: string) => isEnglish ? en : ar;
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<DeviceMovement[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [search, setSearch] = useState("");
  const filtered = items.filter((item) =>
    [item.previousEmail, item.newEmail, item.previousBranch, item.newBranch, item.actorId]
      .some((value) => value?.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())),
  );
  const pagination = usePagination(filtered, {
    storageKey: `device:${deviceId}:movements`, defaultSize: 10,
    queryKey: "deviceMovements", resetKey: search,
  });

  useEffect(() => {
    if (!open || loaded) return;
    let active = true;
    setLoading(true);
    setError(false);
    void inventoryApi.movements(deviceId).then(({ data }) => {
      if (!active) return;
      setItems(data.data);
      setNextCursor(data.nextCursor);
      setLoaded(true);
    }).catch(() => {
      if (active) setError(true);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [open, loaded, deviceId, retry]);

  const loadMore = async () => {
    if (!nextCursor || loading) return;
    setLoading(true);
    setError(false);
    try {
      const { data } = await inventoryApi.movements(deviceId, nextCursor);
      setItems((current) => [...current, ...data.data]);
      setNextCursor(data.nextCursor);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <details className="ui-card p-4 sm:p-5" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer font-semibold text-slate-900">{t("سجل تحركات الجهاز", "Device movement history")}</summary>
      <p className="mt-2 text-sm text-slate-600">{t("تغيّر الفرع مستنتج من الجرد ولا يؤكد انتقال الجهاز فعليًا.", "Branch changes are inferred from inventory and do not confirm physical movement.")}</p>
      {open && (
        <div className="mt-4 space-y-3">
          <label className="block text-sm font-medium">{t("البحث في الحركات المحمّلة", "Search loaded movements")}
            <input value={search} onChange={(event) => setSearch(event.target.value)} className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 px-3 text-start" />
          </label>
          {loading && <p role="status" className="text-sm text-slate-600">{t("جارٍ تحميل الحركات...", "Loading movements...")}</p>}
          {error && <div role="alert" className="text-sm text-red-700">{t("تعذر تحميل الحركات.", "Could not load movements.")}{" "}
            <button type="button" className="min-h-11 underline" onClick={() => loaded ? void loadMore() : setRetry((value) => value + 1)}>{t("إعادة المحاولة", "Retry")}</button>
          </div>}
          {loaded && !loading && filtered.length === 0 && <p className="text-sm text-slate-600">{t("لا توجد حركات مطابقة ضمن النتائج المحمّلة.", "No matching movements among loaded results.")}</p>}
          {pagination.pageItems.map((item) => (
            <article key={item.id} className="rounded-lg border border-slate-200 p-3 text-sm">
              <p className="font-semibold">{item.type === "BRANCH" ? t("تغيّر الفرع المستنتج", "Inferred branch change") : t("تغيير الإسناد", "Assignment change")}</p>
              <p className="mt-1">{t("من:", "From:")} <span dir="auto">{(item.type === "BRANCH" ? item.previousBranch : item.previousEmail ?? item.previousOwnerId) || "—"}</span></p>
              <p>{t("إلى:", "To:")} <span dir="auto">{(item.type === "BRANCH" ? item.newBranch : item.newEmail ?? item.newOwnerId) || "—"}</span></p>
              <p className="mt-1 text-slate-600"><time dateTime={item.occurredAt}>{new Date(item.occurredAt).toLocaleString(isEnglish ? "en-GB" : "ar-EG")}</time> · {item.source === "INVENTORY" ? t("جرد آلي", "Inventory") : t("إسناد يدوي", "Manual assignment")}</p>
              {item.actorId && <p className="text-slate-600">{t("معرّف المسؤول:", "Administrator ID:")} <span dir="ltr">{item.actorId}</span></p>}
            </article>
          ))}
          <Pagination {...pagination} onPage={pagination.setPage} onPageSize={pagination.setPageSize} />
          {nextCursor && <button type="button" disabled={loading} onClick={() => void loadMore()} className="min-h-11 rounded-lg border border-indigo-700 px-4 py-2 text-indigo-700 disabled:opacity-50">{t("تحميل حركات أقدم", "Load older movements")}</button>}
        </div>
      )}
    </details>
  );
}
