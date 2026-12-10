import { BadRequestException } from "@nestjs/common";
import { isEmail } from "class-validator";

export const CPANEL_CSV_MAX_BYTES = 2 * 1024 * 1024;
const MAX_ROWS = 500;

export interface CpanelCsvEntry {
  email: string;
  displayName: string | null;
}

export function parseCpanelCsv(buffer: Buffer): { entries: CpanelCsvEntry[]; duplicates: number } {
  let content: string;
  try {
    content = new TextDecoder("utf-8", { fatal: true }).decode(buffer).replace(/^\uFEFF/, "");
  } catch {
    throw new BadRequestException("يجب أن يكون ملف CSV بترميز UTF-8.");
  }

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let closedQuote = false;
  const endRow = () => {
    row.push(cell);
    if (row.some((value) => value.trim())) rows.push(row);
    if (rows.length > MAX_ROWS + 1) {
      throw new BadRequestException("الحد الأقصى للاستيراد هو 500 صف في الملف.");
    }
    row = [];
    cell = "";
    closedQuote = false;
  };

  for (let i = 0; i < content.length; i++) {
    const character = content[i];
    if (quoted) {
      if (character === '"' && content[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (character === '"') {
        quoted = false;
        closedQuote = true;
      } else {
        cell += character;
      }
    } else if (character === "," || character === "\r" || character === "\n") {
      if (character === ",") {
        row.push(cell);
        cell = "";
        closedQuote = false;
      } else {
        if (character === "\r" && content[i + 1] === "\n") i++;
        endRow();
      }
    } else if (character === '"' && !cell && !closedQuote) {
      quoted = true;
    } else if (character === '"' || closedQuote) {
      throw new BadRequestException("تنسيق ملف CSV غير صالح.");
    } else {
      cell += character;
    }
  }
  if (quoted) throw new BadRequestException("تنسيق ملف CSV غير صالح: علامة اقتباس غير مغلقة.");
  if (row.length || cell || closedQuote) endRow();
  if (!rows.length) throw new BadRequestException("ملف CSV فارغ.");

  const header = rows[0].map((value) => value.trim().toLowerCase());
  const emailColumn = header.findIndex((value) =>
    ["البريد", "البريد الإلكتروني", "email", "email address", "username"].includes(value),
  );
  const nameColumn = emailColumn < 0 ? -1 : header.findIndex((value) =>
    ["اسم العرض", "الاسم", "name", "display name", "displayname", "full name"].includes(value),
  );
  const dataRows = emailColumn < 0 ? rows : rows.slice(1);
  if (dataRows.length > MAX_ROWS) throw new BadRequestException("الحد الأقصى للاستيراد هو 500 صف في الملف.");
  if (!dataRows.length) throw new BadRequestException("لم يتم العثور على عناوين بريد في الملف.");

  const entries = new Map<string, CpanelCsvEntry>();
  dataRows.forEach((values, index) => {
    const email = (values[emailColumn < 0 ? 0 : emailColumn] ?? "").trim().toLowerCase();
    const displayName = nameColumn < 0 ? null : values[nameColumn]?.trim() || null;
    if (email.length > 254 || !isEmail(email)) {
      throw new BadRequestException(`عنوان البريد غير صالح في الصف ${index + (emailColumn < 0 ? 1 : 2)}.`);
    }
    if (displayName && displayName.length > 160) {
      throw new BadRequestException(`اسم العرض طويل جدًا في الصف ${index + (emailColumn < 0 ? 1 : 2)}.`);
    }
    const previous = entries.get(email);
    entries.set(email, { email, displayName: displayName ?? previous?.displayName ?? null });
  });
  return { entries: [...entries.values()], duplicates: dataRows.length - entries.size };
}
