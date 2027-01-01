import {
  cloneElement,
  isValidElement,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { useEffect, useId, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Info,
  LoaderCircle,
  MoreHorizontal,
  X,
} from "lucide-react";
import { useLanguage } from "../lib/locale";
import { getTicketLabel } from "../lib/labels";
import { FloatingPanel } from "./ui/FloatingPanel";

interface PageHeaderProps {
  title: string;
  description?: string;
  actions?: ReactNode;
  eyebrow?: string;
}

export function PageHeader({ title, description, actions, eyebrow }: PageHeaderProps) {
  return (
    <header className="ui-page-header">
      <div>
        {eyebrow && <p className="mb-1 text-sm font-semibold text-blue-700">{eyebrow}</p>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

type PageContainerVariant = "default" | "wide" | "narrow" | "full";

/**
 * The one shared page container (Phase 1). Pages opt in during later phases;
 * until then nothing renders differently. Title, tabs, section header,
 * cards and tables inside one page must share this same max-width and
 * inline padding — nested page-level containers are forbidden.
 */
export function PageContainer({
  variant = "default",
  className = "",
  children,
}: {
  variant?: PageContainerVariant;
  className?: string;
  children: ReactNode;
}) {
  const widths: Record<PageContainerVariant, string> = {
    default: "mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:px-8",
    wide: "mx-auto w-full max-w-screen-2xl px-4 py-6 sm:px-6 lg:px-8",
    narrow: "mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 lg:px-8",
    full: "w-full px-4 py-6 sm:px-6 lg:px-8",
  };
  return <div className={`${widths[variant]} ${className}`.trim()}>{children}</div>;
}

/**
 * Small section label used inside a page (below PageHeader/tabs), so a page
 * never repeats its big title. Pairs with the `.ui-section-header` styles.
 */
export function SectionHeader({
  title,
  description,
  actions,
  headingLevel = 2,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  headingLevel?: 2 | 3;
}) {
  const Heading = headingLevel === 3 ? "h3" : "h2";
  return (
    <header className="ui-section-header">
      <div className="min-w-0">
        <Heading>{title}</Heading>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

type ButtonVariant = "primary" | "secondary" | "success" | "warning" | "danger" | "quiet-danger" | "ghost";
type ButtonSize = "default" | "compact";

const buttonVariantClasses: Record<ButtonVariant, string> = {
  primary:
    "border border-primary bg-primary text-on-primary hover:bg-primary-hover hover:text-on-primary-hover hover:border-primary-hover active:bg-primary-pressed active:text-on-primary-pressed disabled:cursor-not-allowed disabled:bg-disabled-bg disabled:text-on-disabled disabled:border-disabled-border",
  secondary:
    "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 hover:text-slate-950 active:bg-slate-100 active:text-slate-950 disabled:cursor-not-allowed disabled:bg-disabled-bg disabled:text-on-disabled disabled:border-disabled-border",
  success:
    "border border-green-200 bg-white text-green-800 hover:bg-green-50 hover:text-green-950 active:bg-green-100 active:text-green-950 disabled:cursor-not-allowed disabled:bg-disabled-bg disabled:text-on-disabled disabled:border-disabled-border",
  warning:
    "border border-amber-200 bg-white text-amber-800 hover:bg-amber-50 hover:text-amber-950 active:bg-amber-100 active:text-amber-950 disabled:cursor-not-allowed disabled:bg-disabled-bg disabled:text-on-disabled disabled:border-disabled-border",
  danger:
    "border border-red-200 bg-white text-red-800 hover:bg-red-50 hover:text-red-950 active:bg-red-100 active:text-red-950 disabled:cursor-not-allowed disabled:bg-disabled-bg disabled:text-on-disabled disabled:border-disabled-border",
  "quiet-danger":
    "border border-transparent bg-transparent text-red-700 hover:bg-red-50 hover:text-red-900 active:bg-red-100 active:text-red-950 disabled:cursor-not-allowed disabled:bg-disabled-bg disabled:text-on-disabled",
  ghost:
    "border border-transparent bg-transparent text-slate-700 hover:bg-slate-100 hover:text-slate-950 active:bg-slate-200 active:text-slate-950 disabled:cursor-not-allowed disabled:bg-disabled-bg disabled:text-on-disabled",
};

export function Button({
  variant = "secondary",
  size = "default",
  loading = false,
  className = "",
  type = "button",
  disabled,
  children,
  ...rest
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  className?: string;
  type?: "button" | "submit" | "reset";
  disabled?: boolean;
  children: ReactNode;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "type" | "disabled" | "className" | "children">) {
  const sizes: Record<ButtonSize, string> = {
    default: "min-h-10 px-4 py-2 text-sm",
    compact: "min-h-8 px-3 py-1 text-sm",
  };
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center gap-2 rounded-lg font-semibold shadow-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${buttonVariantClasses[variant]} ${sizes[size]} ${className}`.trim()}
      {...rest}
    >
      {loading && <LoaderCircle className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}

export type TabItem = { id: string; label: string; disabled?: boolean };

export function Tabs({
  tabs,
  activeId,
  onChange,
  ariaLabel,
  idPrefix,
}: {
  tabs: TabItem[];
  activeId: string;
  onChange: (id: string) => void;
  ariaLabel: string;
  idPrefix: string;
}) {
  const { isEnglish } = useLanguage();
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const listRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [overflowing, setOverflowing] = useState(false);
  const activeIndex = Math.max(0, tabs.findIndex((tab) => tab.id === activeId));

  useEffect(() => {
    refs.current[activeIndex]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeIndex]);

  useEffect(() => {
    const measure = () => {
      const el = scrollRef.current;
      if (el) setOverflowing(el.scrollWidth > el.clientWidth + 1);
    };
    measure();
    document.fonts?.ready.then(measure).catch(() => undefined);
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [tabs.length, isEnglish]);

  const focusTab = (index: number) => {
    const next = ((index % tabs.length) + tabs.length) % tabs.length;
    refs.current[next]?.focus();
    if (!tabs[next]?.disabled) onChange(tabs[next].id);
  };
  return (
    <div ref={listRef} data-overflow={overflowing ? "true" : undefined} className="ui-tabs-scroll relative">
      <div
        ref={scrollRef}
        role="tablist"
        aria-label={ariaLabel}
        className="flex gap-1 overflow-x-auto border-b border-slate-200 pb-px [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        onKeyDown={(event) => {
          const rtl = !isEnglish;
          if (event.key === "ArrowRight") { event.preventDefault(); focusTab(activeIndex + (rtl ? -1 : 1)); }
          else if (event.key === "ArrowLeft") { event.preventDefault(); focusTab(activeIndex + (rtl ? 1 : -1)); }
          else if (event.key === "Home") { event.preventDefault(); focusTab(0); }
          else if (event.key === "End") { event.preventDefault(); focusTab(tabs.length - 1); }
        }}
      >
      {tabs.map((tab, index) => (
        <button
          key={tab.id}
          ref={(node) => { refs.current[index] = node; }}
          id={`${idPrefix}-tab-${tab.id}`}
          role="tab"
          type="button"
          disabled={tab.disabled}
          aria-selected={activeId === tab.id}
          aria-controls={`${idPrefix}-panel-${tab.id}`}
          tabIndex={activeId === tab.id ? 0 : -1}
          onClick={() => onChange(tab.id)}
          className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:bg-disabled-bg disabled:text-on-disabled sm:px-4 ${
            activeId === tab.id
              ? "border-primary bg-primary-soft text-primary-selected"
              : "border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-950"
          }`}
        >
          {tab.label}
        </button>
      ))}
      </div>
    </div>
  );
}

export function TabPanel({
  id,
  labelledById,
  children,
  className = "",
}: {
  id: string;
  labelledById: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div id={id} role="tabpanel" aria-labelledby={labelledById} tabIndex={0} className={className}>
      {children}
    </div>
  );
}

export type BadgeVariant = "success" | "neutral" | "warning" | "danger" | "info";

const badgeVariantClasses: Record<BadgeVariant, string> = {
  success: "bg-green-100 text-green-800",
  neutral: "bg-slate-100 text-slate-700",
  warning: "bg-amber-100 text-amber-900",
  danger: "bg-red-100 text-red-800",
  info: "bg-blue-100 text-blue-800",
};

/** Semantic-pair status badge (background + foreground always together). */
export function Badge({
  variant = "neutral",
  className = "",
  children,
}: {
  variant?: BadgeVariant;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${badgeVariantClasses[variant]} ${className}`.trim()}>
      {children}
    </span>
  );
}

export function DataTable({
  caption,
  children,
  className = "",
  density = "default",
}: {
  caption?: string;
  children: ReactNode;
  className?: string;
  density?: "default" | "compact";
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
      <table
        className={`w-full min-w-[640px] text-start ${density === "compact" ? "text-xs" : "text-sm"} ${className}`.trim()}
      >
        {caption && <caption className="sr-only">{caption}</caption>}
        {children}
      </table>
    </div>
  );
}

export type RowAction = {
  key: string;
  label: string;
  icon?: ReactNode;
  variant?: ButtonVariant;
  onClick: () => void;
  disabled?: boolean;
};

export function RowActions({
  actions,
  menuLabel,
}: {
  actions: RowAction[];
  menuLabel: string;
}) {
  const anchorRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const focusItem = (index: number) => {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [],
    );
    if (!items.length) return;
    const next = ((index % items.length) + items.length) % items.length;
    items[next]?.focus();
  };
  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      const items = Array.from(
        menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [],
      );
      focusItem(items.indexOf(document.activeElement as HTMLButtonElement) + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      const items = Array.from(
        menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [],
      );
      const current = items.indexOf(document.activeElement as HTMLButtonElement);
      focusItem(current <= 0 ? items.length - 1 : current - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusItem(0);
    } else if (event.key === "End") {
      event.preventDefault();
      focusItem(-1);
    } else if (event.key === "Escape") {
      event.preventDefault();
      close();
      anchorRef.current?.focus();
    }
  };
  return (
    <>
      <div className="hidden flex-wrap justify-end gap-2 min-[769px]:flex">
        {actions.map((action) => (
          <Button
            key={action.key}
            variant={action.variant ?? "secondary"}
            size="compact"
            disabled={action.disabled}
            onClick={action.onClick}
          >
            {action.icon}
            {action.label}
          </Button>
        ))}
      </div>
      <div className="flex justify-end min-[769px]:hidden">
        <button
          ref={anchorRef}
          type="button"
          aria-label={menuLabel}
          aria-expanded={open}
          aria-haspopup="menu"
          onMouseDown={(event) => event.stopPropagation()}
          onClick={() => {
            setOpen((value) => !value);
            if (!open) window.setTimeout(() => focusItem(0), 0);
          }}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 transition hover:bg-slate-50 hover:text-slate-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
        </button>
        <FloatingPanel
          open={open}
          anchorRef={anchorRef}
          placement="bottom-end"
          offsetPx={4}
          scrollable={false}
          onDismiss={close}
          className="min-w-44 rounded-lg border border-slate-200 bg-white p-1 text-start shadow-lg"
        >
          <div ref={menuRef} role="menu" aria-label={menuLabel} onKeyDown={onMenuKeyDown}>
            {actions.map((action) => (
              <button
                key={action.key}
                type="button"
                role="menuitem"
                disabled={action.disabled}
                onClick={() => { close(); action.onClick(); }}
                className="flex min-h-10 w-full items-center gap-2 rounded-md px-3 py-2 text-start text-sm font-medium text-slate-800 transition hover:bg-slate-50 hover:text-slate-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:bg-disabled-bg disabled:text-on-disabled"
              >
                {action.icon}
                {action.label}
              </button>
            ))}
          </div>
        </FloatingPanel>
      </div>
    </>
  );
}

export function Card({
  children,
  className = "",
  as: Element = "section",
}: {
  children: ReactNode;
  className?: string;
  as?: "article" | "section" | "div";
}) {
  return <Element className={`ui-card ${className}`.trim()}>{children}</Element>;
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="ui-empty-state" role="status">
      <Info className="h-6 w-6 text-slate-400" aria-hidden="true" />
      <h2 className="font-semibold text-slate-800">{title}</h2>
      {description && <p className="max-w-xl text-sm">{description}</p>}
      {action}
    </div>
  );
}

export function ErrorState({
  title = "حدث خطأ",
  description,
  onRetry,
  retryLabel = "إعادة المحاولة",
}: {
  title?: string;
  description: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  const { isEnglish } = useLanguage();
  return (
    <div className="ui-error-state" role="alert">
      <AlertCircle className="h-6 w-6" aria-hidden="true" />
      <h2 className="font-semibold">{isEnglish && title === "حدث خطأ" ? "Something went wrong" : title}</h2>
      <p className="max-w-xl text-sm">{description}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-2 rounded-lg border border-red-300 bg-white px-4 py-2 font-medium text-red-800 hover:bg-red-50"
        >
          {isEnglish && retryLabel === "إعادة المحاولة" ? "Retry" : retryLabel}
        </button>
      )}
    </div>
  );
}

export function Skeleton({
  className = "",
  label = "جارٍ التحميل...",
}: {
  className?: string;
  label?: string;
}) {
  const { isEnglish } = useLanguage();
  return (
    <div className="space-y-3" role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">{isEnglish && label === "جارٍ التحميل..." ? "Loading..." : label}</span>
      <div className={`ui-skeleton h-5 w-1/3 ${className}`} />
      <div className="ui-skeleton h-4 w-full" />
      <div className="ui-skeleton h-4 w-4/5" />
    </div>
  );
}

const statusColors: Record<string, string> = {
  OPEN: "bg-blue-100 text-blue-800",
  NEW: "bg-blue-100 text-blue-800",
  IN_PROGRESS: "bg-amber-100 text-amber-900",
  WAITING: "bg-purple-100 text-purple-900",
  COMPLETED: "bg-green-100 text-green-800",
  CURRENT: "bg-green-100 text-green-800",
  CLOSED: "bg-slate-100 text-slate-700",
  INACTIVE: "bg-slate-100 text-slate-700",
  FAILED: "bg-red-100 text-red-800",
  ERROR: "bg-red-100 text-red-800",
};

const localizedStatusLabels: Record<string, string> = {
  NEW: "جديد",
  WAITING: "بانتظار الرد",
  COMPLETED: "مكتمل",
  CURRENT: "حالي",
  INACTIVE: "غير نشط",
  FAILED: "فشل",
  ERROR: "خطأ",
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const { isEnglish } = useLanguage();
  const statusLabel = label ?? (isEnglish
    ? getTicketLabel(status, true)
    : (localizedStatusLabels[status] ?? getTicketLabel(status)));

  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${statusColors[status] ?? "bg-slate-100 text-slate-700"}`}>
      {status === "FAILED" || status === "ERROR" ? (
        <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
      ) : status === "CLOSED" || status === "COMPLETED" || status === "CURRENT" ? (
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
      ) : null}
      {statusLabel}
    </span>
  );
}

export function FormField({
  label,
  htmlFor,
  hint,
  error,
  required,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: ReactNode;
}) {
  const hintId = hint ? `${htmlFor}-hint` : undefined;
  const errorId = error ? `${htmlFor}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  const control = isValidElement(children)
    ? cloneElement(children as ReactElement<Record<string, unknown>>, {
        "aria-describedby": describedBy,
        "aria-invalid": error ? true : undefined,
      })
    : children;
  return (
    <div className="space-y-1">
      <label htmlFor={htmlFor} className="block text-sm font-medium text-slate-800">
        {label}
        {required && (
          <span className="ms-1 text-red-700" aria-hidden="true">
            *
          </span>
        )}
      </label>
      {control}
      {hint && (
        <p id={hintId} className="text-xs text-slate-600">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="text-sm text-red-800" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
  className = "max-w-3xl",
  closeDisabled = false,
  contentArea = false,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  closeDisabled?: boolean;
  contentArea?: boolean;
}) {
  const { isEnglish } = useLanguage();
  const titleId = useId();
  const dialogRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    closeButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!closeDisabled) onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable?.length) {
        event.preventDefault();
        dialogRef.current?.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      previousFocus?.focus();
    };
  }, [open, closeDisabled]);

  if (!open) return null;
  return (
    <div
      className={`fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/50 p-3 sm:p-5 ${contentArea ? "md:start-64 md:w-[calc(100%_-_16rem)]" : ""}`}
      role="presentation"
      onMouseDown={(event) => {
        if (!closeDisabled && event.target === event.currentTarget) onClose();
      }}
    >
      <section
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`ui-card flex max-h-[calc(100dvh-1.5rem)] w-full flex-col overflow-hidden ${className}`}
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-5">
          <h2 id={titleId} className="text-xl font-semibold text-slate-900">{title}</h2>
          <button
            ref={closeButtonRef}
            type="button"
            disabled={closeDisabled}
            aria-label={isEnglish ? "Close dialog" : "إغلاق النافذة"}
            onClick={onClose}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>
        <div className="min-h-0 overflow-y-auto p-4 sm:p-5">{children}</div>
      </section>
    </div>
  );
}
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "تأكيد",
  cancelLabel = "إلغاء",
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { isEnglish } = useLanguage();
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const onCancelRef = useRef(onCancel);

  useEffect(() => {
    onCancelRef.current = onCancel;
  }, [onCancel]);

  useEffect(() => {
    if (!open) return;

    const previousFocus = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    if (busy) dialogRef.current?.focus();
    else cancelButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!busy) onCancelRef.current();
        return;
      }

      if (event.key !== "Tab") return;
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable?.length) {
        event.preventDefault();
        dialogRef.current?.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      previousFocus?.focus();
    };
  }, [open, busy]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/50 p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (!busy && event.target === event.currentTarget) onCancel();
      }}
    >
      <section
        className="ui-card max-h-[calc(100dvh-2rem)] w-full max-w-md space-y-4 overflow-y-auto p-5"
        ref={dialogRef}
        tabIndex={-1}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
      >
        <h2 id={titleId} className="text-xl font-semibold">{title}</h2>
        <p id={descriptionId} className="text-sm text-slate-600">{description}</p>
        <div className="flex justify-end gap-2">
          <button ref={cancelButtonRef} type="button" disabled={busy} onClick={onCancel} className="min-h-11 rounded-lg border px-4 py-2 disabled:opacity-50">
            {isEnglish && cancelLabel === "إلغاء" ? "Cancel" : cancelLabel}
          </button>
          <button type="button" disabled={busy} onClick={onConfirm} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-red-700 px-4 py-2 font-medium text-white hover:bg-red-800 disabled:opacity-50">
            {busy && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {busy ? (isEnglish ? "Working..." : "جارٍ التنفيذ...") : isEnglish && confirmLabel === "تأكيد" ? "Confirm" : confirmLabel}
          </button>
        </div>
      </section>
    </div>
  );
}

export function Toast({
  message,
  kind = "success",
  onDismiss,
}: {
  message: string;
  kind?: "success" | "error" | "info";
  onDismiss?: () => void;
}) {
  const { isEnglish } = useLanguage();
  const colors = {
    success: "border-green-200 bg-green-50 text-green-900",
    error: "border-red-200 bg-red-50 text-red-900",
    info: "border-blue-200 bg-blue-50 text-blue-900",
  };
  return (
    <div className={`flex items-start justify-between gap-3 rounded-lg border p-3 ${colors[kind]}`} role={kind === "error" ? "alert" : "status"}>
      <span>{message}</span>
      {onDismiss && (
        <button type="button" onClick={onDismiss} aria-label={isEnglish ? "Dismiss notification" : "إغلاق الإشعار"} className="shrink-0 rounded p-2 hover:bg-black/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
