import { XLSX_STYLE, buildXlsxWorkbook, columnLetter, type XlsxCell, type XlsxRow, type XlsxSheet } from "../../common/xlsx/xlsx-writer";
import {
  HARDWARE_INVENTORY_COLUMNS,
  HARDWARE_INVENTORY_GROUPS,
  buildHardwareInventoryRows,
  type HardwareInventoryDeviceLike,
  type HardwareInventoryRow,
} from "./hardware-inventory.util";

/**
 * Builds the "Hardware Inventory Report" worksheet (`.xlsx`).
 *
 * Layout (1-based rows):
 *   1  IT Asset Inventory Report          (merged title band)
 *   2  report subtitle
 *   3  company name                       (only when configured)
 *   4  branch scope
 *   5  report timestamp
 *   6  exported device count
 *   7  spacer
 *   8  group band ("Disks" over SSD/HDD)
 *   9  column headers (the real, sortable header row)
 *   10+ device rows
 *
 * The AutoFilter covers the header row + data only and the freeze pane stops at
 * the header row, so the group band never participates in sorting or filtering.
 * No cell merge is used inside device rows.
 */

export const HARDWARE_INVENTORY_SHEET_NAME = "Hardware Inventory";
export const HARDWARE_INVENTORY_TITLE = "IT Asset Inventory Report";
export const HARDWARE_INVENTORY_SUBTITLE = "Hardware Inventory Report";

const COLUMN_WIDTHS = [30, 36, 18, 18, 12, 36, 42];
const COLUMN_COUNT = HARDWARE_INVENTORY_COLUMNS.length;
const LAST_COLUMN = columnLetter(COLUMN_COUNT - 1);

export interface HardwareInventoryWorkbookInput {
  devices: HardwareInventoryDeviceLike[];
  /** Report timestamp shown in the header. */
  generatedAt: Date;
  /** Branch the report is filtered on, when the caller selected one. */
  branch?: string | null;
  /** Configured company name; the line is omitted when absent. */
  companyName?: string | null;
  /** English/Arabic switch for the meta lines and the empty-state message. */
  isEnglish?: boolean;
}

/** Full-width meta line; the caller merges the same range. */
function metaRow(text: string, strong = false): XlsxRow {
  const style = strong ? XLSX_STYLE.META_STRONG : XLSX_STYLE.META;
  const cells: XlsxCell[] = [{ value: text, style }];
  for (let index = 1; index < COLUMN_COUNT; index += 1) cells.push({ value: null, style });
  return { cells, height: 18 };
}

function blankRow(): XlsxRow {
  return { cells: Array.from({ length: COLUMN_COUNT }, () => ({ value: null })), height: 8 };
}

function dataRow(row: HardwareInventoryRow): XlsxRow {
  return {
    cells: [
      { value: row.deviceName, style: XLSX_STYLE.BODY },
      { value: row.display, style: XLSX_STYLE.BODY },
      { value: row.ssd, style: XLSX_STYLE.BODY_CENTER },
      { value: row.hdd, style: XLSX_STYLE.BODY_CENTER },
      { value: row.ram, style: XLSX_STYLE.BODY_CENTER },
      { value: row.motherboard, style: XLSX_STYLE.BODY },
      { value: row.processor, style: XLSX_STYLE.BODY },
    ],
  };
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function formatTimestamp(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} `
    + `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** `Hardware_Inventory_YYYY-MM-DD.xlsx` — the agreed download file name. */
export function hardwareInventoryFileName(date: Date): string {
  return `Hardware_Inventory_${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.xlsx`;
}

export function buildHardwareInventoryWorkbook(input: HardwareInventoryWorkbookInput): Buffer {
  const isEnglish = input.isEnglish ?? false;
  const rows = buildHardwareInventoryRows(input.devices);
  const sheetRows: XlsxRow[] = [];
  const merges: string[] = [];

  /** Adds a full-width merged line and returns its 1-based row number. */
  const pushFullWidthRow = (row: XlsxRow): number => {
    sheetRows.push(row);
    const index = sheetRows.length;
    merges.push(`A${index}:${LAST_COLUMN}${index}`);
    return index;
  };

  // Row 1 — title band.
  const titleCells: XlsxCell[] = [{ value: HARDWARE_INVENTORY_TITLE, style: XLSX_STYLE.TITLE }];
  for (let index = 1; index < COLUMN_COUNT; index += 1) {
    titleCells.push({ value: null, style: XLSX_STYLE.TITLE });
  }
  pushFullWidthRow({ cells: titleCells, height: 26 });
  pushFullWidthRow(metaRow(HARDWARE_INVENTORY_SUBTITLE));

  const companyName = input.companyName?.trim();
  if (companyName) {
    pushFullWidthRow(metaRow(`${isEnglish ? "Company" : "اسم الشركة"}: ${companyName}`));
  }
  pushFullWidthRow(metaRow(
    `${isEnglish ? "Branch" : "الفرع"}: ${input.branch?.trim() || (isEnglish ? "All branches" : "كل الفروع")}`,
  ));
  pushFullWidthRow(metaRow(
    `${isEnglish ? "Generated at" : "تاريخ الإنشاء"}: ${formatTimestamp(input.generatedAt)}`,
  ));
  pushFullWidthRow(metaRow(
    `${isEnglish ? "Total devices" : "إجمالي الأجهزة"}: ${rows.length}`,
    true,
  ));

  // Spacer, then the group band above the real header row.
  sheetRows.push(blankRow());

  const groupRowIndex = sheetRows.length + 1;
  const groupCells = Array.from({ length: COLUMN_COUNT }, () => ({
    value: null as string | null,
    style: XLSX_STYLE.GROUP_HEADER,
  }));
  for (const group of HARDWARE_INVENTORY_GROUPS) {
    groupCells[group.from] = { value: group.label, style: XLSX_STYLE.GROUP_HEADER };
    if (group.to > group.from) {
      merges.push(`${columnLetter(group.from)}${groupRowIndex}:${columnLetter(group.to)}${groupRowIndex}`);
    }
  }
  sheetRows.push({ cells: groupCells, height: 18 });

  const headerRowIndex = sheetRows.length + 1;
  sheetRows.push({
    cells: HARDWARE_INVENTORY_COLUMNS.map((label) => ({ value: label, style: XLSX_STYLE.COLUMN_HEADER })),
    height: 24,
  });

  if (rows.length) {
    for (const row of rows) sheetRows.push(dataRow(row));
  } else {
    pushFullWidthRow({
      cells: [
        {
          value: isEnglish
            ? "No devices match the selected filters."
            : "لا توجد أجهزة مطابقة للفلاتر المحددة.",
          style: XLSX_STYLE.BODY,
        },
        ...Array.from({ length: COLUMN_COUNT - 1 }, () => ({ value: null, style: XLSX_STYLE.BODY })),
      ],
      height: 24,
    });
  }

  const lastRowIndex = sheetRows.length;
  const sheet: XlsxSheet = {
    name: HARDWARE_INVENTORY_SHEET_NAME,
    columns: COLUMN_WIDTHS.map((width) => ({ width })),
    rows: sheetRows,
    merges,
    autoFilterRef: rows.length ? `A${headerRowIndex}:${LAST_COLUMN}${lastRowIndex}` : undefined,
    freezeRows: headerRowIndex,
    printTitleRows: `${groupRowIndex}:${headerRowIndex}`,
    landscape: true,
    rightToLeft: !isEnglish,
    printHeader: `${HARDWARE_INVENTORY_TITLE} — ${HARDWARE_INVENTORY_SUBTITLE}`,
  };

  return buildXlsxWorkbook(sheet, {
    title: `${HARDWARE_INVENTORY_TITLE} — ${HARDWARE_INVENTORY_SUBTITLE}`,
    createdAt: input.generatedAt,
  });
}
