import { createFileRoute } from "@tanstack/react-router";
import { PublicOnly } from "@/legacy/route-guards";
import { ForgotPasswordPage } from "@/legacy/pages/auth";
import { appPageMeta } from "@/legacy/route-meta";

export const Route = createFileRoute("/forgot-password")({
  component: () => <PublicOnly><ForgotPasswordPage /></PublicOnly>,
  head: () => ({ meta: appPageMeta("Reset your password", "Request a secure password reset link.") }),
});