import type { TicketCategory, TicketPriority, TicketStatus } from "./api";

export const ticketStatusLabels: Record<TicketStatus, string> = {
  OPEN: "مفتوحة",
  IN_PROGRESS: "قيد المعالجة",
  WAITING_USER: "بانتظار الموظف",
  RESOLVED: "تم الحل",
  CLOSED: "مغلقة",
};

export const ticketPriorityLabels: Record<TicketPriority, string> = {
  LOW: "منخفضة",
  MEDIUM: "متوسطة",
  HIGH: "عالية",
  URGENT: "عاجلة",
};

export const ticketCategoryLabels: Record<TicketCategory, string> = {
  HARDWARE: "أجهزة",
  SOFTWARE: "برامج",
  NETWORK: "شبكة",
  PRINTER: "طابعة",
  OTHER: "أخرى",
};

const allTicketLabels: Record<string, string> = {
  ...ticketStatusLabels,
  ...ticketPriorityLabels,
  ...ticketCategoryLabels,
};

export function getTicketLabel(value: string): string {
  return allTicketLabels[value] ?? value;
}
