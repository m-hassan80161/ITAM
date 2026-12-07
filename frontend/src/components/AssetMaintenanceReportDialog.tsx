import { useMemo, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { FileCode2, FileSpreadsheet, Printer, X } from "lucide-react";
import type { AssetMaintenanceReportAsset } from "../lib/api";
import { Skeleton } from "./Ui";
import { Pagination } from "./ui/Pagination";
import { usePagination } from "../hooks/usePagination";

type Props = {
  open: boolean;
  onClose: () => void;
  assets: AssetMaintenanceReportAsset[];
  search: string;
  isEnglish: boolean;
  loading: boolean;
  error: string;
  onRetry: () => void;
};

type ReportRow = {
  id: string;
  kind: "maintenance" | "movement";
  assetCode: string;
  modelName: string;
  location: string;
  date: string;
  fromLocation: string;
  toLocation: string;
  peopleAndDepartments: string;
  employeeEmails: string;
  details: string;
  actor: string;
};

type ChartItem = { label: string; value: number; color: string };

function localize(isEnglish: boolean, arabic: string, english: string) {
  return isEnglish ? english : arabic;
}

function reportDate(value: string | null | undefined, isEnglish: boolean) {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return new Intl.DateTimeFormat(isEnglish ? "en-GB" : "ar-EG", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

function assetLocation(asset: AssetMaintenanceReportAsset) {
  return [asset.branch ?? asset.location, asset.department, asset.employee?.name]
    .filter(Boolean)
    .join(" · ");
}

function maintenanceRow(asset: AssetMaintenanceReportAsset, record: AssetMaintenanceReportAsset["maintenance"][number]): ReportRow {
  return {
    id: `maintenance-${record.id}`,
    kind: "maintenance",
    assetCode: asset.assetCode,
    modelName: asset.modelName,
    location: assetLocation(asset),
    date: record.maintenanceDate,
    fromLocation: "",
    toLocation: "",
    peopleAndDepartments: "",
    employeeEmails: "",
    details: [record.summary, record.details].filter(Boolean).join(" — "),
    actor: record.createdByName,
  };
}

function movementRow(asset: AssetMaintenanceReportAsset, change: AssetMaintenanceReportAsset["locationHistory"][number], isEnglish: boolean): ReportRow {
  const transition = (department: string | null, employee: string | null) =>
    [department, employee].filter(Boolean).join(" · ");
  const from = transition(change.fromDepartment, change.fromEmployeeName);
  const to = transition(change.toDepartment, change.toEmployeeName);
  const localize = (arabic: string, english: string) => isEnglish ? english : arabic;
  return {
    id: `movement-${change.id}`,
    kind: "movement",
    assetCode: asset.assetCode,
    modelName: asset.modelName,
    location: assetLocation(asset),
    date: change.changedAt,
    fromLocation: change.fromLocation ?? "",
    toLocation: change.toLocation,
    peopleAndDepartments: [
      from ? `${localize("من", "From")}: ${from}` : "",
      to ? `${localize("إلى", "To")}: ${to}` : "",
    ].filter(Boolean).join(" · "),
    employeeEmails: [change.fromEmployeeEmail, change.toEmployeeEmail].filter(Boolean).join(" · "),
    details: change.fromLocation
      ? `${change.fromLocation} → ${change.toLocation}`
      : `${localize("تم تسجيل الجهاز في", "Device registered at")} ${change.toLocation}`,
    actor: change.changedByName,
  };
}

function getRows(assets: AssetMaintenanceReportAsset[], isEnglish: boolean) {
  const rows = assets.flatMap((asset) => [
    ...(asset.maintenance ?? []).map((record) => maintenanceRow(asset, record)),
    ...(asset.locationHistory ?? []).map((change) => movementRow(asset, change, isEnglish)),
  ]);
  return rows.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
}

function escapeHtml(value: string | number | null | undefined) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function downloadFile(contents: string, mimeType: string, fileName: string) {
  const url = URL.createObjectURL(new Blob([contents], { type: mimeType }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function getHeaders(isEnglish: boolean) {
  return isEnglish
    ? ["Record type", "Asset code", "Model", "Current location", "Date", "From location", "To location", "Department / employee changes", "Employee email(s)", "Details", "Recorded by"]
    : ["نوع السجل", "رمز الأصل", "الموديل", "الموقع الحالي", "التاريخ", "من الموقع", "إلى الموقع", "تغييرات الإدارة / الموظف", "بريد الموظف", "التفاصيل", "المسجل بواسطة"];
}

function rowValues(row: ReportRow, isEnglish: boolean) {
  return [
    localize(isEnglish, row.kind === "maintenance" ? "صيانة" : "حركة", row.kind === "maintenance" ? "Maintenance" : "Movement"),
    row.assetCode,
    row.modelName,
    row.location,
    reportDate(row.date, isEnglish),
    row.fromLocation,
    row.toLocation,
    row.peopleAndDepartments,
    row.employeeEmails,
    row.details,
    row.actor,
  ];
}

function createReportHtml(assets: AssetMaintenanceReportAsset[], rows: ReportRow[], search: string, isEnglish: boolean) {
  const maintenanceCount = rows.filter((row) => row.kind === "maintenance").length;
  const movementCount = rows.length - maintenanceCount;
  const assetsWithHistory = new Set(rows.map((row) => row.assetCode)).size;
  const now = new Date();
  const monthFormatter = new Intl.DateTimeFormat(isEnglish ? "en-US" : "ar-EG", { month: "short", year: "2-digit" });
  const months = Array.from({ length: 12 }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - 11 + index, 1);
    return { key: `${date.getFullYear()}-${date.getMonth()}`, label: monthFormatter.format(date) };
  });
  const monthlyCounts = new Map(months.map(({ key }) => [key, 0]));
  rows.forEach((row) => {
    const date = new Date(row.date);
    const key = `${date.getFullYear()}-${date.getMonth()}`;
    if (monthlyCounts.has(key)) monthlyCounts.set(key, (monthlyCounts.get(key) ?? 0) + 1);
  });
  const charts: Array<{ title: string; items: ChartItem[] }> = [
    {
      title: localize(isEnglish, "السجلات حسب النوع", "Records by type"),
      items: [
        { label: localize(isEnglish, "الصيانة", "Maintenance"), value: maintenanceCount, color: "#059669" },
        { label: localize(isEnglish, "الحركة", "Movement"), value: movementCount, color: "#2563eb" },
      ],
    },
    {
      title: localize(isEnglish, "السجلات شهريًا · آخر 12 شهرًا", "Records by month · last 12 months"),
      items: months.map(({ key, label }) => ({ label, value: monthlyCounts.get(key) ?? 0, color: "#4f46e5" })),
    },
  ];
  const maximumFor = (items: ChartItem[]) => Math.max(1, ...items.map((item) => item.value));
  const chartMarkup = charts.map(({ title, items }) => `
    <section class="chart">
      <h2>${escapeHtml(title)}</h2>
      ${items.map((item) => `
        <div class="bar-row">
          <div class="bar-label"><span>${escapeHtml(item.label)}</span><strong>${item.value}</strong></div>
          <div class="bar-track"><span style="width:${(item.value / maximumFor(items)) * 100}%;background:${item.color}"></span></div>
        </div>`).join("")}
    </section>`).join("");
  const headers = getHeaders(isEnglish);
  const tableRows = rows.map((row) => `
    <tr>${rowValues(row, isEnglish).map((value, index) => `<td${index === 1 || index === 4 || index === 8 ? ' dir="ltr"' : ' dir="auto"'}>${escapeHtml(value)}</td>`).join("")}</tr>`).join("");
  const generatedAt = reportDate(now.toISOString(), isEnglish);
  const title = localize(isEnglish, "تقرير الصيانات وتحركات الأجهزة", "Asset maintenance and movement report");
  const filterLabel = localize(isEnglish, "بحث الجهاز", "Device search");
  const sourceNotice = localize(
    isEnglish,
    "يعرض التقرير كل الأجهزة المطابقة، مع كامل سجلات الصيانة والتحركات، ويتم تحميل النتائج على دفعات للحفاظ على أداء النظام.",
    "This report includes every matching asset and its complete maintenance and movement history. Results are loaded in pages to keep requests bounded.",
  );
  const unmatchedCount = Math.max(assets.length - assetsWithHistory, 0);

  return `<!doctype html>
<html lang="${isEnglish ? "en" : "ar"}" dir="${isEnglish ? "ltr" : "rtl"}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <style>
    @page report { size: A4 landscape; margin: 12mm; }
    * { box-sizing: border-box; }
    body { margin: 0; color: #0f172a; font: 12px/1.55 Arial, sans-serif; }
    .print-report { page: report; }
    header { border-bottom: 2px solid #4338ca; padding-bottom: 10px; }
    h1 { margin: 0 0 4px; font-size: 22px; }
    h2 { margin: 0 0 8px; font-size: 15px; }
    .muted { color: #475569; }
    .summary, .charts { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin: 14px 0; }
    .charts { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .metric, .chart, .notice { border: 1px solid #cbd5e1; border-radius: 7px; padding: 10px; break-inside: avoid; }
    .metric strong { display: block; color: #312e81; font-size: 20px; }
    .bar-row { margin: 6px 0; }
    .bar-label { display: flex; justify-content: space-between; gap: 10px; }
    .bar-track { height: 7px; margin-top: 3px; overflow: hidden; border-radius: 8px; background: #e2e8f0; }
    .bar-track span { display: block; height: 100%; }
    .notice { margin: 12px 0; background: #fffbeb; color: #78350f; }
    table { width: 100%; border-collapse: collapse; font-size: 9px; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; }
    th, td { border: 1px solid #cbd5e1; padding: 4px; text-align: start; vertical-align: top; overflow-wrap: anywhere; }
    th { background: #eef2ff; }
    footer { margin-top: 12px; }
    @media screen { body { max-width: 1400px; margin: 24px auto; padding: 0 16px; } }
  </style>
</head>
<body class="print-report">
  <header><div class="muted">ITAM</div><h1>${escapeHtml(title)}</h1><div class="muted">${escapeHtml(generatedAt)}</div></header>
  <section class="summary">
    <div class="metric"><span>${escapeHtml(localize(isEnglish, "الأجهزة المطابقة", "Matching assets"))}</span><strong>${assets.length}</strong></div>
    <div class="metric"><span>${escapeHtml(localize(isEnglish, "إجمالي السجلات", "Total records"))}</span><strong>${rows.length}</strong></div>
    <div class="metric"><span>${escapeHtml(localize(isEnglish, "سجلات الصيانة", "Maintenance records"))}</span><strong>${maintenanceCount}</strong></div>
    <div class="metric"><span>${escapeHtml(localize(isEnglish, "سجلات الحركة", "Movement records"))}</span><strong>${movementCount}</strong></div>
    <div class="metric"><span>${escapeHtml(localize(isEnglish, "أجهزة لها سجل", "Assets with history"))}</span><strong>${assetsWithHistory}</strong></div>
    <div class="metric"><span>${escapeHtml(localize(isEnglish, "أجهزة بلا سجل معاد", "Assets with no returned history"))}</span><strong>${unmatchedCount}</strong></div>
  </section>
  <section class="notice"><strong>${escapeHtml(localize(isEnglish, "حدود البيانات:", "Data scope:"))}</strong> ${escapeHtml(sourceNotice)}</section>
  ${search ? `<p><strong>${escapeHtml(filterLabel)}:</strong> ${escapeHtml(search)}</p>` : ""}
  <div class="charts">${chartMarkup}</div>
  <h2>${escapeHtml(localize(isEnglish, "تفاصيل السجل", "History details"))} (${rows.length})</h2>
  <table><thead><tr>${headers.map((header) => `<th>${escapeHtml(header)}</th>`).join("")}</tr></thead><tbody>${tableRows}</tbody></table>
  <footer class="muted">${escapeHtml(title)} · ${escapeHtml(generatedAt)}</footer>
</body>
</html>`;
}

function downloadCsv(rows: ReportRow[], isEnglish: boolean) {
  const headers = getHeaders(isEnglish);
  const cell = (value: string | number) => {
    let text = String(value ?? "");
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const csvRows = rows.map((row) => rowValues(row, isEnglish));
  const csv = `\uFEFF${[headers, ...csvRows].map((row) => row.map(cell).join(",")).join("\r\n")}`;
  downloadFile(csv, "text/csv;charset=utf-8", "asset-maintenance-movement-report.csv");
}

function printReport(html: string) {
  const printWindow = window.open("", "_blank");
  if (!printWindow) return false;
  printWindow.opener = null;
  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
  printWindow.focus();
  window.setTimeout(() => printWindow.print(), 400);
  return true;
}

function DistributionChart({ title, items }: { title: string; items: ChartItem[] }) {
  const maximum = Math.max(1, ...items.map((item) => item.value));
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4" aria-label={title}>
      <h3 className="mb-3 text-base font-semibold">{title}</h3>
      <div className="space-y-3">
        {items.map((item) => (
          <div key={item.label}>
            <div className="mb-1 flex justify-between gap-3 text-sm">
              <span>{item.label}</span>
              <b dir="ltr">{item.value}</b>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full" style={{ width: `${(item.value / maximum) * 100}%`, backgroundColor: item.color }} />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function AssetMaintenanceReportDialog({
  open,
  onClose,
  assets,
  search,
  isEnglish,
  loading,
  error,
  onRetry,
}: Props) {
  const rows = useMemo(() => getRows(assets, isEnglish), [assets, isEnglish]);
  const pagination = usePagination(rows, {
    storageKey: "asset-maintenance-report",
    defaultSize: 25,
    resetKey: rows,
    queryKey: "assetMaintenanceReport",
  });
  const [printError, setPrintError] = useState(false);
  const maintenanceCount = rows.filter((row) => row.kind === "maintenance").length;
  const movementCount = rows.length - maintenanceCount;
  const assetsWithHistory = new Set(rows.map((row) => row.assetCode)).size;
  const hasHistory = (asset: AssetMaintenanceReportAsset) => Boolean(asset.maintenance.length || asset.locationHistory.length);
  const noHistoryCount = assets.filter((asset) => !hasHistory(asset)).length;
  const now = new Date();
  const monthFormatter = new Intl.DateTimeFormat(isEnglish ? "en-US" : "ar-EG", { month: "short", year: "2-digit" });
  const monthStarts = Array.from({ length: 12 }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - 11 + index, 1);
    return { key: `${date.getFullYear()}-${date.getMonth()}`, label: monthFormatter.format(date) };
  });
  const monthlyCounts = new Map(monthStarts.map(({ key }) => [key, 0]));
  rows.forEach((row) => {
    const date = new Date(row.date);
    const key = `${date.getFullYear()}-${date.getMonth()}`;
    if (monthlyCounts.has(key)) monthlyCounts.set(key, (monthlyCounts.get(key) ?? 0) + 1);
  });
  const charts: Array<{ title: string; items: ChartItem[] }> = [
    {
      title: localize(isEnglish, "السجلات حسب النوع", "Records by type"),
      items: [
        { label: localize(isEnglish, "الصيانة", "Maintenance"), value: maintenanceCount, color: "#059669" },
        { label: localize(isEnglish, "الحركة", "Movement"), value: movementCount, color: "#2563eb" },
      ],
    },
    {
      title: localize(isEnglish, "السجلات شهريًا · آخر 12 شهرًا", "Records by month · last 12 months"),
      items: monthStarts.map(({ key, label }) => ({ label, value: monthlyCounts.get(key) ?? 0, color: "#4f46e5" })),
    },
  ];
  const html = useMemo(() => createReportHtml(assets, rows, search.trim(), isEnglish), [assets, isEnglish, rows, search]);
  const dataNotice = localize(
    isEnglish,
    "يشمل التقرير كل الأجهزة المطابقة، مع كامل سجلات الصيانة والتحركات، ويتم تحميل النتائج على دفعات للحفاظ على أداء النظام.",
    "This report includes every matching asset and its complete maintenance and movement history. Results are loaded in pages to keep requests bounded.",
  );
  const headers = getHeaders(isEnglish);
  const title = localize(isEnglish, "تقرير الصيانات وتحركات الأجهزة", "Asset maintenance and movement report");
  const handlePrint = () => setPrintError(!printReport(html));

  return (
    <Dialog.Root open={open} onOpenChange={(nextOpen) => { if (!nextOpen) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] md:start-64 md:w-[calc(100%_-_16rem)]" />
        <Dialog.Content
          dir={isEnglish ? "ltr" : "rtl"}
          aria-describedby="asset-maintenance-report-description"
          className="fixed inset-3 z-50 flex max-h-[calc(100dvh-24px)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 shadow-2xl sm:inset-6 sm:max-h-[calc(100dvh-48px)] md:start-[17.5rem] md:end-6"
        >
          <header className="flex items-start justify-between gap-4 border-b border-slate-200 bg-white px-4 py-4 sm:px-6">
            <div>
              <Dialog.Title className="text-xl font-bold text-slate-900">{title}</Dialog.Title>
              <Dialog.Description id="asset-maintenance-report-description" className="mt-1 text-sm text-slate-600">
                {localize(isEnglish, "ملخص ورسوم وتفاصيل كل النتائج المطابقة للبحث الحالي.", "Summary, charts, and details for every result matching the current search.")}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label={localize(isEnglish, "إغلاق التقرير", "Close report")}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </Dialog.Close>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
            <div className="mx-auto max-w-[1500px] space-y-5">
              {loading && <div className="rounded-xl border border-slate-200 bg-white p-5"><Skeleton label={localize(isEnglish, "جارٍ تحميل التقرير الكامل...", "Loading the complete report...")} /></div>}
              {error && (
                <div role="alert" className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-4 text-red-900">
                  <p>{error}</p>
                  <button type="button" onClick={onRetry} className="min-h-11 rounded-lg border border-red-300 bg-white px-4 py-2 font-medium hover:bg-red-100">
                    {localize(isEnglish, "إعادة المحاولة", "Retry")}
                  </button>
                </div>
              )}
              {!loading && !error && <>
              <section className="print-report space-y-5" aria-label={localize(isEnglish, "محتوى التقرير", "Report content")}>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {[
                    [localize(isEnglish, "الأجهزة المطابقة", "Matching assets"), assets.length],
                    [localize(isEnglish, "إجمالي السجلات", "Total records"), rows.length],
                    [localize(isEnglish, "سجلات الصيانة", "Maintenance records"), maintenanceCount],
                    [localize(isEnglish, "سجلات الحركة", "Movement records"), movementCount],
                    [localize(isEnglish, "أجهزة لها سجل", "Assets with history"), assetsWithHistory],
                    [localize(isEnglish, "أجهزة بلا سجل معاد", "Assets with no returned history"), noHistoryCount],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-xl border border-slate-200 bg-white p-4">
                      <p className="text-sm text-slate-600">{label}</p>
                      <p className="mt-1 text-2xl font-bold text-indigo-800" dir="ltr">{value}</p>
                    </div>
                  ))}
                </div>

                <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
                  <h3 className="font-semibold">{localize(isEnglish, "نطاق البيانات", "Data scope")}</h3>
                  <p className="mt-1">{dataNotice}</p>
                  {search.trim() && <p className="mt-2">{localize(isEnglish, "البحث الحالي:", "Current search:")} <bdi dir="auto">{search.trim()}</bdi></p>}
                </section>

                <div className="grid gap-4 lg:grid-cols-2">
                  {charts.map((chart) => <DistributionChart key={chart.title} {...chart} />)}
                </div>

                <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <div className="border-b border-slate-200 px-4 py-3">
                    <h3 className="font-semibold">{localize(isEnglish, "تفاصيل السجل", "History details")} ({rows.length})</h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[1100px] border-collapse text-start text-sm">
                      <thead className="bg-indigo-50 text-slate-800">
                        <tr>{headers.map((header) => <th key={header} className="whitespace-nowrap border-b border-slate-200 p-3 font-semibold">{header}</th>)}</tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {pagination.pageItems.map((row) => (
                          <tr key={row.id} className="break-inside-avoid hover:bg-slate-50">
                            <td className="whitespace-nowrap p-3">{localize(isEnglish, row.kind === "maintenance" ? "صيانة" : "حركة", row.kind === "maintenance" ? "Maintenance" : "Movement")}</td>
                            <td className="whitespace-nowrap p-3 font-mono" dir="ltr">{row.assetCode}</td>
                            <td className="p-3">{row.modelName}</td>
                            <td className="p-3">{row.location || "—"}</td>
                            <td className="whitespace-nowrap p-3" dir="ltr">{reportDate(row.date, isEnglish)}</td>
                            <td className="p-3">{row.fromLocation || "—"}</td>
                            <td className="p-3">{row.toLocation || "—"}</td>
                            <td className="p-3">{row.peopleAndDepartments || "—"}</td>
                            <td className="p-3 font-mono" dir="ltr">{row.employeeEmails || "—"}</td>
                            <td className="min-w-52 p-3">{row.details || "—"}</td>
                            <td className="p-3">{row.actor || "—"}</td>
                          </tr>
                        ))}
                        {rows.length === 0 && (
                          <tr><td colSpan={headers.length} className="p-8 text-center text-slate-500">{localize(isEnglish, "لا توجد سجلات صيانة أو حركة ضمن النتائج الحالية.", "No maintenance or movement records are available in the current results.")}</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                  <Pagination
                    page={pagination.page}
                    pageCount={pagination.pageCount}
                    pageSize={pagination.pageSize}
                    total={pagination.total}
                    from={pagination.from}
                    to={pagination.to}
                    onPage={pagination.setPage}
                    onPageSize={pagination.setPageSize}
                  />
                </section>
              </section>
              {printError && (
                <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                  {localize(isEnglish, "تعذر فتح نافذة الطباعة. اسمح بالنوافذ المنبثقة ثم أعد المحاولة.", "The print window was blocked. Allow pop-ups and try again.")}
                </p>
              )}
              <p className="text-xs text-slate-500">
                {localize(isEnglish, "تاريخ إنشاء التقرير:", "Generated at:")}{" "}
                <bdi dir="ltr">{reportDate(new Date().toISOString(), isEnglish)}</bdi>
              </p>
              </>}
            </div>
          </div>

          <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-white px-4 py-3 sm:px-6 print:hidden">
            <button
              type="button"
              disabled={loading || Boolean(error)}
              onClick={() => downloadCsv(rows, isEnglish)}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700"
            >
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              {localize(isEnglish, "Excel متوافق (CSV)", "Excel-compatible (CSV)")}
            </button>
            <button
              type="button"
              disabled={loading || Boolean(error)}
              onClick={() => downloadFile(html, "text/html;charset=utf-8", "asset-maintenance-movement-report.html")}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700"
            >
              <FileCode2 className="h-4 w-4" aria-hidden="true" />
              HTML
            </button>
            <button
              type="button"
              disabled={loading || Boolean(error)}
              onClick={handlePrint}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-indigo-700 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700"
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
              {localize(isEnglish, "حفظ PDF / طباعة", "Save PDF / Print")}
            </button>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
