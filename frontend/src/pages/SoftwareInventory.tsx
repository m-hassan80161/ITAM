import { useEffect, useMemo, useState } from "react";
import { inventoryApi } from "../lib/api";
import { Search } from "lucide-react";
import { EmptyState, ErrorState, PageHeader, Skeleton } from "../components/Ui";
import { useLanguage } from "../lib/locale";
import { usePagination } from "../hooks/usePagination";
import { Pagination } from "../components/ui/Pagination";
import { ResizableTable } from "../components/ui/ResizableTable";

interface InstalledSoftware {
  id: string;
  name: string;
  version: string;
  publisher?: string | null;
  installDate?: string | null;
}

interface Device {
  id: string;
  computerName: string;
  software?: InstalledSoftware[];
  installedSoftware?: InstalledSoftware[];
}

interface SoftwareRow extends InstalledSoftware {
  deviceName: string;
}

const DEVICES_PER_REQUEST = 100;
const ROWS_PER_PAGE = 10;

export function SoftwareInventory() {
  const { isEnglish } = useLanguage();
  const t = (arabic: string, english: string) => isEnglish ? english : arabic;
  const [software, setSoftware] = useState<SoftwareRow[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;

    const loadSoftware = async () => {
      try {
        setLoading(true);
        setError("");
        const rows: SoftwareRow[] = [];
        let skip = 0;
        let devices: Device[];

        do {
          const response = await inventoryApi.list(skip, DEVICES_PER_REQUEST);
          devices = response.data.data;
          for (const device of devices) {
            for (const item of device.installedSoftware ?? device.software ?? []) {
              rows.push({ ...item, deviceName: device.computerName });
            }
          }
          skip += devices.length;
        } while (devices.length === DEVICES_PER_REQUEST);

        if (active) setSoftware(rows);
      } catch (err) {
        if (active) {
          setError(t("تعذر تحميل بيانات البرامج المثبتة.", "Unable to load installed software."));
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    loadSoftware();
    return () => {
      active = false;
    };
  }, [retry, isEnglish]);

  const filteredSoftware = useMemo(() => {
    const normalizedSearch = search.trim().toLocaleLowerCase();
    if (!normalizedSearch) return software;
    return software.filter((item) =>
      item.name.toLocaleLowerCase().includes(normalizedSearch),
    );
  }, [search, software]);

  const softwarePagination = usePagination(filteredSoftware, {
    storageKey: "software-inventory",
    defaultSize: ROWS_PER_PAGE,
    resetKey: search.trim(),
  });
  const pageItems = softwarePagination.pageItems;

  const formatInstallDate = (value?: string | null) => {
    if (!value) return "—";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(isEnglish ? "en-US" : "ar-EG");
  };

  if (loading) {
    return (
      <section className="mx-auto w-full max-w-screen-2xl space-y-6 p-3 sm:p-5 lg:p-6">
        <PageHeader title={t("البرامج المثبتة", "Installed software")} description={t("استعرض البرامج المسجلة على أجهزة المؤسسة.", "Browse software installed on your organization's devices.")} />
        <div className="ui-card p-4 sm:p-5"><Skeleton label={t("جارٍ تحميل البرامج المثبتة...", "Loading installed software...")} /></div>
      </section>
    );
  }
  if (error) {
    return (
      <section className="mx-auto w-full max-w-screen-2xl space-y-6 p-3 sm:p-5 lg:p-6">
        <PageHeader title={t("البرامج المثبتة", "Installed software")} description={t("استعرض البرامج المسجلة على أجهزة المؤسسة.", "Browse software installed on your organization's devices.")} />
        <ErrorState description={error} onRetry={() => { setLoading(true); setRetry((current) => current + 1); }} />
      </section>
    );
  }

  return (
    <section className="mx-auto w-full max-w-screen-2xl space-y-6 p-3 sm:p-5 lg:p-6">
      <PageHeader title={t("البرامج المثبتة", "Installed software")} description={t("استعرض البرامج المسجلة على أجهزة المؤسسة.", "Browse software installed on your organization's devices.")} />
      <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <label className="relative block w-full sm:max-w-sm">
          <Search className="ui-inline-start-icon h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              softwarePagination.setPage(1);
            }}
            placeholder={t("ابحث باسم البرنامج", "Search by software name")}
            aria-label={t("البحث باسم البرنامج", "Search by software name")}
            className="ui-input-with-inline-icon min-h-11 w-full rounded-lg border border-slate-300 bg-white py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
          />
        </label>
        <p className="text-sm text-slate-600" aria-live="polite">
          {t(`${filteredSoftware.length} برنامجًا مطابقًا`, `${filteredSoftware.length} matching programs`)}
        </p>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm" aria-busy={loading}>
        <div className="overflow-x-auto">
          {pageItems.length === 0 ? (
            <EmptyState title={search ? t("لا توجد برامج مطابقة للبحث", "No software matches your search") : t("لا توجد برامج مثبتة مسجلة", "No installed software has been recorded")} />
          ) : (
            <ResizableTable storageKey="software-inventory" className="w-full min-w-[760px] text-start">
              <thead className="sticky top-0 border-b bg-slate-100 text-slate-700">
                <tr>
                  <th scope="col" className="px-4 py-3 text-start sm:px-6">{t("اسم البرنامج", "Software name")}</th>
                  <th scope="col" className="px-4 py-3 text-start sm:px-6">{t("الإصدار", "Version")}</th>
                  <th scope="col" className="px-4 py-3 text-start sm:px-6">{t("الناشر", "Publisher")}</th>
                  <th scope="col" className="px-4 py-3 text-start sm:px-6">{t("تاريخ التثبيت", "Install date")}</th>
                  <th scope="col" className="px-4 py-3 text-start sm:px-6">{t("اسم الجهاز", "Device name")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pageItems.map((item) => (
                  <tr key={item.id} className="transition-colors hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium sm:px-6">{item.name}</td>
                    <td className="px-4 py-3 text-sm text-slate-700" dir="ltr">{item.version}</td>
                    <td className="px-4 py-3 text-sm text-slate-700">{item.publisher || "—"}</td>
                    <td className="px-4 py-3 text-sm text-slate-700">{formatInstallDate(item.installDate)}</td>
                    <td className="px-4 py-3 text-sm text-slate-700" dir="ltr">{item.deviceName}</td>
                  </tr>
                ))}
              </tbody>
            </ResizableTable>
          )}
        </div>
      </div>

      <Pagination
        page={softwarePagination.page}
        pageCount={softwarePagination.pageCount}
        pageSize={softwarePagination.pageSize}
        total={softwarePagination.total}
        from={softwarePagination.from}
        to={softwarePagination.to}
        onPage={softwarePagination.setPage}
        onPageSize={softwarePagination.setPageSize}
        sizes={[10, 20, 30, 50]}
      />
    </section>
  );
}
