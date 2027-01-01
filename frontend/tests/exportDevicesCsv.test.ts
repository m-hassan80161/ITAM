import assert from "node:assert/strict";
import test from "node:test";
import type { ExportDevice } from "../src/lib/api.ts";
import { buildInventoryDevicesCsv } from "../src/lib/exportDevicesCsv.ts";

test("builds the legacy inventory CSV with its Arabic header and UTF-8 BOM", () => {
  const device: ExportDevice = {
    id: "device-1",
    computerName: '=Device "One"',
    ipAddresses: ["192.168.1.25"],
    domain: null,
    branch: "Cairo",
    osName: "Windows",
    osVersion: "11",
    osBuild: "22631",
    formFactor: "PC",
    lastSeenAt: "2027-01-01T10:00:00.000Z",
    cpu: null,
    motherboard: null,
    ramModules: [],
    disks: [],
    storageVolumes: [],
    components: [],
  };

  const csv = buildInventoryDevicesCsv([device]);
  const [header, data] = csv.slice(1).split("\r\n");

  assert.equal(csv.charCodeAt(0), 0xfeff);
  assert.equal((header.match(/"(?:[^"]|"")*"/g) ?? []).length, 20);
  assert.match(header, /"اسم الجهاز"/);
  assert.match(data, /"'=Device ""One"""/);
  assert.match(data, /"192\.168\.1\.25"/);
});
