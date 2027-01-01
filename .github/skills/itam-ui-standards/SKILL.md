---
name: itam-ui-standards
description: Mandatory UI/UX standards for every change in the ITAM (IT Asset Platform) frontend. Use for ANY work on pages, tables, lists, tickets, device/asset screens, forms, dialogs, reports or printing. Enforces pagination on all long lists, tabs/sections for long pages, unified ticket UI, Floating UI portal dropdowns (no layout shift, no clipping), Arabic RTL, role-safe actions, and protects A4 report printing, 70x45mm asset labels and Arabic CSV export.
---

# ITAM UI Standards (apply to EVERY UI change)

Stack: React + TypeScript + Tailwind + lucide-react. Arabic RTL. Do NOT add UI libraries — the sole positioning exception is `@floating-ui/react-dom` (direct dependency, 2.1.9) used only through the shared `FloatingPanel`.

## 0. Non-negotiable constraints
- Presentation changes only. Do NOT change business logic, API contracts, route paths, field names, form behavior, DB schema, or role permissions.
- Never delete an action or piece of information that exists today; reorganize it (tabs, accordion, menu, drawer) instead.
- Roles: EMPLOYEE, ADMIN, MANAGER, SUPER_ADMIN. Never show an action to an unauthorized role. Keep per-role differences (e.g. /manager/dashboard sections, /users views).
- Keep printing: asset reports = A4, asset label = 70x45mm. A4 print rules must never affect the label (see section 9).
- Keep exports: CSV with Arabic + UTF-8 BOM, and all existing filters/grouping/search options.
- Before finishing: run build, type-check and tests; review the diff for lost behavior; list pages you could not verify visually.

## 1. Page anatomy (every page)
1. `PageHeader`: title (Arabic), one-line description, primary actions on the end side.
2. Toolbar: search + filters (chips for active filters, "مسح الكل").
3. Content: table / list / cards.
4. `Pagination` bar at the bottom of any list.
A page must not be an endless scroll. If it holds more than ~2 screens of content, split it with tabs/sections (section 3) and paginate lists (section 2).

## 2. Pagination rules (MANDATORY for all long lists)
Applies to: tables, ticket lists, archive lists, logs, audit/performance records, users, branches, assets, devices, installed software, maintenance/movements, knowledge base, comments/history, mails.

- Any list that can exceed 10 items MUST be paginated. No unbounded `.map()` over server data.
- Page size options: 10 / 25 / 50 / 100. Defaults: 25 for tables, 10 for card/ticket lists, 15 for lists inside detail pages. Remember the choice per list in localStorage (wrapped in try/catch).
- Data source:
  - If the API already supports page/limit (or offset), use server-side pagination.
  - If the API returns the full array, paginate on the client with `usePagination`. Do NOT change the backend or the API contract.
- Reset to page 1 when search, filters, sort or page size change. Clamp the page if the data shrinks.
- If the project uses a router, keep `page` and `pageSize` in the URL query so refresh and Back work.
- Controls: "عرض 1–25 من 120", previous/next, page numbers with ellipsis (page numbers hidden on mobile, show "صفحة X من Y"), page-size select. In RTL: "السابق" uses ChevronRight and "التالي" uses ChevronLeft.
- On page change: keep previous rows visible while loading (no layout jump), then scroll the LIST container into view, not the whole page to the top.
- Selection (checkboxes): "select all" selects the current page; show the selected count; selection survives page changes where the list is client-side.
- Export (CSV/Excel) and print always cover ALL rows matching the current filters, NOT only the current page.
- Lists inside detail pages (installed software, history, comments, logs) are paginated too, with their own local search. Do not use nested scroll boxes as a substitute for pagination.
- Use the shared components below; do not build one-off paginators.

### Shared hook: `src/hooks/usePagination.ts`
```ts
import { useEffect, useMemo, useState } from 'react';

const SIZES = [10, 25, 50, 100];

export function usePagination<T>(
  items: T[],
  opts: { storageKey?: string; defaultSize?: number; resetKey?: unknown } = {}
) {
  const key = opts.storageKey ? `pageSize:${opts.storageKey}` : null;
  const [pageSize, setPageSizeState] = useState<number>(() => {
    try {
      const saved = key ? Number(localStorage.getItem(key)) : 0;
      if (SIZES.includes(saved)) return saved;
    } catch { /* storage unavailable */ }
    return opts.defaultSize ?? 25;
  });
  const [page, setPage] = useState(1);

  const total = items.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  useEffect(() => { setPage(1); }, [opts.resetKey, pageSize]);
  useEffect(() => { if (page > pageCount) setPage(pageCount); }, [page, pageCount]);

  const pageItems = useMemo(
    () => items.slice((page - 1) * pageSize, page * pageSize),
    [items, page, pageSize]
  );

  const setPageSize = (n: number) => {
    setPageSizeState(n);
    try { if (key) localStorage.setItem(key, String(n)); } catch { /* ignore */ }
  };

  return {
    page, setPage, pageSize, setPageSize, pageCount, total, pageItems,
    from: total === 0 ? 0 : (page - 1) * pageSize + 1,
    to: Math.min(page * pageSize, total),
  };
}
```
Usage: `const p = usePagination(filtered, { storageKey: 'devices', resetKey: JSON.stringify(filters) });` then render `p.pageItems`.

### Shared component: `src/components/ui/Pagination.tsx`
```tsx
import { ChevronLeft, ChevronRight } from 'lucide-react';

type Props = {
  page: number; pageCount: number; pageSize: number;
  total: number; from: number; to: number;
  onPage: (p: number) => void; onPageSize: (n: number) => void;
  sizes?: number[];
};

function pages(page: number, count: number): (number | '…')[] {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i + 1);
  const out: (number | '…')[] = [1];
  const s = Math.max(2, page - 1);
  const e = Math.min(count - 1, page + 1);
  if (s > 2) out.push('…');
  for (let i = s; i <= e; i++) out.push(i);
  if (e < count - 1) out.push('…');
  out.push(count);
  return out;
}

export function Pagination({ page, pageCount, pageSize, total, from, to, onPage, onPageSize, sizes = [10, 25, 50, 100] }: Props) {
  if (total === 0) return null;
  const btn = 'inline-flex h-9 min-w-9 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';
  return (
    <nav aria-label="ترقيم الصفحات" className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-4 py-3 text-sm">
      <p className="text-slate-600">
        عرض <b dir="ltr">{from}–{to}</b> من <b>{total}</b>
      </p>
      <div className="flex items-center gap-1">
        <button type="button" className={btn} disabled={page <= 1} onClick={() => onPage(page - 1)}>
          <ChevronRight className="h-4 w-4" aria-hidden /> السابق
        </button>
        <span className="px-2 text-slate-600 sm:hidden">صفحة {page} من {pageCount}</span>
        <div className="hidden items-center gap-1 sm:flex">
          {pages(page, pageCount).map((p, i) =>
            p === '…' ? (
              <span key={`e${i}`} className="px-1 text-slate-400">…</span>
            ) : (
              <button key={p} type="button" aria-current={p === page ? 'page' : undefined}
                className={`${btn} ${p === page ? 'border-indigo-600 bg-indigo-600 text-white hover:bg-indigo-600' : ''}`}
                onClick={() => onPage(p)}>{p}</button>
            )
          )}
        </div>
        <button type="button" className={btn} disabled={page >= pageCount} onClick={() => onPage(page + 1)}>
          التالي <ChevronLeft className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <label className="flex items-center gap-2 text-slate-600">
        عدد الصفوف
        <select value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))}
          className="h-9 rounded-lg border border-slate-200 bg-white px-2">
          {sizes.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </label>
    </nav>
  );
}
```

## 3. Long pages: split, don't scroll
- Detail pages (device details, asset details, ticket details, branch/account details) use tabs, e.g. device: نظرة عامة / العتاد / البرامج المثبتة / السجل والصيانة. Keep the active tab in the URL (query or hash) and render inactive tabs lazily.
- Tab bar is sticky under the header; on mobile it scrolls horizontally inside its own container.
- Secondary information goes in collapsible sections (accordion), collapsed by default if rarely needed.
- Installed software (device view): search box + paginated table (15/page) with name, version (dir="ltr"), publisher, install date. No giant unpaginated list.

## 4. Tickets UI (one component used EVERYWHERE tickets appear)
Admin branch tickets, closed archive, manager dashboard, employee requests: all use the same `TicketList` + `TicketRow` + `TicketDetails` components. Do not duplicate ticket markup per page.

**List row (compact)**: ID (#, dir="ltr"), title, status badge, priority badge, category badge, branch, requester, assignee, created time, and a short timing chip. Click or "تفاصيل" expands the row (accordion) or opens a side drawer/dialog.

**Expanded/detail view** is split into sections or tabs, nothing removed:
- التفاصيل: description, category, branch.
- التواصل: requester name, email, phone, location; values in `dir="ltr"`, with copy buttons.
- الاتصال عن بُعد: VNC/IP with a copy button (replace the large yellow strip with a compact info row).
- التوقيتات: send-to-receive, receive-to-close, employee waiting time as small stat chips.
- الإجراءات: status select, edit open date, assignee (only for authorized roles).
- التعليقات: comment list (paginated or "عرض المزيد", 10 at a time) + input pinned at the bottom of the section.

**Rules**
- Page layout: filter toolbar, then list, then `Pagination` (10/page default). Show the count in the title, e.g. "أرشيف التيكتس المغلقة (15)".
- Enum values (status, priority, category) stay in English for the API, but display Arabic labels via `src/lib/labels.ts` maps (e.g. CLOSED -> مغلقة, MEDIUM -> متوسطة, HARDWARE -> أجهزة، SOFTWARE -> برامج). Fall back to the raw value if unmapped.
- Status colors: new = blue, in progress = amber, waiting = purple, resolved = green, closed = gray; priority: low = gray, medium = blue, high = orange, critical/urgent = red. Always text + color.
- Archive/closed lists use the same components in read-only mode where the role requires it.

## 5. Tables
- Arabic headers, sticky header, comfortable-but-dense rows, hover highlight, numbers/IDs/IPs/MAC/versions in `dir="ltr"` (monospace for IP/MAC).
- Never repeat helper text or placeholders inside every row (e.g. "Search for a program to compare versions" must be ONE search field in the toolbar or column header, not per row).
- Row actions: one primary action ("عرض") visible; secondary and destructive actions (Delete) live in a "⋯" menu. Destructive actions always open a confirm dialog and are shown only to authorized roles.
- Dates: one format site-wide `dd/MM/yyyy` with 24h or 12h time consistently (use one shared `formatDate` helper, Latin digits).
- Mobile (<768px): switch to card rows or scroll horizontally INSIDE the table container only; the page body must never scroll sideways.
- Columns that matter most come first; low-value columns can hide below `lg`.

## 6. Language / RTL
- All visible text in Arabic. Keep in English (and `dir="ltr"`): code, versions, emails, IP, MAC, hostnames, and technical terms that need it.
- Use logical Tailwind classes (`ms-*`, `me-*`, `ps-*`, `pe-*`, `text-start`, `start-0`) instead of left/right.
- Sidebar on the inline-start (right) side in RTL, drawer on mobile; active item highlighted without underline.
- Mirror directional icons (chevrons/arrows) only.

## 7. Design tokens
- One palette: primary indigo, success green, warning amber, danger red, neutral slate. Light background, white surfaces, `rounded-xl`, `border-slate-200`, subtle shadow.
- Text sizes: 12/14/16/20/24/32. Muted text must keep contrast >= 4.5:1.
- Spacing scale 4/8/12/16/24/32. Reuse the shared components (`PageHeader`, `Card`, `DataTable`, `Badge`, `EmptyState`, `ErrorState`, `Skeleton`, `ConfirmDialog`, `Toast`, `Pagination`).
- Semantic control tokens live in `src/index.css` (`--control-bg`, `--control-border`, `--control-focus-*`, `--surface*`, `--text*`, `--dropdown-*`, `--z-floating`). Migrate components to them gradually; do not hard-code new colors. Dark Mode stays OFF — a future `[data-theme="dark"]` block only remaps these aliases.

## 7.5 Dropdowns, menus and floating overlays (mandatory)
- Every dropdown/listbox/menu/suggestion panel MUST render through `src/components/ui/FloatingPanel.tsx` (Floating UI + body Portal). Never position panels with hand-written `absolute`/`top-full`/`w-full` inside a table, card, or scroll container — they get clipped by `overflow` ancestors and can push page content (layout shift).
- `FloatingPanel` owns positioning: `offset` → `flip` → `shift` → `size` middleware, `strategy: "fixed"`, `autoUpdate` on scroll/resize, and `z-index: var(--z-floating)` (above dialogs at 60). Dismiss = outside `mousedown` + `Escape` via `onDismiss`; keep ONE dismiss owner per component (remove legacy `rootRef.contains` listeners once the panel is portaled, or option clicks die on `mousedown`).
- Uniform dropdown height policy: every floating panel is capped at `FLOATING_PANEL_MAX_HEIGHT` (320px) AND at the viewport space reported by `size()` (`availableHeight`), whichever is smaller — never taller than the viewport, and it flips upward near the bottom edge. Only the panel body scrolls (`.it-floating-scroll`, thin token scrollbar, mouse wheel + touch, `overscroll-contain`); never add a second nested `overflow-y-auto` wrapper inside a panel. Pin any search/header via the `header` slot and any footer/pagination via the `footer` slot so they stay visible while the list scrolls. Opening a panel must never move content below it. This cap applies to dropdowns/menus/suggestion panels only — accordions/disclosure sections expand in page flow and are exempt (the wide scrollable sidebar nav region and the embedded `RolePermissions` user list keep their own page-flow scrolling).
- Native `<select>` elements stay native: do not replace them with custom selects without a concrete need. They share the central control treatment in `index.css` (44px min-height, token border/bg, focus ring, disabled state, placeholder color).
- Keep component APIs and business behavior unchanged when adopting `FloatingPanel` (same props, keyboard handling, selection flow, focus return). Existing adopters: `CentralizedSelect`, `CpanelEmployeePicker`, `TicketForm` email suggestions, `DeviceList` row-actions menu.
- A toggle button that opens a `FloatingPanel` must not let its own `mousedown` reach the panel's outside-dismiss listener before its `click` toggles state (stop propagation on the toggle's `mousedown`).
- Panels are hidden in print via `.it-floating-panel` in the print block. Never let an open dropdown affect A4 reports, asset labels, or CSV export.

## 7.6 No manual resizing (mandatory)
- Manual resize is forbidden platform-wide: no resize handles on cards/panels/frames, no draggable table columns, no resizable sidebar, and no browser-native textarea grip (`resize: none` is set centrally in `index.css`).
- Sizing is owned by CSS only: Grid/Flex distribution, fixed design-system sizes, and responsive breakpoints. Wide tables keep `min-w-*` inside an `overflow-x-auto` container so they scroll horizontally on small screens instead of needing dragged columns.
- Do NOT reintroduce resize hooks/observers/state (e.g. frame/column pointer drag + `localStorage` widths). The legacy `ResizableTable` name remains only as a compatibility wrapper: it renders a plain fixed-width table and ignores saved widths.
- Responsive layout behavior (breakpoint-driven wrapping/scrolling) is not manual resizing and must be preserved. Scroll and unrelated drag-and-drop features are also unaffected.

## 8. States, forms, dialogs, accessibility
- Every data view has loading (skeleton), empty (icon + text + CTA), error (message + retry), and success (toast) states.
- Forms: grouped fields, required markers, inline errors, disabled submit while saving, unchanged field names/behavior.
- Dialogs: focus trap, Esc closes, scroll inside the dialog body, footer actions always visible.
- Keyboard accessible, visible focus ring, aria-labels on icon-only buttons.
- Test at 360px, 768px, 1280px.

## 9. Printing and export protection
- Scope print CSS: A4 reports use `.print-report` with `@page report { size: A4; margin: 12mm; }`; the asset label uses `.print-label` with `@page label { size: 70mm 45mm; margin: 0; }`. Apply with `page: report` / `page: label` on the printed root. Never write a global `@page` rule.
- In print, hide sidebar, header, toolbar, pagination and buttons (`print:hidden`). Reports print ALL rows (not the current page).
- Repeat table headers on each printed page and avoid splitting rows (`break-inside: avoid`).
- CSV: keep UTF-8 BOM and current columns; export respects all active filters and covers all pages.

## 10. Screens already identified for fixing
- **Managed Devices (جرد الأجهزة الآلي)**: English title and headers -> Arabic ("الأجهزة المُدارة"); paginate the device table; remove the per-row "Search for a program..." text (one program search in the toolbar); Delete into the row menu with confirm; translate "Scan selected / Scan for all" ("فحص المحدد" / "فحص الكل"); device view -> tabs with a paginated software list.
- **Closed tickets archive / any ticket list**: replace tall cards with the compact `TicketRow` + expandable details; paginate; Arabic labels for statuses/priorities/categories; the pagination bar must show page numbers and page size, not only previous/next.
- Any page still showing English labels, headings or placeholders.

## 12. Performance (works together with the `speed-engineer` skill)
- When a change touches DB queries/schema, list/table data fetching, API routes, or loading states, ALSO follow `.github/skills/speed-engineer/SKILL.md`. Default tier is S (MVP) until the skill's Step 2 questions are answered once; the answers are saved in the "Performance profile" block of `.github/copilot-instructions.md`.
- Precedence: for UI work the constraints of this skill win (no changes to API contracts, routes, field names, roles). Backend performance changes (indexes via a migration, OPTIONAL `page`/`limit` params that keep the old behavior when absent) are allowed ONLY after asking the user, and response shapes must not change.
- Pagination: prefer server-side when the endpoint supports (or can backward-compatibly accept) page/limit. Client-side `usePagination` is the fallback for small lists (about 500 rows or less). For large and growing data (device software inventory, logs, performance records, ticket history) never download everything just to paginate in the browser.
- Dashboard numbers (totals, monthly counts, top branch/assignee, average resolution time) come from aggregate queries (COUNT / GROUP BY), not from loading all tickets into the browser.
- Index candidates (names are illustrative; verify against the real schema and real queries, add via migration): tickets (branch, status, created_at), tickets (assignee), devices (branch, last_seen), installed software (device), installed software (name) for program search/compare, assets (branch), logs (created_at). Every FK and every filtered/sorted column gets an index.
- Agent heartbeat (every minute per device): check how it is stored. Prefer updating `last_seen` on the device row instead of inserting a new row per heartbeat, unless there is a retention/cleanup policy. Heavy hardware/software scans stay on-demand only.
- Loading UX: skeletons that match the final layout, independent requests in parallel (no waterfalls), keep previous rows visible while paging.
- Images (asset photos, attachments), if any: resize + compress on upload, show the displayed size, lazy-load below the fold.

## 11. How to work
1. Audit: list pages with unpaginated lists, long scrolling, English text, duplicated ticket markup.
2. Build shared pieces first (hook, Pagination, DataTable, Badge, labels, TicketList), then apply page by page.
3. Work in small batches (one area per batch), keep each diff reviewable.
4. Verify: build, type-check, tests, diff review for lost behavior/permissions, print and CSV sanity.
5. Report what changed and which pages could not be checked visually.
