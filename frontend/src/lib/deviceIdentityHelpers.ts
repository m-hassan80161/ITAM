export interface PendingIdentityLike {
  biosSerial?: string | null;
  macAddresses?: string[] | null;
  physicalMacAddresses?: string[] | null;
}

export interface CandidateIdentityLike {
  biosSerial?: string | null;
  macAddresses?: string[] | null;
}

export interface HardwareComparison {
  differs: boolean;
  sameBios: boolean;
  sharedMacs: string[];
  pendingBios: string | null;
  candidateBios: string | null;
  pendingMacs: string[];
  candidateMacs: string[];
}

export function normalizeBiosForCompare(value?: string | null): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.replace(/\u0000/g, "").trim().toUpperCase().replace(/\s+/g, "");
  if (normalized.length < 4) return null;
  return normalized;
}

export function normalizeMacForCompare(value?: string | null): string | null {
  if (typeof value !== "string") return null;
  const hex = value.replace(/[\s:.-]/g, "").toUpperCase();
  if (!/^[0-9A-F]{12}$/.test(hex)) return null;
  const bytes = hex.match(/.{2}/g);
  return bytes ? bytes.map((byte) => byte.toLowerCase()).join(":") : null;
}

function normalizeMacList(values?: string[] | null): string[] {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.map((value) => normalizeMacForCompare(value)).filter((value): value is string => Boolean(value)))];
}

/**
 * Compare the pending Agent hardware identifiers against the selected existing
 * Device for the confirmation warning. Any mismatch keeps the difference explicit
 * so the administrator must consciously confirm the association.
 */
export function compareHardwareIdentity(
  pending: PendingIdentityLike,
  candidate: CandidateIdentityLike,
): HardwareComparison {
  const pendingBios = normalizeBiosForCompare(pending.biosSerial);
  const candidateBios = normalizeBiosForCompare(candidate.biosSerial);
  const pendingMacs = normalizeMacList(pending.physicalMacAddresses ?? pending.macAddresses);
  const candidateMacs = normalizeMacList(candidate.macAddresses);
  const sharedMacs = pendingMacs.filter((mac) => candidateMacs.includes(mac));
  const sameBios = Boolean(pendingBios && candidateBios && pendingBios === candidateBios);
  return {
    differs: !sameBios && sharedMacs.length === 0,
    sameBios,
    sharedMacs,
    pendingBios,
    candidateBios,
    pendingMacs,
    candidateMacs,
  };
}

const CONFLICT_REASON_LABELS: Record<string, { ar: string; en: string }> = {
  NO_HARDWARE_IDENTIFIER: { ar: "لا توجد معرّفات عتاد صالحة", en: "No valid hardware identifiers" },
  BIOS_SERIAL_DUPLICATE: { ar: "الرقم التسلسلي BIOS مكرر", en: "Duplicate BIOS serial number" },
  MAC_ADDRESS_DUPLICATE: { ar: "عنوان MAC المادي مكرر", en: "Duplicate physical MAC address" },
  MAC_ADDRESS_AMBIGUOUS: { ar: "عناوين MAC تشير إلى أجهزة متعددة", en: "MAC addresses map to multiple devices" },
  IDENTIFIER_CONFLICT: { ar: "تعارض بين BIOS وMAC", en: "BIOS and MAC identity conflict" },
  COMPUTER_NAME_CONFLICT: { ar: "اسم الجهاز مستخدم بالفعل", en: "Computer name already in use" },
};

export function conflictReasonLabel(reason: string | null | undefined, isEnglish: boolean): string {
  if (!reason) return isEnglish ? "Unknown reason" : "سبب غير معروف";
  const entry = CONFLICT_REASON_LABELS[reason];
  if (entry) return isEnglish ? entry.en : entry.ar;
  return reason;
}
