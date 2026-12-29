import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { supabase } from "@/legacy/lib/supabase";
import { useData } from "@/legacy/lib/data";
import { run, useLive } from "@/legacy/lib/live";
import { Button, Card, Input, PageTitle } from "@/legacy/components/ui";

export const Route = createFileRoute("/_authenticated/polls")({ component: PollsPage });

type Poll = { id: string; created_by: string; question: string; options: string[]; poll_votes: { user_id: string; choice: number }[] };

function PollsPage() {
  const { me, members } = useData();
  const [polls, setPolls] = useState<Poll[]>([]);
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const name = (id: string) => members.find((m) => m.user_id === id)?.display_name ?? "Someone";

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("polls").select("*, poll_votes(user_id, choice)").order("created_at", { ascending: false });
    if (error) return void toast.error(error.message);
    setPolls((data ?? []) as Poll[]);
  }, []);
  useLive("polls-page", "polls poll_votes", load);

  const add = (e: FormEvent) => {
    e.preventDefault();
    const filled = options.map((o) => o.trim()).filter(Boolean);
    if (!question.trim() || filled.length < 2) return void toast.error("Add a question and at least two options.");
    void run(supabase.from("polls").insert({ question: question.trim(), options: filled }), load);
    setQuestion("");
    setOptions(["", ""]);
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageTitle title="Polls" subtitle="Ask the group, then tap to vote." />
      <form onSubmit={add} className="space-y-2">
        <Input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Where are we eating?" maxLength={200} aria-label="Question" />
        {options.map((o, i) => (
          <Input key={i} value={o} onChange={(e) => setOptions(options.map((x, j) => (j === i ? e.target.value : x)))} placeholder={`Option ${i + 1}`} maxLength={80} aria-label={`Option ${i + 1}`} />
        ))}
        <div className="flex gap-3">
          <Button type="submit">Post poll</Button>
          {options.length < 6 && <button type="button" className="text-sm font-semibold text-[#6b1233]" onClick={() => setOptions([...options, ""])}>Add option</button>}
        </div>
      </form>
      {polls.map((p) => (
        <Card key={p.id} className="space-y-2 p-4">
          <p className="font-display text-xl font-semibold text-ink">{p.question}</p>
          <p className="text-sm text-muted">Asked by {name(p.created_by)}</p>
          {p.options.map((option, i) => {
            const voters = p.poll_votes.filter((v) => v.choice === i);
            const chosen = voters.some((v) => v.user_id === me?.user_id);
            return (
              <button key={i} type="button" aria-pressed={chosen}
                onClick={() => void run(supabase.from("poll_votes").upsert({ poll_id: p.id, user_id: me!.user_id, choice: i }), load)}
                className={`relative block w-full overflow-hidden rounded-2xl border px-3 py-2 text-left text-ink ${chosen ? "border-[#6b1233]" : "border-pink"}`}>
                <span aria-hidden className="absolute inset-y-0 left-0 bg-[#d9a9b6]/50" style={{ width: `${(voters.length / (members.length || 1)) * 100}%` }} />
                <span className="relative flex justify-between gap-2"><span>{option}</span><span>{voters.length}</span></span>
                <span className="relative block text-xs text-muted">{voters.map((v) => name(v.user_id)).join(", ")}</span>
              </button>
            );
          })}
          {p.created_by === me?.user_id && (
            <button type="button" className="text-sm text-muted underline"
              onClick={() => { if (window.confirm("Delete this poll?")) void run(supabase.from("polls").delete().eq("id", p.id), load); }}>Delete poll</button>
          )}
        </Card>
      ))}
    </div>
  );
}
