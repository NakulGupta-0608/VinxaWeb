import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  detectMeetingProvider,
  type CreateMeetingRequest,
  type CreateMeetingSeriesRequest,
  type ListMeetingsQuery,
  type ListMeetingsResponse,
  type MeetingDetailDto,
  type MeetingDto,
  type MeetingSeriesDto,
  type UpdateMeetingRequest,
} from '@meetscribe/shared';
import { createApp } from '../app.js';
import type { MeetingsRepository } from '../db/meetingsRepository.js';
import { createRequireAuth } from '../middleware/auth.js';
import { MeetingsService } from '../services/meetingsService.js';

class InMemoryMeetingsTestRepo implements MeetingsRepository {
  private readonly series = new Map<string, MeetingSeriesDto>();
  private readonly meetings = new Map<string, MeetingDto>();

  public listSeries(userId: string): Promise<MeetingSeriesDto[]> {
    return Promise.resolve(Array.from(this.series.values()).filter((s) => s.userId === userId));
  }

  public createSeries(
    userId: string,
    _accessToken: string,
    input: CreateMeetingSeriesRequest,
  ): Promise<MeetingSeriesDto> {
    const now = new Date().toISOString();
    const record: MeetingSeriesDto = {
      id: crypto.randomUUID(),
      userId,
      name: input.name,
      description: input.description ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.series.set(record.id, record);
    return Promise.resolve(record);
  }

  public findSeriesById(
    userId: string,
    _accessToken: string,
    seriesId: string,
  ): Promise<MeetingSeriesDto | null> {
    const found = this.series.get(seriesId);
    return Promise.resolve(found && found.userId === userId ? found : null);
  }

  public listMeetings(
    userId: string,
    _accessToken: string,
    query: ListMeetingsQuery,
  ): Promise<ListMeetingsResponse> {
    const filtered = Array.from(this.meetings.values()).filter((m) => {
      if (m.userId !== userId) return false;
      if (query.seriesId && m.seriesId !== query.seriesId) return false;
      if (query.q && !m.title.toLowerCase().includes(query.q.toLowerCase())) return false;
      return true;
    });

    return Promise.resolve({
      meetings: filtered.slice(query.offset, query.offset + query.limit),
      total: filtered.length,
      limit: query.limit,
      offset: query.offset,
    });
  }

  public createMeeting(
    userId: string,
    _accessToken: string,
    input: CreateMeetingRequest,
    sttProvider: 'deepgram' | 'assemblyai',
  ): Promise<MeetingDto> {
    const now = new Date().toISOString();
    const meetingUrl = input.meetingUrl ?? null;
    const meeting: MeetingDto = {
      id: crypto.randomUUID(),
      userId,
      seriesId: input.seriesId ?? null,
      title: input.title,
      status: 'recording',
      languageCode: input.languageCode,
      sttProvider,
      aiProvider: null,
      captureMode: input.captureMode,
      meetingUrl,
      meetingProvider: input.meetingProvider ?? detectMeetingProvider(meetingUrl),
      startedAt: now,
      endedAt: null,
      durationSeconds: null,
      shareEnabled: false,
      shareExpiresAt: null,
      errorMessage: null,
      createdAt: now,
      updatedAt: now,
    };
    this.meetings.set(meeting.id, meeting);
    return Promise.resolve(meeting);
  }

  public getMeetingDetail(
    userId: string,
    _accessToken: string,
    meetingId: string,
  ): Promise<MeetingDetailDto | null> {
    const meeting = this.meetings.get(meetingId);
    if (!meeting || meeting.userId !== userId) return Promise.resolve(null);
    return Promise.resolve({
      meeting,
      participants: [],
      segments: [],
      summary: null,
      decisions: [],
      actionItems: [],
      highlights: [],
      questions: [],
      promises: [],
    });
  }

  public updateMeeting(
    userId: string,
    _accessToken: string,
    meetingId: string,
    input: UpdateMeetingRequest,
  ): Promise<MeetingDto | null> {
    const existing = this.meetings.get(meetingId);
    if (!existing || existing.userId !== userId) return Promise.resolve(null);
    const updated: MeetingDto = {
      ...existing,
      title: input.title ?? existing.title,
      seriesId: input.seriesId !== undefined ? input.seriesId : existing.seriesId,
      meetingUrl: input.meetingUrl !== undefined ? input.meetingUrl : existing.meetingUrl,
      meetingProvider:
        input.meetingUrl !== undefined
          ? detectMeetingProvider(input.meetingUrl)
          : existing.meetingProvider,
      updatedAt: new Date().toISOString(),
    };
    this.meetings.set(meetingId, updated);
    return Promise.resolve(updated);
  }

  public deleteMeeting(userId: string, _accessToken: string, meetingId: string): Promise<boolean> {
    const existing = this.meetings.get(meetingId);
    if (!existing || existing.userId !== userId) return Promise.resolve(false);
    return Promise.resolve(this.meetings.delete(meetingId));
  }
}

describe('Meetings CRUD & user isolation', () => {
  const USER_A = '11111111-1111-4111-8111-111111111111';
  const USER_B = '22222222-2222-4222-8222-222222222222';

  function buildTestApp() {
    const repo = new InMemoryMeetingsTestRepo();
    const service = new MeetingsService(repo);
    const authMiddleware = createRequireAuth((token) => {
      if (token === 'token-a') return Promise.resolve({ id: USER_A, email: 'a@example.com' });
      if (token === 'token-b') return Promise.resolve({ id: USER_B, email: 'b@example.com' });
      return Promise.resolve(null);
    });

    return createApp({ authMiddleware, meetingsService: service });
  }

  it('rejects unauthenticated requests to /api/v1/meetings with 401', async () => {
    const app = buildTestApp();
    const res = await request(app).get('/api/v1/meetings');
    expect(res.status).toBe(401);
  });

  it('rejects invalid create meeting payloads with 400 VALIDATION_ERROR', async () => {
    const app = buildTestApp();
    const res = await request(app)
      .post('/api/v1/meetings')
      .set('Authorization', 'Bearer token-a')
      .send({ title: '' });

    expect(res.status).toBe(400);
    expect((res.body as { error: { code: string } }).error.code).toBe('VALIDATION_ERROR');
  });

  it('supports create, list, detail, update, delete and isolates across users', async () => {
    const app = buildTestApp();

    const createRes = await request(app)
      .post('/api/v1/meetings')
      .set('Authorization', 'Bearer token-a')
      .send({
        title: 'Design Review',
        languageCode: 'en-US',
        captureMode: 'mic_only',
        meetingUrl: 'https://meet.google.com/abc-defg-hij',
      });

    expect(createRes.status).toBe(201);
    const created = createRes.body as MeetingDto;
    expect(created.title).toBe('Design Review');
    expect(created.userId).toBe(USER_A);
    expect(created.meetingProvider).toBe('google_meet');
    expect(created.meetingUrl).toBe('https://meet.google.com/abc-defg-hij');

    const listB = await request(app).get('/api/v1/meetings').set('Authorization', 'Bearer token-b');
    expect(listB.status).toBe(200);
    expect((listB.body as ListMeetingsResponse).meetings).toHaveLength(0);

    const detailB = await request(app)
      .get(`/api/v1/meetings/${created.id}`)
      .set('Authorization', 'Bearer token-b');
    expect(detailB.status).toBe(404);

    const detailA = await request(app)
      .get(`/api/v1/meetings/${created.id}`)
      .set('Authorization', 'Bearer token-a');
    expect(detailA.status).toBe(200);

    const updateA = await request(app)
      .patch(`/api/v1/meetings/${created.id}`)
      .set('Authorization', 'Bearer token-a')
      .set('Origin', 'chrome-extension://abcdefghijklmnop')
      .send({
        title: 'Updated Design Review',
        meetingUrl: 'https://teams.microsoft.com/l/meetup-join/xyz',
      });
    expect(updateA.status).toBe(200);
    expect(updateA.headers['access-control-allow-origin']).toBe(
      'chrome-extension://abcdefghijklmnop',
    );
    expect((updateA.body as MeetingDto).title).toBe('Updated Design Review');
    expect((updateA.body as MeetingDto).meetingProvider).toBe('microsoft_teams');

    const deleteA = await request(app)
      .delete(`/api/v1/meetings/${created.id}`)
      .set('Authorization', 'Bearer token-a');
    expect(deleteA.status).toBe(204);

    const afterDelete = await request(app)
      .get(`/api/v1/meetings/${created.id}`)
      .set('Authorization', 'Bearer token-a');
    expect(afterDelete.status).toBe(404);
  });
});
