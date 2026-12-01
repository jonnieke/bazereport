import { createClient } from '@supabase/supabase-js';
const env: Partial<ImportMetaEnv> = import.meta.env ?? {};
export const cloudConfigured = !!(env.VITE_SUPABASE_URL && env.VITE_SUPABASE_PUBLISHABLE_KEY && env.VITE_WORKSPACE_ID);
export const workspaceId = env.VITE_WORKSPACE_ID ?? '';
export const supabase = cloudConfigured && env.VITE_SUPABASE_URL && env.VITE_SUPABASE_PUBLISHABLE_KEY
  ? createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, {
      auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
  : null;
