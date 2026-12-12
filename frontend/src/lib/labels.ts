import type { TicketCategory, TicketPriority, TicketStatus } from "./api";

export const ticketStatusLabels: Record<TicketStatus, string> = {
  OPEN: "مفتوحة",
  IN_PROGRESS: "قيد المعالجة",
  WAITING_USER: "بانتظار الموظف",
  RESOLVED: "تم الحل",
  CLOSED: "مغلقة",
};

export const ticketStatusLabelsEnglish: Record<TicketStatus, string> = {
  OPEN: "Open",
  IN_PROGRESS: "In progress",
  WAITING_USER: "Waiting for employee",
  RESOLVED: "Resolved",
  CLOSED: "Closed",
};

export const ticketPriorityLabels: Record<TicketPriority, string> = {
  LOW: "منخفضة",
  MEDIUM: "متوسطة",
  HIGH: "عالية",
  URGENT: "عاجلة",
};

export const ticketPriorityLabelsEnglish: Record<TicketPriority, string> = {
  LOW: "Low",
  MEDIUM: "Medium",
  HIGH: "High",
  URGENT: "Urgent",
};

export const ticketCategoryLabels: Record<TicketCategory, string> = {
  HARDWARE: "أجهزة",
  SOFTWARE: "برامج",
  NETWORK: "شبكة",
  PRINTER: "طابعة",
  OTHER: "أخرى",
};

export const ticketCategoryLabelsEnglish: Record<TicketCategory, string> = {
  HARDWARE: "Hardware",
  SOFTWARE: "Software",
  NETWORK: "Network",
  PRINTER: "Printer",
  OTHER: "Other",
};

const allTicketLabels: Record<string, string> = {
  ...ticketStatusLabels,
  ...ticketPriorityLabels,
  ...ticketCategoryLabels,
};

export function getTicketLabel(value: string, isEnglish = false): string {
  if (isEnglish) {
    const englishLabels: Record<string, string> = {
      ...ticketStatusLabelsEnglish,
      ...ticketPriorityLabelsEnglish,
      ...ticketCategoryLabelsEnglish,
    };
    return englishLabels[value] ?? value.replace(/_/g, " ");
  }
  return allTicketLabels[value] ?? value;
}
