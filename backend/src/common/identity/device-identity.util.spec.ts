import {
  decideHardwareIdentityMatch,
  extractHardwareIdentity,
  normalizeBiosSerial,
  normalizeMacAddress,
  normalizeMacAddresses,
} from "./device-identity.util";

describe("device identity normalization", () => {
  it("normalizes valid BIOS serials", () => {
    expect(normalizeBiosSerial("  abc 1234-x ")).toBe("ABC1234-X");
    expect(normalizeBiosSerial("sn-0001")).toBe("SN-0001");
  });

  it.each([
    "",
    "   ",
    "Unknown",
    "To be filled by O.E.M.",
    "Default string",
    "Not Specified",
    "Not Applicable",
    "System Serial Number",
    "00000000",
    "FFFFFF",
    "AB",
    "bad serial!@#",
  ])("rejects invalid/generic BIOS serial %p", (value) => {
    expect(normalizeBiosSerial(value)).toBeNull();
  });

  it("normalizes physical MAC addresses to lower-case colon notation", () => {
    expect(normalizeMacAddress("A8-BB-CC-DD-EE-F1")).toBe("a8:bb:cc:dd:ee:f1");
    expect(normalizeMacAddress("a8bbccddeef2")).toBe("a8:bb:cc:dd:ee:f2");
  });

  it.each([
    "00:00:00:00:00:00",
    "ff:ff:ff:ff:ff:ff",
    "01:00:5e:00:00:01", // multicast bit set
    "02:00:00:00:00:01", // locally administered/randomized
    "zz:bb:cc:dd:ee:ff",
    "a8:bb:cc",
  ])("rejects invalid/virtual/random MAC %p", (value) => {
    expect(normalizeMacAddress(value)).toBeNull();
  });

  it("deduplicates multiple physical MACs and ignores invalid entries", () => {
    expect(normalizeMacAddresses([
      "A8:BB:CC:DD:EE:F1",
      "aa-bb-cc-dd-ee-f1",
      "02:00:00:00:00:01",
      "A8:BB:CC:DD:EE:F2",
    ])).toEqual(["a8:bb:cc:dd:ee:f1", "a8:bb:cc:dd:ee:f2"]);
  });

  it("extracts explicit hardware identity and falls back to the snapshot serial for older Agents", () => {
    expect(extractHardwareIdentity({
      biosSerial: "sn-1234",
      physicalMacAddresses: ["A8:BB:CC:DD:EE:F1"],
      macAddresses: [],
    })).toEqual({ biosSerial: "SN-1234", macAddresses: ["a8:bb:cc:dd:ee:f1"] });

    expect(extractHardwareIdentity({
      macAddresses: ["A8:BB:CC:DD:EE:F1"],
      snapshotSerial: "sn-5555",
    })).toEqual({ biosSerial: "SN-5555", macAddresses: ["a8:bb:cc:dd:ee:f1"] });
  });
});

describe("decideHardwareIdentityMatch", () => {
  const macA = "a8:bb:cc:dd:ee:f1";
  const macB = "a8:bb:cc:dd:ee:f2";

  it("matches a unique BIOS serial to exactly one Device", () => {
    expect(decideHardwareIdentityMatch({
      biosSerial: "SN-1",
      macAddresses: [],
      biosMatches: { "SN-1": ["device-1"] },
      macMatches: {},
    })).toEqual({ status: "MATCHED", deviceId: "device-1" });
  });

  it("matches BIOS and MAC pointing to the same Device", () => {
    expect(decideHardwareIdentityMatch({
      biosSerial: "SN-1",
      macAddresses: [macA],
      biosMatches: { "SN-1": ["device-1"] },
      macMatches: { [macA]: ["device-1"] },
    })).toEqual({ status: "MATCHED", deviceId: "device-1" });
  });

  it("falls back to a unique physical MAC when BIOS is unavailable", () => {
    expect(decideHardwareIdentityMatch({
      biosSerial: null,
      macAddresses: [macA, macB],
      biosMatches: {},
      macMatches: { [macA]: ["device-1"], [macB]: ["device-1"] },
    })).toEqual({ status: "MATCHED", deviceId: "device-1" });
  });

  it("returns PENDING when BIOS and MAC point at different Devices", () => {
    expect(decideHardwareIdentityMatch({
      biosSerial: "SN-1",
      macAddresses: [macA],
      biosMatches: { "SN-1": ["device-1"] },
      macMatches: { [macA]: ["device-2"] },
    })).toEqual({
      status: "PENDING",
      reason: "IDENTIFIER_CONFLICT",
      candidateDeviceIds: ["device-1", "device-2"],
    });
  });

  it("returns PENDING for duplicate BIOS serial assignments", () => {
    expect(decideHardwareIdentityMatch({
      biosSerial: "SN-1",
      macAddresses: [],
      biosMatches: { "SN-1": ["device-1", "device-2"] },
      macMatches: {},
    })).toMatchObject({ status: "PENDING", reason: "BIOS_SERIAL_DUPLICATE" });
  });

  it("returns PENDING for duplicate MAC assignments", () => {
    expect(decideHardwareIdentityMatch({
      biosSerial: null,
      macAddresses: [macA],
      biosMatches: {},
      macMatches: { [macA]: ["device-1", "device-2"] },
    })).toMatchObject({ status: "PENDING", reason: "MAC_ADDRESS_DUPLICATE" });
  });

  it("returns PENDING for ambiguous multiple MAC Devices", () => {
    expect(decideHardwareIdentityMatch({
      biosSerial: null,
      macAddresses: [macA, macB],
      biosMatches: {},
      macMatches: { [macA]: ["device-1"], [macB]: ["device-2"] },
    })).toEqual({
      status: "PENDING",
      reason: "MAC_ADDRESS_AMBIGUOUS",
      candidateDeviceIds: ["device-1", "device-2"],
    });
  });

  it("returns PENDING when neither identifier is available", () => {
    expect(decideHardwareIdentityMatch({
      biosSerial: null,
      macAddresses: [],
      biosMatches: {},
      macMatches: {},
    })).toEqual({ status: "PENDING", reason: "NO_HARDWARE_IDENTIFIER", candidateDeviceIds: [] });
  });

  it("returns NEW_DEVICE for valid unmatched identifiers", () => {
    expect(decideHardwareIdentityMatch({
      biosSerial: "SN-NEW",
      macAddresses: [macA],
      biosMatches: {},
      macMatches: {},
    })).toEqual({ status: "NEW_DEVICE" });
  });
});
