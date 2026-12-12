import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FileText } from "lucide-react";
import { AssetMaintenanceReportAsset, assetsApi } from "../../lib/api";
import { useLanguage } from "../../lib/locale";
import { AssetMaintenanceReportDialog } from "../AssetMaintenanceReportDialog";

export function AssetMaintenanceReportLauncher() {
  const { isEnglish } = useLanguage();
  const t = (ar: string, en: string) => isEnglish ? en : ar;
  const [params, setParams] = useSearchParams();
  const search = params.get("maintenanceSearch") ?? "";
  const [open, setOpen] = useState(false);
  const [assets, setAssets] = useState<AssetMaintenanceReportAsset[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    setAssets([]);
    setError("");
    setLoading(true);

    const load = async () => {
      const pageSize = 100;
      const firstPage = await assetsApi.maintenanceReport(search, 0, pageSize);
      const results = [...firstPage.data.data];
      for (let offset = pageSize; offset < firstPage.data.total; offset += pageSize * 4) {
        const pageCount = Math.min(4, Math.ceil((firstPage.data.total - offset) / pageSize));
        const pages = await Promise.all(
          Array.from({ length: pageCount }, (_, index) =>
            assetsApi.maintenanceReport(search, offset + index * pageSize, pageSize),
          ),
        );
        pages.forEach(({ data }) => results.push(...data.data));
      }
      if (active) setAssets(results);
    };

    void load()
      .catch(() => {
        if (active) setError(t("تعذر تحميل بيانات تقرير الصيانة والحركة بالكامل.", "Could not load the complete maintenance and movement report."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, retry, isEnglish, search]);

  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-[220px] flex-1 text-sm font-medium">
          {t("بحث التقرير", "Report search")}
          <input
            type="search"
            value={search}
            maxLength={200}
            onChange={(event) => {
              const next = new URLSearchParams(params);
              if (event.target.value) next.set("maintenanceSearch", event.target.value);
              else next.delete("maintenanceSearch");
              setParams(next, { replace: true });
            }}
            placeholder={t("كود الأصل أو الموديل أو الرقم التسلسلي", "Asset tag, model, or serial number")}
            className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3"
          />
        </label>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium hover:bg-slate-50"
        >
          <FileText className="h-4 w-4" aria-hidden="true" />
          {t("تقرير الصيانة والحركة", "Maintenance & movement report")}
        </button>
      </div>
      <AssetMaintenanceReportDialog
        open={open}
        onClose={() => setOpen(false)}
        assets={assets}
        search={search}
        isEnglish={isEnglish}
        loading={loading}
        error={error}
        onRetry={() => setRetry((value) => value + 1)}
      />
    </>
  );
}
