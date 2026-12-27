import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { MemoriesPage } from "@/legacy/pages/memories";
import { appPageMeta } from "@/legacy/route-meta";

const searchSchema = z.object({ tab: z.string().optional() });

export const Route = createFileRoute("/_authenticated/memories/")({
  validateSearch: searchSchema,
  component: MemoriesPage,
  head: () => ({ meta: appPageMeta("Memories", "Shared albums, photos, and videos worth keeping.") }),
});