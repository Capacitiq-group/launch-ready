// Home dashboard: a calm overview of what has happened in the space.
import { useMemo, useState } from 'react';
import { Link } from '@/legacy/router-compat';
import { ArrowRight, Film, Heart, Images, MessageCircle, Search, Sparkles } from 'lucide-react';
import { useData, useLatestMessages } from '../lib/data';
import { useSignedUrls } from '../lib/signed-urls';
import { Avatar, AvatarStack, Card, SectionTitle } from '../components/ui';
import { Lightbox, MediaTile } from '../components/media';
import type { MediaItem } from '../lib/types';
import { cx, firstWord, shortDate, snippet } from '../lib/utils';

export function HomePage() {
  const { me, members, memberById, mediaItems, albums, mediaById, unreadMessages } = useData();
  const latest = useLatestMessages(6);
  const [lightbox, setLightbox] = useState<{ items: MediaItem[]; index: number } | null>(null);

  const photos = useMemo(() => mediaItems.filter((i) => i.kind === 'image').slice(0, 8), [mediaItems]);
  const videos = useMemo(() => mediaItems.filter((i) => i.kind === 'video').slice(0, 4), [mediaItems]);
  const recentAlbums = useMemo(() => albums.slice(0, 3), [albums]);
  const paths = useMemo(() => [...photos, ...videos].map((i) => i.thumbnail_path ?? i.storage_path), [photos, videos]);
  const urls = useSignedUrls(paths);
  const firstName = me ? firstWord(me.display_name) : 'there';

  const open = (list: MediaItem[], item: MediaItem) => setLightbox({ items: list, index: list.findIndex((i) => i.id === item.id) });

  return (
    <div className="space-y-8">
      {/* Welcome */}
      <Card className="relative overflow-hidden border-0 bg-gradient-to-br from-pink via-cream to-lavender p-6 sm:p-8">
        <Heart className="pointer-events-none absolute -right-6 -top-6 h-40 w-40 fill-white/40 text-white/40" />
        <div className="relative flex flex-wrap items-center justify-between gap-6">
          <div>
            <p className="text-[13px] font-semibold uppercase tracking-[0.14em] text-rose-ink">Our Little Space ♡</p>
            <h1 className="mt-2 font-display text-[34px] font-semibold leading-tight text-ink sm:text-[40px]">
              Hi {firstName} <span className="text-rose">♡</span>
            </h1>
            <p className="mt-2 max-w-md text-[15px] leading-relaxed text-muted">A little corner of the internet, just for us. {unreadMessages > 0 ? `You have ${unreadMessages} new ${unreadMessages === 1 ? 'message' : 'messages'} waiting.` : 'You are all caught up.'}</p>
          </div>
          <div className="flex items-center gap-4">
            <div className="text-right">
              <AvatarStack members={members} size={44} />
              <p className="mt-2 text-[12px] font-semibold text-muted">
                {members.length} of 3 · {members.map((m) => m.display_name.split(' ')[0]).join(' · ')}
              </p>
            </div>
            <Link to="/chat" className={cx('inline-flex h-12 items-center gap-2 rounded-full px-5 text-[15px] font-semibold text-white shadow-lift transition hover:scale-[1.02]', 'bg-rose hover:bg-rose-deep')}>
              <MessageCircle className="h-4 w-4" /> Open chat
              {unreadMessages > 0 ? <span className="rounded-full bg-white/25 px-2 py-0.5 text-[12px]">{unreadMessages}</span> : null}
            </Link>
          </div>
        </div>
      </Card>

      {/* Quick access */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { to: '/chat', label: 'Chat', icon: MessageCircle, tone: 'bg-pink text-rose-ink' },
          { to: '/media', label: 'Media', icon: Images, tone: 'bg-lavender text-ink' },
          { to: '/memories', label: 'Memories', icon: Sparkles, tone: 'bg-cream text-ink' },
          { to: '/search', label: 'Search', icon: Search, tone: 'bg-white text-ink border border-pink/60' },
        ].map((q) => (
          <Link key={q.to} to={q.to} className={cx('flex items-center gap-3 rounded-2xl px-4 py-3.5 shadow-soft transition hover:-translate-y-0.5', q.tone)}>
            <q.icon className="h-5 w-5" />
            <span className="font-semibold">{q.label}</span>
          </Link>
        ))}
      </div>

      {/* Recent messages */}
      <section>
        <SectionTitle
          title="Recent messages"
          subtitle={latest.length ? 'What has been said lately' : 'Nothing yet — say hello'}
          action={
            <Link to="/chat" className="inline-flex items-center gap-1 text-sm font-semibold text-rose-ink hover:underline">
              Open chat <ArrowRight className="h-4 w-4" />
            </Link>
          }
        />
        {latest.length === 0 ? (
          <Card className="p-8 text-center text-sm text-muted">The conversation is waiting for its first message.</Card>
        ) : (
          <Card className="divide-y divide-pink/50">
            {latest.map((m) => (
              <Link key={m.id} to={m.user_id === me?.user_id ? '/chat' : `/chat?message=${m.id}`} className="flex items-center gap-3 px-4 py-3 transition hover:bg-cream/60">
                <Avatar member={memberById[m.user_id]} size={38} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] text-ink">
                    <span className="font-semibold">{memberById[m.user_id]?.display_name ?? 'Someone'}</span>
                    <span className="text-muted"> · {m.deleted_at ? 'Deleted message' : snippet(m.body, 70) || 'Shared a photo or video'}</span>
                  </p>
                </div>
                <span className="shrink-0 text-[12px] text-muted">{shortDate(m.created_at)}</span>
              </Link>
            ))}
          </Card>
        )}
      </section>

      {/* Latest photos */}
      <section>
        <SectionTitle
          title="Latest photos"
          action={
            photos.length ? (
              <Link to="/media" className="inline-flex items-center gap-1 text-sm font-semibold text-rose-ink hover:underline">
                All media <ArrowRight className="h-4 w-4" />
              </Link>
            ) : undefined
          }
        />
        {photos.length === 0 ? (
          <Card className="p-8 text-center text-sm text-muted">No photos yet. Share one from the Media page or straight in the chat.</Card>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {photos.map((item) => (
              <MediaTile key={item.id} item={item} url={urls[item.thumbnail_path ?? item.storage_path]} onClick={() => open(photos, item)} />
            ))}
          </div>
        )}
      </section>

      {/* Videos + albums */}
      <div className="grid gap-8 lg:grid-cols-2">
        <section>
          <SectionTitle
            title="Recent videos"
            action={
              videos.length ? (
                <Link to="/media?tab=videos" className="inline-flex items-center gap-1 text-sm font-semibold text-rose-ink hover:underline">
                  All videos <ArrowRight className="h-4 w-4" />
                </Link>
              ) : undefined
            }
          />
          {videos.length === 0 ? (
            <Card className="flex items-center gap-3 p-6 text-sm text-muted">
              <Film className="h-5 w-5 text-rose" /> No videos yet — share a short clip and it plays right here.
            </Card>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {videos.map((item) => (
                <MediaTile key={item.id} item={item} url={urls[item.thumbnail_path ?? item.storage_path]} onClick={() => open(videos, item)} />
              ))}
            </div>
          )}
        </section>
        <section>
          <SectionTitle
            title="Recently updated albums"
            action={
              albums.length ? (
                <Link to="/memories?tab=albums" className="inline-flex items-center gap-1 text-sm font-semibold text-rose-ink hover:underline">
                  All albums <ArrowRight className="h-4 w-4" />
                </Link>
              ) : undefined
            }
          />
          {recentAlbums.length === 0 ? (
            <Card className="flex items-center gap-3 p-6 text-sm text-muted">
              <Images className="h-5 w-5 text-rose" /> No albums yet. Create one in Memories to gather photos around a moment.
            </Card>
          ) : (
            <div className="space-y-3">
              {recentAlbums.map((album) => (
                <Link key={album.id} to={`/memories/albums/${album.id}`} className="flex items-center gap-4 rounded-2xl border border-white/70 bg-white/80 p-3 shadow-card transition hover:-translate-y-0.5 hover:shadow-lift">
                  <AlbumThumb cover={album.cover_media_id ? mediaById[album.cover_media_id] : undefined} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-display text-[20px] font-semibold text-ink">{album.title}</p>
                    <p className="truncate text-sm text-muted">
                      {album.media_count} {album.media_count === 1 ? 'item' : 'items'} · {memberById[album.created_by]?.display_name ?? 'Someone'} · {shortDate(album.updated_at)}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>

      <Lightbox items={lightbox?.items ?? []} index={lightbox?.index ?? null} onClose={() => setLightbox(null)} onNavigate={(index) => setLightbox((c) => (c ? { ...c, index } : c))} />
    </div>
  );
}

function AlbumThumb({ cover }: { cover?: MediaItem | undefined }) {
  const path = cover?.thumbnail_path ?? cover?.storage_path ?? '';
  const url = useSignedUrls(path ? [path] : [])[path];
  return (
    <div className="h-16 w-20 shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-pink to-lavender">
      {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : <Images className="m-auto mt-5 h-6 w-6 text-rose/50" />}
    </div>
  );
}
