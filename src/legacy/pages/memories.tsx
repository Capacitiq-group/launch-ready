// Memories: the combined view, photo/video tabs and albums.
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from '@/legacy/router-compat';
import { ArrowLeft, BookHeart, FolderPlus, ImagePlus, Images, Pencil, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../lib/supabase';
import { useData } from '../lib/data';
import { invalidate } from '../lib/invalidate';
import { useSignedUrls } from '../lib/signed-urls';
import { Button, ConfirmDialog, Dialog, DialogContent, EmptyState, Field, Input, PageTitle, Segmented, Skeleton, Textarea } from '../components/ui';
import { Lightbox, MediaGrid, UploadDialog } from '../components/media';
import type { Album, MediaItem } from '../lib/types';
import { cx, errorMessage, shortDate } from '../lib/utils';

type Tab = 'all' | 'photos' | 'videos' | 'albums';

export function AlbumCard({ album, mediaById }: { album: Album; mediaById: Record<string, MediaItem> }) {
  const cover = album.cover_media_id ? mediaById[album.cover_media_id] : undefined;
  const url = useSignedUrls(cover ? [cover.thumbnail_path ?? cover.storage_path] : [])[cover ? cover.thumbnail_path ?? cover.storage_path : ''] ?? null;
  return (
    <Link to={`/memories/albums/${album.id}`} className="group block overflow-hidden rounded-3xl border border-white/70 bg-white/80 shadow-card transition hover:-translate-y-0.5 hover:shadow-lift">
      <div className="relative aspect-[4/3] overflow-hidden bg-gradient-to-br from-pink via-cream to-lavender">
        {url ? <img src={url} alt="" loading="lazy" className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.04]" /> : <Images className="absolute left-1/2 top-1/2 h-10 w-10 -translate-x-1/2 -translate-y-1/2 text-rose/50" />}
        <span className="absolute right-3 top-3 rounded-full bg-white/90 px-2.5 py-0.5 text-[12px] font-semibold text-ink">
          {album.media_count} {album.media_count === 1 ? 'item' : 'items'}
        </span>
      </div>
      <div className="p-4">
        <h3 className="font-display text-[20px] font-semibold leading-tight text-ink">{album.title}</h3>
        {album.description ? <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-muted">{album.description}</p> : null}
      </div>
    </Link>
  );
}

export function MemoriesPage() {
  const { mediaItems, albums, mediaById } = useData();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab | null) ?? 'all';
  const [uploadOpen, setUploadOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const mediaForTab = useMemo(() => mediaItems.filter((item) => (tab === 'photos' ? item.kind === 'image' : tab === 'videos' ? item.kind === 'video' : true)), [mediaItems, tab]);
  const recentAlbums = useMemo(() => albums.slice(0, 6), [albums]);

  const setTab = (value: Tab) => {
    const next = new URLSearchParams(params);
    if (value === 'all') next.delete('tab');
    else next.set('tab', value);
    setParams(next, { replace: true });
  };

  return (
    <div>
      <PageTitle title="Memories" subtitle="Albums, photos and videos — everything worth keeping.">
        <Button variant="secondary" onClick={() => setCreateOpen(true)}>
          <FolderPlus className="h-4 w-4" /> New album
        </Button>
      </PageTitle>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'all', label: 'All Memories' },
            { value: 'photos', label: 'Photos', count: mediaItems.filter((i) => i.kind === 'image').length },
            { value: 'videos', label: 'Videos', count: mediaItems.filter((i) => i.kind === 'video').length },
            { value: 'albums', label: 'Albums', count: albums.length },
          ]}
        />
        {tab !== 'albums' ? (
          <Button size="sm" variant="ghost" onClick={() => setUploadOpen(true)}>
            <Upload className="h-4 w-4" /> Upload
          </Button>
        ) : null}
      </div>

      {tab === 'albums' ? (
        albums.length === 0 ? (
          <EmptyState
            icon={<FolderPlus className="h-6 w-6" />}
            title="No albums yet"
            description="Albums gather photos and videos around a moment — a trip, a birthday, a season."
            action={
              <Button onClick={() => setCreateOpen(true)}>
                <FolderPlus className="h-4 w-4" /> Create the first album
              </Button>
            }
          />
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {albums.map((album) => (
              <AlbumCard key={album.id} album={album} mediaById={mediaById} />
            ))}
          </div>
        )
      ) : (
        <div className="space-y-10">
          {tab === 'all' && albums.length ? (
            <section>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-display text-xl font-semibold text-ink">Albums</h2>
                <button onClick={() => setTab('albums')} className="text-sm font-semibold text-rose-ink hover:underline">
                  See all
                </button>
              </div>
              <div className="-mx-4 flex gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible lg:grid-cols-3">
                {recentAlbums.map((album) => (
                  <div key={album.id} className="w-72 shrink-0 sm:w-auto">
                    <AlbumCard album={album} mediaById={mediaById} />
                  </div>
                ))}
              </div>
            </section>
          ) : null}
          <section>
            <h2 className="mb-3 font-display text-xl font-semibold text-ink">{tab === 'all' ? 'Everything' : tab === 'photos' ? 'Photos' : 'Videos'}</h2>
            <MediaGrid
              items={mediaForTab}
              onOpen={(item) => setLightboxIndex(mediaForTab.findIndex((i) => i.id === item.id))}
              emptyTitle={tab === 'videos' ? 'No videos yet' : 'No photos yet'}
              emptyDescription="Upload something and it will show up here for everyone."
              emptyAction={
                <Button onClick={() => setUploadOpen(true)}>
                  <Upload className="h-4 w-4" /> Upload
                </Button>
              }
              columns="grid-cols-2 sm:grid-cols-3 lg:grid-cols-4"
            />
          </section>
        </div>
      )}

      <UploadDialog open={uploadOpen} onOpenChange={setUploadOpen} context="gallery" onUploaded={() => undefined} />
      <CreateAlbumDialog open={createOpen} onOpenChange={setCreateOpen} />
      <Lightbox items={mediaForTab} index={lightboxIndex} onClose={() => setLightboxIndex(null)} onNavigate={setLightboxIndex} />
    </div>
  );
}

export function CreateAlbumDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (open: boolean) => void; onCreated?: (album: Album) => void }) {
  const navigate = useNavigate();
  const { me } = useData();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !me) return;
    setBusy(true);
    setError(null);
    try {
      // created_by is NOT NULL and the insert policy requires it to be the caller.
      const { data, error } = await supabase.from('albums').insert({ title: title.trim(), description: description.trim(), created_by: me.user_id }).select('*').single();
      if (error) throw error;
      // Load it into the store before opening it, or the detail page says "Album not found".
      await invalidate('albums');
      setTitle('');
      setDescription('');
      onOpenChange(false);
      if (onCreated) onCreated(data as Album);
      else navigate(`/memories/albums/${(data as Album).id}`);
    } catch (err) {
      setError(errorMessage(err, 'Could not create the album.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent title="New album" description="Give it a name and, if you like, a few words about the moment.">
        <form onSubmit={submit} className="space-y-4" noValidate>
          <Field label="Title" htmlFor="album-title">
            <Input id="album-title" value={title} onChange={(e) => setTitle(e.target.value.slice(0, 80))} placeholder="Our weekend in Lisbon" maxLength={80} autoFocus />
          </Field>
          <Field label="Description" htmlFor="album-desc" hint={`${description.length}/500`}>
            <Textarea id="album-desc" value={description} onChange={(e) => setDescription(e.target.value.slice(0, 500))} placeholder="Optional" rows={3} maxLength={500} />
          </Field>
          {error ? <p className="text-sm text-danger">{error}</p> : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" loading={busy} disabled={!title.trim()}>
              Create album
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------- Album detail */

export function AlbumDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { albums, mediaById, albumMediaIds, me, memberById, albumMedia } = useData();
  const [uploadOpen, setUploadOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [removing, setRemoving] = useState<MediaItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const album = albums.find((a) => a.id === id);
  const items = useMemo(
    () => (id ? (albumMediaIds[id] ?? []).map((mid) => mediaById[mid]).filter((x): x is MediaItem => Boolean(x)).reverse() : []),
    [id, albumMediaIds, mediaById],
  );
  const cover = album?.cover_media_id ? mediaById[album.cover_media_id] : undefined;
  const coverUrl = useSignedUrls(cover ? [cover.thumbnail_path ?? cover.storage_path] : [])[cover ? cover.thumbnail_path ?? cover.storage_path : ''] ?? null;
  const canManage = Boolean(album && me && (album.created_by === me.user_id || me.role === 'admin'));

  const removeFromAlbum = async () => {
    if (!album || !removing) return;
    setBusy(true);
    try {
      const { error } = await supabase.from('album_media').delete().eq('album_id', album.id).eq('media_id', removing.id);
      if (error) throw error;
      await invalidate('album_media', 'albums');
      toast.success('Removed from the album.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
      setRemoving(null);
    }
  };

  const deleteAlbum = async () => {
    if (!album) return;
    setBusy(true);
    try {
      const { error } = await supabase.from('albums').delete().eq('id', album.id);
      if (error) throw error;
      await invalidate('albums', 'album_media');
      toast.success('Album deleted. The photos and videos are still in Media.');
      navigate('/memories?tab=albums', { replace: true });
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
      setDeleteOpen(false);
    }
  };

  if (!album) {
    return (
      <div>
        <EmptyState icon={<Images className="h-6 w-6" />} title="Album not found" description="It may have been deleted." action={<Button onClick={() => navigate('/memories')}>Back to Memories</Button>} />
      </div>
    );
  }

  const creator = memberById[album.created_by];
  const addedBy = (item: MediaItem) => albumMedia.find((r) => r.album_id === album.id && r.media_id === item.id)?.added_by;
  const lastAdded = albumMedia.filter((r) => r.album_id === album.id).map((r) => r.added_at).sort().at(-1);

  return (
    <div>
      <Link to="/memories" className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-rose-ink hover:underline">
        <ArrowLeft className="h-4 w-4" /> All memories
      </Link>
      <div className="mb-6 overflow-hidden rounded-3xl border border-white/70 bg-white/80 shadow-card">
        <div className={cx('relative h-44 overflow-hidden sm:h-56', !coverUrl && 'bg-gradient-to-br from-pink via-cream to-lavender')}>
          {coverUrl ? <img src={coverUrl} alt="" className="h-full w-full object-cover" /> : <BookHeart className="absolute left-1/2 top-1/2 h-12 w-12 -translate-x-1/2 -translate-y-1/2 text-rose/50" />}
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink/70 to-transparent p-5 text-white">
            <h1 className="font-display text-[30px] font-semibold leading-tight drop-shadow-sm">{album.title}</h1>
            <p className="mt-1 text-sm text-white/85">
              {album.media_count} {album.media_count === 1 ? 'item' : 'items'} · by {creator?.display_name ?? 'Someone'} · created {shortDate(album.created_at)}
              {lastAdded ? ` · last added ${shortDate(lastAdded)}` : ''}
            </p>
          </div>
        </div>
        {album.description ? <p className="px-5 py-4 text-[15px] leading-relaxed text-ink">{album.description}</p> : null}
        <div className="flex flex-wrap items-center gap-2 border-t border-pink/50 px-5 py-4">
          <Button onClick={() => setUploadOpen(true)}>
            <Upload className="h-4 w-4" /> Add photos & videos
          </Button>
          <Button variant="secondary" onClick={() => setLibraryOpen(true)}>
            <ImagePlus className="h-4 w-4" /> Add from Media
          </Button>
          {canManage ? (
            <>
              <Button variant="ghost" onClick={() => setEditOpen(true)}>
                <Pencil className="h-4 w-4" /> Edit
              </Button>
              <Button variant="danger" onClick={() => setDeleteOpen(true)}>
                <Trash2 className="h-4 w-4" /> Delete
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={<ImagePlus className="h-6 w-6" />}
          title="This album is empty so far"
          description="Add new photos and videos, or pick ones already shared in Media."
          action={
            <div className="flex gap-2">
              <Button onClick={() => setUploadOpen(true)}>
                <Upload className="h-4 w-4" /> Upload
              </Button>
              <Button variant="secondary" onClick={() => setLibraryOpen(true)}>
                From Media
              </Button>
            </div>
          }
        />
      ) : (
        <MediaGrid
          items={items}
          onOpen={(item) => setLightboxIndex(items.findIndex((i) => i.id === item.id))}
          onRemove={(item) => setRemoving(item)}
          columns="grid-cols-2 sm:grid-cols-3 lg:grid-cols-4"
        />
      )}
      {items.length ? (
        <p className="mt-3 text-[13px] text-muted">Added by {Array.from(new Set(items.map((i) => memberById[addedBy(i) ?? '']?.display_name ?? 'someone'))).join(', ')}.</p>
      ) : null}

      <UploadDialog open={uploadOpen} onOpenChange={setUploadOpen} context="album" albumId={album.id} onUploaded={() => undefined} />
      <AddFromLibraryDialog open={libraryOpen} onOpenChange={setLibraryOpen} albumId={album.id} existingIds={new Set(items.map((i) => i.id))} />
      <EditAlbumDialog open={editOpen} onOpenChange={setEditOpen} album={album} />
      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent title="Delete this album?" description="The album disappears, but the photos and videos stay in Media and in the chat." className="max-w-md">
          <div className="mt-6 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDeleteOpen(false)}>
              Keep it
            </Button>
            <Button variant="danger" className="bg-danger text-white hover:bg-danger/90" loading={busy} onClick={() => void deleteAlbum()}>
              Delete album
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <ConfirmDialog open={Boolean(removing)} onOpenChange={(o) => !o && setRemoving(null)} title="Remove from this album?" description="The photo or video stays available in Media." confirmLabel="Remove" danger loading={busy} onConfirm={() => void removeFromAlbum()} />
      <Lightbox items={items} index={lightboxIndex} onClose={() => setLightboxIndex(null)} onNavigate={setLightboxIndex} canDelete={(item) => item.owner_id === me?.user_id} />
    </div>
  );
}

function AddFromLibraryDialog({ open, onOpenChange, albumId, existingIds }: { open: boolean; onOpenChange: (open: boolean) => void; albumId: string; existingIds: Set<string> }) {
  const { mediaItems } = useData();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const candidates = useMemo(() => mediaItems.filter((i) => !existingIds.has(i.id)), [mediaItems, existingIds]);

  useEffect(() => {
    if (!open) setSelected(new Set());
  }, [open]);

  const toggle = (item: MediaItem) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(item.id)) next.delete(item.id);
      else next.add(item.id);
      return next;
    });
  };

  const add = async () => {
    setBusy(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      const rows = Array.from(selected).map((media_id) => ({ album_id: albumId, media_id, added_by: userData.user?.id }));
      const { error } = await supabase.from('album_media').insert(rows);
      if (error) throw error;
      await invalidate('album_media', 'albums');
      toast.success(`${rows.length} ${rows.length === 1 ? 'item' : 'items'} added to the album.`);
      onOpenChange(false);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent title="Add from Media" description="Pick photos or videos that are already in the space." className="max-w-3xl">
        {candidates.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted">Everything in Media is already in this album.</p>
        ) : (
          <div className="grid max-h-[55vh] grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
            {candidates.map((item) => (
              <SelectableTile key={item.id} item={item} selected={selected.has(item.id)} onToggle={() => toggle(item)} />
            ))}
          </div>
        )}
        <div className="mt-5 flex items-center justify-between gap-3">
          <p className="text-sm text-muted">{selected.size} selected</p>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button loading={busy} disabled={!selected.size} onClick={() => void add()}>
              Add to album
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SelectableTile({ item, selected, onToggle }: { item: MediaItem; selected: boolean; onToggle: () => void }) {
  const path = item.thumbnail_path ?? item.storage_path;
  const url = useSignedUrls([path])[path];
  return (
    <button type="button" onClick={onToggle} aria-pressed={selected} className={cx('relative aspect-square overflow-hidden rounded-2xl bg-pink/60 transition', selected && 'ring-4 ring-rose')}>
      {url ? <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" /> : <Skeleton className="h-full w-full" />}
      <span className={cx('absolute left-2 top-2 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white', selected ? 'bg-rose' : 'bg-white/70')}>
        {selected ? <span className="h-2.5 w-2.5 rounded-full bg-white" /> : null}
      </span>
    </button>
  );
}

function EditAlbumDialog({ open, onOpenChange, album }: { open: boolean; onOpenChange: (open: boolean) => void; album: Album }) {
  const [title, setTitle] = useState(album.title);
  const [description, setDescription] = useState(album.description);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setTitle(album.title);
      setDescription(album.description);
    }
  }, [open, album]);
  const save = async () => {
    setBusy(true);
    try {
      const { error } = await supabase.from('albums').update({ title: title.trim(), description: description.trim() }).eq('id', album.id);
      if (error) throw error;
      await invalidate('albums');
      toast.success('Album updated.');
      onOpenChange(false);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent title="Edit album">
        <div className="space-y-4">
          <Field label="Title" htmlFor="edit-title">
            <Input id="edit-title" value={title} onChange={(e) => setTitle(e.target.value.slice(0, 80))} maxLength={80} />
          </Field>
          <Field label="Description" htmlFor="edit-desc">
            <Textarea id="edit-desc" value={description} onChange={(e) => setDescription(e.target.value.slice(0, 500))} rows={3} maxLength={500} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button loading={busy} disabled={!title.trim()} onClick={() => void save()}>
              Save
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
