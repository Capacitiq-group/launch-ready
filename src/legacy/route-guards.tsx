import type { ReactNode } from "react";
import { Lock, LogIn } from "lucide-react";
import { Button, Card, Loading } from "./components/ui";
import { useAuth } from "./lib/auth";
import { useData } from "./lib/data";
import { isConfigured } from "./lib/supabase";
import { Navigate, useLocation, useNavigate } from "./router-compat";

export function RequireMember({ children }: { children: ReactNode }) {
  const { status, user, signOut } = useAuth();
  const { ready, me } = useData();
  const location = useLocation();
  const navigate = useNavigate();

  if (!isConfigured) {
    return <GateCard title="Backend not configured" text="Lovable Cloud is not connected yet." />;
  }
  if (status === "loading" || (user && !ready)) return <Loading label="Opening your space…" />;
  if (!user) return <Navigate to={`/auth?from=${encodeURIComponent(location.pathname)}`} replace />;
  if (!me) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <Card className="max-w-md p-8 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-pink text-rose"><Lock className="h-6 w-6" /></div>
          <h1 className="font-display text-2xl font-semibold text-ink">This account is not part of the space</h1>
          <p className="mt-3 text-sm leading-relaxed text-muted">Only the three invited members can enter. If you think this is a mistake, ask the administrator to send you an invitation.</p>
          <div className="mt-6 flex justify-center gap-2">
            <Button variant="secondary" onClick={async () => { await signOut(); navigate("/auth", { replace: true }); }}>
              <LogIn className="h-4 w-4" /> Back to sign in
            </Button>
          </div>
        </Card>
      </div>
    );
  }
  return <>{children}</>;
}

export function PublicOnly({ children }: { children: ReactNode }) {
  const { status, user } = useAuth();
  const { ready, me } = useData();
  if (status === "loading" || (user && !ready)) return <Loading />;
  if (user && me) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

function GateCard({ title, text }: { title: string; text: string }) {
  return <div className="flex min-h-dvh items-center justify-center p-6"><Card className="max-w-md p-8 text-center"><h1 className="font-display text-2xl font-semibold text-ink">{title}</h1><p className="mt-3 text-sm leading-relaxed text-muted">{text}</p></Card></div>;
}