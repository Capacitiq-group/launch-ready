// Shared gallery: every photo and video in the space, newest first.
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from '@/legacy/router-compat';
import { Upload } from 'lucide-react';
import { useData } from '../lib/data';
import { Button, PageTitle, Segmented } from '../components/ui';
import { Lightbox, MediaGrid, UploadDialog } from '../components/media';
import type { MediaItem } from '../lib/types';
import { monthKey, monthLabel } from '../lib/utils';

type Filter = 'all' | 'photos' | 'videos';

export function MediaPage() {
  const { mediaItems, me } = useData();
  const [params, setParams] = useSearchParams();
  const filter = (params.get('tab') as Filter | null) ?? 'all';
  const [uploadOpen, setUploadOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const filtered = useMemo(
    () => mediaItems.filter((item) => (filter === 'photos' ? item.kind === 'image' : filter === 'videos' ? item.kind === 'video' : true)),
    [mediaItems, filter],
  );

  const grouped = useMemo(() => {
    const groups: { key: string; items: MediaItem[] }[] = [];
    for (const item of filtered) {
      const key = monthKey(item.created_at);
      const last = groups[groups.length - 1];
      if (last && last.key === key) last.items.push(item);
      else groups.push({ key, items: [item] });
    }
    return groups;
  }, [filtered]);

  // /media?item=<id> (from a notification) opens that item directly.
  useEffect(() => {
    const id = params.get('item');
    if (!id) return;
    const index = filtered.findIndex((i) => i.id === id);
    if (index < 0) return;
    setLightboxIndex(index);
    const next = new URLSearchParams(params);
    next.delete('item');
    setParams(next, { replace: true });
  }, [params, filtered, setParams]);

  const setFilter = (value: Filter) => {
    const next = new URLSearchParams(params);
    if (value === 'all') next.delete('tab');
    else next.set('tab', value);
    setParams(next, { replace: true });
  };

  return (
    <div>
      <PageTitle title="Media" subtitle="Every photo and video shared in the space, newest first.">
        <Button onClick={() => setUploadOpen(true)}>
          <Upload className="h-4 w-4" /> Upload
        </Button>
      </PageTitle>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <Segmented
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All', count: mediaItems.length },
            { value: 'photos', label: 'Photos', count: mediaItems.filter((i) => i.kind === 'image').length },
            { value: 'videos', label: 'Videos', count: mediaItems.filter((i) => i.kind === 'video').length },
          ]}
        />
        <p className="text-sm text-muted">{filtered.length} items</p>
      </div>

      {filtered.length === 0 ? (
        <MediaGrid
          items={[]}
          emptyTitle={filter === 'videos' ? 'No videos yet' : filter === 'photos' ? 'No photos yet' : 'No photos or videos yet'}
          emptyDescription="Upload something from your phone or computer — it appears here for everyone instantly."
          emptyAction={
            <Button onClick={() => setUploadOpen(true)}>
              <Upload className="h-4 w-4" /> Upload the first one
            </Button>
          }
        />
      ) : (
        <div className="space-y-8">
          {grouped.map((group) => (
            <section key={group.key}>
              <h2 className="mb-3 flex items-center gap-2 font-display text-lg font-semibold text-ink">
                {monthLabel(group.key)}
                <span className="text-sm font-normal text-muted">{group.items.length}</span>
              </h2>
              <MediaGrid items={group.items} onOpen={(item) => setLightboxIndex(filtered.findIndex((i) => i.id === item.id))} columns="grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5" />
            </section>
          ))}
        </div>
      )}

      <UploadDialog open={uploadOpen} onOpenChange={setUploadOpen} context="gallery" onUploaded={() => undefined} />
      <Lightbox items={filtered} index={lightboxIndex} onClose={() => setLightboxIndex(null)} onNavigate={setLightboxIndex} canDelete={(item) => item.owner_id === me?.user_id} />
    </div>
  );
}
