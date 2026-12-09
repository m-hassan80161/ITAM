import { AssetTypeOption } from "./api";

const LEGACY_ASSET_TYPE_NAMES: Record<string, { ar: string; en: string }> = {
  PRINTER: { ar: "طابعة", en: "Printer" },
  SCANNER: { ar: "ماسح ضوئي", en: "Scanner" },
  PC: { ar: "كمبيوتر", en: "Computer" },
  MONITOR: { ar: "شاشة", en: "Monitor" },
  OTHER: { ar: "أخرى", en: "Other" },
};

export function getAssetTypeName(
  type: string,
  typeOption: AssetTypeOption | null | undefined,
  isEnglish: boolean,
) {
  if (typeOption) return isEnglish ? typeOption.nameEn : typeOption.nameAr;
  const legacyName = LEGACY_ASSET_TYPE_NAMES[type];
  return legacyName ? (isEnglish ? legacyName.en : legacyName.ar) : type;
}
