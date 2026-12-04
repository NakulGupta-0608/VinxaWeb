import { describe, expect, it } from 'vitest';
import {
  CreateMeetingRequestSchema,
  ListMeetingsQuerySchema,
  UpdateMeetingRequestSchema,
  detectMeetingProvider,
} from './meetings.js';

describe('@meetscribe/shared meeting schemas', () => {
  it('applies defaults on CreateMeetingRequestSchema', () => {
    const parsed = CreateMeetingRequestSchema.parse({
      title: '  Weekly Architecture Sync  ',
    });

    expect(parsed.title).toBe('Weekly Architecture Sync');
    expect(parsed.languageCode).toBe('multi');
    expect(parsed.captureMode).toBe('mic_and_tab');
  });

  it('detects external meeting providers and validates meetingUrl protocols', () => {
    expect(detectMeetingProvider('https://meet.google.com/abc-defg-hij')).toBe('google_meet');
    expect(detectMeetingProvider('https://us06web.zoom.us/j/123456')).toBe('zoom');
    expect(detectMeetingProvider('https://teams.microsoft.com/l/meetup-join/xyz')).toBe(
      'microsoft_teams',
    );
    expect(detectMeetingProvider('https://acme.webex.com/meet/demo')).toBe('webex');
    expect(detectMeetingProvider('https://custom.example.com/room')).toBe('custom');

    expect(
      CreateMeetingRequestSchema.safeParse({
        title: 'Bad URL',
        meetingUrl: 'javascript:alert(1)',
      }).success,
    ).toBe(false);
  });

  it('rejects empty title or empty update payload', () => {
    expect(CreateMeetingRequestSchema.safeParse({ title: '   ' }).success).toBe(false);
    expect(UpdateMeetingRequestSchema.safeParse({}).success).toBe(false);
  });

  it('parses list query params with defaults', () => {
    const query = ListMeetingsQuerySchema.parse({ q: '  sprint  ' });
    expect(query).toEqual({ limit: 20, offset: 0, q: 'sprint' });
  });
});
