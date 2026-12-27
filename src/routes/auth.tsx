import { createFileRoute } from "@tanstack/react-router";
import { PublicOnly } from "@/legacy/route-guards";
import { SignInPage } from "@/legacy/pages/auth";
import { appPageMeta } from "@/legacy/route-meta";

export const Route = createFileRoute("/auth")({
  component: () => <PublicOnly><SignInPage /></PublicOnly>,
  head: () => ({ meta: appPageMeta("Sign in", "Sign in to your private shared space.") }),
});