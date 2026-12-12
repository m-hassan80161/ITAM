import type { ReactNode } from "react";
import { useEffect, useId, useRef } from "react";
import { AlertCircle, CheckCircle2, Info, LoaderCircle, X } from "lucide-react";
import { useLanguage } from "../lib/locale";
import { getTicketLabel } from "../lib/labels";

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
  WAITING_USER: "bg-purple-100 text-purple-900",
  WAITING: "bg-purple-100 text-purple-900",
  RESOLVED: "bg-green-100 text-green-800",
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
      ) : status === "RESOLVED" || status === "COMPLETED" || status === "CURRENT" ? (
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
  return (
    <div className="space-y-1">
      <label htmlFor={htmlFor} className="block text-sm font-medium text-slate-800">
        {label}
        {required && <span className="ms-1 text-red-700" aria-hidden="true">*</span>}
      </label>
      {children}
      {hint && <p id={hintId} className="text-xs text-slate-600">{hint}</p>}
      {error && <p id={errorId} className="text-sm text-red-800" role="alert">{error}</p>}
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
