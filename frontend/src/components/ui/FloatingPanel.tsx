import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  autoUpdate,
  flip,
  offset,
  shift,
  size,
  useFloating,
  type Placement,
} from "@floating-ui/react-dom";

/** Portal straight to <body> — outside every clipped/transformed ancestor. */
function FloatingPortal({ children }: { children: ReactNode }) {
  if (typeof document === "undefined") return null;
  return createPortal(children, document.body);
}

/** Uniform dropdown cap (desktop). The `size()` middleware additionally
 *  clamps every panel to the space actually available in the viewport. */
export const FLOATING_PANEL_MAX_HEIGHT = 320;

/**
 * Shared floating overlay used by dropdowns/menus.
 *
 * - Rendered through a React Portal attached to <body>, so it is outside the
 *   normal document flow and cannot push page content or be clipped by an
 *   ancestor with overflow:hidden/auto.
 * - Positioned with Floating UI: offset + flip + shift + size, kept in sync
 *   with autoUpdate on scroll/resize/layout changes. Opening near the bottom
 *   of the viewport flips the panel upward automatically.
 * - Height policy (uniform for every dropdown): the panel never grows past
 *   `maxHeight` (default {@link FLOATING_PANEL_MAX_HEIGHT}px) nor past the
 *   available viewport height, whichever is smaller. Only the scrollable
 *   body between `header` and `footer` scrolls (mouse wheel + touch); the
 *   header/search and footer/pagination stay pinned and visible. The page
 *   behind the panel never moves.
 */
export function FloatingPanel({
  open,
  anchorRef,
  placement = "bottom-start",
  offsetPx = 4,
  matchAnchorWidth = false,
  maxHeight,
  zIndexClassName = "",
  className = "",
  children,
  header,
  footer,
  scrollable = true,
  onDismiss,
}: {
  open: boolean;
  anchorRef: React.RefObject<HTMLElement | null>;
  placement?: Placement;
  offsetPx?: number;
  matchAnchorWidth?: boolean;
  maxHeight?: number;
  zIndexClassName?: string;
  className?: string;
  children: ReactNode;
  /** Pinned above the scrollable body (e.g. a search header). Never scrolls. */
  header?: ReactNode;
  /** Pinned below the scrollable body (e.g. pagination). Never scrolls. */
  footer?: ReactNode;
  /** When false, children render directly without the internal scroll region. */
  scrollable?: boolean;
  onDismiss?: () => void;
}) {
  const effectiveMaxHeight = maxHeight ?? FLOATING_PANEL_MAX_HEIGHT;
  const panelRef: { current: HTMLDivElement | null } = useRef<HTMLDivElement>(null);
  const [panelMaxHeight, setPanelMaxHeight] = useState<number | undefined>(effectiveMaxHeight);

  const { refs, floatingStyles, update } = useFloating({
    open,
    placement,
    strategy: "fixed",
    middleware: [
      offset(offsetPx),
      flip({ padding: 8 }),
      shift({ padding: 8 }),
      size({
        apply({ availableHeight, elements }) {
          // Uniform policy: never taller than the requested cap (default
          // 320px) and never taller than the space left in the viewport.
          const bounded = Math.max(0, Math.min(effectiveMaxHeight, availableHeight));
          setPanelMaxHeight(bounded);
          const floating = elements.floating as HTMLElement;
          floating.style.maxHeight = `${bounded}px`;
          if (matchAnchorWidth) {
            const width = anchorRef.current?.getBoundingClientRect().width;
            if (width) floating.style.width = `${width}px`;
          }
        },
      }),
    ],
    whileElementsMounted: autoUpdate,
  });

  // Keep Floating UI's reference in sync with the consumer's anchor element.
  useEffect(() => {
    if (anchorRef.current) refs.setReference(anchorRef.current);
  }, [anchorRef, refs, open]);

  useEffect(() => {
    if (open) void update();
  }, [open, update]);

  useEffect(() => {
    if (!open || !onDismiss) return undefined;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (panelRef.current?.contains(target)) return;
      if (anchorRef.current?.contains(target)) return;
      onDismiss();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDismiss();
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [anchorRef, onDismiss, open]);

  if (!open) return null;

  return (
    <FloatingPortal>
      <div
        ref={(node) => {
          panelRef.current = node;
          refs.setFloating(node);
        }}
        style={{
          ...floatingStyles,
          // Portal panels must sit above dialogs (--z-dialog: 60); the token is
          // the single source of truth, overridable per-instance via zIndexClassName.
          zIndex: zIndexClassName ? undefined : "var(--z-floating, 70)",
          maxHeight: panelMaxHeight ?? effectiveMaxHeight,
          ...(matchAnchorWidth ? { minWidth: anchorRef.current?.getBoundingClientRect().width } : {}),
        }}
        className={`it-floating-panel ${zIndexClassName} flex flex-col overflow-hidden ${className}`}
      >
        {header}
        {scrollable ? (
          <div className="it-floating-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {children}
          </div>
        ) : (
          children
        )}
        {footer}
      </div>
    </FloatingPortal>
  );
}

export function useFloatingAnchor<T extends HTMLElement>() {
  return useRef<T | null>(null);
}
