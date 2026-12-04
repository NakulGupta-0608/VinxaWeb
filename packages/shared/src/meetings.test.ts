import { describe, expect, it } from 'vitest';
import {
  CreateMeetingRequestSchema,
  ListMeetingsQuerySchema,
  UpdateMeetingRequestSchema,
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

  it('rejects empty title or empty update payload', () => {
    expect(CreateMeetingRequestSchema.safeParse({ title: '   ' }).success).toBe(false);
    expect(UpdateMeetingRequestSchema.safeParse({}).success).toBe(false);
  });

  it('parses list query params with defaults', () => {
    const query = ListMeetingsQuerySchema.parse({ q: '  sprint  ' });
    expect(query).toEqual({ limit: 20, offset: 0, q: 'sprint' });
  });
});
