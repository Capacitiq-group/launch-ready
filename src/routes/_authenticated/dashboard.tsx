import { createFileRoute } from "@tanstack/react-router";
import { HomePage } from "@/legacy/pages/home";
import { appPageMeta } from "@/legacy/route-meta";

export const Route = createFileRoute("/_authenticated/dashboard")({
  component: HomePage,
  head: () => ({ meta: appPageMeta("Home", "Countdowns, shortcuts and recent messages.") }),
});
