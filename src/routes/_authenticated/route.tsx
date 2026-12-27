import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { AppShell } from "@/legacy/components/layout";
import { supabase } from "@/legacy/lib/supabase";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || !user) throw redirect({ to: "/auth" });
  },
  component: () => <AppShell><Outlet /></AppShell>,
});