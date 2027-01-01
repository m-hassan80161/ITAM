import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { LoaderCircle, Plus, Search, X } from "lucide-react";
import { TicketEmployeeOption } from "../../lib/api";
import { ticketsApi } from "../../lib/ticketsApi";
import { useLanguage } from "../../lib/locale";
import { usePagination } from "../../hooks/usePagination";
import { FloatingPanel } from "../ui/FloatingPanel";
import { Pagination } from "../ui/Pagination";
import { shouldShowCreateEmployeeAction } from "./employeeCreationHelpers";

interface EmployeePickerProps {
  id: string;
  label: string;
  value: TicketEmployeeOption | null;
  onChange: (employee: TicketEmployeeOption | null) => void;
  placeholder: string;
  helperText?: string;
  required?: boolean;
  disabled?: boolean;
  branch?: string;
  error?: string;
  canCreateEmployee?: boolean;
  onCreateEmployee?: (query: string) => void;
  createLabel?: string;
  refreshKey?: number;
}

export function employeeEmail(employee: TicketEmployeeOption | null): string {
  if (!employee) return "";
  if (employee.verifiedEmail) return employee.verifiedEmail;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(employee.username) ? employee.username : "";
}

export function employeeIdentifier(employee: TicketEmployeeOption | null): string {
  return employee?.username?.trim() || "—";
}

export function EmployeePicker({
  id,
  label,
  value,
  onChange,
  placeholder,
  helperText,
  required = false,
  disabled = false,
  branch,
  error,
  canCreateEmployee = false,
  onCreateEmployee,
  createLabel,
  refreshKey = 0,
}: EmployeePickerProps) {
  const { isEnglish } = useLanguage();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<TicketEmployeeOption[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const anchorRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const pagination = usePagination(options, {
    storageKey: `ticket-employee-picker-${id}`,
    defaultSize: 10,
    resetKey: query,
    syncToUrl: false,
    sizes: [10, 25, 50],
  });
  const pageOptions = pagination.pageItems;

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setLoadError("");
    const timer = window.setTimeout(() => {
      ticketsApi.employees({
        search: query.trim() || undefined,
        branch: branch?.trim() || undefined,
        take: 50,
      })
        .then(({ data }) => {
          if (!active) return;
          setOptions(data.data);
          setTotal(data.total);
          setActiveIndex(0);
        })
        .catch(() => {
          if (!active) return;
          setOptions([]);
          setTotal(0);
          setLoadError(isEnglish ? "Unable to load employees." : "تعذر تحميل الموظفين.");
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, query, branch, isEnglish, refreshKey]);

  const selectEmployee = (employee: TicketEmployeeOption) => {
    onChange(employee);
    setOpen(false);
    setQuery("");
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      setOpen(false);
    } else if (event.key === "ArrowDown" && pageOptions.length > 0) {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => Math.min(index + 1, pageOptions.length - 1));
    } else if (event.key === "ArrowUp" && pageOptions.length > 0) {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter" && open && pageOptions[activeIndex]) {
      event.preventDefault();
      selectEmployee(pageOptions[activeIndex]);
    }
  };

  const helpId = `${id}-help`;
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-slate-800">
        {label}
        {required && <span className="ms-1 text-red-600" aria-hidden="true">*</span>}
      </label>
      <div ref={anchorRef} className="relative">
        <Search
          className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={`${id}-options`}
          aria-activedescendant={open && pageOptions[activeIndex] ? `${id}-option-${activeIndex}` : undefined}
          aria-required={required || undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={helperText || error ? helpId : undefined}
          autoComplete="off"
          disabled={disabled}
          value={open ? query : value?.fullName ?? ""}
          onFocus={() => {
            setOpen(true);
            if (value) setQuery("");
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
            if (value) onChange(null);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className={`min-h-11 w-full rounded-lg border bg-white ps-9 pe-10 py-2 text-start text-sm shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-100 ${
            error ? "border-red-400" : "border-slate-300"
          }`}
        />
        {value && (
          <button
            type="button"
            onClick={() => {
              onChange(null);
              setQuery("");
              inputRef.current?.focus();
            }}
            aria-label={isEnglish ? "Clear employee" : "مسح الموظف"}
            className="absolute end-2 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-700"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
      {(helperText || error) && (
        <p id={helpId} className={`mt-1 text-xs ${error ? "text-red-700" : "text-slate-500"}`}>
          {error || helperText}
        </p>
      )}
      <FloatingPanel
        open={open}
        anchorRef={anchorRef}
        matchAnchorWidth
        onDismiss={() => setOpen(false)}
        className="rounded-lg border border-slate-200 bg-white p-1 shadow-lg"
        footer={
          pagination.pageCount > 1 ? (
            <div className="shrink-0 border-t border-slate-200">
              <Pagination
                page={pagination.page}
                pageCount={pagination.pageCount}
                pageSize={pagination.pageSize}
                total={pagination.total}
                from={pagination.from}
                to={pagination.to}
                onPage={pagination.setPage}
                onPageSize={pagination.setPageSize}
                sizes={[10, 25, 50]}
              />
            </div>
          ) : undefined
        }
      >
        <ul id={`${id}-options`} role="listbox">
          {loading && (
            <li role="status" className="flex items-center gap-2 px-3 py-2 text-sm text-slate-600">
              <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
              {isEnglish ? "Searching employees..." : "جارٍ البحث في الموظفين..."}
            </li>
          )}
          {!loading && loadError && (
            <li role="alert" className="px-3 py-2 text-sm text-red-700">{loadError}</li>
          )}
          {!loading && !loadError && pageOptions.length === 0 && (
            <li className="px-3 py-2 text-sm text-slate-600">
              <p>{isEnglish ? "No matching employees." : "لا يوجد موظفون مطابقون."}</p>
              {shouldShowCreateEmployeeAction({
                canCreateEmployee: canCreateEmployee && Boolean(onCreateEmployee),
                loading,
                loadError,
                matchCount: options.length,
              }) && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onCreateEmployee?.(query.trim());
                  }}
                  className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm font-medium text-indigo-800 hover:bg-indigo-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  {createLabel || (isEnglish ? "Create New Employee" : "إنشاء موظف جديد")}
                </button>
              )}
            </li>
          )}
          {!loading && !loadError && pageOptions.map((employee, index) => (
            <li key={employee.id} role="presentation">
              <button
                id={`${id}-option-${index}`}
                type="button"
                role="option"
                aria-selected={value?.id === employee.id}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => selectEmployee(employee)}
                className={`flex min-h-11 w-full flex-col items-start rounded-md px-3 py-2 text-start text-sm hover:bg-indigo-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-700 ${
                  activeIndex === index ? "bg-indigo-50" : ""
                }`}
              >
                <span className="font-medium text-slate-900">{employee.fullName}</span>
                <span className="text-xs text-slate-600" dir="ltr">
                  {employee.username}
                  {employee.branch ? ` · ${employee.branch}` : ""}
                  {employee.department ? ` · ${employee.department}` : ""}
                </span>
              </button>
            </li>
          ))}
          {!loading && !loadError && total > options.length && (
            <li className="border-t border-slate-100 px-3 py-2 text-xs text-slate-500">
              {isEnglish
                ? `Showing ${options.length} of ${total}. Type more to narrow the results.`
                : `عرض ${options.length} من ${total}. اكتب المزيد لتضييق النتائج.`}
            </li>
          )}
        </ul>
      </FloatingPanel>
    </div>
  );
}
