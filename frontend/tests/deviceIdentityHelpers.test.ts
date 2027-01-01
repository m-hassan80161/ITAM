import assert from "node:assert/strict";
import test from "node:test";
import {
  compareHardwareIdentity,
  conflictReasonLabel,
  normalizeBiosForCompare,
  normalizeMacForCompare,
} from "../src/lib/deviceIdentityHelpers.ts";

test("normalizes identifiers for comparison", () => {
  assert.equal(normalizeBiosForCompare("  sn-1234 "), "SN-1234");
  assert.equal(normalizeMacForCompare("A8-BB-CC-DD-EE-F1"), "a8:bb:cc:dd:ee:f1");
  assert.equal(normalizeMacForCompare("not-a-mac"), null);
});

test("same BIOS serial or shared MAC does not warn as different hardware", () => {
  const sameBios = compareHardwareIdentity(
    { biosSerial: "sn-1234", macAddresses: ["A8:BB:CC:DD:EE:F1"] },
    { biosSerial: "SN-1234", macAddresses: [] },
  );
  assert.equal(sameBios.differs, false);
  assert.equal(sameBios.sameBios, true);

  const sharedMac = compareHardwareIdentity(
    { biosSerial: null, macAddresses: ["A8-BB-CC-DD-EE-F1"] },
    { biosSerial: "SN-OTHER", macAddresses: ["a8:bb:cc:dd:ee:f1", "a8:bb:cc:dd:ee:f2"] },
  );
  assert.equal(sharedMac.differs, false);
  assert.deepEqual(sharedMac.sharedMacs, ["a8:bb:cc:dd:ee:f1"]);
});

test("different identifiers are reported as a hardware mismatch", () => {
  const comparison = compareHardwareIdentity(
    { biosSerial: "SN-NEW", macAddresses: ["a8:bb:cc:dd:ee:f1"] },
    { biosSerial: "SN-OLD", macAddresses: ["a8:bb:cc:dd:ee:f2"] },
  );
  assert.equal(comparison.differs, true);
  assert.equal(comparison.sameBios, false);
});

test("conflict reasons have Arabic and English labels", () => {
  assert.equal(conflictReasonLabel("IDENTIFIER_CONFLICT", false), "تعارض بين BIOS وMAC");
  assert.equal(conflictReasonLabel("IDENTIFIER_CONFLICT", true), "BIOS and MAC identity conflict");
  assert.equal(conflictReasonLabel("CUSTOM_REASON", true), "CUSTOM_REASON");
});
