// Lets any screen (or plain helper like upload.ts) ask the shared data store to
// re-read tables right after its own write succeeds, instead of waiting for a
// realtime event that may arrive late or not at all.
export type Table =
  | 'members'
  | 'message_reactions'
  | 'member_read_state'
  | 'media_items'
  | 'message_media'
  | 'albums'
  | 'album_media'
  | 'notifications'
  | 'member_preferences'
  | 'messages';

let handler: ((tables: Table[]) => Promise<void>) | null = null;

/** Called once by DataProvider. */
export function setInvalidateHandler(next: ((tables: Table[]) => Promise<void>) | null): void {
  handler = next;
}

/** Re-read the given tables now. Resolves when the fresh rows are in state. */
export function invalidate(...tables: Table[]): Promise<void> {
  return handler ? handler(tables).catch(() => undefined) : Promise.resolve();
}
