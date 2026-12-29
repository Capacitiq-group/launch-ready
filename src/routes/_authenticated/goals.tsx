import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Check, ImagePlus } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/legacy/lib/supabase";
import { useData } from "@/legacy/lib/data";
import { removeObjects, xhrUpload } from "@/legacy/lib/upload";
import { imageThumbnail, uid } from "@/legacy/lib/utils";
import { Button, Input } from "@/legacy/components/ui";
import { DOODLES } from "@/legacy/lib/doodles";

const FONTS = ["Gaegu", "Patrick Hand", "Caveat", "Gochi Hand", "Indie Flower", "Shadows Into Light"];
const FONT_URL = `https://fonts.googleapis.com/css2?family=Instrument+Serif&${FONTS.map((f) => `family=${f.replace(/ /g, "+")}`).join("&")}&display=swap`;
const SERIF = { fontFamily: '"Instrument Serif", Georgia, serif' };
const hand = (f: string | null) => ({ fontFamily: `"${f ?? FONTS[0]}", cursive` });

export const Route = createFileRoute("/_authenticated/goals")({
  component: GoalsPage,
  head: () => ({ links: [{ rel: "stylesheet", href: FONT_URL }] }),
});

/** A doodle painted in the surrounding text colour. */
function Doodle({ name, className }: { name: string; className: string }) {
  const svg = DOODLES[name];
  if (!svg) return null;
  const mask = `url("data:image/svg+xml,${encodeURIComponent(svg)}") center / contain no-repeat`;
  return <span aria-hidden className={`block bg-current ${className}`} style={{ mask, WebkitMask: mask }} />;
}

type Tile = {
  position: number;
  goal: string;
  image_path: string | null;
  color: string;
  done_by: string | null;
  icon: string | null;
  font: string | null;
  url?: string | undefined;
};

const SIZE = 4;
const COLORS = ["#fde2e7", "#ffe8cc", "#fff3b0", "#d9f2d0", "#cfeef5", "#e6dcfa"];
const EXTRA = ["#6b1233", "#d9a9b6"];
const run4 = [0, 1, 2, 3];
const LINES = [
  ...run4.map((r) => run4.map((c) => r * SIZE + c)),
  ...run4.map((c) => run4.map((r) => r * SIZE + c)),
  run4.map((i) => i * (SIZE + 1)),
  run4.map((i) => (i + 1) * (SIZE - 1)),
];

/** Burgundy ink on light tiles, blush ink on dark ones. */
function ink(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 140 ? "#6b1233" : "#fbeef0";
}

function GoalsPage() {
  const { me, members } = useData();
  const [tiles, setTiles] = useState<Tile[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("bingo_tiles").select("*");
    if (error) return void toast.error(error.message);
    setTiles(await Promise.all(((data ?? []) as Tile[]).map(async (t) => ({
      ...t,
      url: t.image_path ? (await supabase.storage.from("media").createSignedUrl(t.image_path, 3600)).data?.signedUrl : undefined,
    }))));
  }, []);

  useEffect(() => {
    void load();
    const ch = supabase.channel("goals-page")
      .on("postgres_changes", { event: "*", schema: "public", table: "bingo_tiles" }, () => void load())
      .subscribe();
    return () => void supabase.removeChannel(ch);
  }, [load]);

  const at = (p: number): Tile =>
    tiles?.find((t) => t.position === p) ?? { position: p, goal: "", image_path: null, color: COLORS[p % COLORS.length]!, done_by: null, icon: null, font: null };
  const won = LINES.filter((line) => line.every((p) => at(p).done_by));
  const done = (tiles ?? []).filter((t) => t.done_by).length;

  return (
    <div className="mx-auto max-w-2xl">
      <header className="mb-5 text-center text-[#6b1233]" style={SERIF}>
        <h1 className="text-6xl leading-none sm:text-8xl">2027 BINGO</h1>
        <p className="mt-2 text-xl">{done} of {SIZE * SIZE} ticked off. Tap a tile to fill it in.</p>
      </header>
      {won.length > 0 && (
        <p role="status" className="mb-3 rounded-2xl bg-[#6b1233] px-4 py-3 text-center font-display text-xl font-semibold text-white">
          Bingo! {won.length} {won.length === 1 ? "line" : "lines"} complete
        </p>
      )}
      {!tiles ? (
        <p className="text-sm text-muted">Loading your board…</p>
      ) : (
        <div className="grid grid-cols-4 gap-1.5 sm:gap-3">
          {Array.from({ length: SIZE * SIZE }, (_, p) => {
            const t = at(p);
            const winner = won.some((line) => line.includes(p));
            const who = members.find((m) => m.user_id === t.done_by)?.display_name;
            return (
              <button
                key={p}
                type="button"
                onClick={() => setOpen(p)}
                aria-label={t.goal ? `${t.goal}${who ? `, done, ticked by ${who}` : ""}` : `Empty tile ${p + 1}`}
                className={`relative flex aspect-[3/4] min-w-0 flex-col overflow-hidden rounded-2xl text-center shadow-card sm:aspect-square ${winner ? "ring-4 ring-rose" : ""}`}
                style={{ background: t.color, color: ink(t.color) }}
              >
                {t.url && <img src={t.url} alt="" className="min-h-0 w-full flex-1 object-cover" />}
                {!t.url && t.icon && <Doodle name={t.icon} className="mx-auto mt-2 min-h-0 w-3/4 flex-1" />}
                <span style={hand(t.font)} className={`line-clamp-3 w-full break-words p-1 text-sm font-bold leading-tight sm:text-xl ${t.url || t.icon ? "" : "my-auto"}`}>
                  {t.goal || "+"}
                </span>
                {t.done_by && (
                  <span className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-rose text-white">
                    <Check className="h-4 w-4" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
      {open !== null && me && <Editor tile={at(open)} userId={me.user_id} close={() => setOpen(null)} reload={load} />}
    </div>
  );
}

function Editor({ tile, userId, close, reload }: { tile: Tile; userId: string; close: () => void; reload: () => Promise<void> }) {
  const [goal, setGoal] = useState(tile.goal);
  const [color, setColor] = useState(tile.color);
  const [file, setFile] = useState<File | null>(null);
  const [drop, setDrop] = useState(false);
  const [icon, setIcon] = useState(tile.icon);
  const [font, setFont] = useState(tile.font ?? FONTS[0]!);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  async function clear() {
    if (!confirming) return setConfirming(true);
    setBusy(true);
    const { error } = await supabase.from("bingo_tiles").upsert(
      { position: tile.position, goal: "", color: COLORS[tile.position % COLORS.length]!, image_path: null, done_by: null, icon: null, font: null, updated_at: new Date().toISOString() },
      { onConflict: "position" },
    );
    if (error) {
      toast.error(error.message);
      return setBusy(false);
    }
    if (tile.image_path) await removeObjects([tile.image_path]).catch(() => undefined);
    await reload();
    close();
  }

  async function save(done_by: string | null) {
    setBusy(true);
    try {
      let image_path = drop ? null : tile.image_path;
      if (file) {
        const small = await imageThumbnail(file, 900);
        if (!small) throw new Error("That picture could not be read. Try a JPG or PNG.");
        image_path = `${userId}/goals/${uid()}.jpg`;
        await xhrUpload(image_path, small, small.type || "image/jpeg");
      }
      const { error } = await supabase.from("bingo_tiles").upsert(
        { position: tile.position, goal: goal.trim(), color, image_path, done_by, icon, font, updated_at: new Date().toISOString() },
        { onConflict: "position" },
      );
      if (error) throw error;
      // Storage only lets people delete their own uploads, so failures here are harmless.
      if (tile.image_path && tile.image_path !== image_path) await removeObjects([tile.image_path]).catch(() => undefined);
      await reload();
      close();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : (e as { message?: string }).message ?? "Could not save.");
      setBusy(false);
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save(tile.done_by);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" onClick={close}>
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && close()}
        role="dialog"
        aria-modal="true"
        aria-label="Edit goal"
        className="max-h-[90dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-t-3xl bg-white p-5 pb-8 sm:rounded-3xl"
      >
        <Input autoFocus value={goal} maxLength={80} onChange={(e) => setGoal(e.target.value)} placeholder="Our goal, e.g. Road trip to Durban" aria-label="Goal" />
        <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
          <ImagePlus className="h-5 w-5 text-rose" />
          <span className="truncate">{file ? file.name : tile.image_path && !drop ? "Change picture" : "Add a picture"}</span>
          <input type="file" accept="image/*" className="sr-only" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setDrop(false); }} />
        </label>
        {(file || (tile.image_path && !drop)) && (
          <button type="button" className="text-sm text-muted underline" onClick={() => { setFile(null); setDrop(true); }}>Remove picture</button>
        )}
        <div className="flex flex-wrap gap-2" role="group" aria-label="Font">
          {FONTS.map((f) => (
            <button key={f} type="button" onClick={() => setFont(f)} aria-pressed={font === f} style={hand(f)}
              className={`rounded-full border px-3 py-1 text-lg text-[#6b1233] ${font === f ? "border-[#6b1233] bg-[#d9a9b6]" : "border-black/10"}`}>{f}</button>
          ))}
        </div>
        <p className="text-sm text-muted">Pick a doodle. A picture, if you add one, shows instead.</p>
        <div className="grid max-h-56 grid-cols-6 gap-1 overflow-y-auto text-[#6b1233]" role="group" aria-label="Doodle">
          {Object.keys(DOODLES).map((n) => (
            <button key={n} type="button" onClick={() => setIcon(icon === n ? null : n)} aria-label={n.replace(/-/g, " ")} aria-pressed={icon === n}
              className={`rounded-xl p-2 ${icon === n ? "bg-[#d9a9b6]" : ""}`}><Doodle name={n} className="aspect-square w-full" /></button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {[...COLORS, ...EXTRA].map((c) => (
            <button key={c} type="button" onClick={() => setColor(c)} aria-label={`Colour ${c}`} aria-pressed={color === c}
              className={`h-9 w-9 rounded-full border border-black/10 ${color === c ? "ring-2 ring-rose ring-offset-2" : ""}`} style={{ background: c }} />
          ))}
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="Pick any colour" className="h-9 w-12 cursor-pointer" />
        </div>
        {(tile.goal || tile.image_path || tile.icon || tile.done_by) && (
          <button type="button" disabled={busy} onClick={() => void clear()}
            className="w-full rounded-2xl border border-[#6b1233] py-2 text-sm font-semibold text-[#6b1233]">
            {confirming ? "Tap again to delete for everyone" : "Delete goal"}
          </button>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
          <Button type="button" disabled={busy || !goal.trim()} onClick={() => void save(tile.done_by ? null : userId)}>
            {tile.done_by ? "Untick" : "Tick off"}
          </Button>
          <button type="button" className="ml-auto text-sm font-semibold text-muted" onClick={close}>Cancel</button>
        </div>
      </form>
    </div>
  );
}
