import { useMemo, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { FileCode2, FileSpreadsheet, Printer, X } from "lucide-react";
import type { Ticket, TicketCategory, TicketPriority, TicketStatus } from "../../lib/api";
import { formatTicketCode } from "../../lib/ticketFormatting";
import { usePagination } from "../../hooks/usePagination";
import { Pagination } from "../ui/Pagination";

type TicketReportDialogProps = {
  open: boolean;
  onClose: () => void;
  tickets: Ticket[];
  filters: string[];
  generatedBy: string;
  isEnglish: boolean;
};

type ChartItem = { label: string; value: number; color: string };

const statusLabels: Record<TicketStatus, [string, string]> = {
  OPEN: ["مفتوحة", "Open"],
  IN_PROGRESS: ["قيد المعالجة", "In Progress"],
  WAITING_USER: ["بانتظار الموظف", "Waiting for User"],
  RESOLVED: ["تم الحل", "Resolved"],
  CLOSED: ["مغلقة", "Closed"],
};

const priorityLabels: Record<TicketPriority, [string, string]> = {
  LOW: ["منخفضة", "Low"],
  MEDIUM: ["متوسطة", "Medium"],
  HIGH: ["عالية", "High"],
  URGENT: ["عاجلة", "Urgent"],
};

const categoryLabels: Record<TicketCategory, [string, string]> = {
  HARDWARE: ["أجهزة", "Hardware"],
  SOFTWARE: ["برمجيات", "Software"],
  NETWORK: ["شبكة", "Network"],
  PRINTER: ["طابعة", "Printer"],
  OTHER: ["أخرى", "Other"],
};

const statusColors: Record<TicketStatus, string> = {
  OPEN: "#2563eb",
  IN_PROGRESS: "#d97706",
  WAITING_USER: "#7c3aed",
  RESOLVED: "#059669",
  CLOSED: "#64748b",
};

const priorityColors: Record<TicketPriority, string> = {
  LOW: "#64748b",
  MEDIUM: "#0284c7",
  HIGH: "#ea580c",
  URGENT: "#dc2626",
};

const categoryColors = ["#4f46e5", "#0891b2", "#16a34a", "#9333ea", "#64748b"];

function localize(isEnglish: boolean, arabic: string, english: string) {
  return isEnglish ? english : arabic;
}

function formatReportDate(value: string | null | undefined, isEnglish: boolean) {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return new Intl.DateTimeFormat(isEnglish ? "en-GB" : "ar-EG", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

function countBy<T extends string>(
  tickets: Ticket[],
  values: readonly T[],
  labelFor: (value: T) => string,
  colorFor: (value: T, index: number) => string,
  select: (ticket: Ticket) => T,
) {
  const counts = new Map<T, number>(values.map((value) => [value, 0]));
  tickets.forEach((ticket) => counts.set(select(ticket), (counts.get(select(ticket)) ?? 0) + 1));
  return values.map((value, index) => ({
    label: labelFor(value),
    value: counts.get(value) ?? 0,
    color: colorFor(value, index),
  }));
}

function getReportCharts(tickets: Ticket[], isEnglish: boolean) {
  const statuses = countBy(
    tickets,
    ["OPEN", "IN_PROGRESS", "WAITING_USER", "RESOLVED", "CLOSED"] as const,
    (value) => localize(isEnglish, ...statusLabels[value]),
    (value) => statusColors[value],
    (ticket) => ticket.status,
  );
  const priorities = countBy(
    tickets,
    ["LOW", "MEDIUM", "HIGH", "URGENT"] as const,
    (value) => localize(isEnglish, ...priorityLabels[value]),
    (value) => priorityColors[value],
    (ticket) => ticket.priority,
  );
  const categories = countBy(
    tickets,
    ["HARDWARE", "SOFTWARE", "NETWORK", "PRINTER", "OTHER"] as const,
    (value) => localize(isEnglish, ...categoryLabels[value]),
    (_, index) => categoryColors[index],
    (ticket) => ticket.category,
  );

  const monthFormatter = new Intl.DateTimeFormat(isEnglish ? "en-US" : "ar-EG", {
    month: "short",
    year: "2-digit",
  });
  const currentMonth = new Date();
  const monthStarts = Array.from({ length: 12 }, (_, index) => {
    const date = new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 11 + index, 1);
    return { key: `${date.getFullYear()}-${date.getMonth()}`, label: monthFormatter.format(date) };
  });
  const monthlyCounts = new Map(monthStarts.map(({ key }) => [key, 0]));
  tickets.forEach((ticket) => {
    const createdAt = new Date(ticket.createdAt);
    const key = `${createdAt.getFullYear()}-${createdAt.getMonth()}`;
    if (monthlyCounts.has(key)) monthlyCounts.set(key, (monthlyCounts.get(key) ?? 0) + 1);
  });
  const monthly = monthStarts.map(({ key, label }) => ({
    label,
    value: monthlyCounts.get(key) ?? 0,
    color: "#4f46e5",
  }));

  return [
    { title: localize(isEnglish, "التذاكر حسب الحالة", "Tickets by status"), items: statuses },
    { title: localize(isEnglish, "التذاكر حسب الأولوية", "Tickets by priority"), items: priorities },
    { title: localize(isEnglish, "التذاكر حسب التصنيف", "Tickets by category"), items: categories },
    { title: localize(isEnglish, "التذاكر المنشأة شهريًا · آخر 12 شهرًا", "Tickets created monthly · last 12 months"), items: monthly },
  ];
}

function escapeHtml(value: string | number | null | undefined) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function createReportHtml(tickets: Ticket[], filters: string[], generatedBy: string, isEnglish: boolean) {
  const charts = getReportCharts(tickets, isEnglish);
  const resolved = tickets.filter((ticket) => ticket.status === "RESOLVED" || ticket.status === "CLOSED").length;
  const urgent = tickets.filter((ticket) => ticket.priority === "URGENT").length;
  const rows = tickets.map((ticket) => `
    <tr>
      <td dir="ltr">${escapeHtml(formatTicketCode(ticket.ticketNumber))}</td>
      <td>${escapeHtml(ticket.title)}</td>
      <td>${escapeHtml(ticket.requester?.fullName ?? ticket.requesterName)}</td>
      <td>${escapeHtml(ticket.branch)}</td>
      <td>${escapeHtml(ticket.originBranch)}</td>
      <td>${escapeHtml(localize(isEnglish, ...statusLabels[ticket.status]))}</td>
      <td>${escapeHtml(localize(isEnglish, ...priorityLabels[ticket.priority]))}</td>
      <td>${escapeHtml(localize(isEnglish, ...categoryLabels[ticket.category]))}</td>
      <td>${escapeHtml(ticket.assignedAdmin?.fullName ?? ticket.assignedAdminName)}</td>
      <td dir="ltr">${escapeHtml(formatReportDate(ticket.createdAt, isEnglish))}</td>
      <td dir="ltr">${escapeHtml(formatReportDate(ticket.closedAt ?? ticket.resolvedAt, isEnglish))}</td>
    </tr>`).join("");
  const chartMarkup = charts.map((chart) => {
    const maximum = Math.max(1, ...chart.items.map((item) => item.value));
    const items = chart.items.map((item) => `
      <div class="bar-row">
        <div class="bar-label"><span>${escapeHtml(item.label)}</span><strong>${item.value}</strong></div>
        <div class="bar-track"><span style="width:${(item.value / maximum) * 100}%;background:${item.color}"></span></div>
      </div>`).join("");
    return `<section class="chart"><h2>${escapeHtml(chart.title)}</h2>${items}</section>`;
  }).join("");
  const generatedAt = formatReportDate(new Date().toISOString(), isEnglish);
  const title = localize(isEnglish, "تقرير التذاكر", "Ticket Report");
  const summaryLabels = isEnglish
    ? ["Total tickets", "Resolved / closed", "Urgent tickets"]
    : ["إجمالي التذاكر", "تم الحل / مغلقة", "تذاكر عاجلة"];
  const filtersMarkup = filters.map((filter) => `<li>${escapeHtml(filter)}</li>`).join("");
  const tableHeaders = isEnglish
    ? ["Ticket ID", "Title", "Requester", "Current branch", "Origin branch", "Status", "Priority", "Category", "Assigned to", "Created at", "Closed at"]
    : ["رقم التذكرة", "العنوان", "مقدم الطلب", "فرع المعالجة", "الفرع الأصلي", "الحالة", "الأولوية", "التصنيف", "المسؤول", "تاريخ الإنشاء", "تاريخ الإغلاق"];

  return `<!doctype html>
<html lang="${isEnglish ? "en" : "ar"}" dir="${isEnglish ? "ltr" : "rtl"}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <style>
    @page report { size: A4; margin: 12mm; }
    * { box-sizing: border-box; }
    body { page: report; margin: 0; color: #0f172a; font: 14px/1.6 Arial, sans-serif; }
    header { border-bottom: 2px solid #4338ca; padding-bottom: 12px; }
    h1 { margin: 0 0 4px; font-size: 24px; }
    .muted { color: #475569; }
    .summary, .charts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin: 18px 0; }
    .metric, .chart { border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; break-inside: avoid; }
    .metric strong { display: block; color: #312e81; font-size: 22px; }
    .chart h2 { margin: 0 0 10px; font-size: 16px; }
    .bar-row { margin: 8px 0; }
    .bar-label { display: flex; justify-content: space-between; gap: 10px; }
    .bar-track { height: 8px; margin-top: 4px; overflow: hidden; border-radius: 8px; background: #e2e8f0; }
    .bar-track span { display: block; height: 100%; }
    ul { margin: 6px 0 12px; padding-inline-start: 22px; }
    table { width: 100%; border-collapse: collapse; font-size: 10px; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; }
    th, td { border: 1px solid #cbd5e1; padding: 5px; text-align: start; vertical-align: top; overflow-wrap: anywhere; }
    th { background: #eef2ff; }
    @media print { .charts, .summary { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
    @media screen { body { max-width: 1200px; margin: 24px auto; padding: 0 16px; } }
  </style>
</head>
<body>
  <header><div class="muted">ITAM</div><h1>${escapeHtml(title)}</h1><div class="muted">${escapeHtml(generatedAt)} · ${escapeHtml(generatedBy)}</div></header>
  <section class="summary" aria-label="${escapeHtml(localize(isEnglish, "ملخص", "Summary"))}">
    <div class="metric"><span>${escapeHtml(summaryLabels[0])}</span><strong>${tickets.length}</strong></div>
    <div class="metric"><span>${escapeHtml(summaryLabels[1])}</span><strong>${resolved}</strong></div>
    <div class="metric"><span>${escapeHtml(summaryLabels[2])}</span><strong>${urgent}</strong></div>
  </section>
  <h2>${escapeHtml(localize(isEnglish, "الفلاتر المطبقة", "Applied filters"))}</h2><ul>${filtersMarkup}</ul>
  <div class="charts">${chartMarkup}</div>
  <h2>${escapeHtml(localize(isEnglish, "تفاصيل التذاكر", "Ticket details"))} (${tickets.length})</h2>
  <table><thead><tr>${tableHeaders.map((header) => `<th>${escapeHtml(header)}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table>
  <footer class="muted">${escapeHtml(title)} · ${escapeHtml(generatedAt)}</footer>
</body>
</html>`;
}

function downloadFile(contents: string, mimeType: string, fileName: string) {
  const url = URL.createObjectURL(new Blob([contents], { type: mimeType }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadCsv(tickets: Ticket[], isEnglish: boolean) {
  const headers = isEnglish
    ? ["Ticket ID", "Title", "Requester", "Requester username", "Current branch", "Origin branch", "Department", "Status", "Priority", "Category", "Assigned administrator", "Created at", "Resolved at", "Closed at"]
    : ["رقم التذكرة", "العنوان", "مقدم الطلب", "اسم المستخدم", "فرع المعالجة", "الفرع الأصلي", "القسم", "الحالة", "الأولوية", "التصنيف", "المسؤول", "تاريخ الإنشاء", "تاريخ الحل", "تاريخ الإغلاق"];
  const rows = tickets.map((ticket) => [
    formatTicketCode(ticket.ticketNumber),
    ticket.title,
    ticket.requester?.fullName ?? ticket.requesterName,
    ticket.requester?.username ?? ticket.requesterUsername,
    ticket.branch,
    ticket.originBranch,
    ticket.department,
    localize(isEnglish, ...statusLabels[ticket.status]),
    localize(isEnglish, ...priorityLabels[ticket.priority]),
    localize(isEnglish, ...categoryLabels[ticket.category]),
    ticket.assignedAdmin?.fullName ?? ticket.assignedAdminName ?? "",
    ticket.createdAt,
    ticket.resolvedAt ?? "",
    ticket.closedAt ?? "",
  ]);
  const cell = (value: string | number) => {
    let text = String(value ?? "");
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const csv = `\uFEFF${[headers, ...rows].map((row) => row.map(cell).join(",")).join("\r\n")}`;
  downloadFile(csv, "text/csv;charset=utf-8", "manager-tickets-report.csv");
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
              <div
                className="h-full rounded-full"
                style={{ width: `${(item.value / maximum) * 100}%`, backgroundColor: item.color }}
              />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function TicketReportDialog({
  open,
  onClose,
  tickets,
  filters,
  generatedBy,
  isEnglish,
}: TicketReportDialogProps) {
  const pagination = usePagination(tickets, {
    storageKey: "manager-ticket-report",
    defaultSize: 25,
    resetKey: tickets,
  });
  const charts = useMemo(() => getReportCharts(tickets, isEnglish), [isEnglish, tickets]);
  const resolvedCount = useMemo(
    () => tickets.filter((ticket) => ticket.status === "RESOLVED" || ticket.status === "CLOSED").length,
    [tickets],
  );
  const urgentCount = useMemo(
    () => tickets.filter((ticket) => ticket.priority === "URGENT").length,
    [tickets],
  );
  const [printError, setPrintError] = useState(false);
  const html = useMemo(
    () => createReportHtml(tickets, filters, generatedBy, isEnglish),
    [filters, generatedBy, isEnglish, tickets],
  );

  const columnHeaders = isEnglish
    ? ["Ticket ID", "Title", "Requester", "Current branch", "Origin branch", "Status", "Priority", "Category", "Assigned to", "Created at", "Closed at"]
    : ["رقم التذكرة", "العنوان", "مقدم الطلب", "فرع المعالجة", "الفرع الأصلي", "الحالة", "الأولوية", "التصنيف", "المسؤول", "تاريخ الإنشاء", "تاريخ الإغلاق"];

  const handlePrint = () => {
    setPrintError(!printReport(html));
  };

  return (
    <Dialog.Root open={open} onOpenChange={(nextOpen) => { if (!nextOpen) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] md:start-64 md:w-[calc(100%_-_16rem)]" />
        <Dialog.Content
          dir={isEnglish ? "ltr" : "rtl"}
          aria-describedby="ticket-report-description"
          className="fixed inset-3 z-50 flex max-h-[calc(100dvh-24px)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 shadow-2xl sm:inset-6 sm:max-h-[calc(100dvh-48px)] md:start-[17.5rem] md:end-6"
        >
          <header className="flex items-start justify-between gap-4 border-b border-slate-200 bg-white px-4 py-4 sm:px-6">
            <div>
              <Dialog.Title className="text-xl font-bold text-slate-900">
                {localize(isEnglish, "تقرير التذاكر", "Ticket report")}
              </Dialog.Title>
              <Dialog.Description id="ticket-report-description" className="mt-1 text-sm text-slate-600">
                {localize(isEnglish, "إحصائيات وتفاصيل كل النتائج المطابقة للفلاتر الحالية.", "Charts and details for every ticket matching the current filters.")}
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
            <div className="mx-auto max-w-7xl space-y-5">
              <section className="print-report space-y-5" aria-label={localize(isEnglish, "محتوى التقرير", "Report content")}>
                <div className="grid gap-3 sm:grid-cols-3">
                  {[
                    [localize(isEnglish, "إجمالي التذاكر", "Total tickets"), tickets.length],
                    [localize(isEnglish, "تم الحل أو الإغلاق", "Resolved or closed"), resolvedCount],
                    [localize(isEnglish, "تذاكر عاجلة", "Urgent tickets"), urgentCount],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-xl border border-slate-200 bg-white p-4">
                      <p className="text-sm text-slate-600">{label}</p>
                      <p className="mt-1 text-2xl font-bold text-indigo-800" dir="ltr">{value}</p>
                    </div>
                  ))}
                </div>

                <section className="rounded-xl border border-slate-200 bg-white p-4">
                  <h3 className="mb-2 font-semibold">{localize(isEnglish, "الفلاتر المطبقة", "Applied filters")}</h3>
                  <ul className="flex flex-wrap gap-2">
                    {filters.map((filter) => (
                      <li key={filter} className="rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-700">{filter}</li>
                    ))}
                  </ul>
                </section>

                <div className="grid gap-4 lg:grid-cols-2">
                  {charts.map((chart) => <DistributionChart key={chart.title} {...chart} />)}
                </div>

                <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <div className="border-b border-slate-200 px-4 py-3">
                    <h3 className="font-semibold">
                      {localize(isEnglish, "تفاصيل التذاكر", "Ticket details")} ({tickets.length})
                    </h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[1180px] border-collapse text-start text-sm">
                      <thead className="bg-indigo-50 text-slate-800">
                        <tr>{columnHeaders.map((header) => <th key={header} className="whitespace-nowrap border-b border-slate-200 p-3 font-semibold">{header}</th>)}</tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {pagination.pageItems.map((ticket) => (
                          <tr key={ticket.id} className="break-inside-avoid hover:bg-slate-50">
                            <td className="whitespace-nowrap p-3 font-mono" dir="ltr">{formatTicketCode(ticket.ticketNumber)}</td>
                            <td className="max-w-64 p-3">{ticket.title}</td>
                            <td className="p-3">{ticket.requester?.fullName ?? ticket.requesterName}</td>
                            <td className="p-3">{ticket.branch}</td>
                            <td className="p-3">{ticket.originBranch}</td>
                            <td className="whitespace-nowrap p-3">{localize(isEnglish, ...statusLabels[ticket.status])}</td>
                            <td className="whitespace-nowrap p-3">{localize(isEnglish, ...priorityLabels[ticket.priority])}</td>
                            <td className="whitespace-nowrap p-3">{localize(isEnglish, ...categoryLabels[ticket.category])}</td>
                            <td className="p-3">{ticket.assignedAdmin?.fullName ?? ticket.assignedAdminName ?? "—"}</td>
                            <td className="whitespace-nowrap p-3" dir="ltr">{formatReportDate(ticket.createdAt, isEnglish)}</td>
                            <td className="whitespace-nowrap p-3" dir="ltr">{formatReportDate(ticket.closedAt ?? ticket.resolvedAt, isEnglish)}</td>
                          </tr>
                        ))}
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
                <bdi dir="ltr">{formatReportDate(new Date().toISOString(), isEnglish)}</bdi>
                {" · "}
                {localize(isEnglish, "بواسطة", "by")} {generatedBy}
              </p>
            </div>
          </div>

          <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-white px-4 py-3 sm:px-6 print:hidden">
            <button
              type="button"
              onClick={() => downloadCsv(tickets, isEnglish)}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700"
            >
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              {localize(isEnglish, "Excel متوافق (CSV)", "Excel-compatible (CSV)")}
            </button>
            <button
              type="button"
              onClick={() => downloadFile(html, "text/html;charset=utf-8", "manager-tickets-report.html")}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700"
            >
              <FileCode2 className="h-4 w-4" aria-hidden="true" />
              HTML
            </button>
            <button
              type="button"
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
