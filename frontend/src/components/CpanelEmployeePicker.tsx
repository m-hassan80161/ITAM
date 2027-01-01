import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CpanelAssignmentEmail, authApi } from "../lib/api";
import { useLanguage } from "../lib/locale";
import { FloatingPanel } from "./ui/FloatingPanel";

interface CpanelEmployeePickerProps {
  email: string;
  displayName: string;
  onChange: (email: string, displayName: string) => void;
}

export function CpanelEmployeePicker({
  email,
  displayName,
  onChange,
}: CpanelEmployeePickerProps) {
  const { isEnglish } = useLanguage();
  const t = (arabic: string, english: string) => isEnglish ? english : arabic;
  const id = useId();
  const [query, setQuery] = useState(email);
  const [options, setOptions] = useState<CpanelAssignmentEmail[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const anchorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const prefix = query.trim();
    if (!prefix) {
      setOptions([]);
      setError("");
      setLoading(false);
      return;
    }

    let active = true;
    setOptions([]);
    setError("");
    setLoading(true);
    const timer = window.setTimeout(() => {
      authApi.cpanelAssignmentEmails(prefix)
        .then(({ data }) => {
          if (active) setOptions(data);
          if (active) setActiveIndex(0);
        })
        .catch(() => {
          if (active) setError(t("تعذر البحث في سجل cPanel Mails.", "Could not search cPanel Mails."));
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 200);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query, retry, isEnglish]);

  const selectOption = (option: CpanelAssignmentEmail) => {
    setQuery(option.username);
    onChange(option.username, option.displayName ?? "");
    setOpen(false);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      setOpen(false);
    } else if (event.key === "ArrowDown" && options.length > 0) {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => Math.min(index + 1, options.length - 1));
    } else if (event.key === "ArrowUp" && options.length > 0) {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter" && open && options[activeIndex]) {
      event.preventDefault();
      selectOption(options[activeIndex]);
    }
  };

  return (
    <div className="space-y-3">
      <div
        ref={anchorRef}
        className="relative"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setOpen(false);
          }
        }}
      >
        <label htmlFor={`${id}-email`} className="block space-y-1 text-sm font-medium text-slate-700">
          <span>{t("بريد الموظف", "Employee email")}</span>
          <span className="block text-xs font-normal text-slate-600">
            {t("ابحث في سجلات cPanel بكتابة بداية البريد.", "Search cPanel records by typing the beginning of the email.")}
          </span>
        </label>
        <input
          id={`${id}-email`}
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            const value = event.target.value;
            setQuery(value);
            setOpen(true);
            if (value !== email) onChange("", "");
          }}
          onKeyDown={handleKeyDown}
          dir="ltr"
          autoComplete="off"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={`${id}-options`}
          aria-activedescendant={open && options[activeIndex] ? `${id}-option-${activeIndex}` : undefined}
          className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          placeholder={t("مثال: m.hassan@rowad-eg.com", "e.g. m.hassan@rowad-eg.com")}
        />
        <FloatingPanel
          open={open}
          anchorRef={anchorRef}
          matchAnchorWidth
          onDismiss={() => setOpen(false)}
          className="rounded-lg border border-slate-200 bg-white p-1 shadow-lg"
        >
          <div
            id={`${id}-options`}
            role="listbox"
            aria-label={t("البريد المسجل في cPanel", "Email records in cPanel")}
          >
            {loading ? (
              <p role="status" className="px-3 py-3 text-sm text-slate-600">{t("جارٍ البحث...", "Searching...")}</p>
            ) : error ? (
              <div className="flex items-center justify-between gap-3 px-3 py-2 text-sm text-red-700">
                <span role="alert">{error}</span>
                <button type="button" onClick={() => setRetry((value) => value + 1)} className="min-h-10 rounded border border-red-300 px-2">
                  {t("إعادة المحاولة", "Retry")}
                </button>
              </div>
            ) : options.length > 0 ? (
              options.map((option, index) => (
                <button
                  key={option.username}
                  id={`${id}-option-${index}`}
                  type="button"
                  role="option"
                  aria-selected={option.username === email}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => selectOption(option)}
                  className={`flex min-h-11 w-full flex-col items-start rounded-md px-3 py-2 text-start hover:bg-indigo-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600 ${
                    activeIndex === index ? "bg-indigo-50" : ""
                  }`}
                >
                  <span className="font-medium text-slate-900" dir="ltr">{option.username}</span>
                  {option.displayName && <span className="text-sm text-slate-600">{option.displayName}</span>}
                </button>
              ))
            ) : query.trim() ? (
              <div className="space-y-2 px-3 py-3 text-sm text-slate-700">
                <p>{t("لا يوجد بريد يبدأ بما كتبته.", "No email starts with what you entered.")}</p>
                <Link to="/users/cpanel" className="inline-flex min-h-10 items-center text-indigo-700 underline underline-offset-2">
                  {t("افتح سجلات cPanel لإضافة البريد والاسم", "Open cPanel records to add the email and name")}
                </Link>
              </div>
            ) : (
              <p className="px-3 py-3 text-sm text-slate-600">{t("اكتب حرفًا واحدًا على الأقل لبدء البحث.", "Enter at least one character to search.")}</p>
            )}
          </div>
        </FloatingPanel>
      </div>

      <label htmlFor={`${id}-display-name`} className="block space-y-1 text-sm font-medium text-slate-700">
        <span>{t("Display Name", "Display Name")}</span>
        <input
          id={`${id}-display-name`}
          value={displayName}
          onChange={(event) => onChange(email, event.target.value)}
          maxLength={160}
          minLength={2}
          required={Boolean(email)}
          disabled={!email}
          dir="auto"
          className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:bg-slate-100"
          placeholder={t("مثال: mohamed hassan", "e.g. mohamed hassan")}
        />
      </label>
      {email && (
        <button
          type="button"
          onClick={() => {
            setQuery("");
            onChange("", "");
            setOptions([]);
          }}
          className="min-h-10 rounded-lg border border-slate-300 px-3 text-sm text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
        >
          {t("بدون موظف مرتبط", "No employee assigned")}
        </button>
      )}
    </div>
  );
}
