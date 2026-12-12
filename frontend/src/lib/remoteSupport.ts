import type { Ticket } from "./api";

export interface RemoteSupportLine {
  label: string;
  value?: string;
}

export function remoteSupportLines(
  ticket: Pick<Ticket, "remoteSupportType" | "remoteSupportId" | "remoteSupportMethods" | "vncId" | "anydeskId">,
): RemoteSupportLine[] {
  const methods = ticket.remoteSupportMethods ?? [];
  if (methods.length === 0) {
    if (!ticket.remoteSupportType) return [];
    const label = ticket.remoteSupportType === "ANYDESK" ? "AnyDesk" : ticket.remoteSupportType === "VNC" ? "VNC" : "On-location";
    return [{ label, value: ticket.remoteSupportId ?? undefined }];
  }
  return methods.map((method) =>
    method === "VNC"
      ? { label: "VNC", value: ticket.vncId ?? ticket.remoteSupportId ?? undefined }
      : method === "ANYDESK"
        ? { label: "AnyDesk", value: ticket.anydeskId ?? undefined }
        : { label: "On-location" },
  );
}
