// Private media is only ever shown through short-lived signed URLs. URLs are
// cached in memory and refreshed shortly before they expire so a grid of a few
// hundred photos does not trigger a request per tile per render.
import { useEffect, useState } from 'react';
import { supabase } from './supabase';

const TTL_SECONDS = 3600;
const SAFETY_MS = 5 * 60 * 1000;

type Entry = { url: string; expiresAt: number };
const cache = new Map<string, Entry>();
const inflight = new Map<string, Promise<string | null>>();
const listeners = new Map<string, Set<() => void>>();

function notify(path: string) {
  listeners.get(path)?.forEach((fn) => fn());
}

function remember(path: string, url: string) {
  cache.set(path, { url, expiresAt: Date.now() + TTL_SECONDS * 1000 - SAFETY_MS });
  notify(path);
}

export function peekSignedUrl(path: string): string | null {
  const entry = cache.get(path);
  return entry && entry.expiresAt > Date.now() ? entry.url : null;
}

export async function getSignedUrl(path: string, download?: string): Promise<string | null> {
  const existing = peekSignedUrl(path);
  if (existing && !download) return existing;
  const running = inflight.get(path);
  if (running && !download) return running;
  const promise = supabase.storage
    .from('media')
    .createSignedUrl(path, download ? 120 : TTL_SECONDS, download ? { download } : undefined)
    .then(({ data, error }) => {
      if (error || !data.signedUrl) return null;
      if (!download) remember(path, data.signedUrl);
      return data.signedUrl as string;
    })
    .catch(() => null)
    .finally(() => inflight.delete(path));
  if (!download) inflight.set(path, promise);
  return promise;
}

/** Signs many paths in one request and fills the cache. */
export async function prefetchSignedUrls(paths: string[]): Promise<void> {
  const missing = Array.from(new Set(paths.filter((p) => p && !peekSignedUrl(p))));
  if (!missing.length) return;
  for (let i = 0; i < missing.length; i += 50) {
    const chunk = missing.slice(i, i + 50);
    const { data } = await supabase.storage.from('media').createSignedUrls(chunk, TTL_SECONDS).catch(() => ({ data: null }));
    if (!data) {
      // Fall back to single signing so one bad path doesn't block the batch.
      await Promise.allSettled(chunk.map((p) => getSignedUrl(p)));
      continue;
    }
    for (const item of data) {
      if (item.path && item.signedUrl) remember(item.path, item.signedUrl);
    }
  }
}

export function subscribeSignedUrl(path: string, fn: () => void): () => void {
  if (!listeners.has(path)) listeners.set(path, new Set());
  listeners.get(path)!.add(fn);
  return () => {
    listeners.get(path)?.delete(fn);
  };
}

/** Signed URL for one object (null while loading or when unavailable). */
export function useSignedUrl(path: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(() => (path ? peekSignedUrl(path) : null));
  useEffect(() => {
    let alive = true;
    if (!path) {
      setUrl(null);
      return;
    }
    setUrl(peekSignedUrl(path));
    const unsubscribe = subscribeSignedUrl(path, () => {
      if (alive) setUrl(peekSignedUrl(path));
    });
    if (!peekSignedUrl(path)) {
      getSignedUrl(path).then((value) => {
        if (alive && value) setUrl(value);
      });
    }
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [path]);
  return url;
}

export function useSignedUrls(paths: string[]): Record<string, string> {
  const key = paths.join('|');
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    let alive = true;
    const list = Array.from(new Set(paths.filter(Boolean)));
    const current: Record<string, string> = {};
    for (const p of list) {
      const u = peekSignedUrl(p);
      if (u) current[p] = u;
    }
    setUrls(current);
    const unsubscribers = list.map((p) =>
      subscribeSignedUrl(p, () => {
        const u = peekSignedUrl(p);
        if (alive && u) setUrls((prev) => (prev[p] === u ? prev : { ...prev, [p]: u }));
      }),
    );
    prefetchSignedUrls(list).then(() => {
      if (!alive) return;
      setUrls((prev) => {
        const next = { ...prev };
        for (const p of list) {
          const u = peekSignedUrl(p);
          if (u) next[p] = u;
        }
        return next;
      });
    });
    return () => {
      alive = false;
      unsubscribers.forEach((u) => u());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return urls;
}

export function clearSignedUrlCache() {
  cache.clear();
  listeners.forEach((set) => set.forEach((fn) => fn()));
}
