import { inflateRawSync } from "node:zlib";
import {
  HARDWARE_INVENTORY_TITLE,
  buildHardwareInventoryWorkbook,
  hardwareInventoryFileName,
} from "./hardware-inventory.workbook";

function readEntry(buffer: Buffer, name: string): string {
  let offset = 0;
  while (offset + 30 <= buffer.length) {
    if (buffer.readUInt32LE(offset) !== 0x04034b50) throw new Error("not a zip archive");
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
  throw new Error(`missing zip entry ${name}`);
}

const device = {
  computerName: "PC-0001",
  cpu: { model: "Intel Core i5-8265U", clockSpeedMhz: 1600 },
  motherboard: { manufacturer: "Dell Inc.", model: "0K5F5P" },
  ramModules: [{ capacityGb: 8 }],
  disks: [{
    id: "disk-1",
    type: "SSD",
    serialNumber: "SN-1",
    diskNumber: 0,
    physicalCapacityBytes: 128_035_676_160,
    capacitySource: "PHYSICAL_DEVICE",
  }],
  components: [{ category: "MONITOR", name: "Dell P2419H", sizeInches: 24 }],
};

describe("hardware inventory workbook layout", () => {
  it("keeps the report header, the group band and the sortable header row in A1:G<n>", () => {
    const buffer = buildHardwareInventoryWorkbook({
      devices: [device],
      generatedAt: new Date("2027-01-01T09:30:00"),
      branch: "North",
      isEnglish: false,
    });
    const sheet = readEntry(buffer, "xl/worksheets/sheet1.xml");

    // Row 1 title, row 2 subtitle, rows 3-5 branch/timestamp/count, row 6 spacer,
    // row 7 group band, row 8 column headers, row 9 first device.
    expect(sheet).toContain(`<c r="A1" s="1"`);
    expect(sheet).toContain(HARDWARE_INVENTORY_TITLE);
    expect(sheet).toContain("Hardware Inventory Report");
    expect(sheet).toContain("الفرع: North");
    expect(sheet).toContain("تاريخ الإنشاء: 2027-01-01 09:30");
    expect(sheet).toContain("إجمالي الأجهزة: 1");
    expect(sheet).toContain('<mergeCell ref="C7:D7"/>');
    expect(sheet).toContain('<c r="C7" s="4" t="inlineStr"><is><t xml:space="preserve">Disks</t></is></c>');
    expect(sheet).toContain('<c r="A8" s="5" t="inlineStr"><is><t xml:space="preserve">اسم الجهاز</t></is></c>');
    expect(sheet).toContain('<c r="G8" s="5" t="inlineStr"><is><t xml:space="preserve">Processor</t></is></c>');
    expect(sheet).toContain('<c r="A9" s="6" t="inlineStr"><is><t xml:space="preserve">PC-0001</t></is></c>');
    expect(sheet).toContain('<c r="C9" s="7" t="inlineStr"><is><t xml:space="preserve">128 GB</t></is></c>');
    expect(sheet).toContain('<c r="D9" s="7" t="inlineStr"><is><t xml:space="preserve">—</t></is></c>');

    // AutoFilter covers header + data only; the freeze stops at the header row.
    expect(sheet).toContain('<autoFilter ref="A8:G9"/>');
    expect(sheet).toContain('<pane ySplit="8" topLeftCell="A9"');
    // Print: landscape, fit to width, repeating group+header rows, page numbers.
    expect(sheet).toContain('orientation="landscape"');
    expect(sheet).toContain('fitToWidth="1"');
    expect(sheet).toContain("&amp;C&amp;P / &amp;N");
    const workbook = readEntry(buffer, "xl/workbook.xml");
    expect(workbook).toContain("$7:$8");
    expect(workbook).toContain('name="Hardware Inventory"');
  });

  it("writes an empty-state row instead of a broken table when nothing matches", () => {
    const buffer = buildHardwareInventoryWorkbook({
      devices: [],
      generatedAt: new Date("2027-01-01T09:30:00"),
      isEnglish: true,
    });
    const sheet = readEntry(buffer, "xl/worksheets/sheet1.xml");
    expect(sheet).toContain("No devices match the selected filters.");
    expect(sheet).toContain("Total devices: 0");
    expect(sheet).not.toContain("<autoFilter");
    // The header row is still present and frozen.
    expect(sheet).toContain('<c r="A8" s="5"');
  });

  it("names the file Hardware_Inventory_YYYY-MM-DD.xlsx", () => {
    expect(hardwareInventoryFileName(new Date(2027, 0, 5))).toBe("Hardware_Inventory_2027-01-05.xlsx");
  });
});
