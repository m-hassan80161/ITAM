import { Children, cloneElement, isValidElement, type CSSProperties, type ReactNode } from "react";

type TableNodeProps = {
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
};

/**
 * Plain table wrapper (manual column resizing removed project-wide).
 *
 * Layout is decided by CSS only: the caller-provided `className`
 * (typically `w-full` + `min-w-*` inside an `overflow-x-auto` container)
 * and optional fixed `initialWidths`. Widths intentionally stay fixed —
 * page-level responsive behavior comes from the scroll container and
 * breakpoints, never from user-dragged column handles.
 *
 * `storageKey` is accepted for call-site compatibility but no longer
 * persists anything; previously saved column widths are ignored.
 */
export function ResizableTable({
  className,
  initialWidths = [],
  children,
}: {
  storageKey?: string;
  className: string;
  initialWidths?: number[];
  children: ReactNode;
}) {
  const applyWidths = (nodes: ReactNode, nextIndex: { value: number }): ReactNode =>
    Children.map(nodes, (node) => {
      if (!isValidElement<TableNodeProps>(node)) return node;
      if (node.type === "th") {
        const width = initialWidths[nextIndex.value++];
        if (!width) return node;
        return cloneElement(node, {
          style: { ...node.props.style, width, minWidth: width },
        });
      }
      if (node.props.children === undefined) return node;
      return cloneElement(node, { children: applyWidths(node.props.children, nextIndex) });
    });

  return <table className={className}>{applyWidths(children, { value: 0 })}</table>;
}
