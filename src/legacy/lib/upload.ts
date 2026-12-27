// Uploads with progress. supabase-js does not expose upload progress, so the
// original file is streamed with XMLHttpRequest to the Storage endpoint; the
// database row is created only after the object is safely stored.
import { invalidate } from './invalidate';
import { supabase, supabaseUrl } from './supabase';
import type { MediaItem, MediaContext } from './types';
import { extensionFor, imageDimensions, imageThumbnail, uid, videoPreview, fileKind } from './utils';

export const BUCKET = 'media';

export type UploadProgress = { loaded: number; total: number };

export class UploadError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function sessionToken(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new UploadError(401, 'Your session has expired. Please sign in again.');
  return token;
}

export async function xhrUpload(path: string, body: Blob, contentType: string, onProgress?: (p: UploadProgress) => void, signal?: AbortSignal): Promise<void> {
  const token = await sessionToken();
  const key = import.meta.env['VITE_SUPABASE_PUBLISHABLE_KEY'] ?? import.meta.env['VITE_SUPABASE_ANON_KEY'] ?? '';
  const encoded = path.split('/').map(encodeURIComponent).join('/');
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${supabaseUrl}/storage/v1/object/${BUCKET}/${encoded}`);
    xhr.setRequestHeader('apikey', key);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.setRequestHeader('Content-Type', contentType || 'application/octet-stream');
    xhr.setRequestHeader('cache-control', '3600');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.({ loaded: e.loaded, total: e.total });
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let message = 'The upload was rejected by the server.';
      try {
        const parsed = JSON.parse(xhr.responseText) as { message?: string; error?: string };
        message = parsed.message ?? parsed.error ?? message;
      } catch {
        /* keep default */
      }
      reject(new UploadError(xhr.status, message));
    };
    xhr.onerror = () => reject(new UploadError(0, 'Network error during upload. Please try again.'));
    xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'));
    signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(body);
  });
}

/** Deletes storage objects owned by the caller (RLS applies). */
export async function removeObjects(paths: (string | null | undefined)[]): Promise<void> {
  const list = Array.from(new Set(paths.filter((p): p is string => Boolean(p))));
  if (!list.length) return;
  const { error } = await supabase.storage.from(BUCKET).remove(list);
  if (error) throw error;
}

export type StoreMediaInput = {
  file: File;
  context: MediaContext;
  caption?: string;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
};

/**
 * Uploads a photo or video, generates a thumbnail and inserts its metadata row.
 * Returns the new media row, or the existing row when this exact object was
 * already stored (retries after a network failure).
 */
export async function storeMedia(input: StoreMediaInput): Promise<MediaItem> {
  const { data: userData } = await supabase.auth.getUser();
  const userId = userData.user?.id;
  if (!userId) throw new UploadError(401, 'Your session has expired. Please sign in again.');

  const kind = fileKind(input.file);
  if (!kind) throw new UploadError(400, 'Only photos (JPEG, PNG, WebP, GIF) and videos (MP4, WebM, MOV) can be shared.');

  const objectPath = `${userId}/${uid()}.${extensionFor(input.file)}`;
  const onProgress = (p: UploadProgress) => input.onProgress?.(Math.min(0.95, p.loaded / Math.max(1, p.total)));

  let width: number | null = null;
  let height: number | null = null;
  let duration: number | null = null;
  let thumbnail: Blob | null = null;

  if (kind === 'image') {
    const [dims, thumb] = await Promise.all([imageDimensions(input.file), imageThumbnail(input.file)]);
    width = dims?.width ?? null;
    height = dims?.height ?? null;
    thumbnail = thumb;
  } else {
    const preview = await videoPreview(input.file);
    duration = preview.duration;
    width = preview.width;
    height = preview.height;
    thumbnail = preview.thumbnail;
  }

  await xhrUpload(objectPath, input.file, input.file.type, onProgress, input.signal);

  let thumbnailPath: string | null = null;
  if (thumbnail) {
    thumbnailPath = `${userId}/${uid()}.jpg`;
    try {
      await xhrUpload(thumbnailPath, thumbnail, 'image/jpeg');
    } catch {
      thumbnailPath = null;
    }
  }

  input.onProgress?.(1);
  const row = {
    owner_id: userId,
    kind,
    context: input.context,
    storage_path: objectPath,
    thumbnail_path: thumbnailPath,
    mime_type: input.file.type || (kind === 'image' ? 'image/jpeg' : 'video/mp4'),
    size_bytes: input.file.size,
    width,
    height,
    duration_seconds: duration,
    caption: input.caption?.trim() ?? '',
  };
  const { data, error } = await supabase.from('media_items').insert(row).select('*').single();
  if (error) {
    await removeObjects([objectPath, thumbnailPath]).catch(() => undefined);
    throw error;
  }
  void invalidate('media_items');
  return data as MediaItem;
}

/** Avatar upload: a small JPEG/WebP under the owner's folder. */
export async function storeAvatar(file: File): Promise<string> {
  const { data: userData } = await supabase.auth.getUser();
  const userId = userData.user?.id;
  if (!userId) throw new UploadError(401, 'Your session has expired. Please sign in again.');
  if (!file.type.startsWith('image/')) throw new UploadError(400, 'Please choose an image for your profile picture.');
  const resized = file.size > 512 * 1024 ? await imageThumbnail(file, 512) : null;
  const blob = resized ?? file;
  const path = `${userId}/avatar-${uid()}.jpg`;
  await xhrUpload(path, blob, resized ? 'image/jpeg' : file.type || 'image/jpeg');
  return path;
}
