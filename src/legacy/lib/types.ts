// Row types mirroring supabase/migrations/0001_init.sql (the database is the contract).

export type Role = 'admin' | 'member';

export type Member = {
  user_id: string;
  display_name: string;
  avatar_path: string | null;
  role: Role;
  created_at: string;
  updated_at: string;
};

export type Message = {
  id: string;
  client_ref: string | null;
  user_id: string;
  body: string;
  reply_to_id: string | null;
  edited_at: string | null;
  deleted_at: string | null;
  created_at: string;
};

export type MediaKind = 'image' | 'video';
export type MediaContext = 'chat' | 'gallery' | 'album';

export type MediaItem = {
  id: string;
  owner_id: string;
  kind: MediaKind;
  context: MediaContext;
  storage_path: string;
  thumbnail_path: string | null;
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  duration_seconds: number | null;
  caption: string;
  created_at: string;
};

export type MessageMedia = { message_id: string; media_id: string; position: number };
export type Reaction = { message_id: string; user_id: string; emoji: string; created_at: string };
export type ReadState = { user_id: string; last_read_at: string; last_message_id: string | null; updated_at: string };

export type Album = {
  id: string;
  title: string;
  description: string;
  cover_media_id: string | null;
  media_count: number;
  created_by: string;
  created_at: string;
  updated_at: string;
};

export type AlbumMedia = { album_id: string; media_id: string; added_by: string; added_at: string };

export type Preferences = {
  user_id: string;
  notify_messages: boolean;
  notify_replies: boolean;
  notify_reactions: boolean;
  notify_media: boolean;
  notify_albums: boolean;
  sound_enabled: boolean;
  desktop_notifications: boolean;
  updated_at: string;
};

export type NotificationType = 'message' | 'reply' | 'reaction' | 'media' | 'album';

export type NotificationRow = {
  id: string;
  user_id: string;
  type: NotificationType;
  actor_id: string | null;
  message_id: string | null;
  media_id: string | null;
  album_id: string | null;
  emoji: string | null;
  preview: string;
  created_at: string;
  read_at: string | null;
};

export type Invitation = {
  id: string;
  email: string;
  display_name: string;
  role: Role;
  invited_by: string | null;
  status: 'pending' | 'accepted';
  created_at: string;
  accepted_at: string | null;
};

/** Shape returned by the Edge Functions. */
export type FunctionError = { code: string; message: string };

export const MAX_MEMBERS = 3;
export const MAX_MESSAGE_LENGTH = 4000;
export const MAX_CAPTION_LENGTH = 500;
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
export const ALLOWED_VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];
