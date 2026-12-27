import { createFileRoute } from "@tanstack/react-router";
import { HomePage } from "@/legacy/pages/home";
import { appPageMeta } from "@/legacy/route-meta";

export const Route = createFileRoute("/_authenticated/dashboard")({
  component: HomePage,
  head: () => ({ meta: appPageMeta("Home", "A quiet overview of recent conversations, photos, and shared memories.") }),
});