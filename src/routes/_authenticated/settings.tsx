import { createFileRoute } from "@tanstack/react-router";
import { SettingsPage } from "@/legacy/pages/settings";
import { appPageMeta } from "@/legacy/route-meta";

export const Route = createFileRoute("/_authenticated/settings")({
  component: SettingsPage,
  head: () => ({ meta: appPageMeta("Settings", "Manage your profile, notifications, and space members.") }),
});