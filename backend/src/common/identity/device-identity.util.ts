/**
 * Pure hardware identity normalization and matching rules.
 *
 * Device identity is intentionally limited to:
 *  - Primary: BIOS serial number
 *  - Secondary: physical network adapter MAC addresses
 *
 * Baseboard serial, SMBIOS UUID, computerName and installId are never hardware
 * identity values.
 */

const INVALID_BIOS_SERIALS = new Set<string>([
  "DEFAULTSTRING",
  "NOTAPPLICABLE",
  "NOTSPECIFIED",
  "NONE",
  "SYSTEMSERIALNUMBER",
  "TOBEFILLEDBYOEM",
  "TOBEFILLEDBYO.E.M.",
  "TOBEFILLEDBYOEM.",
  "UNKNOWN",
  "N/A",
  "NA",
  "OEM",
  "123456789",
  "0123456789",
  "SERIALNUMBER",
  "CHASSISSERIALNUMBER",
  "00000000",
  "SYSTEM",
  "NOTAVAILABLE",
  "INVALID",
  "12345678",
]);

const INVALID_BIOS_SERIAL_PATTERNS = [
  /TOBEFILLED/,
  /DEFAULTSTRING/,
  /NOTAPPLICABLE/,
  /NOTSPECIFIED/,
  /SYSTEMSERIAL/,
  /CHASSISSERIAL/,
  /SERIALNUMBER/,
  /UNKNOWN/,
];

export interface NormalizedHardwareIdentity {
  biosSerial: string | null;
  macAddresses: string[];
}

export type IdentityResolutionReason =
  | "NO_HARDWARE_IDENTIFIER"
  | "BIOS_SERIAL_DUPLICATE"
  | "MAC_ADDRESS_DUPLICATE"
  | "MAC_ADDRESS_AMBIGUOUS"
  | "IDENTIFIER_CONFLICT";

export type HardwareIdentityDecision =
  | { status: "MATCHED"; deviceId: string }
  | { status: "NEW_DEVICE"; deviceId?: undefined }
  | {
      status: "PENDING";
      reason: IdentityResolutionReason;
      candidateDeviceIds: string[];
      deviceId?: undefined;
    };

/**
 * Normalize a BIOS serial for storage/matching.
 * Returns null for empty, malformed, placeholder, or generic values.
 */
export function normalizeBiosSerial(value?: string | null): string | null {
  if (typeof value !== "string") return null;
  const normalized = value
    .replace(/\u0000/g, "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
  if (normalized.length < 4 || normalized.length > 100) return null;
  if (!/^[A-Z0-9][A-Z0-9._/-]*$/.test(normalized)) return null;
  if (INVALID_BIOS_SERIALS.has(normalized)) return null;
  if (INVALID_BIOS_SERIAL_PATTERNS.some((pattern) => pattern.test(normalized))) return null;
  if (/^(.)\1+$/.test(normalized)) return null;
  return normalized;
}

/**
 * Normalize a physical MAC address to lower-case colon notation.
 * Rejects malformed, zero, broadcast, multicast and locally administered
 * (randomized) addresses.
 */
export function normalizeMacAddress(value?: string | null): string | null {
  if (typeof value !== "string") return null;
  const hex = value.replace(/[\s:.-]/g, "").toUpperCase();
  if (!/^[0-9A-F]{12}$/.test(hex)) return null;
  const bytes = hex.match(/.{2}/g);
  if (!bytes) return null;
  const first = Number.parseInt(bytes[0], 16);
  if (Number.isNaN(first)) return null;
  // I/G bit set => multicast/broadcast; U/L bit set => locally administered/randomized.
  if ((first & 0x01) !== 0) return null;
  if ((first & 0x02) !== 0) return null;
  if (bytes.every((byte) => byte === "00")) return null;
  if (bytes.every((byte) => byte === "FF")) return null;
  return bytes.map((byte) => byte.toLowerCase()).join(":");
}

export function normalizeMacAddresses(values?: string[] | null): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const normalized = normalizeMacAddress(value);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(normalized);
  }
  return result;
}

/**
 * Extract the normalized hardware identity from an Agent payload.
 * Prefers explicit hardware fields but stays compatible with older agents
 * that only send macAddresses and a snapshot carrying computerSerialNumber.
 */
export function extractHardwareIdentity(input: {
  biosSerial?: string | null;
  physicalMacAddresses?: string[] | null;
  macAddresses?: string[] | null;
  snapshotSerial?: string | null;
}): NormalizedHardwareIdentity {
  const biosSerial =
    normalizeBiosSerial(input.biosSerial) ??
    normalizeBiosSerial(input.snapshotSerial);
  const rawMacs =
    input.physicalMacAddresses !== undefined && input.physicalMacAddresses !== null
      ? input.physicalMacAddresses
      : input.macAddresses ?? [];
  return { biosSerial, macAddresses: normalizeMacAddresses(rawMacs) };
}

function unique(values: Iterable<string>): string[] {
  return [...new Set(values)];
}

/**
 * Decide how a physical device identity maps to registered Devices.
 *
 * - Unique BIOS match wins (unless another MAC conflicts with it).
 * - Otherwise unique unambiguous physical MAC match is used.
 * - Ambiguous/duplicate identifiers, or BIOS/MAC pointing at different Devices,
 *   always return PENDING and never auto-link.
 * - Missing identifiers return PENDING.
 * - Valid identifiers with no registered match create a new Device.
 */
export function decideHardwareIdentityMatch(params: {
  biosSerial: string | null;
  macAddresses: string[];
  biosMatches: Record<string, string[]>;
  macMatches: Record<string, string[]>;
}): HardwareIdentityDecision {
  const { biosSerial, macAddresses, biosMatches, macMatches } = params;

  if (!biosSerial && macAddresses.length === 0) {
    return { status: "PENDING", reason: "NO_HARDWARE_IDENTIFIER", candidateDeviceIds: [] };
  }

  if (biosSerial) {
    const biosDevices = unique(biosMatches[biosSerial] ?? []);
    if (biosDevices.length > 1) {
      return {
        status: "PENDING",
        reason: "BIOS_SERIAL_DUPLICATE",
        candidateDeviceIds: biosDevices,
      };
    }
    if (biosDevices.length === 1) {
      const macDevices = new Set<string>();
      let duplicateCandidates: string[] = [];
      for (const mac of macAddresses) {
        const ids = unique(macMatches[mac] ?? []);
        if (ids.length > 1) {
          duplicateCandidates = unique([...duplicateCandidates, ...ids]);
          continue;
        }
        for (const id of ids) macDevices.add(id);
      }
      if (duplicateCandidates.length > 0) {
        return {
          status: "PENDING",
          reason: "MAC_ADDRESS_DUPLICATE",
          candidateDeviceIds: unique([biosDevices[0], ...duplicateCandidates]),
        };
      }
      if ([...macDevices].some((id) => id !== biosDevices[0])) {
        return {
          status: "PENDING",
          reason: "IDENTIFIER_CONFLICT",
          candidateDeviceIds: unique([biosDevices[0], ...macDevices]),
        };
      }
      return { status: "MATCHED", deviceId: biosDevices[0] };
    }
  }

  const macDeviceSet = new Set<string>();
  for (const mac of macAddresses) {
    const ids = unique(macMatches[mac] ?? []);
    if (ids.length > 1) {
      return {
        status: "PENDING",
        reason: "MAC_ADDRESS_DUPLICATE",
        candidateDeviceIds: ids,
      };
    }
    for (const id of ids) macDeviceSet.add(id);
  }
  if (macDeviceSet.size === 1) {
    return { status: "MATCHED", deviceId: [...macDeviceSet][0] };
  }
  if (macDeviceSet.size > 1) {
    return {
      status: "PENDING",
      reason: "MAC_ADDRESS_AMBIGUOUS",
      candidateDeviceIds: [...macDeviceSet],
    };
  }
  return { status: "NEW_DEVICE", deviceId: undefined };
}
