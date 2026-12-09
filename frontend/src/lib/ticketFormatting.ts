export function formatTicketCode(ticketNumber: number) {
  const sequence = ticketNumber - 99_999;
  return `${String(sequence).padStart(6, "0")}A`;
}

export function formatDurationMinutes(minutes: number, isEnglish: boolean) {
  const totalMinutes = Math.floor(Math.max(0, minutes));
  const days = Math.floor(totalMinutes / 1_440);
  const hours = Math.floor((totalMinutes % 1_440) / 60);
  const remainingMinutes = totalMinutes % 60;

  const parts = isEnglish
    ? [
        ...(days ? [`${days} day${days === 1 ? "" : "s"}`] : []),
        ...(hours ? [`${hours} hour${hours === 1 ? "" : "s"}`] : []),
        ...(remainingMinutes ? [`${remainingMinutes} minute${remainingMinutes === 1 ? "" : "s"}`] : []),
      ]
    : [
        ...(days ? [formatArabicDurationPart(days, "يوم", "يومان", "أيام", "يومًا")] : []),
        ...(hours ? [formatArabicDurationPart(hours, "ساعة", "ساعتان", "ساعات")] : []),
        ...(remainingMinutes ? [formatArabicDurationPart(remainingMinutes, "دقيقة", "دقيقتان", "دقائق")] : []),
      ];

  if (parts.length === 0) return isEnglish ? "0 minutes" : "0 دقيقة";
  if (!isEnglish) return parts.join(" و");
  return parts.length > 1
    ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`
    : parts[0];
}

function formatArabicDurationPart(
  value: number,
  singular: string,
  dual: string,
  plural: string,
  singularAfterTen = singular,
) {
  if (value === 1) return `1 ${singular}`;
  if (value === 2) return dual;
  return `${value} ${value <= 10 ? plural : singularAfterTen}`;
}
