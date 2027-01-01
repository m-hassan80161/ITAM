import { inflateRawSync } from "node:zlib";
import { XLSX_STYLE, buildXlsxWorkbook, columnLetter, type XlsxSheet } from "./xlsx-writer";

/** Reads one entry out of the generated ZIP so the tests inspect the real file. */
function readEntry(buffer: Buffer, name: string): string | null {
  let offset = 0;
  while (offset + 30 <= buffer.length) {
    if (buffer.readUInt32LE(offset) !== 0x04034b50) return null;
    const method = buffer.readUInt16LE(offset + 8);
    const compressedSize = buffer.readUInt32LE(offset + 18);
    const nameLength = buffer.readUInt16LE(offset + 26);
    const extraLength = buffer.readUInt16LE(offset + 28);
    const entryName = buffer.subarray(offset + 30, offset + 30 + nameLength).toString("utf8");
    const dataStart = offset + 30 + nameLength + extraLength;
    const data = buffer.subarray(dataStart, dataStart + compressedSize);
    if (entryName === name) {
      return method === 0 ? data.toString("utf8") : inflateRawSync(data).toString("utf8");
    }
    offset = dataStart + compressedSize;
  }
  return null;
}

function sampleSheet(overrides: Partial<XlsxSheet> = {}): XlsxSheet {
  return {
    name: "Hardware Inventory",
    columns: [{ width: 20 }, { width: 20 }],
    rows: [
      { cells: [{ value: "IT Asset Inventory Report", style: XLSX_STYLE.TITLE }] },
      { cells: [] },
      {
        cells: [
          { value: "اسم الجهاز", style: XLSX_STYLE.COLUMN_HEADER },
          { value: "SSD", style: XLSX_STYLE.COLUMN_HEADER },
        ],
      },
      {
        cells: [
          { value: "PC-001", style: XLSX_STYLE.BODY },
          { value: "128 GB\n256 GB", style: XLSX_STYLE.BODY_CENTER },
        ],
      },
      { cells: [{ value: "R&D <main>", style: XLSX_STYLE.BODY }, { value: 42, style: XLSX_STYLE.BODY }] },
    ],
    autoFilterRef: "A3:B5",
    freezeRows: 3,
    printTitleRows: "3:3",
    landscape: true,
    rightToLeft: true,
    printHeader: "IT Asset Inventory Report",
    ...overrides,
  };
}

describe("xlsx writer", () => {
  it("produces a ZIP package with the required OOXML parts", () => {
    const buffer = buildXlsxWorkbook(sampleSheet(), { title: "Hardware", createdAt: new Date("2027-01-01T10:00:00Z") });
    expect(buffer.subarray(0, 2).toString("latin1")).toBe("PK");
    const centralDirectory = buffer.toString("latin1");
    for (const part of [
      "[Content_Types].xml",
      "_rels/.rels",
      "docProps/core.xml",
      "docProps/app.xml",
      "xl/workbook.xml",
      "xl/_rels/workbook.xml.rels",
      "xl/styles.xml",
      "xl/worksheets/sheet1.xml",
    ]) {
      expect(centralDirectory).toContain(part);
      expect(readEntry(buffer, part)).toBeTruthy();
    }
  });

  it("writes Arabic header text, wrapped values and numbers as real cells", () => {
    const buffer = buildXlsxWorkbook(sampleSheet());
    const sheet = readEntry(buffer, "xl/worksheets/sheet1.xml") as string;
    expect(sheet).toContain('t="inlineStr"');
    expect(sheet).toContain("اسم الجهاز");
    expect(sheet).toContain("128 GB\n256 GB");
    // A number is stored as a numeric cell, not text.
    expect(sheet).toContain('<c r="B5" s="6"><v>42</v></c>');
  });

  it("escapes XML-significant characters instead of corrupting the file", () => {
    const buffer = buildXlsxWorkbook(sampleSheet());
    const sheet = readEntry(buffer, "xl/worksheets/sheet1.xml") as string;
    expect(sheet).toContain("R&amp;D &lt;main&gt;");
    expect(sheet).not.toContain("R&D <main>");
  });

  it("applies autofilter, frozen header, landscape fit-to-width, RTL and a page footer", () => {
    const buffer = buildXlsxWorkbook(sampleSheet());
    const sheet = readEntry(buffer, "xl/worksheets/sheet1.xml") as string;
    expect(sheet).toContain('<autoFilter ref="A3:B5"/>');
    expect(sheet).toContain('<pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/>');
    expect(sheet).toContain('orientation="landscape"');
    expect(sheet).toContain('fitToWidth="1"');
    expect(sheet).toContain('fitToHeight="0"');
    expect(sheet).toContain('rightToLeft="1"');
    expect(sheet).toContain("&amp;P / &amp;N");
    const workbook = readEntry(buffer, "xl/workbook.xml") as string;
    expect(workbook).toContain('name="_xlnm.Print_Titles"');
    expect(workbook).toContain("$3:$3");
  });

  it("declares column widths, merged ranges, fonts and a header fill", () => {
    const buffer = buildXlsxWorkbook(sampleSheet({ merges: ["A1:B1"] }));
    const sheet = readEntry(buffer, "xl/worksheets/sheet1.xml") as string;
    expect(sheet).toContain('<col min="1" max="1" width="20" customWidth="1"/>');
    expect(sheet).toContain('<mergeCell ref="A1:B1"/>');
    const styles = readEntry(buffer, "xl/styles.xml") as string;
    expect(styles).toContain('name val="Arial"');
    expect(styles).toContain('fgColor rgb="FF2F5597"');
    expect(styles).toContain('wrapText="1"');
    expect(styles).toContain('<borders count="2">');
  });

  it("omits optional blocks when they are not requested", () => {
    const buffer = buildXlsxWorkbook(sampleSheet({
      autoFilterRef: undefined,
      freezeRows: 0,
      merges: undefined,
      printTitleRows: undefined,
      printHeader: undefined,
    }));
    const sheet = readEntry(buffer, "xl/worksheets/sheet1.xml") as string;
    expect(sheet).not.toContain("<autoFilter");
    expect(sheet).not.toContain("<pane");
    expect(sheet).not.toContain("<mergeCells");
    const workbook = readEntry(buffer, "xl/workbook.xml") as string;
    expect(workbook).not.toContain("_xlnm.Print_Titles");
  });

  it("maps column indexes to Excel letters", () => {
    expect(columnLetter(0)).toBe("A");
    expect(columnLetter(6)).toBe("G");
    expect(columnLetter(26)).toBe("AA");
  });
});
