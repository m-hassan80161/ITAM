import { Request } from "express";

export function getClientIp(request: Request): string {
  const forwardedFor = request.headers["x-forwarded-for"];
  if (typeof forwardedFor === "string" && forwardedFor.trim()) {
    return forwardedFor.split(",")[0].trim();
  }
  if (Array.isArray(forwardedFor) && typeof forwardedFor[0] === "string" && forwardedFor[0].trim()) {
    return forwardedFor[0].split(",")[0].trim();
  }
  return request.ip || request.socket.remoteAddress || "unknown";
}
