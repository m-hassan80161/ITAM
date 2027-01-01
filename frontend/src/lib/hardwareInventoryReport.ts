/**
 * File name of the Hardware Inventory Excel export.
 *
 * This mirrors the server-side name (`hardwareInventoryFileName` in
 * `backend/src/modules/inventory/hardware-inventory.workbook.ts`) so the browser
 * download and the `Content-Disposition` header agree: `Hardware_Inventory_YYYY-MM-DD.xlsx`.
 */
export function hardwareInventoryDownloadName(date: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `Hardware_Inventory_${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.xlsx`;
}

export function downloadHardwareInventoryXlsx(workbook: Blob) {
  const url = URL.createObjectURL(workbook);
  const link = document.createElement("a");
  link.href = url;
  link.download = hardwareInventoryDownloadName();
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
