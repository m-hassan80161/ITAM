import assert from "node:assert/strict";
import test from "node:test";
import { hardwareInventoryDownloadName } from "../src/lib/hardwareInventoryReport.ts";

test("names the Hardware Inventory workbook with an ISO date", () => {
  assert.equal(hardwareInventoryDownloadName(new Date(2027, 0, 5)), "Hardware_Inventory_2027-01-05.xlsx");
  assert.equal(hardwareInventoryDownloadName(new Date(2027, 11, 31)), "Hardware_Inventory_2027-12-31.xlsx");
  assert.match(hardwareInventoryDownloadName(), /^Hardware_Inventory_\d{4}-\d{2}-\d{2}\.xlsx$/);
});
