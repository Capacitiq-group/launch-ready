// Shared media UI: gallery tiles, the full-screen viewer and the upload dialog.
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { useNavigate } from '@/legacy/router-compat';
import { Download, ImagePlus, Play, Send, Trash2, Upload, X, ChevronLeft, ChevronRight, Check, Image as ImageIcon, Film, WifiOff } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../lib/supabase';
import { getSignedUrl, useSignedUrl, useSignedUrls } from '../lib/signed-urls';
import { storeMedia, UploadError } from '../lib/upload';
import { invalidate } from '../lib/invalidate';
import type { MediaItem, MediaKind } from '../lib/types';
import { ALLOWED_IMAGE_TYPES, ALLOWED_VIDEO_TYPES, MAX_IMAGE_BYTES, MAX_VIDEO_BYTES, MAX_CAPTION_LENGTH } from '../lib/types';
import { Button, Dialog, DialogContent, EmptyState, Input, Spinner } from './ui';
import { cx, errorMessage, fileKind, formatBytes, formatDuration, longDate, snippet } from '../lib/utils';

export function isAllowedFile(file: File): string | null {
  const kind = fileKind(file);
  if (!kind) return 'Unsupported file type';
  if (kind === 'image' && !ALLOWED_IMAGE_TYPES.includes(file.type)) return 'Only JPEG, PNG, WebP and GIF photos are supported';
  if (kind === 'video' && !ALLOWED_VIDEO_TYPES.includes(file.type)) return 'Only MP4, WebM and MOV videos are supported';
  if (kind === 'image' && file.size > MAX_IMAGE_BYTES) return `Photo is larger than ${formatBytes(MAX_IMAGE_BYTES)}`;
  if (kind === 'video' && file.size > MAX_VIDEO_BYTES) return `Video is larger than ${formatBytes(MAX_VIDEO_BYTES)}`;
  return null;
}

/* ------------------------------------------------------------------ Tiles */

export function MediaTile({
  item,
  url,
  onClick,
  selectable,
  selected,
  onToggle,
  onRemove,
  className,
}: {
  item: MediaItem;
  url?: string | undefined;
  onClick?: (() => void) | undefined;
  selectable?: boolean | undefined;
  selected?: boolean | undefined;
  onToggle?: (() => void) | undefined;
  onRemove?: (() => void) | undefined;
  className?: string | undefined;
}) {
  const removable = Boolean(onRemove);
  return (
    <div className={cx('group relative aspect-square overflow-hidden rounded-2xl bg-pink/60', className)}>
      {url ? (
        <img src={url} alt={item.caption || 'Photo'} loading="lazy" decoding="async" className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]" />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-rose/60">{item.kind === 'video' ? <Film className="h-8 w-8" /> : <ImageIcon className="h-8 w-8" />}</div>
      )}
      {item.kind === 'video' ? (
        <>
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white/85 text-rose-ink shadow-soft">
              <Play className="ml-0.5 h-5 w-5 fill-current" />
            </span>
          </span>
          {item.duration_seconds ? <span className="absolute bottom-2 right-2 rounded-full bg-ink/70 px-1.5 py-0.5 text-[11px] font-semibold text-white">{formatDuration(item.duration_seconds)}</span> : null}
        </>
      ) : null}
      {selectable ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggle?.();
          }}
          className={cx('absolute left-2 top-2 flex h-7 w-7 items-center justify-center rounded-full border-2 transition', selected ? 'border-rose bg-rose text-white' : 'border-white bg-white/70 text-transparent')}
          aria-label={selected ? 'Deselect' : 'Select'}
          aria-pressed={selected}
        >
          <Check className="h-4 w-4" />
        </button>
      ) : null}
      {removable ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove?.();
          }}
          className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-white/85 text-danger opacity-0 shadow-soft transition focus:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
          aria-label="Remove"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      ) : null}
      <button type="button" onClick={onClick} className="absolute inset-0" aria-label={item.kind === 'video' ? 'Play video' : 'Open photo'} />
    </div>
  );
}

export function MediaGrid({
  items,
  onOpen,
  selectable,
  selected,
  onToggle,
  onRemove,
  emptyTitle = 'No photos or videos yet',
  emptyDescription = 'Share the first memory — photos and videos you upload appear here for everyone.',
  emptyAction,
  columns = 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4',
}: {
  items: MediaItem[];
  onOpen?: (item: MediaItem) => void;
  selectable?: boolean;
  selected?: Set<string>;
  onToggle?: (item: MediaItem) => void;
  onRemove?: (item: MediaItem) => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  columns?: string;
}) {
  const paths = useMemo(() => items.map((i) => i.thumbnail_path ?? i.storage_path), [items]);
  const urls = useSignedUrls(paths);
  if (!items.length) {
    return <EmptyState icon={<ImagePlus className="h-6 w-6" />} title={emptyTitle} description={emptyDescription} action={emptyAction} />;
  }
  return (
    <div className={cx('grid gap-3', columns)}>
      {items.map((item) => (
        <MediaTile
          key={item.id}
          item={item}
          url={urls[item.thumbnail_path ?? item.storage_path]}
          onClick={() => onOpen?.(item)}
          selectable={selectable}
          selected={selected?.has(item.id)}
          onToggle={() => onToggle?.(item)}
          onRemove={onRemove ? () => onRemove(item) : undefined}
        />
      ))}
    </div>
  );
}

/* ----------------------------------------------------------------- Viewer */

export function Lightbox({
  items,
  index,
  onClose,
  onNavigate,
  onDeleted,
  canDelete,
}: {
  items: MediaItem[];
  index: number | null;
  onClose: () => void;
  onNavigate?: (index: number) => void;
  onDeleted?: (item: MediaItem) => void;
  canDelete?: (item: MediaItem) => boolean;
}) {
  const item = index !== null ? items[index] : null;
  const url = useSignedUrl(item?.storage_path ?? null);
  const navigate = useNavigate();
  const [sharing, setSharing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && index! > 0) onNavigate?.(index! - 1);
      if (e.key === 'ArrowRight' && index! < items.length - 1) onNavigate?.(index! + 1);
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [item, index, items.length, onClose, onNavigate]);

  if (!item || index === null) return null;

  const download = async () => {
    const name = `${item.caption ? snippet(item.caption, 40).replace(/[^\w\d-]+/g, '_') : 'memory'}_${item.created_at.slice(0, 10)}.${item.storage_path.split('.').pop()}`;
    const link = await getSignedUrl(item.storage_path, name);
    if (!link) {
      toast.error('Could not prepare the download.');
      return;
    }
    const a = document.createElement('a');
    a.href = link;
    a.target = '_blank';
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const shareToChat = async () => {
    setSharing(true);
    try {
      const { error } = await supabase.rpc('post_message', { p_client_ref: crypto.randomUUID(), p_body: '', p_reply_to_id: null, p_media_ids: [item.id] });
      if (error) throw error;
      void invalidate('message_media', 'messages');
      toast.success('Shared in the chat.', { action: { label: 'Open chat', onClick: () => navigate('/chat') } });
    } catch (err) {
      toast.error(errorMessage(err, 'Could not share this right now.'));
    } finally {
      setSharing(false);
    }
  };

  const remove = async () => {
    setDeleting(true);
    try {
      const { data, error } = await supabase.rpc('delete_media', { p_media_ids: [item.id] });
      if (error) throw error;
      const paths = (data ?? []).flatMap((r: { storage_path: string | null; thumbnail_path: string | null }) => [r.storage_path, r.thumbnail_path]).filter(Boolean) as string[];
      if (paths.length) await supabase.storage.from('media').remove(paths);
      await invalidate('media_items', 'message_media', 'album_media', 'albums');
      toast.success('Deleted.');
      setConfirmDelete(false);
      onDeleted?.(item);
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const prevDisabled = index === 0;
  const nextDisabled = index === items.length - 1;

  return (
    <div role="dialog" aria-modal="true" aria-label={item.kind === 'video' ? 'Video viewer' : 'Photo viewer'} className="fixed inset-0 z-50 flex flex-col bg-ink/95 text-white animate-fade-in">
      <div className="flex items-center justify-between gap-2 px-4 py-3">
        <span className="text-sm text-white/80">
          {index + 1} of {items.length}
          {item.caption ? <span className="ml-2 hidden text-white/60 sm:inline">· {snippet(item.caption, 60)}</span> : null}
        </span>
        <div className="flex items-center gap-1">
          {item.kind === 'video' ? <BadgeKind kind="video" /> : null}
          <button onClick={download} className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-white/15" aria-label="Download">
            <Download className="h-5 w-5" />
          </button>
          <button onClick={shareToChat} disabled={sharing} className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-white/15 disabled:opacity-50" aria-label="Share in chat">
            <Send className="h-5 w-5" />
          </button>
          {canDelete?.(item) ? (
            <button onClick={() => setConfirmDelete(true)} className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-white/15" aria-label="Delete">
              <Trash2 className="h-5 w-5" />
            </button>
          ) : null}
          <button onClick={onClose} className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-white/15" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 pb-2 sm:px-14">
        {item.kind === 'image' ? (
          url ? <img src={url} alt={item.caption || 'Photo'} className="max-h-full max-w-full rounded-xl object-contain" /> : <Spinner className="h-8 w-8 text-white/70" />
        ) : url ? (
          <video key={item.id} src={url} controls autoPlay playsInline preload="metadata" className="max-h-full max-w-full rounded-xl bg-black" />
        ) : (
          <Spinner className="h-8 w-8 text-white/70" />
        )}
        {items.length > 1 ? (
          <>
            <button
              onClick={() => onNavigate?.(index - 1)}
              disabled={prevDisabled}
              className="absolute left-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 backdrop-blur transition hover:bg-white/25 disabled:opacity-30"
              aria-label="Previous"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              onClick={() => onNavigate?.(index + 1)}
              disabled={nextDisabled}
              className="absolute right-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 backdrop-blur transition hover:bg-white/25 disabled:opacity-30"
              aria-label="Next"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </>
        ) : null}
      </div>
      <div className="px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-2 text-center text-sm text-white/80">
        {item.caption ? <p className="mx-auto max-w-2xl text-[15px] text-white">{item.caption}</p> : null}
        <p className="mt-1 text-[13px] text-white/60">
          {formatBytes(item.size_bytes)}
          {item.width && item.height ? ` · ${item.width}×${item.height}` : ''}
          {item.duration_seconds ? ` · ${formatDuration(item.duration_seconds)}` : ''} · {longDate(item.created_at)}
        </p>
      </div>
      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent title="Delete this memory?" description="It will be removed from the gallery, albums and the chat for everyone. This cannot be undone." className="max-w-md">
          <div className="mt-6 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Keep it
            </Button>
            <Button variant="danger" className="bg-danger text-white hover:bg-danger/90" loading={deleting} onClick={remove}>
              Delete
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function BadgeKind({ kind }: { kind: MediaKind }) {
  return (
    <span className="mr-1 rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white/90">{kind}</span>
  );
}

/* ----------------------------------------------------------------- Upload */

type Entry = {
  id: string;
  file: File;
  previewUrl: string | null;
  caption: string;
  status: 'waiting' | 'uploading' | 'done' | 'error';
  progress: number;
  error?: string | undefined;
  item?: MediaItem;
};

export function UploadDialog({
  open,
  onOpenChange,
  context,
  albumId,
  onUploaded,
  initialFiles,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  context: 'gallery' | 'album';
  albumId?: string;
  onUploaded: (items: MediaItem[]) => void;
  initialFiles?: File[];
}) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const addFiles = (files: FileList | File[]) => {
    const next: Entry[] = [];
    for (const file of Array.from(files)) {
      const problem = isAllowedFile(file);
      next.push({
        id: crypto.randomUUID(),
        file,
        previewUrl: problem ? null : URL.createObjectURL(file),
        caption: '',
        status: 'waiting',
        progress: 0,
        error: problem ?? undefined,
      });
      if (problem) toast.error(`${file.name}: ${problem}`);
    }
    setEntries((current) => [...current, ...next]);
  };

  useEffect(() => {
    if (open && initialFiles?.length) {
      setEntries([]);
      addFiles(initialFiles);
    }
    if (!open) {
      setEntries([]);
      setBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const removeEntry = (id: string) => {
    setEntries((current) => {
      const entry = current.find((e) => e.id === id);
      if (entry?.previewUrl) URL.revokeObjectURL(entry.previewUrl);
      return current.filter((e) => e.id !== id);
    });
  };

  const patch = (id: string, changes: Partial<Entry>) => setEntries((current) => current.map((e) => (e.id === id ? { ...e, ...changes } : e)));

  const uploadAll = async () => {
    setBusy(true);
    const uploaded: MediaItem[] = [];
    const queue = entries.filter((e) => e.status === 'waiting' || e.status === 'error');
    // Counted here: `entries` still holds the pre-upload statuses when the uploads finish.
    let failedCount = 0;
    await Promise.all(
      queue.map(async (entry) => {
        patch(entry.id, { status: 'uploading', progress: 0, error: undefined });
        try {
          const item = await storeMedia({
            file: entry.file,
            context,
            caption: entry.caption,
            onProgress: (p) => patch(entry.id, { progress: p }),
          });
          if (albumId) {
            const { data: userData } = await supabase.auth.getUser();
            const { error } = await supabase.from('album_media').insert({ album_id: albumId, media_id: item.id, added_by: userData.user?.id });
            if (error) throw error;
          }
          patch(entry.id, { status: 'done', progress: 1, item });
          uploaded.push(item);
        } catch (err) {
          failedCount += 1;
          patch(entry.id, { status: 'error', progress: 0, error: err instanceof UploadError ? err.message : errorMessage(err, 'Upload failed.') });
        }
      }),
    );
    if (uploaded.length) await invalidate('media_items', ...(albumId ? (['album_media', 'albums'] as const) : []));
    setBusy(false);
    if (uploaded.length) onUploaded(uploaded);
    const failed = failedCount;
    if (queue.length && !failed) {
      toast.success(`${uploaded.length} ${uploaded.length === 1 ? 'memory' : 'memories'} shared ♡`);
      onOpenChange(false);
    } else if (uploaded.length) {
      toast.message('Some items could not be uploaded. You can retry them.');
    }
  };

  const pendingCount = entries.filter((e) => e.status !== 'done').length;
  const doneCount = entries.length - pendingCount;

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent title={context === 'album' ? 'Add to this album' : 'Share photos & videos'} description="Add a caption if you like — everyone in the space will see these." className="max-w-2xl">
        {entries.length === 0 ? (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="flex w-full flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed border-pink-deep bg-cream/50 px-6 py-12 text-center transition hover:border-rose hover:bg-pink/30"
          >
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-pink text-rose">
              <Upload className="h-6 w-6" />
            </span>
            <span className="font-display text-xl font-semibold text-ink">Choose photos or videos</span>
            <span className="text-sm text-muted">JPEG, PNG, WebP, GIF up to 20 MB · MP4, WebM, MOV up to 100 MB</span>
          </button>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {entries.map((entry) => (
              <div key={entry.id} className="space-y-2">
                <div className="relative aspect-square overflow-hidden rounded-2xl bg-pink/60">
                  {entry.previewUrl ? entry.file.type.startsWith('video/') ? (
                    <video src={entry.previewUrl} muted playsInline className="h-full w-full object-cover" />
                  ) : (
                    <img src={entry.previewUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center px-2 text-center text-[11px] text-danger">{entry.error}</div>
                  )}
                  {entry.status === 'uploading' ? (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-ink/60 text-white">
                      <Spinner className="h-6 w-6 text-white" />
                      <span className="text-xs font-semibold">{Math.round(entry.progress * 100)}%</span>
                    </div>
                  ) : null}
                  {entry.status === 'done' ? (
                    <div className="absolute inset-0 flex items-center justify-center bg-success/70 text-white">
                      <Check className="h-8 w-8" />
                    </div>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => removeEntry(entry.id)}
                    disabled={busy}
                    className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-white/90 text-ink shadow-soft transition hover:bg-white disabled:opacity-40"
                    aria-label="Remove"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <Input
                  value={entry.caption}
                  onChange={(e) => patch(entry.id, { caption: e.target.value.slice(0, MAX_CAPTION_LENGTH) })}
                  placeholder="Add a caption…"
                  className="h-10 rounded-xl text-sm"
                  disabled={busy || entry.status === 'done'}
                  maxLength={MAX_CAPTION_LENGTH}
                  aria-label="Caption"
                />
                {entry.status === 'error' && entry.error ? <p className="text-[12px] text-danger">{entry.error}</p> : null}
              </div>
            ))}
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={busy}
              className="flex aspect-square flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-pink-deep text-muted transition hover:border-rose hover:text-rose-ink disabled:opacity-40"
            >
              <Upload className="h-5 w-5" />
              <span className="text-[12px] font-semibold">Add more</span>
            </button>
          </div>
        )}
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime,.jpg,.jpeg,.png,.webp,.gif,.mp4,.webm,.mov"
          multiple
          className="hidden"
          onChange={(e: ChangeEvent<HTMLInputElement>) => {
            if (e.target.files?.length) addFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted">
            {entries.length ? `${doneCount} of ${entries.length} uploaded` : 'Nothing selected yet'}
          </p>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={uploadAll} loading={busy} disabled={!entries.some((e) => e.status !== 'done') || entries.some((e) => e.status === 'uploading')}>
              {doneCount > 0 ? 'Retry failed' : `Upload ${pendingCount}`}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function OfflineNotice({ onRetry }: { onRetry?: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-cream px-4 py-3 text-sm text-ink">
      <WifiOff className="h-4 w-4 text-muted" />
      <span className="flex-1">You appear to be offline. Changes will sync when you are back.</span>
      {onRetry ? <Button size="sm" variant="secondary" onClick={onRetry}>Retry</Button> : null}
    </div>
  );
}
