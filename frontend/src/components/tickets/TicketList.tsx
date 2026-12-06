import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Ticket } from "../../lib/api";
import { usePagination } from "../../hooks/usePagination";
import { Pagination, type PaginationProps } from "../ui/Pagination";
import { TicketRow } from "./TicketRow";

type TicketListProps = {
  tickets: Ticket[];
  pagination?: PaginationProps;
  loading?: boolean;
  storageKey?: string;
  resetKey?: unknown;
  emptyMessage?: string;
  renderDetails?: (ticket: Ticket) => ReactNode;
};

function TicketListView({
  tickets,
  pagination,
  loading = false,
  emptyMessage,
  renderDetails,
}: TicketListProps & { pagination: PaginationProps }) {
  const listRef = useRef<HTMLDivElement>(null);
  const previousPage = useRef<number | null>(null);
  const [expandedTicketId, setExpandedTicketId] = useState<string | null>(null);

  useEffect(() => {
    if (previousPage.current !== null && previousPage.current !== pagination.page) {
      listRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    previousPage.current = pagination.page;
  }, [pagination.page]);

  useEffect(() => {
    if (expandedTicketId && !tickets.some((ticket) => ticket.id === expandedTicketId)) {
      setExpandedTicketId(null);
    }
  }, [expandedTicketId, tickets]);

  return (
    <section ref={listRef} aria-label="قائمة التذاكر" aria-busy={loading} className="scroll-mt-4 overflow-hidden rounded-xl border border-slate-200 bg-white">
      {loading && tickets.length === 0 ? (
        <div className="space-y-3 p-3" aria-live="polite" aria-busy="true">
          <div className="h-20 animate-pulse rounded-lg bg-slate-100" />
          <div className="h-20 animate-pulse rounded-lg bg-slate-100" />
          <span className="sr-only">جارٍ تحميل التذاكر...</span>
        </div>
      ) : tickets.length === 0 ? (
        <p className="p-6 text-center text-sm text-slate-700" role="status">{emptyMessage}</p>
      ) : (
        <div className="space-y-3 p-3">
          {tickets.map((ticket) => (
            <TicketRow
              key={ticket.id}
              ticket={ticket}
              expanded={expandedTicketId === ticket.id}
              onToggle={() => setExpandedTicketId((current) => current === ticket.id ? null : ticket.id)}
              detailsContent={renderDetails?.(ticket)}
            />
          ))}
        </div>
      )}
      <Pagination {...pagination} onPage={pagination.onPage} onPageSize={pagination.onPageSize} />
    </section>
  );
}

function ClientPaginatedTicketList({
  tickets,
  loading,
  storageKey = "tickets",
  resetKey,
  emptyMessage,
  renderDetails,
}: Omit<TicketListProps, "pagination">) {
  const clientPagination = usePagination(tickets, {
    storageKey,
    defaultSize: 10,
    resetKey,
  });

  return (
    <TicketListView
      tickets={clientPagination.pageItems}
      loading={loading}
      pagination={{
        page: clientPagination.page,
        pageCount: clientPagination.pageCount,
        pageSize: clientPagination.pageSize,
        total: clientPagination.total,
        from: clientPagination.from,
        to: clientPagination.to,
        onPage: clientPagination.setPage,
        onPageSize: clientPagination.setPageSize,
      }}
      emptyMessage={emptyMessage ?? "لا توجد تذاكر لعرضها."}
      renderDetails={renderDetails}
    />
  );
}

export function TicketList({
  tickets,
  pagination,
  loading,
  storageKey,
  resetKey,
  emptyMessage = "لا توجد تذاكر لعرضها.",
  renderDetails,
}: TicketListProps) {
  if (pagination) {
    return (
      <TicketListView
        tickets={tickets}
        pagination={pagination}
        loading={loading}
        storageKey={storageKey}
        emptyMessage={emptyMessage}
        renderDetails={renderDetails}
      />
    );
  }

  return (
    <ClientPaginatedTicketList
      tickets={tickets}
      loading={loading}
      storageKey={storageKey}
      resetKey={resetKey}
      emptyMessage={emptyMessage}
      renderDetails={renderDetails}
    />
  );
}
