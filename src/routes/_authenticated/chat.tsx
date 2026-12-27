import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { ChatPage } from "@/legacy/pages/chat";
import { appPageMeta } from "@/legacy/route-meta";

const searchSchema = z.object({ message: z.string().optional() });

export const Route = createFileRoute("/_authenticated/chat")({
  validateSearch: searchSchema,
  component: ChatPage,
  head: () => ({ meta: appPageMeta("Chat", "A private real-time conversation for the three members.") }),
});