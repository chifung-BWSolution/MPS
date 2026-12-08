import { createClient } from '@supabase/supabase-js';
import { installCachedAuthSession } from '@/lib/authSessionCache';
import { supabaseBoundedFetch } from '@/lib/supabaseFetch';

const viteEnv = import.meta.env;
const supabaseUrl = viteEnv?.VITE_SUPABASE_URL || (viteEnv ? '' : 'http://127.0.0.1:54321');
const supabaseAnonKey = viteEnv?.VITE_SUPABASE_ANON_KEY || (viteEnv ? '' : 'public-anon-key');

if (viteEnv && (!viteEnv.VITE_SUPABASE_URL || !viteEnv.VITE_SUPABASE_ANON_KEY)) {
  console.warn('[Supabase] Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY environment variables.');
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    // Default navigator.locks keeps refresh-token rotation safe across tabs.
    // REST calls must not wait on that lock — installCachedAuthSession()
    // serves getSession() from memory when the JWT is still fresh.
  },
  global: {
    fetch: supabaseBoundedFetch,
  },
});

installCachedAuthSession(supabase, supabaseUrl);
