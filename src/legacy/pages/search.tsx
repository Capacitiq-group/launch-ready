// Search through everything ever written, filtered by member and date.
import { useMemo, useState, type FormEvent } from 'react';
import { Link } from '@/legacy/router-compat';
import { Image as ImageIcon, MessageSquare, Search as SearchIcon, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useData } from '../lib/data';
import { useSignedUrls } from '../lib/signed-urls';
import { Avatar, Button, Card, EmptyState, ErrorBanner, Input, PageTitle, Spinner } from '../components/ui';
import { Lightbox } from '../components/media';
import type { MediaItem, Message } from '../lib/types';
import { errorMessage, longDate, snippet } from '../lib/utils';

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export function SearchPage() {
  const { members, memberById } = useData();
  const [query, setQuery] = useState('');
  const [memberId, setMemberId] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [results, setResults] = useState<Message[]>([]);
  const [mediaResults, setMediaResults] = useState<MediaItem[]>([]);
  const [searched, setSearched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{ items: MediaItem[]; index: number } | null>(null);

  const mediaPaths = useMemo(() => mediaResults.map((m) => m.thumbnail_path ?? m.storage_path), [mediaResults]);
  const mediaUrls = useSignedUrls(mediaPaths);

  const run = async (e?: FormEvent) => {
    e?.preventDefault();
    const term = query.trim();
    if (!term) return;
    setBusy(true);
    setError(null);
    try {
      const pattern = `*${escapeLike(term)}*`;
      let messages = supabase.from('messages').select('*').ilike('body', pattern).is('deleted_at', null).order('created_at', { ascending: false }).limit(100);
      if (memberId !== 'all') messages = messages.eq('user_id', memberId);
      // "2026-12-27T00:00:00" (no Z) is parsed as local time, then sent as UTC,
      // so the range matches the member's own calendar day.
      if (from) messages = messages.gte('created_at', new Date(`${from}T00:00:00`).toISOString());
      if (to) messages = messages.lte('created_at', new Date(`${to}T23:59:59.999`).toISOString());
      const [{ data, error: messageError }, { data: media, error: mediaError }] = await Promise.all([messages, supabase.from('media_items').select('*').ilike('caption', pattern).order('created_at', { ascending: false }).limit(60)]);
      if (messageError) throw messageError;
      if (mediaError) throw mediaError;
      setResults((data ?? []) as Message[]);
      setMediaResults((media ?? []) as MediaItem[]);
      setSearched(true);
    } catch (err) {
      setError(errorMessage(err, 'Search is not available right now.'));
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    setQuery('');
    setMemberId('all');
    setFrom('');
    setTo('');
    setResults([]);
    setMediaResults([]);
    setSearched(false);
    setError(null);
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageTitle title="Search" subtitle="Find a message, a phrase or a caption. Filter by who wrote it and when." />
      <Card className="p-5 sm:p-6">
        <form onSubmit={run} className="space-y-4">
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Try a word or a phrase…" className="pl-11" autoFocus />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-semibold text-muted">From</span>
              <select value={memberId} onChange={(e) => setMemberId(e.target.value)} className="h-11 w-full rounded-2xl border border-line bg-white px-3 text-[15px] text-ink shadow-[0_1px_2px_rgba(64,55,64,0.04)] focus:border-rose/60 focus:outline-none focus:ring-4 focus:ring-rose/15">
                <option value="all">Anyone</option>
                {members.map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {m.display_name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-semibold text-muted">From date</span>
              <Input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-semibold text-muted">To date</span>
              <Input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" loading={busy} disabled={!query.trim()}>
              <SearchIcon className="h-4 w-4" /> Search
            </Button>
            {searched || query ? (
              <Button type="button" variant="ghost" onClick={reset}>
                <X className="h-4 w-4" /> Clear
              </Button>
            ) : null}
          </div>
        </form>
      </Card>

      {error ? (
        <div className="mt-4">
          <ErrorBanner message={error} onRetry={() => void run()} />
        </div>
      ) : busy ? (
        <div className="mt-10 flex justify-center">
          <Spinner />
        </div>
      ) : searched ? (
        <div className="mt-6 space-y-8">
          <section>
            <h2 className="mb-3 font-display text-xl font-semibold text-ink">Messages ({results.length})</h2>
            {results.length === 0 ? (
              <p className="rounded-2xl bg-cream/60 px-4 py-6 text-center text-sm text-muted">No messages match “{query.trim()}”{memberId !== 'all' ? ` from ${memberById[memberId]?.display_name ?? 'that member'}` : ''}.</p>
            ) : (
              <ul className="space-y-2">
                {results.map((m) => (
                  <li key={m.id}>
                    <Link to={`/chat?message=${m.id}`} className="flex items-start gap-3 rounded-2xl border border-transparent bg-white/70 px-4 py-3 transition hover:border-pink hover:bg-white">
                      <Avatar member={memberById[m.user_id]} size={36} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
                          <span className="font-semibold text-ink">{memberById[m.user_id]?.display_name ?? 'Someone'}</span>
                          <span className="text-[12px] text-muted">{longDate(m.created_at)}</span>
                          {m.edited_at ? <span className="text-[12px] italic text-muted">edited</span> : null}
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-[15px] leading-relaxed text-ink">
                          <Highlight text={m.body} term={query.trim()} />
                        </p>
                      </div>
                      <MessageSquare className="mt-1 h-4 w-4 shrink-0 text-rose" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {mediaResults.length ? (
            <section>
              <h2 className="mb-3 font-display text-xl font-semibold text-ink">Photos & videos with matching captions ({mediaResults.length})</h2>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {mediaResults.map((item, index) => {
                  const path = item.thumbnail_path ?? item.storage_path;
                  return (
                    <li key={item.id}>
                      <button onClick={() => setLightbox({ items: mediaResults, index })} className="group relative aspect-square overflow-hidden rounded-2xl bg-pink/60 text-left">
                        {mediaUrls[path] ? <img src={mediaUrls[path]} alt={item.caption} className="h-full w-full object-cover" /> : <ImageIcon className="m-auto h-8 w-8 text-rose/60" />}
                        {item.caption ? <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-ink/80 to-transparent px-2 pb-1.5 pt-6 text-[12px] text-white">{item.caption}</span> : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
          {results.length === 0 && mediaResults.length === 0 ? <p className="text-center text-sm text-muted">Nothing found. Try fewer words or a wider date range.</p> : null}
        </div>
      ) : (
        <div className="mt-6">
          <EmptyState icon={<SearchIcon className="h-6 w-6" />} title="Search the space" description="Search words or phrases from any of the three of you, narrow it down by member, or pick a date range." />
        </div>
      )}
      <Lightbox items={lightbox?.items ?? []} index={lightbox?.index ?? null} onClose={() => setLightbox(null)} onNavigate={(index) => setLightbox((c) => (c ? { ...c, index } : c))} />
    </div>
  );
}

function Highlight({ text, term }: { text: string; term: string }) {
  const index = text.toLowerCase().indexOf(term.toLowerCase());
  if (!term || index < 0) return <>{snippet(text, 160)}</>;
  return (
    <>
      {text.slice(Math.max(0, index - 60), index)}
      <mark className="rounded bg-pink px-0.5 text-ink">{text.slice(index, index + term.length)}</mark>
      {text.slice(index + term.length, index + term.length + 100)}
    </>
  );
}
