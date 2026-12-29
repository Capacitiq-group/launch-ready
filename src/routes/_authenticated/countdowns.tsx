import { createFileRoute } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { supabase } from "@/legacy/lib/supabase";
import { run } from "@/legacy/lib/live";
import { useCountdowns, when } from "@/legacy/lib/countdown";
import { Button, Card, Input, PageTitle } from "@/legacy/components/ui";

export const Route = createFileRoute("/_authenticated/countdowns")({ component: CountdownsPage });

function CountdownsPage() {
  const { list, load } = useCountdowns("countdowns-page");
  const [title, setTitle] = useState("");
  const [day, setDay] = useState("");
  const [yearly, setYearly] = useState(false);

  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !day) return;
    void run(supabase.from("countdowns").insert({ title: title.trim(), day, yearly }), load);
    setTitle("");
    setDay("");
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageTitle title="Countdowns" subtitle="Birthdays, trips and everything we can't wait for." />
      <form onSubmit={add} className="space-y-2">
        <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Trip to Durban, Thato’s birthday…" maxLength={60} aria-label="Name" />
        <Input type="date" value={day} onChange={(e) => setDay(e.target.value)} aria-label="Date" />
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" checked={yearly} onChange={(e) => setYearly(e.target.checked)} /> Repeats every year (birthdays)
        </label>
        <Button type="submit">Add countdown</Button>
      </form>
      {list.map((c) => (
        <Card key={c.id} className="flex items-center gap-3 p-4">
          <div className="min-w-0 flex-1">
            <p className="font-display text-xl font-semibold text-ink">{c.title}</p>
            <p className="text-sm text-muted">{c.date.toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</p>
          </div>
          <p className="text-right font-semibold text-[#6b1233]">{when(c.days)}</p>
          <button type="button" aria-label={`Delete ${c.title}`} className="px-2 text-muted"
            onClick={() => { if (window.confirm(`Delete "${c.title}"?`)) void run(supabase.from("countdowns").delete().eq("id", c.id), load); }}>✕</button>
        </Card>
      ))}
    </div>
  );
}
