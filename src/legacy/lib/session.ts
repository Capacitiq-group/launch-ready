import { supabase } from './supabase';
import { clearAllCaches } from '@/lib/clear-caches';

/**
 * Sign out and purge every cache entry. Use this instead of calling
 * `supabase.auth.signOut()` directly so no private content can survive
 * a logout on a shared device.
 */
export async function signOut(): Promise<void> {
  try {
    await supabase.auth.signOut();
  } catch (error) {
    console.error('[signOut] supabase.auth.signOut failed', error);
  } finally {
    await clearAllCaches();
  }
}
