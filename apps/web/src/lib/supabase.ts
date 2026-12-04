import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const rawUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
const rawAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();

function isConfiguredValue(value: string | undefined): value is string {
  if (!value) return false;
  const lower = value.toLowerCase();
  return !lower.startsWith('your-') && !lower.includes('placeholder');
}

function createConfiguredClient(): SupabaseClient | null {
  if (!isConfiguredValue(rawUrl) || !isConfiguredValue(rawAnonKey)) {
    return null;
  }
  if (!rawUrl.startsWith('https://') && !rawUrl.startsWith('http://')) {
    return null;
  }
  return createClient(rawUrl, rawAnonKey);
}

export const supabaseClient: SupabaseClient | null = createConfiguredClient();
export const isSupabaseConfigured = supabaseClient !== null;
