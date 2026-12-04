import { describe, expect, it } from 'vitest';
import { analyzeTabInfo, cleanMeetingTabTitle } from './meetingTab';

describe('Chrome / Edge active meeting tab detection', () => {
  it('detects Google Meet tabs and strips Meet prefix from title', () => {
    const info = analyzeTabInfo({
      url: 'https://meet.google.com/abc-defg-hij',
      title: 'Meet - Q4 Architecture Sync',
    });

    expect(info.isSupportedMeetingTab).toBe(true);
    expect(info.provider).toBe('google_meet');
    expect(info.providerLabel).toBe('Google Meet');
    expect(info.suggestedTitle).toBe('Q4 Architecture Sync');
  });

  it('detects Microsoft Teams and Zoom tabs cleanly', () => {
    const teams = analyzeTabInfo({
      url: 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_123',
      title: 'Sprint Standup | Microsoft Teams',
    });
    expect(teams.isSupportedMeetingTab).toBe(true);
    expect(teams.provider).toBe('microsoft_teams');
    expect(teams.suggestedTitle).toBe('Sprint Standup');

    const zoom = analyzeTabInfo({
      url: 'https://us06web.zoom.us/wc/123456/join',
      title: 'Customer Demo - Zoom',
    });
    expect(zoom.isSupportedMeetingTab).toBe(true);
    expect(zoom.provider).toBe('zoom');
    expect(zoom.suggestedTitle).toBe('Customer Demo');
  });

  it('ignores non-http browser internal URLs safely', () => {
    const internal = analyzeTabInfo({
      url: 'chrome://extensions',
      title: 'Extensions',
    });
    expect(internal.rawUrl).toBeNull();
    expect(internal.isSupportedMeetingTab).toBe(false);
    expect(cleanMeetingTabTitle('', 'google_meet')).toBe('Google Meet Notes');
  });
});
