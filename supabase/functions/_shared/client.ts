// Supabase clients for Edge Functions.
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are injected
// automatically by the platform; the service role key never reaches the browser.

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

export type Client = SupabaseClient;

export function serviceClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new Error('SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not configured');
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Client that acts as the caller identified by their JWT (RLS applies). */
export function userClient(accessToken: string): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_PUBLISHABLE_OR_ANON_KEY');
  if (!url || !key) throw new Error('SUPABASE_URL or SUPABASE_ANON_KEY is not configured');
  return createClient(url, key, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
