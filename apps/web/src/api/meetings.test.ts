import { describe, expect, it, vi } from 'vitest';
import { createMeeting, listMeetings } from './meetings';

describe('meetings API client', () => {
  it('sends Authorization header and validates listMeetings response', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          meetings: [],
          total: 0,
          limit: 25,
          offset: 0,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const res = await listMeetings('jwt-token-123', { q: 'sync', limit: 25 });
    expect(res.total).toBe(0);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url.endsWith('/meetings?q=sync&limit=25')).toBe(true);
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer jwt-token-123');

    vi.unstubAllGlobals();
  });

  it('creates a meeting and validates MeetingDto', async () => {
    const now = '2026-12-04T12:00:00.000Z';
    const meeting = {
      id: '11111111-1111-4111-8111-111111111111',
      userId: '22222222-2222-4222-8222-222222222222',
      seriesId: null,
      title: 'Sprint Planning',
      status: 'recording',
      languageCode: 'multi',
      sttProvider: 'deepgram',
      aiProvider: null,
      captureMode: 'mic_and_tab',
      meetingUrl: null,
      meetingProvider: 'custom',
      startedAt: now,
      endedAt: null,
      durationSeconds: null,
      shareEnabled: false,
      shareExpiresAt: null,
      errorMessage: null,
      createdAt: now,
      updatedAt: now,
    };

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(meeting), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    const created = await createMeeting('jwt-token-123', {
      title: 'Sprint Planning',
      languageCode: 'multi',
      captureMode: 'mic_and_tab',
    });

    expect(created.id).toBe(meeting.id);
    expect(created.title).toBe('Sprint Planning');

    vi.unstubAllGlobals();
  });
});
