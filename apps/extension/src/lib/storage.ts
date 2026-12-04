import { z } from 'zod';
import { getChromeApi } from '../chromeTypes';

const SETTINGS_KEY = 'meetscribe_extension_settings_v1';

export const ExtensionSettingsSchema = z.object({
  serverUrl: z.string().url().default('http://localhost:4000'),
  webAppUrl: z.string().url().default('http://localhost:5173'),
  supabaseUrl: z.string().default(''),
  supabaseAnonKey: z.string().default(''),
});

export type ExtensionSettings = z.infer<typeof ExtensionSettingsSchema>;

function isConfiguredValue(value: string | undefined): string {
  const trimmed = value?.trim() ?? '';
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('your-') || lower.includes('placeholder')) return '';
  return trimmed;
}

export function getDefaultSettings(): ExtensionSettings {
  const envUrl = isConfiguredValue(import.meta.env.VITE_SUPABASE_URL as string | undefined);
  const envAnon = isConfiguredValue(import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined);
  return {
    serverUrl: 'http://localhost:4000',
    webAppUrl: 'http://localhost:5173',
    supabaseUrl: envUrl,
    supabaseAnonKey: envAnon,
  };
}

export async function loadExtensionSettings(): Promise<ExtensionSettings> {
  const defaults = getDefaultSettings();
  const chromeApi = getChromeApi();

  try {
    let raw: unknown = null;
    if (chromeApi?.storage?.local) {
      const record = await chromeApi.storage.local.get(SETTINGS_KEY);
      raw = record[SETTINGS_KEY];
    } else if (typeof localStorage !== 'undefined') {
      const text = localStorage.getItem(SETTINGS_KEY);
      raw = text ? (JSON.parse(text) as unknown) : null;
    }

    const parsed = ExtensionSettingsSchema.safeParse(raw);
    if (!parsed.success) return defaults;

    return {
      serverUrl: parsed.data.serverUrl.replace(/\/+$/, ''),
      webAppUrl: parsed.data.webAppUrl.replace(/\/+$/, ''),
      supabaseUrl: parsed.data.supabaseUrl || defaults.supabaseUrl,
      supabaseAnonKey: parsed.data.supabaseAnonKey || defaults.supabaseAnonKey,
    };
  } catch {
    return defaults;
  }
}

export async function saveExtensionSettings(
  settings: ExtensionSettings,
): Promise<ExtensionSettings> {
  const normalized: ExtensionSettings = {
    serverUrl: settings.serverUrl.trim().replace(/\/+$/, ''),
    webAppUrl: settings.webAppUrl.trim().replace(/\/+$/, ''),
    supabaseUrl: settings.supabaseUrl.trim(),
    supabaseAnonKey: settings.supabaseAnonKey.trim(),
  };

  const chromeApi = getChromeApi();
  if (chromeApi?.storage?.local) {
    await chromeApi.storage.local.set({ [SETTINGS_KEY]: normalized });
  } else if (typeof localStorage !== 'undefined') {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(normalized));
  }

  return normalized;
}
