export type MaintenanceDatePreset = "all" | "today" | "last7" | "last30" | "lastYear";

function dateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function maintenanceDateRange(
  preset: MaintenanceDatePreset,
  now = new Date(),
): { from?: string; to?: string } {
  if (preset === "all") return {};

  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const start = new Date(end);
  if (preset === "last7") start.setUTCDate(start.getUTCDate() - 6);
  if (preset === "last30") start.setUTCDate(start.getUTCDate() - 29);
  if (preset === "lastYear") start.setUTCDate(start.getUTCDate() - 364);

  return { from: dateOnly(start), to: dateOnly(end) };
}
