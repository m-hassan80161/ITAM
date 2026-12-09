import { type MutableRefObject, useEffect } from "react";

type FrameSize = {
  width: number;
  height: number;
};

type OriginalStyle = {
  position: string;
  width: string;
  height: string;
  maxWidth: string;
  maxHeight: string;
  overflow: string;
};

type ActiveResize = {
  pointerId: number;
  startX: number;
  startY: number;
  startWidth: number;
  startHeight: number;
};

const FRAME_SELECTOR = [
  ".ui-card",
  ".overflow-x-auto:has(table)",
  'div[class*="rounded"][class*="border"]:not([class*="rounded-full"])',
  'section[class*="rounded"][class*="border"]:not([class*="rounded-full"])',
  'article[class*="rounded"][class*="border"]:not([class*="rounded-full"])',
  'form[class*="rounded"][class*="border"]:not([class*="rounded-full"])',
].join(", ");
const MIN_FRAME_WIDTH = 220;
const MIN_FRAME_HEIGHT = 120;
const MAX_FRAME_HEIGHT_RATIO = 0.9;

function hash(value: string) {
  let result = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    result ^= value.charCodeAt(index);
    result = Math.imul(result, 16777619);
  }
  return (result >>> 0).toString(36);
}

function readFrameSize(key: string): FrameSize | null {
  try {
    const stored = window.localStorage.getItem(key);
    if (!stored) return null;
    const parsed: unknown = JSON.parse(stored);
    if (
      !parsed ||
      typeof parsed !== "object" ||
      !("width" in parsed) ||
      !("height" in parsed) ||
      typeof parsed.width !== "number" ||
      typeof parsed.height !== "number" ||
      !Number.isFinite(parsed.width) ||
      !Number.isFinite(parsed.height)
    ) return null;
    return { width: parsed.width, height: parsed.height };
  } catch {
    return null;
  }
}

function restoreStyle(element: HTMLElement, original: OriginalStyle) {
  element.style.position = original.position;
  element.style.width = original.width;
  element.style.height = original.height;
  element.style.maxWidth = original.maxWidth;
  element.style.maxHeight = original.maxHeight;
  element.style.overflow = original.overflow;
  element.classList.remove("ui-resizable-frame");
}

export function useResizableFrames(
  rootRef: MutableRefObject<HTMLElement | null>,
  routeKey: string,
  enabled: boolean,
) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !enabled) return;

    const frames = new Map<HTMLElement, {
      handle: HTMLButtonElement;
      original: OriginalStyle;
      key: string;
      activeResize: ActiveResize | null;
    }>();
    let disposed = false;

    const applySize = (frame: HTMLElement, size: FrameSize) => {
      frame.style.width = `${Math.round(size.width)}px`;
      frame.style.height = `${Math.round(size.height)}px`;
      frame.style.maxWidth = frame.matches("main#main-content") ? "none" : "100%";
      frame.style.maxHeight = `${Math.round(window.innerHeight * MAX_FRAME_HEIGHT_RATIO)}px`;
      frame.style.overflow = "auto";
    };

    const persistSize = (frame: HTMLElement) => {
      const state = frames.get(frame);
      if (!state) return;
      const bounds = frame.getBoundingClientRect();
      try {
        window.localStorage.setItem(state.key, JSON.stringify({
          width: Math.round(bounds.width),
          height: Math.round(bounds.height),
        }));
      } catch {
        // The frame remains resized for the current page view.
      }
    };

    const resetSize = (frame: HTMLElement) => {
      const state = frames.get(frame);
      if (!state) return;
      restoreStyle(frame, state.original);
      try {
        window.localStorage.removeItem(state.key);
      } catch {
        // Reset still applies for the current page view.
      }
      state.handle.setAttribute("aria-label", getResizeLabel());
    };

    const getResizeLabel = () =>
      document.documentElement.lang === "en"
        ? "Resize this frame with arrow keys or drag; press Home to reset"
        : "غيّر حجم الإطار بالسحب أو الأسهم، واضغط Home لإعادة المقاس";

    const updateFrame = (frame: HTMLElement, size: FrameSize, persist = true) => {
      const parentWidth = frame.parentElement?.clientWidth ?? root.clientWidth;
      const maxWidth = Math.max(MIN_FRAME_WIDTH, Math.min(parentWidth, window.innerWidth - 24));
      const maxHeight = Math.max(MIN_FRAME_HEIGHT, Math.round(window.innerHeight * MAX_FRAME_HEIGHT_RATIO));
      const boundedSize = {
        width: Math.max(Math.min(MIN_FRAME_WIDTH, maxWidth), Math.min(maxWidth, size.width)),
        height: Math.max(MIN_FRAME_HEIGHT, Math.min(maxHeight, size.height)),
      };
      applySize(frame, boundedSize);
      if (persist) persistSize(frame);
    };

    const addFrame = (frame: HTMLElement, key: string) => {
      if (frames.has(frame)) return;
      const original: OriginalStyle = {
        position: frame.style.position,
        width: frame.style.width,
        height: frame.style.height,
        maxWidth: frame.style.maxWidth,
        maxHeight: frame.style.maxHeight,
        overflow: frame.style.overflow,
      };
      const handle = document.createElement("button");
      handle.type = "button";
      handle.className = "ui-resize-handle";
      handle.dataset.printHidden = "true";
      handle.setAttribute("aria-label", getResizeLabel());
      handle.title = getResizeLabel();
      const state = { handle, original, key, activeResize: null as ActiveResize | null };
      frames.set(frame, state);

      if (window.getComputedStyle(frame).position === "static") {
        frame.style.position = "relative";
      }
      frame.classList.add("ui-resizable-frame");
      frame.append(handle);

      handle.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        event.stopPropagation();
        handle.setPointerCapture(event.pointerId);
        const bounds = frame.getBoundingClientRect();
        state.activeResize = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          startWidth: bounds.width,
          startHeight: bounds.height,
        };
      });
      handle.addEventListener("pointermove", (event) => {
        const active = state.activeResize;
        if (!active || active.pointerId !== event.pointerId) return;
        const rtl = document.documentElement.dir === "rtl";
        const deltaWidth = rtl ? active.startX - event.clientX : event.clientX - active.startX;
        updateFrame(frame, {
          width: active.startWidth + deltaWidth,
          height: active.startHeight + event.clientY - active.startY,
        }, false);
      });
      const finishResize = (event: PointerEvent) => {
        if (state.activeResize?.pointerId === event.pointerId) {
          state.activeResize = null;
          persistSize(frame);
        }
      };
      handle.addEventListener("pointerup", finishResize);
      handle.addEventListener("pointercancel", finishResize);
      handle.addEventListener("keydown", (event) => {
        if (event.key === "Home") {
          event.preventDefault();
          resetSize(frame);
          return;
        }
        if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
        event.preventDefault();
        const bounds = frame.getBoundingClientRect();
        const rtl = document.documentElement.dir === "rtl";
        const widthChange = event.key === "ArrowRight"
          ? (rtl ? -16 : 16)
          : event.key === "ArrowLeft"
            ? (rtl ? 16 : -16)
            : 0;
        const heightChange = event.key === "ArrowDown" ? 16 : event.key === "ArrowUp" ? -16 : 0;
        updateFrame(frame, {
          width: bounds.width + widthChange,
          height: bounds.height + heightChange,
        });
      });

      const savedSize = readFrameSize(key);
      if (savedSize) updateFrame(frame, savedSize, false);
    };

    const scan = () => {
      if (disposed) return;
      const found = [...root.querySelectorAll<HTMLElement>(FRAME_SELECTOR)];
      const totals = new Map<string, number>();
      const seen = new Set<HTMLElement>();
      for (const frame of found) {
        if (frame.matches(".ui-resize-handle, [role='dialog'], .print-label") || frame.closest("[role='dialog']")) continue;
        const signature = `${frame.tagName}:${[...frame.classList].filter((name) => name !== "ui-resizable-frame").sort().join(".")}`;
        const ordinal = totals.get(signature) ?? 0;
        totals.set(signature, ordinal + 1);
        const key = `itam:frame-size:${routeKey}:${hash(signature)}:${ordinal}`;
        seen.add(frame);
        addFrame(frame, key);
      }
      for (const [frame, state] of frames) {
        if (seen.has(frame)) continue;
        state.handle.remove();
        restoreStyle(frame, state.original);
        frames.delete(frame);
      }
    };

    scan();
    const observer = new MutationObserver(scan);
    observer.observe(root, { childList: true, subtree: true });

    return () => {
      disposed = true;
      observer.disconnect();
      for (const [frame, state] of frames) {
        state.handle.remove();
        restoreStyle(frame, state.original);
      }
      frames.clear();
    };
  }, [enabled, rootRef, routeKey]);
}
