-- Albums and album items default to the signed-in member, so an insert that
-- forgets created_by / added_by no longer fails the NOT NULL constraint.
-- The insert policies still require the value to equal auth.uid().
alter table public.albums      alter column created_by set default auth.uid();
alter table public.album_media alter column added_by   set default auth.uid();
