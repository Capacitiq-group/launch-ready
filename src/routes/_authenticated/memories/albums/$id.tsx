import { createFileRoute } from "@tanstack/react-router";
import { AlbumDetailPage } from "@/legacy/pages/memories";
import { appPageMeta } from "@/legacy/route-meta";

export const Route = createFileRoute("/_authenticated/memories/albums/$id")({
  component: AlbumDetailPage,
  head: () => ({ meta: appPageMeta("Album", "A shared album in Our Little Space.") }),
});