import { useCallback, useEffect, useState } from "react";
import { Bell } from "lucide-react";
import type { AppNotification } from "../lib/api";
import { ticketsApi } from "../lib/ticketsApi";
import { useLanguage } from "../lib/locale";

export function NotificationsBell() {
  const { isEnglish } = useLanguage();
  const text = (ar: string, en: string) => (isEnglish ? en : ar);
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);

  const load = useCallback(async () => {
    try {
      const { data } = await ticketsApi.notifications({ take: 20 });
      setNotifications(data.data);
      setUnread(data.unread);
    } catch {
      // Notifications are non-critical; keep the last known state.
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 60_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const markRead = async (notification: AppNotification) => {
    if (notification.isRead) return;
    try {
      await ticketsApi.markNotificationRead(notification.id);
      setNotifications((items) =>
        items.map((item) => (item.id === notification.id ? { ...item, isRead: true } : item)),
      );
      setUnread((count) => Math.max(0, count - 1));
    } catch {
      // Ignore and retry on next refresh.
    }
  };

  const markAllRead = async () => {
    try {
      await ticketsApi.markAllNotificationsRead();
      setNotifications((items) => items.map((item) => ({ ...item, isRead: true })));
      setUnread(0);
    } catch {
      // Ignore and retry on next refresh.
    }
  };

  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => { setOpen((visible) => !visible); if (!open) void load(); }}
        aria-expanded={open}
        className="inline-flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm text-on-sidebar hover:bg-sidebar-hover hover:text-on-sidebar-hover"
      >
        <span className="inline-flex items-center gap-2">
          <Bell className="h-4 w-4" aria-hidden="true" />
          {text("الإشعارات", "Notifications")}
        </span>
        {unread > 0 && (
          <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold text-white" dir="ltr">
            {unread}
          </span>
        )}
      </button>
      {open && (
        <div className="mt-1 max-h-64 space-y-1 overflow-y-auto rounded-lg bg-slate-900/40 p-2 text-xs">
          {notifications.length === 0 ? (
            <p className="px-1 py-2 text-on-sidebar-muted">{text("لا توجد إشعارات", "No notifications")}</p>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void markAllRead()}
                disabled={unread === 0}
                className="w-full rounded px-2 py-1 text-start text-blue-200 hover:bg-sidebar-hover disabled:opacity-50"
              >
                {text("تعليم الكل كمقروء", "Mark all as read")}
              </button>
              {notifications.map((notification) => (
                <button
                  key={notification.id}
                  type="button"
                  onClick={() => void markRead(notification)}
                  className={`block w-full rounded px-2 py-2 text-start hover:bg-sidebar-hover ${notification.isRead ? "opacity-70" : "bg-sidebar-hover/60"}`}
                >
                  <span className="block font-semibold">{notification.title}</span>
                  <span className="block text-on-sidebar-muted">{notification.message}</span>
                  <span className="mt-1 block text-[10px] text-blue-300" dir="ltr">
                    {new Date(notification.createdAt).toLocaleString(isEnglish ? "en-GB" : "ar-EG")}
                  </span>
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}
