import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import type { Database } from './database.types.js';

export type AppSupabaseClient = SupabaseClient<Database>;

let cachedAdminClient: AppSupabaseClient | null = null;

function isRealValue(value: string | undefined): value is string {
  if (!value) return false;
  const lower = value.toLowerCase();
  return !lower.startsWith('your-') && !lower.includes('placeholder');
}

export function assertSupabaseConfigured(): {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
} {
  if (
    !isRealValue(env.SUPABASE_URL) ||
    !isRealValue(env.SUPABASE_ANON_KEY) ||
    !isRealValue(env.SUPABASE_SERVICE_ROLE_KEY)
  ) {
    throw new AppError({
      statusCode: 503,
      code: 'PROVIDER_UNCONFIGURED',
      message:
        'Supabase is not configured. Set SUPABASE_URL, SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY in .env.',
    });
  }

  return {
    url: env.SUPABASE_URL,
    anonKey: env.SUPABASE_ANON_KEY,
    serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
  };
}

export function getSupabaseAdminClient(): AppSupabaseClient {
  if (cachedAdminClient) {
    return cachedAdminClient;
  }

  const { url, serviceRoleKey } = assertSupabaseConfigured();
  cachedAdminClient = createClient<Database>(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  return cachedAdminClient;
}

export function createSupabaseUserClient(accessToken: string): AppSupabaseClient {
  const { url, anonKey } = assertSupabaseConfigured();
  return createClient<Database>(url, anonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
