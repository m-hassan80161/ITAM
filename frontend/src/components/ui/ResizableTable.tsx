import {
  Children,
  cloneElement,
  isValidElement,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useRef,
  useState,
} from "react";
import { useLanguage } from "../../lib/locale";

type TableNodeProps = {
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
};

type ResizeState = {
  pointerId: number;
  columnIndex: number;
  startX: number;
  startWidth: number;
};

const MIN_WIDTH = 100;
const MAX_WIDTH = 1200;

function countHeaders(children: ReactNode): number {
  let count = 0;
  Children.forEach(children, (child) => {
    if (!isValidElement<TableNodeProps>(child)) return;
    if (child.type === "th") {
      count += 1;
      return;
    }
    count += countHeaders(child.props.children);
  });
  return count;
}

export function ResizableTable({
  storageKey,
  className,
  initialWidths = [],
  children,
}: {
  storageKey: string;
  className: string;
  initialWidths?: number[];
  children: ReactNode;
}) {
  const { isEnglish } = useLanguage();
  const [widths, setWidths] = useState<Array<number | undefined>>(() => {
    try {
      const saved = window.localStorage.getItem(`tableWidths:${storageKey}`);
      if (!saved) return [];
      const parsed: unknown = JSON.parse(saved);
      if (!Array.isArray(parsed)) return [];
      return parsed.map((value) =>
        typeof value === "number" && Number.isFinite(value)
          ? Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, value))
          : undefined,
      );
    } catch {
      return [];
    }
  });
  const widthsRef = useRef(widths);
  const resizeRef = useRef<ResizeState | null>(null);
  const rtl = typeof document !== "undefined" && document.documentElement.dir === "rtl";
  const columnCount = countHeaders(children);

  const updateWidth = (columnIndex: number, width: number) => {
    const next = [...widthsRef.current];
    next[columnIndex] = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(width)));
    widthsRef.current = next;
    setWidths(next);
  };

  const beginResize = (columnIndex: number, event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    resizeRef.current = {
      pointerId: event.pointerId,
      columnIndex,
      startX: event.clientX,
      startWidth: widthsRef.current[columnIndex] ?? event.currentTarget.parentElement?.getBoundingClientRect().width ?? MIN_WIDTH,
    };
  };

  const moveResize = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const resize = resizeRef.current;
    if (!resize || resize.pointerId !== event.pointerId) return;
    const delta = rtl ? resize.startX - event.clientX : event.clientX - resize.startX;
    updateWidth(resize.columnIndex, resize.startWidth + delta);
  };

  const finishResize = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (resizeRef.current?.pointerId !== event.pointerId) return;
    resizeRef.current = null;
    try {
      window.localStorage.setItem(`tableWidths:${storageKey}`, JSON.stringify(widthsRef.current));
    } catch {
      // Column resizing remains available for the current page view.
    }
  };

  const enhanceHeaders = (nodes: ReactNode, nextIndex: { value: number }): ReactNode =>
    Children.map(nodes, (node) => {
      if (!isValidElement<TableNodeProps>(node)) return node;
      if (node.type === "th") {
        const index = nextIndex.value++;
        const width = widths[index] ?? initialWidths[index];
        return cloneElement(node, {
          className: `${node.props.className ?? ""} relative pe-11`.trim(),
          style: { ...node.props.style, ...(width ? { width, minWidth: width } : {}) },
          children: (
            <>
              {node.props.children}
              <button
                type="button"
                aria-label={isEnglish ? `Resize column ${index + 1}` : `تغيير عرض العمود ${index + 1}`}
                title={isEnglish ? "Drag to resize this column" : "اسحب لتغيير عرض العمود"}
                className="absolute inset-y-0 end-0 z-10 w-11 cursor-col-resize touch-none border-0 bg-transparent p-0 after:absolute after:inset-y-2 after:end-0 after:w-0.5 after:rounded after:bg-slate-300 hover:after:bg-blue-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700 focus-visible:after:bg-blue-700"
                onPointerDown={(event) => beginResize(index, event)}
                onPointerMove={moveResize}
                onPointerUp={finishResize}
                onPointerCancel={finishResize}
                onKeyDown={(event) => {
                  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                  event.preventDefault();
                  const increase = rtl ? event.key === "ArrowLeft" : event.key === "ArrowRight";
                  const current = widthsRef.current[index] ?? initialWidths[index] ?? event.currentTarget.parentElement?.getBoundingClientRect().width ?? MIN_WIDTH;
                  updateWidth(index, current + (increase ? 16 : -16));
                  try {
                    window.localStorage.setItem(`tableWidths:${storageKey}`, JSON.stringify(widthsRef.current));
                  } catch {
                    // Column resizing remains available for the current page view.
                  }
                }}
              />
            </>
          ),
        });
      }
      if (node.props.children === undefined) return node;
      return cloneElement(node, {
        children: enhanceHeaders(node.props.children, nextIndex),
      });
    });

  const enhancedChildren = enhanceHeaders(children, { value: 0 });

  return (
    <table className={className}>
      <colgroup>
        {Array.from({ length: columnCount }, (_, index) => (
          <col key={index} style={widths[index] ?? initialWidths[index] ? { width: widths[index] ?? initialWidths[index] } : undefined} />
        ))}
      </colgroup>
      {enhancedChildren}
    </table>
  );
}
