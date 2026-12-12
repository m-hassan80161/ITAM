const DEVICE_PREFIX = "DV";
const DEVICE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BARCODE = /^DV[0-9A-Z]{25}$/;

export function shortDeviceBarcode(number: number) {
  if (!Number.isSafeInteger(number) || number < 1 || number > 2147483647) return null;
  return `DEV-${String(number).padStart(6, "0")}`;
}

export function isShortDeviceBarcode(value: string) {
  const code = value.trim().toUpperCase();
  const match = /^DEV-([0-9]{6,10})$/.exec(code);
  return match !== null && shortDeviceBarcode(Number(match[1])) === code;
}

export function deviceBarcode(id: string) {
  if (!DEVICE_ID.test(id)) return null;
  return `${DEVICE_PREFIX}${BigInt(`0x${id.replace(/-/g, "")}`).toString(36).toUpperCase().padStart(25, "0")}`;
}

export function deviceIdFromBarcode(value: string) {
  const code = value.trim().toUpperCase();
  if (!BARCODE.test(code)) return null;
  let number = 0n;
  for (const character of code.slice(DEVICE_PREFIX.length)) {
    number = number * 36n + BigInt(parseInt(character, 36));
  }
  if (number >= 1n << 128n) return null;
  const hex = number.toString(16).padStart(32, "0");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
