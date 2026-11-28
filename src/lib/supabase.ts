import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './database.types';

// Tolerates common copy/paste mistakes such as a trailing "/rest/v1/" or slash.
const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)
  ?.trim()
  .replace(/\/(rest|auth)\/v1\/?$/, '')
  .replace(/\/+$/, '');
const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY) as
  | string
  | undefined;

export const isSupabaseConfigured = Boolean(url && key && !url.includes('SEU-PROJETO'));

/**
 * Single Supabase client. Only public configuration is used here: the
 * publishable/anon key is safe in the browser because every access is
 * controlled by RLS policies and database functions.
 */
export const supabase: SupabaseClient<Database> = createClient<Database>(
  url || 'http://localhost:54321',
  key || 'public-anon-key-not-configured',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      // Hash routing is used for app pages; never parse auth params from the URL.
      detectSessionInUrl: false,
      storageKey: 'gift-exchange-auth',
    },
    global: {
      headers: { 'X-Client-Info': 'gift-exchange-web' },
    },
  },
);
