import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { ResetPasswordPage } from "@/legacy/pages/auth";
import { appPageMeta } from "@/legacy/route-meta";

const searchSchema = z.object({ token: z.string().optional() });

export const Route = createFileRoute("/reset-password")({
  validateSearch: searchSchema,
  component: ResetPasswordPage,
  head: () => ({ meta: appPageMeta("Choose a new password", "Set a new password for your private space account.") }),
});