import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ChevronLeft, ChevronRight, Gift } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/legacy/lib/supabase";
import { useData } from "@/legacy/lib/data";
import { removeObjects, xhrUpload } from "@/legacy/lib/upload";
import { imageThumbnail, uid } from "@/legacy/lib/utils";
import { Button, Card, Input, PageTitle } from "@/legacy/components/ui";

export const Route = createFileRoute("/_authenticated/wishlists")({
  // ?person=<id> opens that person's album, so the phone's back button returns to the covers.
  validateSearch: (search: Record<string, unknown>): { person?: string } =>
    typeof search["person"] === "string" ? { person: search["person"] } : {},
  component: WishlistsPage,
});

type Wish = {
  id: string;
  owner_id: string;
  title: string;
  image_path: string | null;
  price: number | null;
  store: string | null;
  size: string | null;
  color: string | null;
  link_url: string | null;
  created_at: string;
  url?: string | undefined;
};

type Values = Pick<Wish, "title" | "price" | "store" | "size" | "color" | "link_url">;

const rand = new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR" });

/** Accepts "1299.99", "R 1 299,99" or "1,299.99". */
function parsePrice(raw: string): number | null {
  let v = raw.replace(/[\sR]/gi, "");
  v = /,\d{1,2}$/.test(v) && !v.includes(".") ? v.replace(",", ".") : v.replace(/,/g, "");
  return /^\d+(\.\d{1,2})?$/.test(v) ? Number(v) : null;
}

/** Only web links are kept, so a saved link can never run a script. */
function parseLink(raw: string): string | null {
  if (!raw) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

function WishlistsPage() {
  const { me, members } = useData();
  const { person } = Route.useSearch();
  const navigate = useNavigate();
  const [wishes, setWishes] = useState<Wish[] | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("wishlist_items").select("*").order("created_at", { ascending: false });
    if (error) return void toast.error(error.message);
    setWishes(await Promise.all(((data ?? []) as Wish[]).map(async (w) => ({
      ...w,
      url: w.image_path ? (await supabase.storage.from("media").createSignedUrl(w.image_path, 3600)).data?.signedUrl : undefined,
    }))));
  }, []);

  useEffect(() => {
    void load();
    const ch = supabase.channel("wishlists-page")
      .on("postgres_changes", { event: "*", schema: "public", table: "wishlist_items" }, () => void load())
      .subscribe();
    return () => void supabase.removeChannel(ch);
  }, [load]);

  const owner = members.find((m) => m.user_id === person);

  if (owner) {
    return (
      <Album
        key={owner.user_id}
        name={owner.display_name}
        mine={owner.user_id === me?.user_id}
        ownerId={owner.user_id}
        items={(wishes ?? []).filter((w) => w.owner_id === owner.user_id)}
        loading={!wishes}
        reload={load}
        back={() => void navigate({ to: "/wishlists", search: {} })}
      />
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageTitle title="Wishlists" subtitle="Tap a name to open their album." />
      <div className="grid gap-4 sm:grid-cols-3">
        {members.map((m) => {
          const list = (wishes ?? []).filter((w) => w.owner_id === m.user_id);
          const cover = list.find((w) => w.url)?.url;
          return (
            <button key={m.user_id} type="button" className="text-left" onClick={() => void navigate({ to: "/wishlists", search: { person: m.user_id } })}>
              <Card className="overflow-hidden transition hover:shadow-lift">
                <div className="flex aspect-[4/3] w-full items-center justify-center bg-pink/40">
                  {cover ? <img src={cover} alt="" className="h-full w-full object-cover" /> : <Gift className="h-10 w-10 text-rose" />}
                </div>
                <div className="p-4">
                  <p className="font-display text-xl font-semibold text-ink">{m.display_name}{m.user_id === me?.user_id ? " (you)" : ""}</p>
                  <p className="text-sm text-muted">{wishes ? `${list.length} ${list.length === 1 ? "item" : "items"}` : "Loading…"}</p>
                </div>
              </Card>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Album({ name, mine, ownerId, items, loading, reload, back }: {
  name: string; mine: boolean; ownerId: string; items: Wish[]; loading: boolean; reload: () => Promise<void>; back: () => void;
}) {
  const [index, setIndex] = useState(0);
  const [form, setForm] = useState<"add" | "edit" | null>(null);
  const [busy, setBusy] = useState(false);
  const touchX = useRef<number | null>(null);

  const at = Math.min(index, Math.max(0, items.length - 1));
  const item = items[at];
  const go = (step: number) => setIndex((at + step + items.length) % items.length);

  const remove = async (wish: Wish) => {
    if (!window.confirm(`Delete “${wish.title}”?`)) return;
    const { error } = await supabase.from("wishlist_items").delete().eq("id", wish.id);
    if (error) return void toast.error(error.message);
    if (wish.image_path) await removeObjects([wish.image_path]);
    await reload();
  };

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const editing = form === "edit" ? item : undefined;
    const f = new FormData(e.currentTarget);
    const text = (key: string) => String(f.get(key) ?? "").trim();
    const file = f.get("picture") as File;
    const price = parsePrice(text("price"));
    const link = parseLink(text("link_url"));

    if (!text("title") || !text("store")) return void toast.error("Add the item name and the store.");
    if (price === null) return void toast.error("Enter the price as a number, for example 499.99.");
    if (text("link_url") && !link) return void toast.error("That link does not look right.");
    if (!file.size && !editing?.image_path) return void toast.error("Add a photo of the item.");

    const values: Values = { title: text("title"), price, store: text("store"), size: text("size") || null, color: text("color") || null, link_url: link };

    setBusy(true);
    let newPath: string | null = null;
    try {
      // One photo per item: a new photo replaces the old one.
      if (file.size) {
        const small = await imageThumbnail(file, 1200);
        newPath = `${ownerId}/wish-${uid()}.jpg`;
        await xhrUpload(newPath, small ?? file, small ? "image/jpeg" : file.type);
      }
      const row = { ...values, ...(newPath ? { image_path: newPath } : {}), updated_at: new Date().toISOString() };
      const { error } = editing
        ? await supabase.from("wishlist_items").update(row).eq("id", editing.id)
        : await supabase.from("wishlist_items").insert({ ...row, owner_id: ownerId });
      if (error) throw error;
      if (newPath && editing?.image_path) await removeObjects([editing.image_path]);
      await reload();
      if (!editing) setIndex(0);
      setForm(null);
    } catch (error) {
      if (newPath) await removeObjects([newPath]).catch(() => undefined);
      toast.error((error as { message?: string }).message ?? "Could not save.");
    }
    setBusy(false);
  };

  const editing = form === "edit" ? item : undefined;

  return (
    <div className="mx-auto max-w-md space-y-4">
      <button type="button" onClick={back} className="flex items-center gap-1 text-sm font-semibold text-rose-ink">
        <ChevronLeft className="h-4 w-4" /> All wishlists
      </button>
      <PageTitle title={mine ? "Your wishlist" : `${name}’s wishlist`} />

      {mine && !form ? <Button onClick={() => setForm("add")}>Add item</Button> : null}

      {form ? (
        <Card className="p-4">
          <form key={editing?.id ?? "new"} onSubmit={(e) => void submit(e)} className="space-y-3">
            <label className="block text-sm font-semibold text-ink">{editing?.image_path ? "New photo (optional)" : "Photo"}
              <input name="picture" type="file" accept="image/*" className="mt-1 block w-full font-normal" />
            </label>
            <label className="block text-sm font-semibold text-ink">Item name
              <Input name="title" required defaultValue={editing?.title ?? ""} />
            </label>
            <label className="block text-sm font-semibold text-ink">Normal price in rand (not the sale price)
              <Input name="price" required inputMode="decimal" placeholder="499.99" defaultValue={editing?.price ?? ""} />
            </label>
            <label className="block text-sm font-semibold text-ink">Store name
              <Input name="store" required defaultValue={editing?.store ?? ""} />
            </label>
            <label className="block text-sm font-semibold text-ink">Size (optional)
              <Input name="size" defaultValue={editing?.size ?? ""} />
            </label>
            <label className="block text-sm font-semibold text-ink">Colour preference (optional)
              <Input name="color" defaultValue={editing?.color ?? ""} />
            </label>
            <label className="block text-sm font-semibold text-ink">Link to the item (optional)
              <Input name="link_url" inputMode="url" defaultValue={editing?.link_url ?? ""} />
            </label>
            <div className="flex gap-2">
              <Button type="submit" loading={busy}>Save</Button>
              <Button type="button" variant="ghost" disabled={busy} onClick={() => setForm(null)}>Cancel</Button>
            </div>
          </form>
        </Card>
      ) : null}

      {form ? null : loading ? (
        <p className="text-muted">Loading…</p>
      ) : !item ? (
        <p className="text-muted">{mine ? "Nothing here yet. Add your first item." : `${name} has not added anything yet.`}</p>
      ) : (
        <>
          <Card
            className="overflow-hidden"
            onTouchStart={(e) => { touchX.current = e.touches[0]?.clientX ?? null; }}
            onTouchEnd={(e) => {
              const end = e.changedTouches[0]?.clientX;
              if (touchX.current !== null && end !== undefined && Math.abs(end - touchX.current) > 50) go(end < touchX.current ? 1 : -1);
              touchX.current = null;
            }}
          >
            <div className="flex aspect-square w-full items-center justify-center bg-pink/30">
              {item.url ? <img src={item.url} alt={item.title} className="h-full w-full object-contain" /> : <Gift className="h-12 w-12 text-rose" />}
            </div>
            <div className="space-y-1 p-4 text-ink">
              <p className="font-display text-xl font-semibold">{item.title}</p>
              <p className="text-lg font-semibold">{item.price === null ? <span className="text-muted">Price not added yet</span> : rand.format(item.price)}</p>
              <p>{item.store || <span className="text-muted">Store not added yet</span>}</p>
              {item.size ? <p className="text-sm text-muted">Size: {item.size}</p> : null}
              {item.color ? <p className="text-sm text-muted">Colour: {item.color}</p> : null}
              {item.link_url && parseLink(item.link_url) ? (
                <a href={parseLink(item.link_url)!} target="_blank" rel="noreferrer" className="text-sm font-semibold text-rose-ink underline">View online</a>
              ) : null}
            </div>
          </Card>

          <div className="flex items-center justify-between">
            <Button variant="secondary" size="icon" aria-label="Previous item" disabled={items.length < 2} onClick={() => go(-1)}><ChevronLeft className="h-5 w-5" /></Button>
            <span className="text-sm text-muted" aria-live="polite">{at + 1} of {items.length}</span>
            <Button variant="secondary" size="icon" aria-label="Next item" disabled={items.length < 2} onClick={() => go(1)}><ChevronRight className="h-5 w-5" /></Button>
          </div>

          {mine ? (
            <div className="flex justify-center gap-2">
              <Button variant="soft" size="sm" onClick={() => setForm("edit")}>Edit</Button>
              <Button variant="danger" size="sm" onClick={() => void remove(item)}>Delete</Button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
