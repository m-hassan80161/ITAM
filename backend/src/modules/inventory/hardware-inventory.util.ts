import { normalizeCapacitySource, normalizeStorageType } from "./storage-classification.util";

/**
 * Formatting rules for the "Hardware Inventory Report" XLSX export.
 *
 * Everything here is presentation only: no value is written back, no stored text
 * is rewritten, and missing data is never filled from another device or from a
 * lower-quality source. The rules implemented below are the agreed report
 * contract:
 *
 *   * SSD / HDD list *physical device* capacities only. Volume, partition and
 *     OS-disk capacities are never substituted, and an `UNKNOWN` technology is
 *     never guessed into SSD or HDD.
 *   * A physical disk is listed at most once (serial number / OS disk number /
 *     row id), so an OS-disk row of the same physical disk does not double it.
 *   * RAM is the total only (no modules/slots), motherboard avoids placeholder
 *     models, processor is name + base clock (no cores/threads).
 *   * Unavailable values render as an em dash (—), never as a fake value.
 */

export const HARDWARE_INVENTORY_COLUMNS = [
  "اسم الجهاز",
  "الشاشة",
  "SSD",
  "HDD",
  "RAM",
  "Motherboard",
  "Processor",
] as const;

/** Group header over the two storage columns (C:D in the worksheet). */
export const HARDWARE_INVENTORY_GROUPS: ReadonlyArray<{ label: string; from: number; to: number }> = [
  { label: "Disks", from: 2, to: 3 },
];

export const EMPTY_CELL = "—";

export interface HardwareInventoryDiskLike {
  id?: string | null;
  type?: string | null;
  serialNumber?: string | null;
  diskNumber?: number | null;
  physicalCapacityBytes?: number | null;
  /** PHYSICAL_DEVICE | OS_DISK | UNKNOWN */
  capacitySource?: string | null;
  /** ASSOCIATED | UNASSOCIATED */
  associationStatus?: string | null;
  model?: string | null;
  manufacturer?: string | null;
}

export interface HardwareInventoryComponentLike {
  category?: string | null;
  name?: string | null;
  manufacturer?: string | null;
  model?: string | null;
  sizeInches?: number | null;
  details?: string | null;
}

export interface HardwareInventoryDeviceLike {
  computerName: string;
  cpu?: { model?: string | null; clockSpeedMhz?: number | null } | null;
  motherboard?: { manufacturer?: string | null; model?: string | null } | null;
  ramModules?: Array<{ capacityGb?: number | null }> | null;
  disks?: HardwareInventoryDiskLike[] | null;
  components?: HardwareInventoryComponentLike[] | null;
}

export interface HardwareInventoryRow {
  deviceName: string;
  display: string;
  ssd: string;
  hdd: string;
  ram: string;
  motherboard: string;
  processor: string;
}

/** Model strings firmware/board vendors write when there is no real model. */
const MOTHERBOARD_PLACEHOLDERS = [
  "to be filled by o.e.m.",
  "to be filled by oem",
  "default string",
  "system product name",
  "system manufacturer",
  "system version",
  "base board product name",
  "baseboard product name",
  "not applicable",
  "not available",
  "not specified",
  "n/a",
  "na",
  "none",
  "unknown",
  "oem",
  "o.e.m.",
  "default",
];

/** Placeholders normalized the same way as the reported value (trailing dots dropped). */
const MOTHERBOARD_PLACEHOLDER_SET = new Set(
  MOTHERBOARD_PLACEHOLDERS.map((value) => value.replace(/\.+$/, "")),
);

/** Words that describe the device type, not a monitor. */
const FORM_FACTOR_WORDS = [
  "laptop",
  "notebook",
  "desktop",
  "workstation",
  "computer",
  "pc",
  "all-in-one",
  "all in one",
  "aio",
  "tablet",
  "unknown",
  "غير معروف",
];

const GENERIC_MONITOR_WORDS = ["generic pnp monitor", "generic monitor", "pnp monitor", "display"];

function cleanText(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).replace(/\s+/g, " ").trim();
}

function lower(value: string): string {
  return cleanText(value).toLowerCase();
}

function isPlaceholder(value: string): boolean {
  // "To Be Filled By O.E.M." and "To Be Filled By OEM" are the same placeholder.
  const normalized = lower(value).replace(/\.+$/, "");
  if (!normalized) return true;
  return MOTHERBOARD_PLACEHOLDER_SET.has(normalized);
}

function positiveNumber(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  return value;
}

function decimalText(value: number, digits: number): string {
  const text = value.toFixed(digits);
  if (!text.includes(".")) return text;
  return text.replace(/0+$/, "").replace(/\.$/, "");
}

/**
 * Bytes to a decimal capacity label (manufacturer-style): 128035676160 -> "128 GB",
 * 1000204886016 -> "1 TB". Only the label is rounded; the stored byte count is untouched.
 */
export function formatInventoryCapacity(bytes: number | null | undefined): string | null {
  const value = positiveNumber(bytes);
  if (value === null) return null;
  const gigabytes = value / 1_000_000_000;
  if (gigabytes >= 999.5) return `${decimalText(gigabytes / 1000, 1)} TB`;
  if (gigabytes >= 1) return `${decimalText(gigabytes, 0)} GB`;
  const megabytes = value / 1_000_000;
  if (megabytes >= 1) return `${decimalText(megabytes, 0)} MB`;
  return null;
}

/**
 * Physical capacity of one disk row, only when it is confirmed from the physical
 * device itself. OS-disk/volume capacity is intentionally not accepted.
 */
function confirmedPhysicalCapacityBytes(disk: HardwareInventoryDiskLike): number | null {
  if (normalizeCapacitySource(disk.capacitySource) !== "PHYSICAL_DEVICE") return null;
  return positiveNumber(disk.physicalCapacityBytes);
}

/** Stable identity of a physical disk so the same disk is never listed twice. */
function diskIdentity(disk: HardwareInventoryDiskLike, index: number): string {
  const serial = cleanText(disk.serialNumber).toUpperCase();
  if (serial) return `serial:${serial}`;
  if (typeof disk.diskNumber === "number" && Number.isInteger(disk.diskNumber) && disk.diskNumber >= 0) {
    return `disk-number:${disk.diskNumber}`;
  }
  const id = cleanText(disk.id);
  if (id) return `id:${id}`;
  // Last resort: the row position, so two anonymous rows are never merged.
  return `row:${index}`;
}

/**
 * SSD/HDD capacity lines for one device, one capacity per line.
 *
 * Only physical-device rows with a confirmed byte capacity qualify; `UNKNOWN`
 * technology rows (and rows without physical provenance) are excluded instead of
 * being guessed, and each physical disk is listed once.
 */
export function storageCapacityLines(
  disks: HardwareInventoryDiskLike[] | null | undefined,
  type: "SSD" | "HDD",
): string[] {
  const rows = disks ?? [];
  const seen = new Set<string>();
  const lines: string[] = [];

  rows.forEach((disk, index) => {
    if (normalizeStorageType(disk.type) !== type) return;
    const bytes = confirmedPhysicalCapacityBytes(disk);
    if (bytes === null) return;
    const identity = diskIdentity(disk, index);
    if (seen.has(identity)) return;
    const capacity = formatInventoryCapacity(bytes);
    if (!capacity) return;
    seen.add(identity);
    lines.push(capacity);
  });

  return lines;
}

/** Cell content for a storage column: one capacity per line, `—` when unavailable. */
export function formatStorageCell(lines: string[]): string {
  return lines.length ? lines.join("\n") : EMPTY_CELL;
}

/** Total RAM only, e.g. "8 GB" (modules and slots are never shown). */
export function formatTotalRam(ramModules: Array<{ capacityGb?: number | null }> | null | undefined): string {
  const modules = ramModules ?? [];
  let total = 0;
  for (const module of modules) {
    const capacity = positiveNumber(module.capacityGb);
    if (capacity !== null) total += capacity;
  }
  if (total <= 0) return EMPTY_CELL;
  // Values are stored in GB; keep one decimal only when the sum is fractional.
  const rounded = Math.round(total * 10) / 10;
  return `${decimalText(rounded, 1)} GB`;
}

/** Manufacturer + model, skipping OEM placeholder strings and repeated vendor names. */
export function formatMotherboard(
  motherboard: { manufacturer?: string | null; model?: string | null } | null | undefined,
): string {
  if (!motherboard) return EMPTY_CELL;
  const manufacturer = isPlaceholder(cleanText(motherboard.manufacturer)) ? "" : cleanText(motherboard.manufacturer);
  const model = isPlaceholder(cleanText(motherboard.model)) ? "" : cleanText(motherboard.model);
  if (!model) return manufacturer || EMPTY_CELL;
  if (!manufacturer) return model;
  // Do not repeat the vendor when the model string already contains it.
  if (lower(model).startsWith(lower(manufacturer))) return model;
  return `${manufacturer} ${model}`;
}

/** Processor name/model plus the base clock when a plausible value is reported. */
export function formatProcessor(
  cpu: { model?: string | null; clockSpeedMhz?: number | null } | null | undefined,
): string {
  if (!cpu) return EMPTY_CELL;
  const model = cleanText(cpu.model);
  const mhz = positiveNumber(cpu.clockSpeedMhz);
  const clock = mhz === null
    ? ""
    : mhz >= 1000
      ? `${(mhz / 1000).toFixed(2)} GHz`
      : `${Math.round(mhz)} MHz`;
  if (model && clock) return `${model}, ${clock}`;
  return model || clock || EMPTY_CELL;
}

function isFormFactorWord(value: string): boolean {
  return FORM_FACTOR_WORDS.includes(lower(value));
}

function monitorLabel(component: HardwareInventoryComponentLike): string {
  const name = cleanText(component.name);
  const manufacturer = cleanText(component.manufacturer);
  const model = cleanText(component.model);
  const size = positiveNumber(component.sizeInches);

  const usableName = name && !isFormFactorWord(name) && !GENERIC_MONITOR_WORDS.includes(lower(name)) ? name : "";
  const parts: string[] = [];
  if (usableName) parts.push(usableName);

  if (manufacturer && !usableName.toLowerCase().includes(lower(manufacturer))) parts.push(manufacturer);
  const afterManufacturer = parts.join(" ").toLowerCase();
  if (model && !isPlaceholder(model) && !afterManufacturer.includes(lower(model))) parts.push(model);

  if (size !== null) {
    const text = `${decimalText(Math.round(size * 10) / 10, 1)}"`;
    if (!parts.join(" ").includes(text)) parts.push(text);
  }

  if (!parts.length) {
    // No display identity at all: show nothing rather than the device form factor.
    const details = cleanText(component.details);
    return isFormFactorWord(details) ? "" : details;
  }
  return parts.join(" ");
}

/** Screen column: the monitor(s) of the device, or `—` when no display is recorded. */
export function formatDisplays(components: HardwareInventoryComponentLike[] | null | undefined): string {
  const monitors = (components ?? []).filter(
    (component) => lower(component.category ?? "").includes("monitor"),
  );
  const labels: string[] = [];
  const seen = new Set<string>();
  for (const monitor of monitors) {
    const label = monitorLabel(monitor);
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    labels.push(label);
  }
  return labels.length ? labels.join("\n") : EMPTY_CELL;
}

/** One report row (the seven agreed columns) for one device. */
export function buildHardwareInventoryRow(device: HardwareInventoryDeviceLike): HardwareInventoryRow {
  const deviceName = cleanText(device.computerName);
  return {
    deviceName: deviceName || EMPTY_CELL,
    display: formatDisplays(device.components),
    ssd: formatStorageCell(storageCapacityLines(device.disks, "SSD")),
    hdd: formatStorageCell(storageCapacityLines(device.disks, "HDD")),
    ram: formatTotalRam(device.ramModules),
    motherboard: formatMotherboard(device.motherboard),
    processor: formatProcessor(device.cpu),
  };
}

export function buildHardwareInventoryRows(
  devices: HardwareInventoryDeviceLike[] | null | undefined,
): HardwareInventoryRow[] {
  return (devices ?? []).map(buildHardwareInventoryRow);
}
