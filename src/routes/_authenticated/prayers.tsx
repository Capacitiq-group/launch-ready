import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { supabase } from "@/legacy/lib/supabase";
import { useData } from "@/legacy/lib/data";
import { run, useLive } from "@/legacy/lib/live";
import { Button, Card, PageTitle } from "@/legacy/components/ui";

export const Route = createFileRoute("/_authenticated/prayers")({ component: PrayersPage });

type Kind = "prayer" | "gratitude";
type Post = { id: string; user_id: string; kind: Kind; body: string; answered: boolean; prayer_hearts: { user_id: string }[] };

function PrayersPage() {
  const { me, members } = useData();
  const [posts, setPosts] = useState<Post[]>([]);
  const [kind, setKind] = useState<Kind>("prayer");
  const [body, setBody] = useState("");
  const name = (id: string) => members.find((m) => m.user_id === id)?.display_name ?? "Someone";

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("prayers").select("*, prayer_hearts(user_id)").order("created_at", { ascending: false });
    if (error) return void toast.error(error.message);
    setPosts((data ?? []) as Post[]);
  }, []);
  useLive("prayers-page", "prayers prayer_hearts", load);

  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    void run(supabase.from("prayers").insert({ kind, body: body.trim() }), load);
    setBody("");
  };
  const tab = (k: Kind, label: string) => (
    <button type="button" onClick={() => setKind(k)} aria-pressed={kind === k}
      className={`flex-1 rounded-2xl px-4 py-2 font-semibold ${kind === k ? "bg-[#6b1233] text-[#fbeef0]" : "bg-pink text-ink"}`}>{label}</button>
  );

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageTitle title="Prayer and gratitude" subtitle="Carry each other, and remember the good." />
      <div className="flex gap-2">{tab("prayer", "Prayers")}{tab("gratitude", "Gratitude")}</div>
      <form onSubmit={add} className="space-y-2">
        <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={500} rows={3} aria-label="Your message"
          placeholder={kind === "prayer" ? "Please pray with me for…" : "I’m thankful for…"} className="w-full rounded-2xl border bg-white p-3 text-base text-ink" />
        <Button type="submit">Share</Button>
      </form>
      {posts.filter((p) => p.kind === kind).map((p) => {
        const mine = p.user_id === me?.user_id;
        const joined = p.prayer_hearts.some((h) => h.user_id === me?.user_id);
        return (
          <Card key={p.id} className="space-y-2 p-4">
            <p className="text-sm font-semibold text-[#6b1233]">{name(p.user_id)}{p.answered ? " · Answered 🙌" : ""}</p>
            <p className="whitespace-pre-wrap break-words text-ink">{p.body}</p>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <button type="button" aria-pressed={joined} className={`rounded-full px-3 py-1 font-semibold ${joined ? "bg-[#d9a9b6]" : "bg-pink/50"} text-ink`}
                onClick={() => void run(joined
                  ? supabase.from("prayer_hearts").delete().eq("prayer_id", p.id).eq("user_id", me!.user_id)
                  : supabase.from("prayer_hearts").insert({ prayer_id: p.id }), load)}>
                {kind === "prayer" ? "🙏 Praying" : "💛 Amen"}
              </button>
              <span className="text-muted">{p.prayer_hearts.map((h) => name(h.user_id)).join(", ")}</span>
              {mine && kind === "prayer" && (
                <button type="button" className="ml-auto underline text-muted" onClick={() => void run(supabase.from("prayers").update({ answered: !p.answered }).eq("id", p.id), load)}>
                  {p.answered ? "Not answered yet" : "Mark answered"}
                </button>
              )}
              {mine && (
                <button type="button" className={`underline text-muted ${kind === "gratitude" ? "ml-auto" : ""}`}
                  onClick={() => { if (window.confirm("Delete this post?")) void run(supabase.from("prayers").delete().eq("id", p.id), load); }}>Delete</button>
              )}
            </div>
          </Card>
        );
      })}
    </div>
  );
}
