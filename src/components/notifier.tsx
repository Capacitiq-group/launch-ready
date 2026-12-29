// App icon badge, phone notification sign-up, alerts for new activity, and a refresh button.
import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useData } from "@/legacy/lib/data";
import { playChime } from "@/legacy/lib/sound";
import { pushSupported, subscribeToPush, unsubscribeFromPush } from "@/lib/push";

export function Notifier() {
  const { ready, notifications, unreadMessages, preferences, updatePreferences, refreshAll } = useData();
  const seen = useRef<Set<string> | null>(null);
  const [permission, setPermission] = useState("Notification" in window ? Notification.permission : "unsupported");
  const wantsDevice = Boolean(preferences?.desktop_notifications);

  // Number (or dot) on the home screen icon.
  const count = unreadMessages + notifications.filter((n) => !n.read_at && n.type !== "message" && n.type !== "reply").length;
  useEffect(() => {
    const nav = navigator as Navigator & { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    const sync = () => void (count ? nav.setAppBadge?.(count) : nav.clearAppBadge?.())?.catch(() => undefined);
    sync();
    // A push can set the icon badge while the app is in the background, so sync again on return.
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, [count]);

  // Keep this phone's push subscription in step with the Settings switch.
  const wasOn = useRef(false);
  useEffect(() => {
    if (wantsDevice && permission === "granted") void subscribeToPush();
    else if (wasOn.current && !wantsDevice) void unsubscribeFromPush();
    wasOn.current = wantsDevice;
  }, [wantsDevice, permission]);

  // Sound and alert for new activity. Messages are already handled by the data store.
  useEffect(() => {
    if (!ready) return;
    if (!seen.current) {
      seen.current = new Set(notifications.map((n) => n.id));
      return;
    }
    for (const n of notifications) {
      if (seen.current.has(n.id)) continue;
      seen.current.add(n.id);
      if (n.read_at || n.type === "message") continue;
      const text = n.preview || "Something new in your space";
      toast(text);
      if (preferences?.sound_enabled !== false) playChime();
      if (wantsDevice && permission === "granted" && document.visibilityState === "hidden")
        void navigator.serviceWorker?.ready.then((r) => r.showNotification("Our Little Space ♡", { body: text, tag: n.id, icon: "/icons/icon-192.png" }));
    }
  }, [ready, notifications, preferences, wantsDevice, permission]);

  // Catch up whenever the app comes back to the screen.
  const refresh = useCallback(() => void refreshAll(), [refreshAll]);
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  // iPhone only allows the permission prompt after a tap.
  const enable = async () => {
    const result = await Notification.requestPermission();
    setPermission(result);
    if (result !== "granted") return void toast.error("Notifications are blocked. Allow them in your phone settings.");
    await updatePreferences({ desktop_notifications: true });
    if (!pushSupported()) return void toast.error("Push is not set up on this device or server yet.");
    const status = await subscribeToPush();
    if (status === "subscribed") toast.success("Notifications are on for this device.");
    else toast.error("Could not register this device for notifications.");
  };

  return (
    <div className="flex items-center gap-2">
      {permission === "default" || (permission === "granted" && !wantsDevice) ? (
        <button type="button" onClick={() => void enable()} className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">
          <span className="hidden sm:inline">Turn on notifications</span>
          <span className="sm:hidden">Alerts</span>
        </button>
      ) : null}
      <button type="button" onClick={() => window.location.reload()} aria-label="Refresh" className="flex items-center gap-2 rounded-full bg-secondary px-4 py-2 text-sm font-semibold text-secondary-foreground">
        <RefreshCw className="h-4 w-4" /> <span className="hidden sm:inline">Refresh</span>
      </button>
    </div>
  );
}
