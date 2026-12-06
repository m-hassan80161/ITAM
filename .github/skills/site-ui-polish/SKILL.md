---
name: site-ui-polish
description: Polish the UI/UX of the entire website/web app so it looks consistent, modern and professional, and make all reports (screen, PDF, Excel, print) clean and well organized. Use when asked to improve the look of any page (dashboard, lists, detail pages, forms, tickets, settings, login), build a design system, fix layout/responsiveness, or format reports. Supports Arabic/RTL.
---

# Site-wide UI & Reports Polish

Apply these rules to EVERY page and component in the project, not just one module. Before editing, detect the existing stack (framework, UI library, CSS approach) and reuse it. Do NOT add new UI libraries unless asked.

## 1. Golden rules
- Keep existing behavior and API contracts. Change presentation only unless asked otherwise.
- One design system for the whole site: same spacing scale (4/8/12/16/24/32), one font family, one border radius, one shadow scale, one icon set.
- Never hardcode colors, sizes or fonts inside components; use CSS variables / theme tokens defined in ONE place.
- Extract repeated UI into shared components: AppLayout, PageHeader, Card, DataTable, StatusBadge, EmptyState, ErrorState, Skeleton, ConfirmDialog, FormField, Toast.
- Prefer small, incremental, reviewable changes over a big-bang rewrite.

## 2. Design tokens (create or reuse a single theme file)
- Colors: primary, secondary, success, warning, danger, info, neutral scale (50-900), background, surface, border, text, text-muted.
- Check contrast >= 4.5:1 for text. Support light and dark mode if a theme system already exists.
- Typography scale: 12 / 14 / 16 / 20 / 24 / 32. Line height 1.5 for body text.
- Spacing, radius (4/8/12), elevation (none/sm/md/lg), z-index scale, breakpoints (360 / 768 / 1024 / 1280).

## 3. Arabic / RTL support
- Use logical CSS properties (`margin-inline-start`, `padding-inline-end`, `inset-inline-start`, `text-align: start`) instead of left/right.
- Set `dir="rtl"` and `lang="ar"` on the root when the UI language is Arabic; support switching direction at runtime if the site is bilingual.
- Mirror directional icons (arrows, chevrons, back/forward) but not neutral ones (search, check, close).
- Arabic-friendly fonts (Cairo, Tajawal, IBM Plex Sans Arabic) with a fallback stack.
- Be consistent with digits (Western or Arabic-Indic). Wrap IDs, emails, URLs, code in `dir="ltr"` spans.

## 4. Layout & navigation
- App shell: top bar + collapsible sidebar (drawer on mobile), breadcrumbs, consistent page container with max-width and padding.
- Every page has a PageHeader: title, short description, primary action button on the end side.
- Highlight the active nav item; group nav items logically; show user menu, language and theme toggles.
- Footer or status area only if useful; keep it minimal.

## 5. Common page patterns
**List pages**: filter/search bar, active-filter chips with "Clear all", sortable columns, pagination, row hover, sticky header, bulk actions only when rows are selected, row actions in a kebab menu.
**Detail pages**: header with title + status + actions, main content + side metadata panel (stacks on mobile), activity/timeline section.
**Forms**: logical field groups, required markers, inline validation messages, helper text, disabled submit while saving, preserve data on error, warn before discarding unsaved changes.
**Dashboards**: KPI cards on top, 4-6 widgets max, each with title + time range; charts with labels, legends and accessible colors.
**Auth pages (login/register/reset)**: centered card, clear errors, show/hide password, loading state on submit.
**Settings pages**: sectioned layout, save feedback via toast.

## 6. States (mandatory on every data-driven screen)
- Loading: skeletons, not blank screens or lone spinners.
- Empty: EmptyState with icon, short text and a call-to-action.
- Error: inline message with a Retry button, never a raw stack trace.
- Success/failure feedback: toasts with auto-dismiss; confirmation dialogs for destructive actions.

## 7. Status & priority colors (via tokens)
| Meaning | Color |
|---|---|
| New / info | blue |
| In progress / warning | amber |
| Waiting / on hold | purple |
| Done / success | green |
| Closed / inactive | gray |
| Critical / error | red |
Always pair color with text (and optionally an icon); never rely on color alone.

## 8. Responsiveness
- Mobile-first. Test at 360px, 768px, 1280px.
- Tables: horizontal scroll or switch to card layout on small screens.
- Touch targets >= 44px. No horizontal page scroll.

## 9. Reports (screen, PDF, Excel, CSV, print)
Every report follows the same structure:
1. **Header**: title, date range, generated-at, generated-by, applied filters, logo.
2. **Summary**: key numbers (totals, rates, averages) in KPI boxes.
3. **Charts** (where supported) with clear titles and legends.
4. **Detail table**: consistent column order, formatted dates, numbers aligned to the end side, status as text.
5. **Footer**: "Page X of Y", optional confidentiality note.

Format rules:
- **PDF/print**: A4, comfortable margins, repeat table header on each page, `break-inside: avoid` on rows, `@media print` hides nav/buttons, embed an Arabic font for RTL.
- **Excel**: bold colored header row, frozen top row, auto column widths, filters enabled, real date/number cell types, separate Summary and Details sheets.
- **CSV**: UTF-8 with BOM (so Arabic opens correctly in Excel), ISO dates, raw numbers.
- **On-screen**: date range picker, export buttons (PDF / Excel / CSV), loading and empty states.

## 10. Accessibility & performance
- Keyboard navigation, visible focus ring, labels and aria-attributes on icon-only buttons, semantic HTML (headings order, landmarks).
- Lazy-load heavy components/charts, optimize images, avoid layout shift.

## 11. How to work
1. Audit: scan the pages and list inconsistencies (colors, spacing, fonts, duplicated components) in a short summary.
2. Plan: propose the order and files to touch before large refactors.
3. Implement incrementally: tokens/theme -> shared components -> app shell/navigation -> pages one by one -> reports.
4. Verify: run lint, format, tests and build; fix anything broken; check no console errors.
5. Summarize what changed and what needs manual visual review.
