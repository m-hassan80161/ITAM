import { deflateRawSync } from "node:zlib";

/**
 * Minimal, dependency-free SpreadsheetML (`.xlsx`) writer.
 *
 * Why this exists: the platform must export a real Excel workbook (not a renamed
 * CSV) and the project does not ship an XLSX library. Adding a dependency needs
 * explicit owner approval, so this module writes the OOXML package directly:
 *
 *   [Content_Types].xml, _rels/.rels, docProps/*, xl/workbook.xml,
 *   xl/_rels/workbook.xml.rels, xl/styles.xml, xl/worksheets/sheet1.xml
 *
 * The ZIP container is produced with `node:zlib` (deflate) plus a local header
 * and central directory built by hand, which is what Excel/LibreOffice/Sheets read.
 *
 * Scope on purpose: one worksheet, text and number cells, a fixed style table,
 * wrapped text, column widths, merged ranges, autofilter, frozen rows, repeating
 * print title rows, landscape/fit-to-width page setup, RTL sheet direction and a
 * page-number footer. Nothing here touches the database or business rules.
 */

/** Cell style ids used by the workbook builder (see `stylesXml`). */
export const XLSX_STYLE = {
  DEFAULT: 0,
  TITLE: 1,
  META: 2,
  META_STRONG: 3,
  GROUP_HEADER: 4,
  COLUMN_HEADER: 5,
  BODY: 6,
  BODY_CENTER: 7,
} as const;

export type XlsxStyleId = (typeof XLSX_STYLE)[keyof typeof XLSX_STYLE];

export type XlsxCellValue = string | number | null | undefined;

export interface XlsxCell {
  value: XlsxCellValue;
  style?: XlsxStyleId;
}

export interface XlsxRow {
  cells: XlsxCell[];
  /** Explicit row height in points. Omitted => Excel auto-fits wrapped text. */
  height?: number;
}

export interface XlsxColumn {
  /** Column width in Excel character units. */
  width: number;
}

export interface XlsxSheet {
  /** Worksheet name (max 31 chars, no []:*?/\ characters). */
  name: string;
  columns: XlsxColumn[];
  rows: XlsxRow[];
  /** A1 ranges to merge, e.g. ["A1:G1", "C7:D7"]. */
  merges?: string[];
  /** Autofilter range, e.g. "A8:G120". Must cover the header + data rows. */
  autoFilterRef?: string;
  /** Number of leading rows kept visible when scrolling (0 = no freeze). */
  freezeRows?: number;
  /** Rows repeated at the top of every printed page, e.g. "7:8". */
  printTitleRows?: string;
  landscape?: boolean;
  /** Worksheet direction; Arabic reports are right-to-left. */
  rightToLeft?: boolean;
  /** Text printed in the right slot of the page header. */
  printHeader?: string;
}

const ZIP_LOCAL_HEADER = 0x04034b50;
const ZIP_CENTRAL_HEADER = 0x02014b50;
const ZIP_END_OF_CENTRAL_DIRECTORY = 0x06054b50;
const UTF8_FLAG = 0x0800;
const DOS_TIME = 0;
const DOS_DATE = ((2027 - 1980) << 9) | (1 << 5) | 1;

let crcTable: Uint32Array | null = null;

function crc32(buffer: Buffer): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let index = 0; index < 256; index += 1) {
      let value = index;
      for (let bit = 0; bit < 8; bit += 1) {
        value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
      }
      crcTable[index] = value >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let index = 0; index < buffer.length; index += 1) {
    crc = (crc >>> 8) ^ crcTable[(crc ^ buffer[index]) & 0xff];
  }
  return (crc ^ 0xffffffff) >>> 0;
}

interface ZipEntry {
  name: string;
  data: Buffer;
}

function zip(entries: ZipEntry[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const crc = crc32(entry.data);
    const deflated = deflateRawSync(entry.data, { level: 9 });
    // Only store deflated data when it is actually smaller than the raw bytes.
    const useDeflate = deflated.length < entry.data.length;
    const payload = useDeflate ? deflated : entry.data;
    const method = useDeflate ? 8 : 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(ZIP_LOCAL_HEADER, 0);
    local.writeUInt16LE(20, 4); // version needed to extract
    local.writeUInt16LE(UTF8_FLAG, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, payload);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(ZIP_CENTRAL_HEADER, 0);
    central.writeUInt16LE(20, 4); // version made by
    central.writeUInt16LE(20, 6); // version needed
    central.writeUInt16LE(UTF8_FLAG, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(payload.length, 20);
    central.writeUInt32LE(entry.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30); // extra length
    central.writeUInt16LE(0, 32); // comment length
    central.writeUInt16LE(0, 34); // disk number
    central.writeUInt16LE(0, 36); // internal attributes
    central.writeUInt32LE(0, 38); // external attributes
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);

    offset += local.length + name.length + payload.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(ZIP_END_OF_CENTRAL_DIRECTORY, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirectory, end]);
}

/** Removes characters that are illegal in XML 1.0 and cannot be stored in a cell. */
function stripInvalidXmlChars(value: string): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "");
}

function escapeXml(value: string): string {
  return stripInvalidXmlChars(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function stripInvalidSheetNameChars(value: string): string {
  return value.replace(/[[\]:*?/\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 31);
}

/** 0 -> A, 25 -> Z, 26 -> AA. */
export function columnLetter(index: number): string {
  let remaining = index;
  let letters = "";
  do {
    letters = String.fromCharCode(65 + (remaining % 26)) + letters;
    remaining = Math.floor(remaining / 26) - 1;
  } while (remaining >= 0);
  return letters;
}

function cellRef(rowIndex: number, columnIndex: number): string {
  return `${columnLetter(columnIndex)}${rowIndex + 1}`;
}

function cellXml(cell: XlsxCell, rowIndex: number, columnIndex: number): string {
  const ref = cellRef(rowIndex, columnIndex);
  const style = cell.style ?? XLSX_STYLE.DEFAULT;
  const styleAttribute = style ? ` s="${style}"` : "";

  if (typeof cell.value === "number" && Number.isFinite(cell.value)) {
    return `<c r="${ref}"${styleAttribute}><v>${cell.value}</v></c>`;
  }
  const text = cell.value === null || cell.value === undefined ? "" : String(cell.value);
  if (!text) {
    // Styled empty cells are kept so borders/fills of merged or empty columns render.
    return style ? `<c r="${ref}"${styleAttribute}/>` : "";
  }
  return `<c r="${ref}"${styleAttribute} t="inlineStr"><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`;
}

function stylesXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="4">
<font><sz val="11"/><color rgb="FF1F2937"/><name val="Arial"/><family val="2"/><charset val="0"/></font>
<font><b/><sz val="16"/><color rgb="FFFFFFFF"/><name val="Arial"/><family val="2"/><charset val="0"/></font>
<font><b/><sz val="11"/><color rgb="FF1F3864"/><name val="Arial"/><family val="2"/><charset val="0"/></font>
<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/><family val="2"/><charset val="0"/></font>
</fonts>
<fills count="4">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF1F3864"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF2F5597"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="2">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left style="thin"><color rgb="FFB4C6E7"/></left><right style="thin"><color rgb="FFB4C6E7"/></right><top style="thin"><color rgb="FFB4C6E7"/></top><bottom style="thin"><color rgb="FFB4C6E7"/></bottom><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="8">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="3" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="top" wrapText="1"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
<dxfs count="0"/>
<tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/>
</styleSheet>`;
}

function sheetXml(sheet: XlsxSheet): string {
  const lastRow = Math.max(sheet.rows.length, 1);
  const lastColumn = Math.max(sheet.columns.length, 1);
  const dimension = `A1:${cellRef(lastRow - 1, lastColumn - 1)}`;

  const cols = sheet.columns.length
    ? `<cols>${sheet.columns
      .map((column, index) => `<col min="${index + 1}" max="${index + 1}" width="${column.width}" customWidth="1"/>`)
      .join("")}</cols>`
    : "";

  const rows = sheet.rows
    .map((row, rowIndex) => {
      const attributes = row.height ? ` ht="${row.height}" customHeight="1"` : "";
      const cells = row.cells.map((cell, columnIndex) => cellXml(cell, rowIndex, columnIndex)).join("");
      return `<row r="${rowIndex + 1}"${attributes}>${cells}</row>`;
    })
    .join("");

  const freezeRows = sheet.freezeRows ?? 0;
  const firstVisibleRow = freezeRows + 1;
  const frozenPane = freezeRows > 0
    ? `<pane ySplit="${freezeRows}" topLeftCell="A${firstVisibleRow}" activePane="bottomLeft" state="frozen"/>`
      + `<selection pane="bottomLeft" activeCell="A${firstVisibleRow}" sqref="A${firstVisibleRow}"/>`
    : "";
  const sheetView = `<sheetViews><sheetView${sheet.rightToLeft ? ' rightToLeft="1"' : ""} tabSelected="1" workbookViewId="0">${frozenPane}</sheetView></sheetViews>`;

  const autoFilter = sheet.autoFilterRef ? `<autoFilter ref="${sheet.autoFilterRef}"/>` : "";
  const mergeCells = sheet.merges?.length
    ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map((ref) => `<mergeCell ref="${ref}"/>`).join("")}</mergeCells>`
    : "";
  const pageMargins = '<pageMargins left="0.4" right="0.4" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>';
  const pageSetup = `<pageSetup paperSize="9" orientation="${sheet.landscape === false ? "portrait" : "landscape"}" fitToWidth="1" fitToHeight="0"/>`;
  const header = sheet.printHeader ? `<oddHeader>&amp;R${escapeXml(sheet.printHeader)}</oddHeader>` : "";
  const footer = "<oddFooter>&amp;C&amp;P / &amp;N</oddFooter>";

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<dimension ref="${dimension}"/>
${sheetView}
<sheetFormatPr defaultRowHeight="15"/>
${cols}
<sheetData>${rows}</sheetData>
${autoFilter}
${mergeCells}
${pageMargins}
${pageSetup}
<headerFooter>${header}${footer}</headerFooter>
</worksheet>`;
}

function workbookXml(sheet: XlsxSheet, sheetName: string): string {
  const [firstTitleRow, lastTitleRow] = (sheet.printTitleRows ?? "").split(":");
  const printTitles = firstTitleRow && lastTitleRow
    ? `<definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">'${sheetName.replace(/'/g, "''")}'!$${firstTitleRow}:$${lastTitleRow}</definedName></definedNames>`
    : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<workbookPr/>
<bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="12000"/></bookViews>
<sheets><sheet name="${escapeXml(sheetName)}" sheetId="1" r:id="rId1"/></sheets>
${printTitles}
<calcPr calcId="0"/>
</workbook>`;
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`;

const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`;

const WORKBOOK_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

function corePropertiesXml(title: string, createdAt: Date): string {
  const timestamp = createdAt.toISOString().replace(/\.\d{3}Z$/, "Z");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<dc:title>${escapeXml(title)}</dc:title>
<dc:creator>ITAM Platform</dc:creator>
<cp:lastModifiedBy>ITAM Platform</cp:lastModifiedBy>
<dcterms:created xsi:type="dcterms:W3CDTF">${timestamp}</dcterms:created>
<dcterms:modified xsi:type="dcterms:W3CDTF">${timestamp}</dcterms:modified>
</cp:coreProperties>`;
}

const APP_PROPERTIES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">
<Application>ITAM Platform</Application>
</Properties>`;

/**
 * Builds one `.xlsx` file containing a single worksheet.
 *
 * @param sheet worksheet content, layout and print options
 * @param options `title` goes into the document properties, `createdAt` is the
 *                document timestamp (the visible "generated at" is a header row)
 */
export function buildXlsxWorkbook(
  sheet: XlsxSheet,
  options: { title?: string; createdAt?: Date } = {},
): Buffer {
  const sheetName = stripInvalidSheetNameChars(sheet.name) || "Sheet1";
  const createdAt = options.createdAt ?? new Date();
  const parts: ZipEntry[] = [
    { name: "[Content_Types].xml", data: Buffer.from(CONTENT_TYPES, "utf8") },
    { name: "_rels/.rels", data: Buffer.from(ROOT_RELS, "utf8") },
    { name: "docProps/core.xml", data: Buffer.from(corePropertiesXml(options.title ?? sheetName, createdAt), "utf8") },
    { name: "docProps/app.xml", data: Buffer.from(APP_PROPERTIES, "utf8") },
    { name: "xl/workbook.xml", data: Buffer.from(workbookXml(sheet, sheetName), "utf8") },
    { name: "xl/_rels/workbook.xml.rels", data: Buffer.from(WORKBOOK_RELS, "utf8") },
    { name: "xl/styles.xml", data: Buffer.from(stylesXml(), "utf8") },
    { name: "xl/worksheets/sheet1.xml", data: Buffer.from(sheetXml(sheet), "utf8") },
  ];
  return zip(parts);
}
