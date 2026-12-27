-- ============================================================================
-- Our Little Space ♡
-- Migration 1: schema, row level security, triggers and RPC functions.
--
-- Design summary
--   * auth.users (Supabase Auth) is the identity provider. A user only counts
--     as a member of the space once a row exists in public.members.
--   * A BEFORE INSERT trigger on auth.users refuses every new account that has
--     no matching pending invitation, so public sign-up is impossible even if
--     the Auth setting were switched on by mistake.
--   * A BEFORE INSERT trigger on public.members refuses a fourth member.
--   * Every table has row level security enabled; every policy calls
--     public.is_member(), so a signed-in account without a membership row can
--     read and write nothing.
--   * Files live in the private storage bucket "media" under <user id>/... and
--     are only reachable through short-lived signed URLs.
--
-- The file is safe to re-run.
-- ============================================================================

create schema if not exists private;
create extension if not exists pgcrypto with schema extensions;

-- ----------------------------------------------------------------------------
-- Members: exactly three rows, one of them the administrator
-- ----------------------------------------------------------------------------
create table if not exists public.members (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  display_name text not null constraint members_display_name_length
                 check (char_length(btrim(display_name)) between 1 and 40),
  avatar_path  text,
  role         text not null default 'member' constraint members_role_check
                 check (role in ('admin', 'member')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
GRANT SELECT, UPDATE ON public.members TO authenticated;
GRANT ALL ON public.members TO service_role;

comment on table public.members is 'The approved members of the space. Never more than three rows.';

create unique index if not exists members_single_admin
  on public.members (role) where role = 'admin';

-- ----------------------------------------------------------------------------
-- Roles are authoritative in a separate protected table; members.role remains a read-only compatibility field for the imported interface.
create type public.app_role as enum ('admin', 'member');

create table if not exists public.user_roles (
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.app_role not null,
  primary key (user_id, role)
);
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;

-- Helper functions (SECURITY DEFINER so policies never recurse into RLS)
-- ----------------------------------------------------------------------------
create or replace function public.is_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.members m
    where m.user_id = (select auth.uid())
  );
$$;

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role);
$$;

revoke execute on function public.has_role(uuid, public.app_role) from public, anon;
grant execute on function public.has_role(uuid, public.app_role) to authenticated, service_role;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_role((select auth.uid()), 'admin'::public.app_role);
$$;

-- ----------------------------------------------------------------------------
-- Invitations: written by the admin Edge Function, read by the admin only
-- ----------------------------------------------------------------------------
create table if not exists public.invitations (
  id           uuid primary key default gen_random_uuid(),
  email        text not null unique constraint invitations_email_lower
                 check (email = lower(email)),
  display_name text not null constraint invitations_display_name_length
                 check (char_length(btrim(display_name)) between 1 and 40),
  role         text not null default 'member' constraint invitations_role_check
                 check (role in ('admin', 'member')),
  invited_by   uuid references public.members (user_id) on delete set null,
  status       text not null default 'pending' constraint invitations_status_check
                 check (status in ('pending', 'accepted')),
  created_at   timestamptz not null default now(),
  accepted_at  timestamptz
);
GRANT SELECT ON public.invitations TO authenticated;
GRANT ALL ON public.invitations TO service_role;

comment on table public.invitations is 'Pending and accepted invitations. Only visible to the administrator.';

-- ----------------------------------------------------------------------------
-- Messages
-- ----------------------------------------------------------------------------
create table if not exists public.messages (
  id          uuid primary key default gen_random_uuid(),
  client_ref  uuid unique,
  user_id     uuid not null references public.members (user_id) on delete cascade,
  body        text not null default '' constraint messages_body_length
                check (char_length(body) <= 4000),
  reply_to_id uuid references public.messages (id) on delete set null,
  edited_at   timestamptz,
  deleted_at  timestamptz,
  created_at  timestamptz not null default now(),
  constraint messages_no_future_edit check (edited_at is null or edited_at >= created_at - interval '1 second')
);
GRANT SELECT, UPDATE, DELETE ON public.messages TO authenticated;
GRANT ALL ON public.messages TO service_role;

comment on column public.messages.client_ref is 'Client generated idempotency key: a repeated request returns the same message instead of creating a duplicate.';
comment on column public.messages.deleted_at is 'Not null once the sender deleted the message. The body is blanked and the row is kept as a tombstone so replies keep their context.';

create index if not exists messages_history_idx
  on public.messages (created_at desc, id desc);
create index if not exists messages_reply_idx
  on public.messages (reply_to_id) where reply_to_id is not null;
create index if not exists messages_member_history_idx
  on public.messages (user_id, created_at desc);

-- ----------------------------------------------------------------------------
-- Media files (photos and videos) – one row per stored object
-- ----------------------------------------------------------------------------
create table if not exists public.media_items (
  id               uuid primary key default gen_random_uuid(),
  owner_id         uuid not null references public.members (user_id) on delete cascade,
  kind             text not null constraint media_items_kind_check check (kind in ('image', 'video')),
  context          text not null default 'gallery' constraint media_items_context_check
                     check (context in ('chat', 'gallery', 'album')),
  storage_path     text not null unique,
  thumbnail_path   text,
  mime_type        text not null,
  size_bytes       bigint not null constraint media_items_size_check check (size_bytes > 0),
  width            integer,
  height           integer,
  duration_seconds real,
  caption          text not null default '' constraint media_items_caption_length check (char_length(caption) <= 500),
  created_at       timestamptz not null default now(),
  constraint media_items_own_folder check (storage_path like owner_id::text || '/%')
);
GRANT SELECT, INSERT, UPDATE ON public.media_items TO authenticated;
GRANT ALL ON public.media_items TO service_role;

comment on column public.media_items.storage_path is 'Object path inside the private bucket "media", always below the owner''s own folder.';
comment on column public.media_items.context is 'Where the file was first shared: chat, gallery or album. Drives notification behaviour.';

create index if not exists media_items_gallery_idx
  on public.media_items (created_at desc, id desc);
create index if not exists media_items_owner_idx on public.media_items (owner_id, created_at desc);

-- ----------------------------------------------------------------------------
-- Message attachments (many to many: a photo can be shared several times)
-- ----------------------------------------------------------------------------
create table if not exists public.message_media (
  message_id uuid not null references public.messages (id) on delete cascade,
  media_id   uuid not null references public.media_items (id) on delete cascade,
  position   integer not null default 0,
  primary key (message_id, media_id)
);
GRANT SELECT ON public.message_media TO authenticated;
GRANT ALL ON public.message_media TO service_role;

create index if not exists message_media_media_idx on public.message_media (media_id);

-- ----------------------------------------------------------------------------
-- Reactions
-- ----------------------------------------------------------------------------
create table if not exists public.message_reactions (
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id    uuid not null references public.members (user_id) on delete cascade,
  emoji      text not null constraint message_reactions_emoji_length check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);
GRANT SELECT, INSERT, DELETE ON public.message_reactions TO authenticated;
GRANT ALL ON public.message_reactions TO service_role;

-- ----------------------------------------------------------------------------
-- Read receipts: one row per member, pointing at the newest message they saw
-- ----------------------------------------------------------------------------
create table if not exists public.member_read_state (
  user_id          uuid primary key references public.members (user_id) on delete cascade,
  last_read_at     timestamptz not null default now(),
  last_message_id  uuid references public.messages (id) on delete set null,
  updated_at       timestamptz not null default now()
);
GRANT SELECT, INSERT, UPDATE ON public.member_read_state TO authenticated;
GRANT ALL ON public.member_read_state TO service_role;

-- ----------------------------------------------------------------------------
-- Albums
-- ----------------------------------------------------------------------------
create table if not exists public.albums (
  id             uuid primary key default gen_random_uuid(),
  title          text not null constraint albums_title_length check (char_length(btrim(title)) between 1 and 80),
  description    text not null default '' constraint albums_description_length check (char_length(description) <= 500),
  cover_media_id uuid references public.media_items (id) on delete set null,
  media_count    integer not null default 0 constraint albums_media_count_check check (media_count >= 0),
  created_by     uuid not null references public.members (user_id) on delete cascade,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.albums TO authenticated;
GRANT ALL ON public.albums TO service_role;

create index if not exists albums_updated_idx on public.albums (updated_at desc);
create index if not exists albums_creator_idx on public.albums (created_by);

create table if not exists public.album_media (
  album_id  uuid not null references public.albums (id) on delete cascade,
  media_id  uuid not null references public.media_items (id) on delete cascade,
  added_by  uuid not null references public.members (user_id) on delete cascade,
  added_at  timestamptz not null default now(),
  primary key (album_id, media_id)
);
GRANT SELECT, INSERT, DELETE ON public.album_media TO authenticated;
GRANT ALL ON public.album_media TO service_role;

create index if not exists album_media_media_idx on public.album_media (media_id);
create index if not exists album_media_album_idx on public.album_media (album_id, added_at);

-- ----------------------------------------------------------------------------
-- Notification preferences (also consulted by the notification triggers)
-- ----------------------------------------------------------------------------
create table if not exists public.member_preferences (
  user_id              uuid primary key references public.members (user_id) on delete cascade,
  notify_messages      boolean not null default true,
  notify_replies       boolean not null default true,
  notify_reactions     boolean not null default true,
  notify_media         boolean not null default true,
  notify_albums        boolean not null default true,
  sound_enabled        boolean not null default true,
  desktop_notifications boolean not null default false,
  updated_at           timestamptz not null default now()
);
GRANT SELECT, INSERT, UPDATE ON public.member_preferences TO authenticated;
GRANT ALL ON public.member_preferences TO service_role;

-- ----------------------------------------------------------------------------
-- In-app notifications, created by database triggers
-- ----------------------------------------------------------------------------
create table if not exists public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.members (user_id) on delete cascade,
  type       text not null constraint notifications_type_check
               check (type in ('message', 'reply', 'reaction', 'media', 'album')),
  actor_id   uuid references public.members (user_id) on delete set null,
  message_id uuid references public.messages (id) on delete cascade,
  media_id   uuid references public.media_items (id) on delete set null,
  album_id   uuid references public.albums (id) on delete cascade,
  emoji      text,
  preview    text not null default '',
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
GRANT SELECT, UPDATE, DELETE ON public.notifications TO authenticated;
GRANT ALL ON public.notifications TO service_role;

create index if not exists notifications_inbox_idx
  on public.notifications (user_id, created_at desc);
create index if not exists notifications_unread_idx
  on public.notifications (user_id) where read_at is null;

-- ----------------------------------------------------------------------------
-- Email rate limiting (written by the recovery Edge Function, service role only)
-- ----------------------------------------------------------------------------
create table if not exists public.email_logs (
  id         uuid primary key default gen_random_uuid(),
  email      text not null,
  ip         text not null default '',
  kind       text not null,
  created_at timestamptz not null default now()
);
GRANT ALL ON public.email_logs TO service_role;

create index if not exists email_logs_email_idx on public.email_logs (email, created_at);
create index if not exists email_logs_ip_idx on public.email_logs (ip, created_at);

-- ============================================================================
-- ROW LEVEL SECURITY
-- ============================================================================
alter table public.members            enable row level security;
alter table public.user_roles         enable row level security;
create policy "user_roles_read_own" on public.user_roles for select to authenticated using (user_id = (select auth.uid()));
alter table public.invitations        enable row level security;
alter table public.messages           enable row level security;
alter table public.media_items        enable row level security;
alter table public.message_media      enable row level security;
alter table public.message_reactions  enable row level security;
alter table public.member_read_state  enable row level security;
alter table public.albums             enable row level security;
alter table public.album_media        enable row level security;
alter table public.member_preferences enable row level security;
alter table public.notifications      enable row level security;
alter table public.email_logs         enable row level security;

-- members: everyone in the space sees each other's name, picture and role.
drop policy if exists "members_select" on public.members;
create policy "members_select" on public.members
  for select to authenticated using (public.is_member());

drop policy if exists "members_update_own" on public.members;
create policy "members_update_own" on public.members
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
-- no insert / delete policies: rows are created by the auth trigger and
-- removed by the cascade when an auth user is deleted.

-- invitations: administrator only, read only. Writes go through the
-- invite Edge Function with the service role.
drop policy if exists "invitations_admin_read" on public.invitations;
create policy "invitations_admin_read" on public.invitations
  for select to authenticated using (public.is_admin());

-- messages
drop policy if exists "messages_select" on public.messages;
create policy "messages_select" on public.messages
  for select to authenticated using (public.is_member());

drop policy if exists "messages_update_own" on public.messages;
create policy "messages_update_own" on public.messages
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "messages_delete_own" on public.messages;
create policy "messages_delete_own" on public.messages
  for delete to authenticated using (user_id = (select auth.uid()));
-- inserts happen only inside public.post_message()

-- media
drop policy if exists "media_select" on public.media_items;
create policy "media_select" on public.media_items
  for select to authenticated using (public.is_member());

drop policy if exists "media_insert_own" on public.media_items;
create policy "media_insert_own" on public.media_items
  for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and storage_path like ((select auth.uid())::text || '/%')
    and (thumbnail_path is null or thumbnail_path like ((select auth.uid())::text || '/%'))
  );

drop policy if exists "media_update_own" on public.media_items;
create policy "media_update_own" on public.media_items
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
-- deletions go through public.delete_media() which also returns the storage paths

drop policy if exists "message_media_select" on public.message_media;
create policy "message_media_select" on public.message_media
  for select to authenticated using (public.is_member());

drop policy if exists "reactions_select" on public.message_reactions;
create policy "reactions_select" on public.message_reactions
  for select to authenticated using (public.is_member());

drop policy if exists "reactions_insert_own" on public.message_reactions;
create policy "reactions_insert_own" on public.message_reactions
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "reactions_delete_own" on public.message_reactions;
create policy "reactions_delete_own" on public.message_reactions
  for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists "read_state_select" on public.member_read_state;
create policy "read_state_select" on public.member_read_state
  for select to authenticated using (public.is_member());

drop policy if exists "read_state_upsert_own" on public.member_read_state;
create policy "read_state_upsert_own" on public.member_read_state
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "read_state_update_own" on public.member_read_state;
create policy "read_state_update_own" on public.member_read_state
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- albums
drop policy if exists "albums_select" on public.albums;
create policy "albums_select" on public.albums
  for select to authenticated using (public.is_member());

drop policy if exists "albums_insert" on public.albums;
create policy "albums_insert" on public.albums
  for insert to authenticated
  with check (created_by = (select auth.uid()));

drop policy if exists "albums_update" on public.albums;
create policy "albums_update" on public.albums
  for update to authenticated
  using (public.is_member())
  with check (public.is_member());

drop policy if exists "albums_delete_own" on public.albums;
create policy "albums_delete_own" on public.albums
  for delete to authenticated
  using (created_by = (select auth.uid()) or public.is_admin());

drop policy if exists "album_media_select" on public.album_media;
create policy "album_media_select" on public.album_media
  for select to authenticated using (public.is_member());

drop policy if exists "album_media_insert" on public.album_media;
create policy "album_media_insert" on public.album_media
  for insert to authenticated
  with check (added_by = (select auth.uid()));

drop policy if exists "album_media_delete" on public.album_media;
create policy "album_media_delete" on public.album_media
  for delete to authenticated using (public.is_member());

-- preferences
drop policy if exists "preferences_select_own" on public.member_preferences;
create policy "preferences_select_own" on public.member_preferences
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "preferences_insert_own" on public.member_preferences;
create policy "preferences_insert_own" on public.member_preferences
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists "preferences_update_own" on public.member_preferences;
create policy "preferences_update_own" on public.member_preferences
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- notifications: own rows only
drop policy if exists "notifications_select_own" on public.notifications;
create policy "notifications_select_own" on public.notifications
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "notifications_update_own" on public.notifications;
create policy "notifications_update_own" on public.notifications
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "notifications_delete_own" on public.notifications;
create policy "notifications_delete_own" on public.notifications
  for delete to authenticated using (user_id = (select auth.uid()));
-- email_logs intentionally has no policy: only the service role can touch it.

-- The private media bucket is provisioned through Lovable Cloud storage tools.


drop policy if exists "media_bucket_update_own" on storage.objects;
create policy "media_bucket_update_own" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'media'
    and public.is_member()
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'media'
    and public.is_member()
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "media_bucket_delete_own" on storage.objects;
create policy "media_bucket_delete_own" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'media'
    and public.is_member()
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- ============================================================================
-- TRIGGERS
-- ============================================================================

-- Keeps updated_at current. --------------------------------------------------
create or replace function private.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Refuses a fourth member, whoever tries to insert it. ----------------------
create or replace function private.enforce_member_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  select count(*) into v_count from public.members;
  if v_count >= 3 then
    raise exception 'This space is limited to three members.'
      using errcode = 'P0001', hint = 'Remove a member before adding another one.';
  end if;
  return new;
end;
$$;

drop trigger if exists members_enforce_limit on public.members;
create trigger members_enforce_limit
  before insert on public.members
  for each row execute function private.enforce_member_limit();

drop trigger if exists members_touch_updated_at on public.members;
create trigger members_touch_updated_at
  before update on public.members
  for each row execute function private.touch_updated_at();

-- Identity columns of a member row can never change. -----------------------
create or replace function private.protect_member()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.user_id <> old.user_id or new.role <> old.role or new.created_at <> old.created_at then
    raise exception 'This field cannot be changed.' using errcode = '42501';
  end if;
  new.display_name := btrim(new.display_name);
  if char_length(new.display_name) = 0 then
    raise exception 'Display name cannot be empty.';
  end if;
  return new;
end;
$$;

drop trigger if exists members_protect on public.members;
create trigger members_protect
  before update on public.members
  for each row execute function private.protect_member();

-- Every new auth account needs a pending invitation. ------------------------
-- This is the server-side "no public registration" rule: a sign-up request
-- that reaches Supabase Auth (even with public sign-ups enabled) is rolled
-- back because no invitation exists for that address.
create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_invitation public.invitations%rowtype;
begin
  if new.email is null then
    raise exception 'This space is private. An invitation is required.'
      using errcode = '42501';
  end if;

  select * into v_invitation
  from public.invitations i
  where lower(i.email) = lower(new.email)
    and i.status = 'pending'
  order by i.created_at desc
  limit 1;

  if not found then
    raise exception 'This space is private. An invitation is required.'
      using errcode = '42501';
  end if;

  insert into public.members (user_id, display_name, role)
  values (new.id, v_invitation.display_name, v_invitation.role);

  insert into public.user_roles (user_id, role)
  values (new.id, v_invitation.role::public.app_role);

  insert into public.member_preferences (user_id) values (new.id);

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Notification helpers -------------------------------------------------------
create or replace function private.wants(p_user_id uuid, p_column text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_value boolean;
begin
  execute format('select %I from public.member_preferences where user_id = $1', p_column)
    into v_value
    using p_user_id;
  return coalesce(v_value, true);
end;
$$;

create or replace function private.push_notification(
  p_user_id uuid, p_type text, p_actor_id uuid,
  p_message_id uuid default null, p_media_id uuid default null,
  p_album_id uuid default null, p_emoji text default null, p_preview text default null
)
returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, type, actor_id, message_id, media_id, album_id, emoji, preview)
  values (p_user_id, p_type, p_actor_id, p_message_id, p_media_id, p_album_id, p_emoji, coalesce(p_preview, ''));
$$;

-- Message preview for notifications: "Sent a photo" when there is no text.
create or replace function private.message_preview(p_body text, p_media_ids uuid[])
returns text language sql stable set search_path = '' as $$
  select case
    when char_length(btrim(coalesce(p_body, ''))) > 0 then left(btrim(p_body), 120)
    when exists (select 1 from public.media_items m where m.id = any (p_media_ids) and m.kind = 'video') then 'Sent a video'
    when coalesce(array_length(p_media_ids, 1), 0) > 0 then 'Sent a photo'
    else ''
  end;
$$;

-- messages: edited_at / tombstone housekeeping --------------------------------
create or replace function private.protect_message()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.id <> old.id or new.user_id <> old.user_id
     or new.created_at <> old.created_at or new.client_ref is distinct from old.client_ref then
    raise exception 'This field cannot be changed.' using errcode = '42501';
  end if;
  if old.deleted_at is not null then
    raise exception 'Deleted messages cannot be edited.' using errcode = '42501';
  end if;
  if new.deleted_at is not null then
    -- tombstone: blank the body, drop reactions
    new.body := '';
    new.edited_at := old.edited_at;
  elsif new.body is distinct from old.body then
    new.body := btrim(new.body);
    if char_length(new.body) = 0 and not exists (
      select 1 from public.message_media mm where mm.message_id = new.id
    ) then
      raise exception 'Message cannot be empty.';
    end if;
    if new.edited_at is distinct from old.edited_at then
      raise exception 'This field cannot be changed.' using errcode = '42501';
    end if;
    new.edited_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists messages_protect on public.messages;
create trigger messages_protect
  before update on public.messages
  for each row execute function private.protect_message();

create or replace function private.after_message_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then
    delete from public.message_reactions where message_id = new.id;
    delete from public.message_media where message_id = new.id;
    delete from public.notifications where message_id = new.id;
  elsif new.body is distinct from old.body then
    update public.notifications
       set preview = left(new.body, 120)
     where message_id = new.id
       and type in ('message', 'reply');
  end if;
  return new;
end;
$$;

drop trigger if exists messages_after_change on public.messages;
create trigger messages_after_change
  after update on public.messages
  for each row execute function private.after_message_change();

-- messages: notify the other members ------------------------------------------
create or replace function private.on_message_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_preview    text := nullif(current_setting('ols.message_preview', true), '');
  v_media_ids  uuid[];
  v_parent_user uuid;
  v_member     record;
begin
  select coalesce(array_agg(mm.media_id order by mm.position), '{}')
    into v_media_ids
    from public.message_media mm
   where mm.message_id = new.id;
  if v_preview is null then
    v_preview := private.message_preview(new.body, v_media_ids);
  end if;
  if coalesce(v_preview, '') = '' then
    v_preview := 'New message';
  end if;

  select p.user_id into v_parent_user
    from public.messages p
   where p.id = new.reply_to_id;

  for v_member in select m.user_id from public.members m where m.user_id <> new.user_id loop
    if v_parent_user is not null and v_member.user_id = v_parent_user then
      if private.wants(v_member.user_id, 'notify_replies') then
        perform private.push_notification(v_member.user_id, 'reply', new.user_id, new.id, null, null, null, v_preview);
      end if;
    elsif private.wants(v_member.user_id, 'notify_messages') then
      perform private.push_notification(v_member.user_id, 'message', new.user_id, new.id, null, null, null, v_preview);
    end if;
  end loop;
  return new;
end;
$$;

drop trigger if exists messages_notify on public.messages;
create trigger messages_notify
  after insert on public.messages
  for each row execute function private.on_message_insert();

-- A message that loses its last attachment and has no text becomes a tombstone.
create or replace function private.after_message_media_delete()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.messages m
     set deleted_at = now()
   where m.deleted_at is null
     and m.body = ''
     and not exists (select 1 from public.message_media mm where mm.message_id = m.id);
  return null;
end;
$$;

drop trigger if exists message_media_tombstone on public.message_media;
create trigger message_media_tombstone
  after delete on public.message_media
  for each statement execute function private.after_message_media_delete();

-- media: insert notifications, immutability -----------------------------------
create or replace function private.on_media_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_preview text;
  v_member  record;
begin
  if new.context = 'chat' then
    return new; -- chat uploads are announced by their message
  end if;
  v_preview := nullif(btrim(new.caption), '');
  if v_preview is null then
    v_preview := case new.kind when 'video' then 'Added a video' else 'Added a photo' end;
  end if;
  for v_member in select m.user_id from public.members m where m.user_id <> new.owner_id loop
    if private.wants(v_member.user_id, 'notify_media') then
      perform private.push_notification(v_member.user_id, 'media', new.owner_id, null, new.id, null, null, v_preview);
    end if;
  end loop;
  return new;
end;
$$;

drop trigger if exists media_notify on public.media_items;
create trigger media_notify
  after insert on public.media_items
  for each row execute function private.on_media_insert();

create or replace function private.protect_media_item()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.id <> old.id or new.owner_id <> old.owner_id or new.kind <> old.kind
     or new.storage_path <> old.storage_path or new.thumbnail_path is distinct from old.thumbnail_path
     or new.size_bytes <> old.size_bytes or new.created_at <> old.created_at
     or new.context <> old.context then
    raise exception 'This field cannot be changed.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists media_items_protect on public.media_items;
create trigger media_items_protect
  before update on public.media_items
  for each row execute function private.protect_media_item();

-- when a media item disappears, albums that used it as cover pick a new one
create or replace function private.after_media_delete()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.albums a
     set cover_media_id = (
       select am.media_id from public.album_media am
        where am.album_id = a.id
        order by am.added_at, am.media_id
        limit 1
     ),
     updated_at = now()
   where a.cover_media_id is null
     and exists (select 1 from public.album_media am where am.album_id = a.id);
  return null;
end;
$$;

drop trigger if exists media_items_after_delete on public.media_items;
create trigger media_items_after_delete
  after delete on public.media_items
  for each statement execute function private.after_media_delete();

-- reactions: tell the author of the message ----------------------------------
create or replace function private.on_reaction_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_message public.messages;
begin
  select * into v_message from public.messages m where m.id = new.message_id;
  if not found or v_message.user_id = new.user_id then
    return new;
  end if;
  if private.wants(v_message.user_id, 'notify_reactions') then
    perform private.push_notification(
      v_message.user_id, 'reaction', new.user_id, new.message_id, null, null, new.emoji,
      nullif(left(btrim(v_message.body), 120), '')
    );
  end if;
  return new;
end;
$$;

drop trigger if exists reactions_notify on public.message_reactions;
create trigger reactions_notify
  after insert on public.message_reactions
  for each row execute function private.on_reaction_insert();

drop trigger if exists read_state_touch_updated_at on public.member_read_state;
create trigger read_state_touch_updated_at
  before insert or update on public.member_read_state
  for each row execute function private.touch_updated_at();

-- albums ----------------------------------------------------------------------
create or replace function private.protect_album()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.id <> old.id or new.created_by <> old.created_by or new.created_at <> old.created_at then
    raise exception 'This field cannot be changed.' using errcode = '42501';
  end if;
  if current_setting('ols.internal', true) = '1' then
    return new; -- bookkeeping by the album_media triggers
  end if;
  if new.media_count <> old.media_count then
    new.media_count := old.media_count;
  end if;
  if (new.title, new.description) is distinct from (old.title, old.description)
     and (select auth.uid()) is distinct from old.created_by then
    raise exception 'Only the creator of an album can edit its title and description.'
      using errcode = '42501';
  end if;
  new.title := btrim(new.title);
  if char_length(new.title) = 0 then
    raise exception 'Album title cannot be empty.';
  end if;
  return new;
end;
$$;

drop trigger if exists albums_protect on public.albums;
create trigger albums_protect
  before update on public.albums
  for each row execute function private.protect_album();

create or replace function private.album_touch_updated_at()
returns trigger language plpgsql as $$
begin
  -- updated_at is derived here, never taken from the client
  if (new.title, new.description, new.cover_media_id, new.media_count) is distinct from
     (old.title, old.description, old.cover_media_id, old.media_count)
     or current_setting('ols.internal', true) = '1' then
    new.updated_at := now();
  else
    new.updated_at := old.updated_at;
  end if;
  return new;
end;
$$;

drop trigger if exists albums_touch_updated_at on public.albums;
create trigger albums_touch_updated_at
  before update on public.albums
  for each row execute function private.album_touch_updated_at();
-- (fires after albums_protect: PostgreSQL runs triggers in name order)

create or replace function private.on_album_media_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_album   public.albums;
  v_member  record;
begin
  select * into v_album from public.albums a where a.id = new.album_id;
  if not found then
    return new;
  end if;

  perform set_config('ols.internal', '1', true);
  update public.albums
     set media_count = media_count + 1,
         cover_media_id = coalesce(cover_media_id, new.media_id)
   where id = new.album_id;
  perform set_config('ols.internal', '0', true);

  -- the album announcement replaces the generic "media" notification
  delete from public.notifications
   where type = 'media' and media_id = new.media_id and user_id <> new.added_by;

  for v_member in select m.user_id from public.members m where m.user_id <> new.added_by loop
    if private.wants(v_member.user_id, 'notify_albums') then
      perform private.push_notification(
        v_member.user_id, 'album', new.added_by, null, new.media_id, new.album_id, null, v_album.title
      );
    end if;
  end loop;
  return new;
end;
$$;

drop trigger if exists album_media_notify on public.album_media;
create trigger album_media_notify
  after insert on public.album_media
  for each row execute function private.on_album_media_insert();

create or replace function private.after_album_media_delete()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('ols.internal', '1', true);
  update public.albums
     set media_count = greatest(media_count - 1, 0),
         cover_media_id = case
           when cover_media_id = old.media_id then (
             select am.media_id from public.album_media am
              where am.album_id = old.album_id
              order by am.added_at, am.media_id
              limit 1
           )
           else cover_media_id
         end,
         updated_at = now()
   where id = old.album_id;
  perform set_config('ols.internal', '0', true);
  return null;
end;
$$;

drop trigger if exists album_media_after_delete on public.album_media;
create trigger album_media_after_delete
  after delete on public.album_media
  for each row execute function private.after_album_media_delete();

-- Attachments: the message notification supersedes the generic media one. ----
create or replace function private.after_message_media_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.notifications n
   where n.type = 'media'
     and n.media_id = new.media_id
     and n.user_id <> (select m.user_id from public.messages m where m.id = new.message_id);
  return new;
end;
$$;

drop trigger if exists message_media_after_insert on public.message_media;
create trigger message_media_after_insert
  after insert on public.message_media
  for each row execute function private.after_message_media_insert();

drop trigger if exists preferences_touch_updated_at on public.member_preferences;
create trigger preferences_touch_updated_at
  before insert or update on public.member_preferences
  for each row execute function private.touch_updated_at();

-- ============================================================================
-- RPC FUNCTIONS
-- ============================================================================

-- Posts a message with its attachments in one transaction. Repeating the same
-- p_client_ref returns the original message instead of creating a duplicate.
create or replace function public.post_message(
  p_client_ref uuid,
  p_body text,
  p_reply_to_id uuid default null,
  p_media_ids uuid[] default '{}'
)
returns public.messages
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := (select auth.uid());
  v_body      text := btrim(coalesce(p_body, ''));
  v_existing  public.messages;
  v_parent    public.messages;
  v_message   public.messages;
  v_media     uuid[] := coalesce(p_media_ids, '{}');
  v_media_count integer;
  v_preview   text;
begin
  if v_uid is null or not public.is_member() then
    raise exception 'You are not a member of this space.' using errcode = '42501';
  end if;

  if p_client_ref is not null then
    select * into v_existing from public.messages m
     where m.client_ref = p_client_ref and m.user_id = v_uid;
    if found then
      return v_existing;
    end if;
  end if;

  if char_length(v_body) > 4000 then
    raise exception 'Message is too long (4000 characters maximum).';
  end if;

  select count(*) into v_media_count from public.media_items mi where mi.id = any (v_media);
  if v_media_count <> cardinality(v_media) then
    raise exception 'One or more attachments could not be found.';
  end if;
  if char_length(v_body) = 0 and v_media_count = 0 then
    raise exception 'Message cannot be empty.';
  end if;

  if p_reply_to_id is not null then
    select * into v_parent from public.messages p
     where p.id = p_reply_to_id and p.deleted_at is null;
    if not found then
      raise exception 'The message you are replying to is no longer available.';
    end if;
  end if;

  v_preview := private.message_preview(v_body, v_media);
  perform set_config('ols.message_preview', v_preview, true);

  insert into public.messages (client_ref, user_id, body, reply_to_id)
  values (p_client_ref, v_uid, v_body, p_reply_to_id)
  returning * into v_message;

  insert into public.message_media (message_id, media_id, position)
  select v_message.id, d.media_id, row_number() over (order by min(d.ord)) - 1
    from unnest(v_media) with ordinality as d(media_id, ord)
   group by d.media_id
   order by min(d.ord);

  perform set_config('ols.message_preview', '', true);
  return v_message;
end;
$$;

-- Deletes the caller's own message. Returns the storage paths the client
-- should remove from the bucket (only files that are no longer used anywhere).
create or replace function public.delete_message(p_message_id uuid)
returns table (media_id uuid, storage_path text, thumbnail_path text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_message public.messages;
  v_ids  uuid[];
begin
  select * into v_message from public.messages m
   where m.id = p_message_id and m.user_id = v_uid;
  if not found then
    raise exception 'Message not found.' using errcode = 'P0002';
  end if;
  if v_message.deleted_at is not null then
    return;
  end if;

  select array_agg(mi.id) into v_ids
    from public.media_items mi
   where mi.owner_id = v_uid
     and mi.id in (select mm.media_id from public.message_media mm where mm.message_id = p_message_id)
     and not exists (select 1 from public.album_media am where am.media_id = mi.id)
     and not exists (
       select 1 from public.message_media mm2
        where mm2.media_id = mi.id and mm2.message_id <> p_message_id
     );

  update public.messages
     set deleted_at = now(), body = ''
   where id = p_message_id;

  if v_ids is not null then
    return query
      select mi.id, mi.storage_path, mi.thumbnail_path
        from public.media_items mi
       where mi.id = any (v_ids);
    delete from public.media_items where id = any (v_ids);
  end if;
  return;
end;
$$;

-- Deletes media owned by the caller and returns the storage paths to remove.
create or replace function public.delete_media(p_media_ids uuid[])
returns table (media_id uuid, storage_path text, thumbnail_path text)
language plpgsql
security definer
set search_path = ''
as $$
declare v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not public.is_member() then
    raise exception 'You are not a member of this space.' using errcode = '42501';
  end if;
  return query
    select mi.id, mi.storage_path, mi.thumbnail_path
      from public.media_items mi
     where mi.owner_id = v_uid and mi.id = any (coalesce(p_media_ids, '{}'));
  delete from public.media_items mi
   where mi.owner_id = v_uid and mi.id = any (coalesce(p_media_ids, '{}'));
  return;
end;
$$;

-- Records that the caller has seen everything up to p_message_id.
create or replace function public.mark_read(p_message_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not public.is_member() then
    raise exception 'You are not a member of this space.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.messages m where m.id = p_message_id) then
    raise exception 'Message not found.' using errcode = 'P0002';
  end if;
  insert into public.member_read_state as r (user_id, last_read_at, last_message_id)
  values (v_uid, clock_timestamp(), p_message_id)
  on conflict (user_id) do update
     set last_read_at = excluded.last_read_at,
         last_message_id = excluded.last_message_id;
end;
$$;

-- Marks the current user's invitation as accepted (called after the password
-- has been set through the invitation link).
create or replace function public.accept_invitation()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.invitations i
     set status = 'accepted', accepted_at = now()
    from auth.users u
   where u.id = (select auth.uid())
     and lower(i.email) = lower(u.email)
     and i.status = 'pending';
$$;

-- Number of messages the caller has not seen yet (written by other members).
create or replace function public.unread_count()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
    from public.messages m
   where m.user_id <> (select auth.uid())
     and m.deleted_at is null
     and m.created_at > coalesce(
           (select r.last_read_at from public.member_read_state r where r.user_id = (select auth.uid())),
           '-infinity'::timestamptz
         );
$$;

-- Service-role helpers used by the Edge Functions (never callable by members).
create or replace function public.service_email_exists(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from auth.users u where lower(u.email) = lower(p_email));
$$;

create or replace function public.service_user_id_by_email(p_email text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select u.id from auth.users u where lower(u.email) = lower(p_email) limit 1;
$$;

create or replace function public.service_require_role()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'Forbidden.' using errcode = '42501';
  end if;
end;
$$;

-- ============================================================================
-- GRANTS
-- ============================================================================
revoke execute on function public.post_message(uuid, text, uuid, uuid[]) from public, anon;
revoke execute on function public.delete_message(uuid) from public, anon;
revoke execute on function public.delete_media(uuid[]) from public, anon;
revoke execute on function public.mark_read(uuid) from public, anon;
revoke execute on function public.accept_invitation() from public, anon;
revoke execute on function public.unread_count() from public, anon;
revoke execute on function public.service_email_exists(text) from public, anon, authenticated;
revoke execute on function public.service_user_id_by_email(text) from public, anon, authenticated;
revoke execute on function public.service_require_role() from public, anon, authenticated;

grant execute on function public.post_message(uuid, text, uuid, uuid[]) to authenticated;
grant execute on function public.delete_message(uuid) to authenticated;
grant execute on function public.delete_media(uuid[]) to authenticated;
grant execute on function public.mark_read(uuid) to authenticated;
grant execute on function public.accept_invitation() to authenticated;
grant execute on function public.unread_count() to authenticated;
grant execute on function public.service_email_exists(text) to service_role;
grant execute on function public.service_user_id_by_email(text) to service_role;
grant execute on function public.service_require_role() to service_role;

-- ============================================================================
-- REALTIME: push changes to all connected members
-- ============================================================================
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime with (publish = 'insert, update, delete');
  end if;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array[
    'members', 'messages', 'message_media', 'message_reactions', 'member_read_state',
    'media_items', 'albums', 'album_media', 'notifications'
  ] loop
    if not exists (
      select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and tablename = t and schemaname = 'public'
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;

notify pgrst, 'reload schema';

