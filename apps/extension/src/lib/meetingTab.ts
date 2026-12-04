import {
  detectMeetingProvider,
  formatMeetingProviderLabel,
  type MeetingProvider,
} from '@meetscribe/shared';
import { getChromeApi } from '../chromeTypes';

export interface DetectedMeetingTab {
  rawUrl: string | null;
  rawTitle: string | null;
  provider: MeetingProvider;
  providerLabel: string;
  isSupportedMeetingTab: boolean;
  suggestedTitle: string;
}

export function cleanMeetingTabTitle(
  rawTitle: string | null | undefined,
  provider: MeetingProvider,
): string {
  const title = rawTitle?.trim() ?? '';
  if (!title) {
    return provider === 'custom'
      ? 'Meeting Notes'
      : `${formatMeetingProviderLabel(provider)} Notes`;
  }

  return (
    title
      .replace(/^Meet\s*[-–|]\s*/i, '')
      .replace(/\s*\|\s*Microsoft Teams$/i, '')
      .replace(/\s*[-–|]\s*Zoom$/i, '')
      .trim() || `${formatMeetingProviderLabel(provider)} Notes`
  );
}

export function analyzeTabInfo(input: {
  url?: string | null;
  title?: string | null;
}): DetectedMeetingTab {
  const rawUrl = input.url?.trim() || null;
  const rawTitle = input.title?.trim() || null;

  if (!rawUrl || (!rawUrl.startsWith('https://') && !rawUrl.startsWith('http://'))) {
    return {
      rawUrl: null,
      rawTitle,
      provider: 'custom',
      providerLabel: 'Browser Tab',
      isSupportedMeetingTab: false,
      suggestedTitle: cleanMeetingTabTitle(rawTitle, 'custom'),
    };
  }

  const provider = detectMeetingProvider(rawUrl);
  const isSupportedMeetingTab = provider !== 'custom';

  return {
    rawUrl,
    rawTitle,
    provider,
    providerLabel: formatMeetingProviderLabel(provider),
    isSupportedMeetingTab,
    suggestedTitle: cleanMeetingTabTitle(rawTitle, provider),
  };
}

export async function readActiveChromeOrEdgeTab(): Promise<DetectedMeetingTab> {
  const chromeApi = getChromeApi();
  if (!chromeApi?.tabs?.query) {
    return analyzeTabInfo({});
  }

  try {
    const tabs = await chromeApi.tabs.query({ active: true, currentWindow: true });
    const active = tabs[0];
    return analyzeTabInfo({
      url: active?.url ?? null,
      title: active?.title ?? null,
    });
  } catch {
    return analyzeTabInfo({});
  }
}
