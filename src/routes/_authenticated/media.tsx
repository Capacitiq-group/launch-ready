import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { MediaPage } from "@/legacy/pages/media";
import { appPageMeta } from "@/legacy/route-meta";

const searchSchema = z.object({ tab: z.string().optional(), item: z.string().optional() });

export const Route = createFileRoute("/_authenticated/media")({
  validateSearch: searchSchema,
  component: MediaPage,
  head: () => ({ meta: appPageMeta("Media", "Browse the photos and videos shared by the members.") }),
});