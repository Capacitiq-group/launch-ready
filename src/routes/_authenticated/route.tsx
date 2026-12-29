import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { AppShell } from "@/legacy/components/layout";
import { supabase } from "@/legacy/lib/supabase";
import { Notifier } from "@/components/notifier";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || !user) throw redirect({ to: "/auth" });
  },
  component: () => <AppShell toolbar={<Notifier />}><Outlet /></AppShell>,
});
