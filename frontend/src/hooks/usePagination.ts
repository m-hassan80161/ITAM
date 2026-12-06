import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

const SIZES = [10, 20, 30, 50];

function isPageSize(value: number): boolean {
  return SIZES.includes(value);
}

export function usePagination<T>(
  items: T[],
  opts: {
    storageKey?: string;
    defaultSize?: number;
    resetKey?: unknown;
    total?: number;
    serverSide?: boolean;
    queryKey?: string;
  } = {},
) {
  const [searchParams, setSearchParams] = useSearchParams();
  const previousResetKey = useRef(opts.resetKey);
  const pageParam = opts.queryKey ? `${opts.queryKey}Page` : "page";
  const pageSizeParam = opts.queryKey ? `${opts.queryKey}PageSize` : "pageSize";
  const key = opts.storageKey ? `pageSize:${opts.storageKey}` : null;
  const queryPage = Number(searchParams.get(pageParam));
  const page = Number.isInteger(queryPage) && queryPage > 0 ? queryPage : 1;
  const queryPageSize = Number(searchParams.get(pageSizeParam));
  const [savedPageSize, setSavedPageSize] = useState<number>(() => {
    try {
      const saved = key ? Number(window.localStorage.getItem(key)) : 0;
      if (isPageSize(saved) || saved === opts.defaultSize) return saved;
    } catch {
      // Storage can be unavailable in private or restricted browsing contexts.
    }
    return opts.defaultSize ?? 10;
  });
  const pageSize =
    isPageSize(queryPageSize) || queryPageSize === opts.defaultSize
      ? queryPageSize
      : savedPageSize;

  const total = opts.total ?? items.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  const updateQuery = (nextPage: number, nextPageSize: number, replace: boolean) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (nextPage > 1) next.set(pageParam, String(nextPage));
      else next.delete(pageParam);
      if (nextPageSize !== (opts.defaultSize ?? 10)) {
        next.set(pageSizeParam, String(nextPageSize));
      } else {
        next.delete(pageSizeParam);
      }
      return next;
    }, { replace });
  };

  useEffect(() => {
    if (page > pageCount && (!opts.serverSide || total > 0)) updateQuery(pageCount, pageSize, true);
  }, [page, pageCount, pageSize, opts.serverSide, total]);

  useEffect(() => {
    if (Object.is(previousResetKey.current, opts.resetKey)) return;
    previousResetKey.current = opts.resetKey;
    updateQuery(1, pageSize, true);
  }, [opts.resetKey]);

  const pageItems = useMemo(
    () => opts.serverSide ? items : items.slice((page - 1) * pageSize, page * pageSize),
    [items, page, pageSize, opts.serverSide],
  );

  const setPage = (nextPage: number) => {
    const clampedPage = Math.max(1, Math.min(pageCount, Math.trunc(nextPage)));
    updateQuery(clampedPage, pageSize, false);
  };

  const setPageSize = (nextPageSize: number) => {
    if (!isPageSize(nextPageSize) && nextPageSize !== opts.defaultSize) return;
    setSavedPageSize(nextPageSize);
    try {
      if (key) window.localStorage.setItem(key, String(nextPageSize));
    } catch {
      // The URL still preserves the selected size for this navigation session.
    }
    updateQuery(1, nextPageSize, false);
  };

  return {
    page,
    setPage,
    pageSize,
    setPageSize,
    pageCount,
    total,
    pageItems,
    from: total === 0 ? 0 : (page - 1) * pageSize + 1,
    to: Math.min(page * pageSize, total),
  };
}
