import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { JoinPage } from "@/legacy/pages/auth";
import { appPageMeta } from "@/legacy/route-meta";

const searchSchema = z.object({ token: z.string().optional(), type: z.string().optional() });

export const Route = createFileRoute("/join")({
  validateSearch: searchSchema,
  component: JoinPage,
  head: () => ({ meta: appPageMeta("Join the space", "Accept your invitation to Our Little Space.") }),
});