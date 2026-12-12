import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  AssetAnalyticsFilters,
  AssetMaintenanceAnalytics,
  MaintenanceAssetCostRow,
  MaintenanceCostTable,
  MaintenanceItemCostRow,
  assetAnalyticsApi,
} from "../../lib/api";
import { EmptyState, ErrorState, Skeleton } from "../Ui";
import { useLanguage } from "../../lib/locale";
import { Bars, ChartCard, Donut, PALETTE, card } from "./Charts";
import { Pagination } from "../ui/Pagination";

function savedPageSize(key: string) {
  try {
    const saved = Number(localStorage.getItem(key));
    if ([10, 25, 50, 100].includes(saved)) return saved;
  } catch {
    // URL pagination continues to work when storage is unavailable.
  }
  return 25;
}

function reportMoney(value: string | number, isEnglish: boolean) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "—";
  return new Intl.NumberFormat(isEnglish ? "en-US" : "ar-EG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function MaintenanceAnalytics({ filters }: { filters: AssetAnalyticsFilters }) {
  const { isEnglish } = useLanguage();
  const t = (ar: string, en: string) => (isEnglish ? en : ar);
  const [params, setParams] = useSearchParams();
  const filterKey = JSON.stringify(filters);
  const [trendGroup, setTrendGroup] = useState<"month" | "year">("month");
  const [data, setData] = useState<AssetMaintenanceAnalytics | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const tableView = params.get("maintenanceCostView") === "items" ? "items" : "assets";
  const [tableSearch, setTableSearch] = useState(params.get("maintenanceCostSearch") ?? "");
  const itemPage = Math.max(1, Number(params.get("maintenanceItemPage") ?? 1) || 1);
  const assetPage = Math.max(1, Number(params.get("maintenanceAssetPage") ?? 1) || 1);
  const requestedItemPageSize = Number(params.get("maintenanceItemPageSize") ?? savedPageSize("pageSize:maintenance-cost-items"));
  const requestedAssetPageSize = Number(params.get("maintenanceAssetPageSize") ?? savedPageSize("pageSize:maintenance-cost-assets"));
  const itemPageSize = [10, 25, 50, 100].includes(requestedItemPageSize) ? requestedItemPageSize : 25;
  const assetPageSize = [10, 25, 50, 100].includes(requestedAssetPageSize) ? requestedAssetPageSize : 25;
  const [itemCosts, setItemCosts] = useState<MaintenanceCostTable<MaintenanceItemCostRow> | null>(null);
  const [assetCosts, setAssetCosts] = useState<MaintenanceCostTable<MaintenanceAssetCostRow> | null>(null);
  const [tableError, setTableError] = useState("");
  const [tableLoading, setTableLoading] = useState(false);
  const [tableRetry, setTableRetry] = useState(0);

  const updateParams = (updates: Record<string, string>) => {
    const next = new URLSearchParams(params);
    Object.entries(updates).forEach(([key, value]) => next.set(key, value));
    setParams(next, { replace: true });
  };

  const load = useCallback(() => {
    setLoading(true);
    setError("");
    assetAnalyticsApi.maintenance({ ...JSON.parse(filterKey), trendGroup })
      .then((r) => setData(r.data))
      .catch(() => setError(t("تعذر تحميل تحليلات الصيانة.", "Could not load maintenance analytics.")))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey, trendGroup]);
  useEffect(load, [load]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if ((params.get("maintenanceCostSearch") ?? "") === tableSearch) return;
      updateParams({
        maintenanceCostSearch: tableSearch,
        maintenanceItemPage: "1",
        maintenanceAssetPage: "1",
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [params, tableSearch]);

  useEffect(() => {
    setTableSearch(params.get("maintenanceCostSearch") ?? "");
  }, [params]);

  useEffect(() => {
    updateParams({ maintenanceItemPage: "1", maintenanceAssetPage: "1" });
    // Filter changes reset both server-paginated tables.
  }, [filterKey]);

  useEffect(() => {
    let active = true;
    setTableLoading(true);
    setTableError("");
    const request = tableView === "items"
      ? assetAnalyticsApi.maintenanceItems({
          ...JSON.parse(filterKey),
          page: itemPage,
          pageSize: itemPageSize,
          ...(tableSearch ? { search: tableSearch } : {}),
        })
      : assetAnalyticsApi.maintenanceAssets({
          ...JSON.parse(filterKey),
          page: assetPage,
          pageSize: assetPageSize,
          ...(tableSearch ? { search: tableSearch } : {}),
        });
    request.then(({ data: result }) => {
      if (!active) return;
      if (tableView === "items") setItemCosts(result as MaintenanceCostTable<MaintenanceItemCostRow>);
      else setAssetCosts(result as MaintenanceCostTable<MaintenanceAssetCostRow>);
    }).catch(() => {
      if (active) setTableError(t("تعذر تحميل جدول تكاليف الصيانة.", "Could not load the maintenance cost table."));
    }).finally(() => {
      if (active) setTableLoading(false);
    });
    return () => {
      active = false;
    };
  }, [assetPage, assetPageSize, filterKey, itemPage, itemPageSize, tableRetry, tableSearch, tableView, isEnglish]);

  useEffect(() => {
    const activeResult = tableView === "items" ? itemCosts : assetCosts;
    const page = tableView === "items" ? itemPage : assetPage;
    if (activeResult && page > activeResult.pageCount) {
      updateParams({ [tableView === "items" ? "maintenanceItemPage" : "maintenanceAssetPage"]: String(activeResult.pageCount) });
    }
  }, [assetCosts, assetPage, itemCosts, itemPage, tableView]);

  if (error) return <ErrorState description={error} onRetry={load} />;
  if (!data) return <div className="space-y-4"><Skeleton /><Skeleton /><Skeleton /></div>;

  const num = (value: number) => value.toLocaleString("en-US");
  const fmtDate = (value: string) => new Date(value).toLocaleDateString("en-GB");
  const unknown = t("غير محدد", "Unspecified");
  const k = data.kpis;
  const kpis = [
    { label: t("إجمالي سجلات الصيانة", "Maintenance records"), value: num(k.records), note: "" },
    { label: t("أصول تمت صيانتها", "Assets maintained"), value: num(k.maintainedAssets), note: `${k.maintainedAssetsPercent}% ${t("من الأصول", "of assets")}` },
    { label: t("متوسط الصيانة لكل أصل", "Average per asset"), value: String(k.averagePerAsset), note: "" },
    { label: t("متوسط تكلفة العملية", "Average cost per operation"), value: reportMoney(k.averageCost, isEnglish), note: `${num(k.costedRecords)} ${t("عمليات بتكلفة مسجلة", "costed operations")}` },
    { label: t(`أصول متكررة الصيانة (${data.frequentThreshold}+)`, `Frequently maintained (${data.frequentThreshold}+)`), value: num(k.frequentAssets), note: "" },
    { label: t("إجمالي تكلفة الصيانة", "Total maintenance cost"), value: reportMoney(k.totalCost, isEnglish), note: `${num(k.costedRecords)} ${t("عملية بتكلفة مسجلة", "costed operations")}` },
  ];
  const trendData = data.trend.map((row) => {
    const d = new Date(row.period);
    return { name: data.trendGroup === "year" ? String(d.getUTCFullYear()) : `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`, value: row.count };
  });
  const assetLink = (id: string, code: string) => <Link to={`/assets/${id}`} className="font-medium text-blue-700 hover:underline" dir="ltr">{code}</Link>;

  return (
    <div className={loading ? "space-y-6 opacity-70 transition-opacity" : "space-y-6"} aria-busy={loading}>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-3 2xl:grid-cols-6">
        {kpis.map((kpi) => (
          <div key={kpi.label} className={card}>
            <p className="text-sm text-slate-600">{kpi.label}</p>
            <p className="mt-2 text-3xl font-bold text-slate-900" dir="ltr">{kpi.value}</p>
            {kpi.note && <p className="mt-1 text-xs text-slate-600" dir="ltr">{kpi.note}</p>}
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2 print:grid-cols-2">
        <ChartCard title={t("اتجاه الصيانة", "Maintenance trend")} empty={trendData.length === 0}>
          <div className="mb-3 flex gap-2" dir={isEnglish ? "ltr" : "rtl"}>
            {(["month", "year"] as const).map((g) => (
              <button key={g} type="button" onClick={() => setTrendGroup(g)} aria-pressed={trendGroup === g}
                className={`rounded-lg border px-3 py-1 text-sm ${trendGroup === g ? "border-indigo-600 bg-indigo-600 text-white" : "border-slate-300 bg-white"}`}>
                {g === "month" ? t("شهري", "Monthly") : t("سنوي", "Yearly")}
              </button>
            ))}
          </div>
          <div className="h-64">
            <ResponsiveContainer>
              <LineChart data={trendData} margin={{ right: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} /><YAxis allowDecimals={false} /><Tooltip />
                <Line type="monotone" dataKey="value" stroke="#d97706" strokeWidth={2} dot isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
        <ChartCard title={t("الصيانة حسب الفئة", "Maintenance by category")} empty={data.byCategory.length === 0}>
          <Donut data={data.byCategory.map((c, i) => ({ name: isEnglish ? c.nameEn : c.nameAr, value: c.count, percent: c.percent, color: PALETTE[i % PALETTE.length] }))} />
        </ChartCard>
        <ChartCard title={t("الصيانة حسب الفرع", "Maintenance by branch")} empty={data.byBranch.length === 0}>
          <Bars horizontal data={data.byBranch.map((b) => ({ name: b.name || unknown, value: b.count }))} color="#0891b2" />
        </ChartCard>
        <ChartCard title={t("أكثر المشاكل تكرارًا", "Most recurring issues")} empty={data.recurringIssues.length === 0}>
          <Bars horizontal data={data.recurringIssues.map((i) => ({ name: i.summary.slice(0, 24), value: i.count }))} color="#dc2626" />
        </ChartCard>
        <ChartCard title={t("تكلفة الصيانة عبر الزمن", "Maintenance cost over time")} empty={data.trend.every((row) => Number(row.cost) === 0)}>
          <div className="h-64" dir="ltr">
            <ResponsiveContainer>
              <LineChart data={data.trend.map((row) => ({
                name: data.trendGroup === "year"
                  ? new Date(row.period).getUTCFullYear().toString()
                  : `${new Date(row.period).getUTCFullYear()}-${String(new Date(row.period).getUTCMonth() + 1).padStart(2, "0")}`,
                cost: Number(row.cost),
              }))}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip formatter={(value) => reportMoney(String(value), isEnglish)} />
                <Line type="monotone" dataKey="cost" name={t("التكلفة", "Cost")} stroke="#059669" strokeWidth={2} dot isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
        <ChartCard title={t("تكلفة الصيانة حسب نوع الجهاز", "Maintenance cost by asset type")} empty={!data.byCategory.some((row) => Number(row.cost) > 0)}>
          <Bars horizontal data={data.byCategory.map((row) => ({
            name: isEnglish ? row.nameEn : row.nameAr,
            value: Number(row.cost),
          }))} color="#4f46e5" />
        </ChartCard>
        <ChartCard title={t("تكلفة الصيانة حسب الفرع", "Maintenance cost by branch")} empty={!data.byBranch.some((row) => Number(row.cost) > 0)}>
          <Bars horizontal data={data.byBranch.map((row) => ({
            name: row.name || unknown,
            value: Number(row.cost),
          }))} color="#0891b2" />
        </ChartCard>
        <ChartCard title={t("أكثر بنود الصيانة استخدامًا", "Most used maintenance items")} empty={data.byItem.length === 0}>
          <Bars horizontal data={data.byItem.map((row) => ({
            name: row.itemName,
            value: row.occurrences,
          }))} color="#d97706" />
        </ChartCard>
      </div>

      {data.periodComparison && (
        <section className={`${card} grid gap-3 sm:grid-cols-3`}>
          <div>
            <p className="text-sm text-slate-600">{t("الفترة الحالية", "Current period")}</p>
            <p className="mt-1 text-xl font-bold" dir="ltr">{reportMoney(data.periodComparison.currentCost, isEnglish)}</p>
          </div>
          <div>
            <p className="text-sm text-slate-600">{t("الفترة السابقة المماثلة", "Previous matching period")}</p>
            <p className="mt-1 text-xl font-bold" dir="ltr">{reportMoney(data.periodComparison.previousCost, isEnglish)}</p>
          </div>
          <div>
            <p className="text-sm text-slate-600">{t("التغير", "Change")}</p>
            <p className={`mt-1 text-xl font-bold ${Number(data.periodComparison.changeAmount) > 0 ? "text-red-700" : "text-emerald-700"}`} dir="ltr">
              {reportMoney(data.periodComparison.changeAmount, isEnglish)}
              {data.periodComparison.changePercent !== null && ` (${data.periodComparison.changePercent}%)`}
            </p>
          </div>
        </section>
      )}

      <section className={`${card} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">{t("تفاصيل تكاليف الصيانة", "Maintenance cost details")}</h2>
          <div className="flex flex-wrap gap-2" role="tablist" aria-label={t("عرض التكاليف حسب", "Cost table view")}>
            {(["assets", "items"] as const).map((view) => (
              <button
                key={view}
                type="button"
                role="tab"
                aria-selected={tableView === view}
                onClick={() => updateParams({
                  maintenanceCostView: view,
                  [view === "assets" ? "maintenanceAssetPage" : "maintenanceItemPage"]: "1",
                })}
                className={`min-h-11 rounded-lg border px-3 text-sm font-medium ${tableView === view ? "border-indigo-700 bg-indigo-700 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}
              >
                {view === "assets" ? t("حسب الجهاز", "By asset") : t("حسب البند", "By item")}
              </button>
            ))}
          </div>
        </div>
        <label className="block max-w-xl text-sm font-medium">
          {t("بحث", "Search")}
          <input type="search" value={tableSearch} onChange={(event) => setTableSearch(event.target.value)} maxLength={200} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3" placeholder={tableView === "assets" ? t("كود الأصل أو الموديل", "Asset code or model") : t("اسم بند الصيانة", "Maintenance item name")} />
        </label>
        {tableError && <ErrorState description={tableError} onRetry={() => setTableRetry((value) => value + 1)} />}
        {tableLoading && !(tableView === "items" ? itemCosts : assetCosts) && <Skeleton label={t("جارٍ تحميل تكاليف الصيانة...", "Loading maintenance costs...")} />}
        {tableView === "assets" && assetCosts && (
          assetCosts.items.length ? (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[700px] text-start text-sm">
                <thead className="sticky top-0 bg-slate-50 text-slate-700">
                  <tr>
                    <th className="px-3 py-3">{t("الأصل", "Asset")}</th>
                    <th className="px-3 py-3">{t("النوع", "Type")}</th>
                    <th className="px-3 py-3">{t("الفرع", "Branch")}</th>
                    <th className="px-3 py-3">{t("عدد العمليات", "Operations")}</th>
                    <th className="px-3 py-3">{t("إجمالي التكلفة", "Total cost")}</th>
                    <th className="px-3 py-3">{t("آخر صيانة", "Last maintenance")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {assetCosts.items.map((row) => (
                    <tr key={row.assetId} className="hover:bg-slate-50">
                      <td className="px-3 py-3">
                        <Link to={`/assets/${row.assetId}`} className="font-medium text-blue-700 hover:underline" dir="ltr">{row.assetCode}</Link>
                        <span className="ms-2 text-slate-600">{row.modelName}</span>
                      </td>
                      <td className="px-3 py-3">{isEnglish ? row.typeNameEn : row.typeNameAr}</td>
                      <td className="px-3 py-3">{row.branch || unknown}</td>
                      <td className="px-3 py-3" dir="ltr">{num(row.records)}</td>
                      <td className="px-3 py-3 font-semibold" dir="ltr">{reportMoney(row.totalCost, isEnglish)}</td>
                      <td className="px-3 py-3">{fmtDate(row.lastMaintenanceDate)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : !tableLoading ? <EmptyState title={t("لا توجد تكاليف مسجلة للأجهزة في هذه الفترة", "No recorded asset costs in this period")} /> : null
        )}
        {tableView === "items" && itemCosts && (
          itemCosts.items.length ? (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[520px] text-start text-sm">
                <thead className="sticky top-0 bg-slate-50 text-slate-700">
                  <tr>
                    <th className="px-3 py-3">{t("بند الصيانة", "Maintenance item")}</th>
                    <th className="px-3 py-3">{t("عدد مرات الاستخدام", "Occurrences")}</th>
                    <th className="px-3 py-3">{t("إجمالي الكمية", "Total quantity")}</th>
                    <th className="px-3 py-3">{t("إجمالي التكلفة", "Total cost")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {itemCosts.items.map((row) => (
                    <tr key={row.itemName} className="hover:bg-slate-50">
                      <td className="px-3 py-3 font-medium">{row.itemName}</td>
                      <td className="px-3 py-3" dir="ltr">{num(row.occurrences)}</td>
                      <td className="px-3 py-3" dir="ltr">{row.quantity}</td>
                      <td className="px-3 py-3 font-semibold" dir="ltr">{reportMoney(row.totalCost, isEnglish)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : !tableLoading ? <EmptyState title={t("لا توجد بنود صيانة بتكاليف مسجلة", "No maintenance items with recorded costs")} /> : null
        )}
        {(tableView === "items" ? itemCosts : assetCosts)?.total ? (
          <div className="overflow-hidden rounded-xl border border-slate-200">
            {tableView === "items" && itemCosts ? (
              <Pagination
                page={itemCosts.page}
                pageCount={itemCosts.pageCount}
                pageSize={itemCosts.pageSize}
                total={itemCosts.total}
                from={(itemCosts.page - 1) * itemCosts.pageSize + 1}
                to={Math.min(itemCosts.page * itemCosts.pageSize, itemCosts.total)}
                onPage={(page) => updateParams({ maintenanceItemPage: String(page) })}
                onPageSize={(pageSize) => {
                  try { localStorage.setItem("pageSize:maintenance-cost-items", String(pageSize)); } catch { /* URL remains available. */ }
                  updateParams({ maintenanceItemPageSize: String(pageSize), maintenanceItemPage: "1" });
                }}
              />
            ) : assetCosts ? (
              <Pagination
                page={assetCosts.page}
                pageCount={assetCosts.pageCount}
                pageSize={assetCosts.pageSize}
                total={assetCosts.total}
                from={(assetCosts.page - 1) * assetCosts.pageSize + 1}
                to={Math.min(assetCosts.page * assetCosts.pageSize, assetCosts.total)}
                onPage={(page) => updateParams({ maintenanceAssetPage: String(page) })}
                onPageSize={(pageSize) => {
                  try { localStorage.setItem("pageSize:maintenance-cost-assets", String(pageSize)); } catch { /* URL remains available. */ }
                  updateParams({ maintenanceAssetPageSize: String(pageSize), maintenanceAssetPage: "1" });
                }}
              />
            ) : null}
          </div>
        ) : null}
      </section>

      <div className="grid gap-4 lg:grid-cols-2 print:grid-cols-2">
        <section className={`${card} break-inside-avoid`}>
          <h2 className="font-semibold">{t("أكثر الأصول صيانة", "Most maintained assets")}</h2>
          {data.topAssets.length === 0 ? <EmptyState title={t("لا توجد سجلات صيانة", "No maintenance records")} /> : (
            <ul className="mt-3 divide-y divide-slate-100 text-sm">
              {data.topAssets.map((row) => (
                <li key={row.assetId} className="flex items-center justify-between gap-2 py-2">
                  <span className="flex gap-3">{row.asset ? assetLink(row.assetId, row.asset.assetCode) : "—"}<span>{row.asset?.modelName || ""}</span></span>
                  <span className="text-slate-600"><b dir="ltr">{row.count}</b> · {fmtDate(row.lastMaintenanceDate)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className={`${card} break-inside-avoid`}>
          <h2 className="font-semibold">{t("آخر عمليات الصيانة", "Latest maintenance")}</h2>
          {data.recent.length === 0 ? <EmptyState title={t("لا توجد سجلات صيانة", "No maintenance records")} /> : (
            <ul className="mt-3 divide-y divide-slate-100 text-sm">
              {data.recent.map((row) => (
                <li key={row.id} className="py-2">
                  <p>{assetLink(row.assetId, row.asset?.assetCode ?? "—")} <span className="text-slate-600">{row.summary}</span></p>
                  <p className="text-xs text-slate-600">{row.createdByName} · {fmtDate(row.maintenanceDate)}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className={`${card} break-inside-avoid`}>
          <h2 className="font-semibold">{t("الأجهزة الأعلى تكلفة في الصيانة", "Highest maintenance costs by asset")}</h2>
          {data.topCostAssets.length === 0 ? <EmptyState title={t("لا توجد تكاليف مسجلة", "No recorded costs")} /> : (
            <ul className="mt-3 divide-y divide-slate-100 text-sm">
              {data.topCostAssets.map((row) => (
                <li key={row.assetId} className="flex items-center justify-between gap-3 py-2">
                  <span className="flex min-w-0 flex-wrap gap-2">
                    {row.asset ? assetLink(row.assetId, row.asset.assetCode) : "—"}
                    <span className="truncate">{row.asset?.modelName || ""}</span>
                  </span>
                  <span className="shrink-0 font-semibold" dir="ltr">{reportMoney(row.totalCost, isEnglish)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
