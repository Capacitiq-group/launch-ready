import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { supabase } from "@/legacy/lib/supabase";
import { useData } from "@/legacy/lib/data";
import { removeObjects, xhrUpload } from "@/legacy/lib/upload";
import { imageThumbnail, uid } from "@/legacy/lib/utils";
import { Button, Card, Input, PageTitle } from "@/legacy/components/ui";

export const Route = createFileRoute("/_authenticated/wishlists")({ component: WishlistsPage });

type Wish = { id: string; owner_id: string; title: string; image_path: string | null; updated_at: string; url?: string };

function WishlistsPage() {
  const { me, members } = useData();
  const [wishes, setWishes] = useState<Wish[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("wishlist_items").select("*").order("updated_at", { ascending: false });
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

  // One picture per item: a new picture replaces the old one.
  const upload = async (file: File) => {
    const small = await imageThumbnail(file, 1200);
    const path = `${me!.user_id}/wish-${uid()}.jpg`;
    await xhrUpload(path, small ?? file, small ? "image/jpeg" : file.type);
    return path;
  };

  const save = async (values: { title?: string; image_path?: string }, wish?: Wish) => {
    const row = { ...values, updated_at: new Date().toISOString() };
    const { error } = wish
      ? await supabase.from("wishlist_items").update(row).eq("id", wish.id)
      : await supabase.from("wishlist_items").insert({ ...row, owner_id: me!.user_id });
    if (error) throw error;
    if (wish?.image_path && values.image_path) await removeObjects([wish.image_path]);
    await load();
  };

  const guard = async (job: () => Promise<void>) => {
    setBusy(true);
    try { await job(); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not save."); }
    setBusy(false);
  };

  const add = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const title = String(f.get("title")).trim();
    const file = f.get("picture") as File;
    if (!title) return;
    void guard(async () => {
      await save({ title, ...(file.size ? { image_path: await upload(file) } : {}) });
      form.reset();
    });
  };

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <PageTitle title="Wishlists" subtitle="Everyone sees them; only the owner edits." />
      {members.map((m) => {
        const mine = m.user_id === me?.user_id;
        const list = wishes.filter((w) => w.owner_id === m.user_id);
        return (
          <section key={m.user_id} className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-ink">{m.display_name}’s Wishlist</h2>
            {list.some((w) => Date.now() - new Date(w.updated_at).getTime() < 3 * 86400000) ? <small className="text-muted">● Recently updated</small> : null}
            {mine ? (
              <form onSubmit={add} className="flex flex-wrap gap-2">
                <Input name="title" placeholder="Item" />
                <input name="picture" type="file" accept="image/*" className="text-ink" />
                <Button type="submit" loading={busy}>Add</Button>
              </form>
            ) : null}
            <div className="grid grid-cols-2 gap-3">
              {list.map((w) => (
                <Card key={w.id} className="space-y-2 p-3">
                  {w.url ? <img src={w.url} alt={w.title} className="aspect-square w-full rounded-xl object-cover" /> : null}
                  {mine ? (
                    <>
                      <Input key={w.title} aria-label="Item" defaultValue={w.title}
                        onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== w.title) void guard(() => save({ title: v }, w)); }} />
                      <label className="block text-sm text-ink">Change picture
                        <input type="file" accept="image/*" className="w-full"
                          onChange={(e) => { const file = e.target.files?.[0]; if (file) void guard(async () => save({ image_path: await upload(file) }, w)); }} />
                      </label>
                      <button type="button" className="text-sm text-muted underline" onClick={() => {
                        if (window.confirm("Delete this item?")) void guard(async () => {
                          const { error } = await supabase.from("wishlist_items").delete().eq("id", w.id);
                          if (error) throw error;
                          await removeObjects([w.image_path]);
                          await load();
                        });
                      }}>Delete</button>
                    </>
                  ) : <p className="text-ink">{w.title}</p>}
                </Card>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
