import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { supabase } from "@/legacy/lib/supabase";
import { useData } from "@/legacy/lib/data";
import { Button, Card, Input, PageTitle } from "@/legacy/components/ui";

export const Route = createFileRoute("/_authenticated/outings")({ component: OutingsPage });

type Outing = { id: string; title: string; updated_at: string };
type Contribution = { id: string; outing_id: string; user_id: string; amount_cents: number };
type Item = { id: string; outing_id: string; kind: "cost" | "plan"; label: string; amount_cents: number; paid_by: string | null; done_by: string | null };

const zar = (c: number) => new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR" }).format(c / 100);
const cents = (v: string) => Math.max(0, Math.round(Number(v.replace(/\s/g, "").replace(",", ".")) * 100) || 0);
const recent = (d: string) => Date.now() - new Date(d).getTime() < 3 * 86400000;

async function run(q: PromiseLike<{ error: { message: string } | null }>, after: () => void) {
  const { error } = await q;
  if (error) toast.error(error.message);
  after();
}

function OutingsPage() {
  const { me, members } = useData();
  const [outings, setOutings] = useState<Outing[]>([]);
  const [contribs, setContribs] = useState<Contribution[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [title, setTitle] = useState("");

  const load = useCallback(async () => {
    const [o, c, k, p] = await Promise.all([
      supabase.from("outings").select("*").order("updated_at", { ascending: false }),
      supabase.from("outing_contributions").select("*"),
      supabase.from("outing_costs").select("*").order("created_at"),
      supabase.from("outing_itinerary").select("*").order("sort_order").order("created_at"),
    ]);
    const error = o.error ?? c.error ?? k.error ?? p.error;
    if (error) return void toast.error(error.message);
    setOutings((o.data ?? []) as Outing[]);
    setContribs((c.data ?? []).map((r: any) => ({ ...r, amount_cents: Math.round(Number(r.amount) * 100) })));
    setItems([
      ...(k.data ?? []).map((r: any): Item => ({ id: r.id, outing_id: r.outing_id, kind: "cost", label: r.label, amount_cents: Math.round(Number(r.amount) * 100), paid_by: r.paid_by, done_by: r.is_completed ? r.completed_by : null })),
      ...(p.data ?? []).map((r: any): Item => ({ id: r.id, outing_id: r.outing_id, kind: "plan", label: r.title, amount_cents: 0, paid_by: null, done_by: r.is_done ? r.done_by : null })),
    ]);
  }, []);

  useEffect(() => {
    void load();
    const ch = supabase.channel("outings-page");
    for (const table of ["outings", "outing_contributions", "outing_costs", "outing_itinerary"])
      ch.on("postgres_changes", { event: "*", schema: "public", table }, () => void load());
    ch.subscribe();
    return () => void supabase.removeChannel(ch);
  }, [load]);

  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    void run(supabase.from("outings").insert({ title: title.trim(), created_by: me?.user_id }), load);
    setTitle("");
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageTitle title="Outings" subtitle="Plans, costs and who owes what." />
      <form onSubmit={add} className="flex gap-2">
        <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="New outing" />
        <Button type="submit">Add</Button>
      </form>
      {outings.map((o) => (
        <OutingCard key={o.id} outing={o} members={members} load={load}
          contribs={contribs.filter((c) => c.outing_id === o.id)}
          items={items.filter((i) => i.outing_id === o.id)} />
      ))}
    </div>
  );
}

function OutingCard({ outing, members, contribs, items, load }: { outing: Outing; members: { user_id: string; display_name: string }[]; contribs: Contribution[]; items: Item[]; load: () => void }) {
  const { me } = useData();
  const name = (id: string | null) => members.find((m) => m.user_id === id)?.display_name ?? "Pool";
  const costs = items.filter((i) => i.kind === "cost");
  const given = (id: string) => contribs.find((c) => c.user_id === id)?.amount_cents ?? 0;
  const pool = members.reduce((s, m) => s + given(m.user_id), 0);
  const total = costs.reduce((s, i) => s + i.amount_cents, 0);

  // Each person's balance = what they put in (pool + own pocket) minus an equal share.
  const n = members.length || 1;
  const nets = members.map((m, idx) => ({
    id: m.user_id,
    net: given(m.user_id) + costs.filter((c) => c.paid_by === m.user_id).reduce((s, c) => s + c.amount_cents, 0)
      - Math.floor(total / n) - (idx < total % n ? 1 : 0),
  }));
  const owed = nets.filter((x) => x.net > 0).map((x) => ({ ...x }));
  const lines: string[] = [];
  for (const d of nets.filter((x) => x.net < 0)) {
    let left = -d.net;
    for (const c of owed) {
      const pay = Math.min(left, c.net);
      if (pay > 0) lines.push(`${name(d.id)} owes ${name(c.id)} ${zar(pay)}`);
      left -= pay;
      c.net -= pay;
    }
    if (left > 0) lines.push(`${name(d.id)} owes the pool ${zar(left)}`);
  }
  for (const c of owed) if (c.net > 0) lines.push(`${name(c.id)} gets ${zar(c.net)} back from the pool`);

  // Every change bumps the outing so "Recently updated" and the ordering stay right.
  const now = () => new Date().toISOString();
  const touched = () => void run(supabase.from("outings").update({ updated_at: now() }).eq("id", outing.id), load);
  const table = (kind: Item["kind"]) => (kind === "cost" ? "outing_costs" : "outing_itinerary");

  const addItem = (kind: "cost" | "plan") => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const label = String(f.get("label")).trim();
    if (!label) return;
    const values = kind === "cost"
      ? { outing_id: outing.id, label, amount: cents(String(f.get("amount") ?? "")) / 100, paid_by: String(f.get("paid_by") ?? "") || null }
      : { outing_id: outing.id, title: label };
    void run(supabase.from(table(kind)).insert(values), touched);
    form.reset();
  };
  const patch = (i: Item, values: Record<string, unknown>) =>
    void run(supabase.from(table(i.kind)).update({ ...values, updated_at: now() }).eq("id", i.id), touched);
  const mark = (i: Item, done: boolean) => {
    const who = done ? me?.user_id ?? null : null;
    const when = done ? now() : null;
    patch(i, i.kind === "cost" ? { is_completed: done, completed_by: who, completed_at: when } : { is_done: done, done_by: who, done_at: when });
  };
  const remove = (i: Item) => { if (window.confirm("Delete this item?")) void run(supabase.from(table(i.kind)).delete().eq("id", i.id), touched); };
  const removeOuting = () => {
    if (window.confirm(`Delete "${outing.title}" with all its plans and costs, for everyone?`))
      void run(supabase.rpc("delete_outing", { p_id: outing.id }), load);
  };
  const contribute = (userId: string, value: number) => {
    const existing = contribs.find((c) => c.user_id === userId);
    void run(existing
      ? supabase.from("outing_contributions").update({ amount: value / 100, updated_at: now() }).eq("id", existing.id)
      : supabase.from("outing_contributions").insert({ outing_id: outing.id, user_id: userId, amount: value / 100 }), touched);
  };

  const row = (i: Item) => (
    <li key={i.id} className="flex items-center gap-2 text-ink">
      <input type="checkbox" checked={!!i.done_by} onChange={(e) => mark(i, e.target.checked)} />
      <span className="min-w-0 flex-1">
        <Input key={i.label} aria-label="Item" defaultValue={i.label} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== i.label) patch(i, i.kind === "cost" ? { label: v } : { title: v }); }} />
        {i.done_by ? <small className="text-muted">Marked by {name(i.done_by)}</small> : null}
      </span>
      {i.kind === "cost" ? (
        <span className="w-24">
          <Input key={i.amount_cents} aria-label="Amount in rand" inputMode="decimal" defaultValue={i.amount_cents / 100}
            onBlur={(e) => { const v = cents(e.target.value); if (v !== i.amount_cents) patch(i, { amount: v / 100 }); }} />
          <small className="text-muted">{name(i.paid_by)} paid</small>
        </span>
      ) : null}
      <button type="button" aria-label="Delete" className="px-2 text-muted" onClick={() => remove(i)}>✕</button>
    </li>
  );

  return (
    <Card className="space-y-4 p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-semibold text-ink">{outing.title}</h2>
          {recent(outing.updated_at) ? <small className="text-muted">● Recently updated</small> : null}
        </div>
        <button type="button" className="text-sm font-semibold text-[#6b1233] underline" onClick={removeOuting}>Delete outing</button>
      </div>

      <h3 className="font-semibold text-ink">Itinerary</h3>
      <ul className="space-y-2">{items.filter((i) => i.kind === "plan").map(row)}</ul>
      <form onSubmit={addItem("plan")} className="flex gap-2">
        <Input name="label" placeholder="Add a plan" />
        <Button type="submit">Add</Button>
      </form>

      <h3 className="font-semibold text-ink">Contributions</h3>
      {members.map((m) => (
        <label key={m.user_id} className="flex items-center justify-between gap-2 text-ink">
          {m.display_name}
          <span className="w-28">
            <Input key={given(m.user_id)} inputMode="decimal" defaultValue={given(m.user_id) / 100}
              onBlur={(e) => { const v = cents(e.target.value); if (v !== given(m.user_id)) contribute(m.user_id, v); }} />
          </span>
        </label>
      ))}

      <h3 className="font-semibold text-ink">Costs</h3>
      <ul className="space-y-2">{costs.map(row)}</ul>
      <form onSubmit={addItem("cost")} className="flex flex-wrap gap-2">
        <Input name="label" placeholder="Food, transport…" />
        <Input name="amount" inputMode="decimal" placeholder="Amount (R)" />
        <select name="paid_by" className="rounded-xl border bg-white px-3 py-2 text-ink">
          <option value="">Paid from pool</option>
          {members.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name} paid</option>)}
        </select>
        <Button type="submit">Add cost</Button>
      </form>

      <p className="font-semibold text-ink">Pool {zar(pool)} − costs {zar(total)} = {zar(pool - total)}</p>
      <ul className="text-ink">{lines.map((l) => <li key={l}>{l}</li>)}</ul>
    </Card>
  );
}
