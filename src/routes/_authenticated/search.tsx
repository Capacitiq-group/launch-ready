import { createFileRoute } from "@tanstack/react-router";
import { SearchPage } from "@/legacy/pages/search";
import { appPageMeta } from "@/legacy/route-meta";

export const Route = createFileRoute("/_authenticated/search")({
  component: SearchPage,
  head: () => ({ meta: appPageMeta("Search", "Search shared messages and photo captions.") }),
});