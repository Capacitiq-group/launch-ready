import { createFileRoute } from "@tanstack/react-router";
import { SetupPage } from "@/legacy/pages/auth";
import { appPageMeta } from "@/legacy/route-meta";

export const Route = createFileRoute("/setup")({
  component: SetupPage,
  head: () => ({ meta: appPageMeta("Create the space", "One-time setup for the administrator of Our Little Space.") }),
});