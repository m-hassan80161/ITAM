import { useEffect, useMemo, useRef, useState } from "react";
import { isAxiosError } from "axios";
import { Check, ChevronDown, Plus, X } from "lucide-react";
import { usePagination } from "../../hooks/usePagination";
import { useLanguage } from "../../lib/locale";
import { Pagination } from "./Pagination";

export interface CentralizedSelectOption {
  value: string;
  label: string;
  secondaryLabel?: string;
}

type SharedProps = {
  id: string;
  label: string;
  className?: string;
  options: CentralizedSelectOption[];
  placeholder: string;
  emptyMessage: string;
  loadingMessage: string;
  retryLabel: string;
  createErrorFallback: string;
  selectedLabel: string;
  removeLabel: (label: string) => string;
  clearLabel?: (label: string) => string;
  required?: boolean;
  requiredMessage?: string;
  minLength?: number;
  maxLength?: number;
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  disabled?: boolean;
  onCreate?: (name: string) => Promise<CentralizedSelectOption>;
  onCreateRequest?: (name: string) => void;
  allowCustom?: boolean;
  useCustomLabel?: (name: string) => string;
  canCreate?: boolean;
  createLabel?: (name: string) => string;
};

type SingleProps = SharedProps & {
  mode: "single";
  value: string;
  onChange: (value: string) => void;
};

type MultipleProps = SharedProps & {
  mode: "multiple";
  value: string[];
  onChange: (value: string[]) => void;
};

type Props = SingleProps | MultipleProps;

const normalize = (value: string) =>
  value.trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US");

export function CentralizedSelect(props: Props) {
  const { isEnglish } = useLanguage();
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [recentOption, setRecentOption] = useState<CentralizedSelectOption | null>(null);
  const selectedValues = props.mode === "multiple"
    ? props.value
    : props.value
      ? [props.value]
      : [];
  const allOptions = useMemo(() => {
    if (!recentOption || props.options.some((option) => option.value === recentOption.value)) {
      return props.options;
    }
    return [...props.options, recentOption];
  }, [props.options, recentOption]);
  const selectedOptions = selectedValues.map((value) =>
    allOptions.find((option) => option.value === value) ?? { value, label: value },
  );
  const selectedPagination = usePagination(selectedOptions, {
    storageKey: `centralized-select-selected-${props.id}`,
    defaultSize: 10,
    resetKey: selectedValues.join("|"),
    syncToUrl: false,
    sizes: [10, 25, 50, 100],
  });
  const filteredOptions = useMemo(() => {
    const query = normalize(search);
    return allOptions.filter((option) =>
      `${option.label} ${option.secondaryLabel ?? ""}`
        .toLocaleLowerCase("en-US")
        .includes(query),
    );
  }, [allOptions, search]);
  const pagination = usePagination(filteredOptions, {
    storageKey: `centralized-select-${props.id}`,
    defaultSize: 10,
    resetKey: search,
    syncToUrl: false,
    sizes: [10, 25, 50, 100],
  });
  const pageOptions = pagination.pageItems;
  const exactMatch = allOptions.some((option) => normalize(option.label) === normalize(search));
  const canOfferCreate = Boolean(
    (props.onCreate || props.onCreateRequest) &&
    props.canCreate === true &&
    normalize(search).length >= 2 &&
    !exactMatch,
  );
  const canOfferCustom = Boolean(
    props.mode === "single" &&
    props.allowCustom &&
    normalize(search).length >= 2 &&
    !exactMatch,
  );

  useEffect(() => {
    if (!open) return undefined;
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", closeOnOutsideClick);
    return () => document.removeEventListener("mousedown", closeOnOutsideClick);
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [search, pagination.page]);

  useEffect(() => {
    inputRef.current?.setCustomValidity(
      props.required && selectedValues.length === 0
        ? props.requiredMessage ?? "يرجى اختيار قيمة من القائمة."
        : "",
    );
  }, [props.required, props.requiredMessage, selectedValues.length]);

  const updateSelection = (value: string) => {
    if (props.mode === "multiple") {
      props.onChange(
        selectedValues.includes(value)
          ? selectedValues.filter((item) => item !== value)
          : [...selectedValues, value],
      );
      setSearch("");
      inputRef.current?.focus();
    } else {
      props.onChange(value);
      setSearch("");
      setOpen(false);
    }
  };

  const removeSelection = (value: string) => {
    if (props.mode === "multiple") {
      props.onChange(selectedValues.filter((item) => item !== value));
    } else {
      props.onChange("");
    }
  };

  const createOption = async () => {
    if (!canOfferCreate || creating) return;
    const name = search.trim().replace(/\s+/g, " ");
    if (props.onCreateRequest) {
      props.onCreateRequest(name);
      setSearch("");
      setOpen(false);
      return;
    }
    if (!props.onCreate) return;
    setCreating(true);
    setCreateError("");
    try {
      const option = await props.onCreate(name);
      setRecentOption(option);
      updateSelection(option.value);
    } catch (error) {
      setCreateError(
        error instanceof Error && !isAxiosError(error) && error.message
          ? error.message
          : props.createErrorFallback,
      );
    } finally {
      setCreating(false);
    }
  };

  const inputValue = open
    ? search
    : props.mode === "multiple"
      ? ""
      : selectedOptions[0]?.label ?? "";
  const customIndex = pageOptions.length;
  const createIndex = pageOptions.length + (canOfferCustom ? 1 : 0);
  const activeDescendant = open
    ? activeIndex < pageOptions.length
      ? `${props.id}-option-${activeIndex}`
      : activeIndex === customIndex && canOfferCustom
        ? `${props.id}-custom-option`
        : canOfferCreate
        ? `${props.id}-create-option`
        : undefined
    : undefined;

  return (
    <div ref={rootRef} className={`relative min-w-0 ${props.className ?? ""}`}>
      <label htmlFor={props.id} className="mb-2 block text-sm font-medium text-slate-800">
        {props.label}
      </label>
      {props.mode === "multiple" && selectedOptions.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-2" aria-label={props.selectedLabel}>
          {selectedPagination.pageItems.map((option) => (
            <li
              key={option.value}
              className="inline-flex max-w-full items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 ps-3 pe-1 py-1 text-sm text-indigo-900"
            >
              <span className="truncate">{option.label}</span>
              <button
                type="button"
                onClick={() => removeSelection(option.value)}
                aria-label={props.removeLabel(option.label)}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-indigo-800 hover:bg-indigo-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-700"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {props.mode === "multiple" && selectedPagination.pageCount > 1 && (
        <Pagination
          page={selectedPagination.page}
          pageCount={selectedPagination.pageCount}
          pageSize={selectedPagination.pageSize}
          total={selectedPagination.total}
          from={selectedPagination.from}
          to={selectedPagination.to}
          onPage={selectedPagination.setPage}
          onPageSize={selectedPagination.setPageSize}
          sizes={[10, 25, 50, 100]}
        />
      )}
      <div className="relative">
        <input
          ref={inputRef}
          id={props.id}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={`${props.id}-options`}
          aria-activedescendant={activeDescendant}
          aria-required={props.required || undefined}
          autoComplete="off"
          disabled={props.disabled}
          minLength={props.minLength}
          maxLength={props.maxLength}
          value={inputValue}
          placeholder={props.placeholder}
          onFocus={() => {
            setOpen(true);
            setSearch("");
          }}
          onChange={(event) => {
            setSearch(event.target.value);
            setOpen(true);
            setCreateError("");
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setOpen(false);
            } else if (event.key === "ArrowDown" && open) {
              event.preventDefault();
              const max = pageOptions.length + (canOfferCustom ? 1 : 0) + (canOfferCreate ? 1 : 0) - 1;
              setActiveIndex((index) => Math.min(index + 1, Math.max(0, max)));
            } else if (event.key === "ArrowUp" && open) {
              event.preventDefault();
              setActiveIndex((index) => Math.max(0, index - 1));
            } else if (event.key === "Enter" && open) {
              event.preventDefault();
              if (canOfferCustom && activeIndex === customIndex && props.mode === "single") {
                props.onChange(search.trim());
                setSearch("");
                setOpen(false);
              } else if (canOfferCreate && activeIndex === createIndex) {
                void createOption();
              } else if (pageOptions[activeIndex]) {
                updateSelection(pageOptions[activeIndex].value);
              }
            }
          }}
          className={`min-h-11 w-full rounded-lg border border-slate-300 bg-white ps-3 py-2 text-start shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-100 ${
            props.mode === "single" && props.value ? "pe-16" : "pe-10"
          }`}
        />
        {props.mode === "single" && props.value && (
          <button
            type="button"
            onClick={() => {
              removeSelection(props.value);
              inputRef.current?.focus();
            }}
            aria-label={props.clearLabel?.(props.label) ?? (
              isEnglish ? `Clear ${props.label}` : `مسح ${props.label}`
            )}
            className="absolute end-8 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-700"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
        <ChevronDown
          className="pointer-events-none absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
          aria-hidden="true"
        />
      </div>
      {props.error && (
        <div role="alert" className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm text-red-700">
          <span>{props.error}</span>
          {props.onRetry && (
            <button type="button" onClick={props.onRetry} className="font-semibold underline underline-offset-2">
              {props.retryLabel}
            </button>
          )}
        </div>
      )}
      {createError && <p role="alert" className="mt-2 text-sm text-red-700">{createError}</p>}
      {open && (
        <div className="absolute z-30 mt-1 w-full rounded-lg border border-slate-200 bg-white p-1 shadow-lg">
          <ul id={`${props.id}-options`} role="listbox" aria-multiselectable={props.mode === "multiple"}>
            {props.loading && allOptions.length === 0 && (
              <li role="status" className="px-3 py-2 text-sm text-slate-600">{props.loadingMessage}</li>
            )}
            {pageOptions.map((option, index) => {
              const selected = selectedValues.includes(option.value);
              return (
                <li key={option.value} role="presentation">
                  <button
                    id={`${props.id}-option-${index}`}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => updateSelection(option.value)}
                    className={`flex min-h-10 w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-start text-sm hover:bg-indigo-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-700 ${
                      activeIndex === index ? "bg-indigo-50" : ""
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate">{option.label}</span>
                      {option.secondaryLabel && (
                        <span className="block truncate text-xs text-slate-500">{option.secondaryLabel}</span>
                      )}
                    </span>
                    {selected && <Check className="h-4 w-4 shrink-0 text-indigo-700" aria-hidden="true" />}
                  </button>
                </li>
              );
            })}
            {pageOptions.length === 0 && !canOfferCreate && !canOfferCustom && allOptions.length > 0 && (
              <li className="px-3 py-2 text-sm text-slate-600">{props.emptyMessage}</li>
            )}
            {props.error && allOptions.length === 0 && (
              <li className="px-3 py-2 text-sm text-slate-600">{props.emptyMessage}</li>
            )}
            {!props.loading && !canOfferCreate && !canOfferCustom && pageOptions.length === 0 && allOptions.length === 0 && !props.error && (
              <li className="px-3 py-2 text-sm text-slate-600">{props.emptyMessage}</li>
            )}
            {canOfferCustom && props.mode === "single" && (
              <li role="presentation">
                <button
                  id={`${props.id}-custom-option`}
                  type="button"
                  role="option"
                  aria-selected="false"
                  onMouseEnter={() => setActiveIndex(customIndex)}
                  onClick={() => {
                    props.onChange(search.trim());
                    setSearch("");
                    setOpen(false);
                  }}
                  className={`flex min-h-10 w-full items-center gap-2 border-t border-slate-100 px-3 py-2 text-start text-sm text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-700 ${
                    activeIndex === customIndex ? "bg-slate-50" : ""
                  }`}
                >
                  {props.useCustomLabel?.(search.trim()) ?? (
                    isEnglish
                      ? `Use “${search.trim()}”`
                      : `استخدام «${search.trim()}»`
                  )}
                </button>
              </li>
            )}
            {canOfferCreate && (
              <li role="presentation">
                <button
                  id={`${props.id}-create-option`}
                  type="button"
                  role="option"
                  aria-selected="false"
                  disabled={creating}
                  onMouseEnter={() => setActiveIndex(createIndex)}
                  onClick={() => void createOption()}
                  className={`mt-1 flex min-h-10 w-full items-center gap-2 border-t border-slate-100 px-3 py-2 text-start text-sm font-semibold text-indigo-800 hover:bg-indigo-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-700 disabled:opacity-60 ${
                    activeIndex === createIndex ? "bg-indigo-50" : ""
                  }`}
                >
                  <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    {creating
                      ? (isEnglish ? "Adding..." : "جارٍ الإضافة...")
                      : (props.createLabel?.(search.trim()) ?? (
                        isEnglish
                          ? `Add “${search.trim()}”`
                          : `إضافة «${search.trim()}»`
                      ))}
                  </span>
                </button>
              </li>
            )}
          </ul>
          {pagination.pageCount > 1 && (
            <Pagination
              page={pagination.page}
              pageCount={pagination.pageCount}
              pageSize={pagination.pageSize}
              total={pagination.total}
              from={pagination.from}
              to={pagination.to}
              onPage={pagination.setPage}
              onPageSize={pagination.setPageSize}
              sizes={[10, 25, 50, 100]}
            />
          )}
        </div>
      )}
    </div>
  );
}
