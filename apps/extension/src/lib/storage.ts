import { z } from 'zod';
import {
  DEFAULT_PRIVACY_SETTINGS,
  PrivacySettingsSchema,
  RecordingConsentRecordSchema,
  type PrivacySettings,
  type RecordingConsentRecord,
  type RecordingLifecycleState,
} from '@meetscribe/shared';
import { getChromeApi } from '../chromeTypes';

const SETTINGS_KEY = 'meetscribe_extension_settings_v1';
const PRIVACY_KEY = 'meetscribe_extension_privacy_v1';
const CONSENT_KEY = 'meetscribe_extension_consent_v1';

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

const memoryFallbackStore = new Map<string, unknown>();

async function readStorageKey(key: string): Promise<unknown> {
  const chromeApi = getChromeApi();
  if (chromeApi?.storage?.local) {
    const record = await chromeApi.storage.local.get(key);
    return record[key];
  }
  if (typeof localStorage !== 'undefined') {
    const text = localStorage.getItem(key);
    return text ? (JSON.parse(text) as unknown) : null;
  }
  return memoryFallbackStore.get(key) ?? null;
}

async function writeStorageKey(key: string, value: unknown): Promise<void> {
  const chromeApi = getChromeApi();
  if (chromeApi?.storage?.local) {
    await chromeApi.storage.local.set({ [key]: value });
  } else if (typeof localStorage !== 'undefined') {
    localStorage.setItem(key, JSON.stringify(value));
  } else {
    memoryFallbackStore.set(key, value);
  }
}

export async function loadExtensionSettings(): Promise<ExtensionSettings> {
  const defaults = getDefaultSettings();

  try {
    const raw = await readStorageKey(SETTINGS_KEY);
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
  await writeStorageKey(SETTINGS_KEY, normalized);
  return normalized;
}

export async function loadExtensionPrivacySettings(): Promise<PrivacySettings> {
  try {
    const raw = await readStorageKey(PRIVACY_KEY);
    const parsed = PrivacySettingsSchema.safeParse(raw);
    return parsed.success ? parsed.data : DEFAULT_PRIVACY_SETTINGS;
  } catch {
    return DEFAULT_PRIVACY_SETTINGS;
  }
}

export async function saveExtensionPrivacySettings(
  privacy: PrivacySettings,
): Promise<PrivacySettings> {
  const validated = PrivacySettingsSchema.parse(privacy);
  await writeStorageKey(PRIVACY_KEY, validated);
  return validated;
}

export const EMPTY_CONSENT_RECORD: RecordingConsentRecord = {
  granted: false,
  grantedAt: null,
  participantNoticeConfirmed: false,
  scope: null,
};

export async function loadExtensionConsent(): Promise<RecordingConsentRecord> {
  try {
    const raw = await readStorageKey(CONSENT_KEY);
    const parsed = RecordingConsentRecordSchema.safeParse(raw);
    return parsed.success ? parsed.data : EMPTY_CONSENT_RECORD;
  } catch {
    return EMPTY_CONSENT_RECORD;
  }
}

export async function saveExtensionConsent(
  record: RecordingConsentRecord,
): Promise<RecordingConsentRecord> {
  const validated = RecordingConsentRecordSchema.parse(record);
  await writeStorageKey(CONSENT_KEY, validated);
  return validated;
}

export function broadcastExtensionRecordingState(state: RecordingLifecycleState): void {
  const chromeApi = getChromeApi();
  void chromeApi?.runtime
    ?.sendMessage?.({
      type: 'MEETSCRIBE_RECORDING_STATE_CHANGED',
      state,
    })
    .catch(() => undefined);
}
