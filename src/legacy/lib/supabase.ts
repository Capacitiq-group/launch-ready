// Reuse Lovable Cloud's preview-aware browser client and its signed-in session.
import { supabase as cloudSupabase } from '@/integrations/supabase/client';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { FunctionError } from './types';

const url = import.meta.env['VITE_SUPABASE_URL'] ?? '';
const key = import.meta.env['VITE_SUPABASE_PUBLISHABLE_KEY'] ?? import.meta.env['VITE_SUPABASE_ANON_KEY'] ?? '';
export const isConfigured = Boolean(url && key);
export const supabaseUrl = url.replace(/\/+$/, '');
export const supabase = cloudSupabase as SupabaseClient;

export class FunctionsError extends Error {
  code: string;
  status: number;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Calls an Edge Function with the current session attached automatically. */
export async function callFunction<T>(name: 'invite' | 'recover', body: Record<string, unknown>, headers: Record<string, string> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body, headers });
  if (error) {
    // The SDK error carries the raw Response; the function's own { code, message }
    // body is what the UI needs, not the generic "non-2xx status code" text.
    let status = 0;
    let code = 'request_failed';
    let message = error.message;
    const context = (error as unknown as { context?: Response }).context;
    if (context instanceof Response) {
      status = context.status;
      try {
        const details = (await context.json()) as Partial<FunctionError> | null;
        if (details?.code) code = details.code;
        if (details?.message) message = details.message;
      } catch {
        /* non-JSON body: keep the generic message */
      }
    }
    throw new FunctionsError(status, code, message);
  }
  return data as T;
}
