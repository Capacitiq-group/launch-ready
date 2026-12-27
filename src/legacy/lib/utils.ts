import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { format, isToday, isYesterday, isSameDay } from 'date-fns';
import type { MediaKind } from './types';

export function cx(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export function timeLabel(iso: string): string {
  return format(new Date(iso), 'HH:mm');
}

/** "Today", "Yesterday" or "Monday, 3 March 2026". */
export function dayLabel(iso: string): string {
  const d = new Date(iso);
  if (isToday(d)) return 'Today';
  if (isYesterday(d)) return 'Yesterday';
  return format(d, 'EEEE, d MMMM yyyy');
}

export function shortDate(iso: string): string {
  const d = new Date(iso);
  if (isToday(d)) return format(d, 'HH:mm');
  if (isSameDay(d, new Date(Date.now() - 86400000))) return 'Yesterday';
  return format(d, 'd MMM yyyy');
}

export function longDate(iso: string): string {
  return format(new Date(iso), "d MMMM yyyy 'at' HH:mm");
}

export function monthKey(iso: string): string {
  return format(new Date(iso), 'yyyy-MM');
}

export function monthLabel(key: string): string {
  return format(new Date(`${key}-01T12:00:00`), 'MMMM yyyy');
}

export function relativeDayLabel(iso: string): string {
  return format(new Date(iso), 'd MMM');
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(bytes > 100 * 1024 * 1024 ? 0 : 1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatDuration(seconds: number | null | undefined): string | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return null;
  const total = Math.round(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function snippet(text: string, max = 80): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export function fileKind(file: File): MediaKind | null {
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('video/')) return 'video';
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext)) return 'image';
  if (['mp4', 'webm', 'mov', 'm4v'].includes(ext)) return 'video';
  return null;
}

export function extensionFor(file: File): string {
  const ext = file.name.split('.').pop()?.toLowerCase();
  if (ext && /^[a-z0-9]{2,5}$/.test(ext)) return ext;
  if (file.type === 'image/jpeg') return 'jpg';
  if (file.type === 'video/quicktime') return 'mov';
  return file.type.split('/')[1] ?? 'bin';
}

/** Export a canvas to a JPEG blob. */
export function canvasToBlob(canvas: HTMLCanvasElement, quality = 0.82): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not create thumbnail'))), 'image/jpeg', quality);
  });
}

/** Draws an image file onto a canvas no wider than `maxSize`. */
export async function imageThumbnail(file: Blob, maxSize = 640): Promise<Blob | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    return await canvasToBlob(canvas);
  } catch {
    return null;
  }
}

export function imageDimensions(file: Blob): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      resolve(null);
      URL.revokeObjectURL(url);
    };
    img.src = url;
  });
}

/** Grabs a frame from a video file plus its duration. */
export function videoPreview(file: Blob): Promise<{ thumbnail: Blob | null; duration: number | null; width: number | null; height: number | null }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';
    const finish = (thumbnail: Blob | null, duration: number | null) => {
      URL.revokeObjectURL(url);
      resolve({ thumbnail, duration, width: video.videoWidth || null, height: video.videoHeight || null });
    };
    const timer = window.setTimeout(() => finish(null, Number.isFinite(video.duration) ? video.duration : null), 8000);
    video.onerror = () => {
      window.clearTimeout(timer);
      finish(null, null);
    };
    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null;
      const seekTo = duration ? Math.min(1, duration / 2) : 0;
      try {
        video.currentTime = seekTo;
      } catch {
        window.clearTimeout(timer);
        finish(null, duration);
      }
      video.onseeked = async () => {
        window.clearTimeout(timer);
        try {
          const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
          canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) return finish(null, duration);
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          finish(await canvasToBlob(canvas), duration);
        } catch {
          finish(null, duration);
        }
      };
    };
    video.src = url;
  });
}

export function errorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (err && typeof err === 'object') {
    const e = err as { message?: unknown; msg?: unknown; error_description?: unknown; code?: unknown };
    const msg = e.message ?? e.msg ?? e.error_description;
    if (typeof msg === 'string' && msg.trim()) return humanize(msg);
    if (typeof e.code === 'string' && e.code) return humanize(e.code.replaceAll('_', ' '));
  }
  if (typeof err === 'string' && err.trim()) return humanize(err);
  return fallback;
}

function humanize(message: string): string {
  const clean = message.replace(/^PostgrestError:\s*/i, '').replace(/^AuthApiError:\s*/i, '').trim();
  const map: Record<string, string> = {
    'Invalid login credentials': 'That email and password combination does not match.',
    'Email not confirmed': 'This account has not finished setting up yet.',
    'Failed to fetch': 'Network error. Check your connection and try again.',
    'Network request failed': 'Network error. Check your connection and try again.',
  };
  const base = clean.replace(/[.]$/, '');
  if (map[base]) return map[base];
  if (/database error saving new user/i.test(clean)) return 'This space is private. An invitation is required to join.';
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

export function isOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine;
}

export function firstWord(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}

export function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}
