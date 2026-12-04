import type {
  ActionItemDto,
  HandoverContextResponse,
  ListPromisesQuery,
  ListPromisesResponse,
  MeetingQuestionDto,
  PromiseDto,
  UpdatePromiseRequest,
} from '@meetscribe/shared';
import type { ActionItemRow, PromiseRow, QuestionRow } from './database.types.js';
import { createSupabaseUserClient } from './supabase.js';
import { AppError } from '../utils/errors.js';

export type HandoverRawData = Omit<HandoverContextResponse, 'handoverBrief'>;

export interface PromisesRepository {
  listPromises(
    userId: string,
    accessToken: string,
    query: ListPromisesQuery,
  ): Promise<ListPromisesResponse>;
  updatePromise(
    userId: string,
    accessToken: string,
    promiseId: string,
    patch: UpdatePromiseRequest,
  ): Promise<PromiseDto | null>;
  getHandoverData(userId: string, accessToken: string, seriesId?: string): Promise<HandoverRawData>;
}

function mapPromise(row: PromiseRow, originMeetingTitle?: string | null): PromiseDto {
  return {
    id: row.id,
    userId: row.user_id,
    originMeetingId: row.origin_meeting_id,
    originMeetingTitle: originMeetingTitle ?? null,
    fulfilledMeetingId: row.fulfilled_meeting_id,
    sourceSegmentId: row.source_segment_id,
    promisor: row.promisor,
    promisee: row.promisee,
    commitmentText: row.commitment_text,
    dueDate: row.due_date,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapActionItem(row: ActionItemRow): ActionItemDto {
  return {
    id: row.id,
    meetingId: row.meeting_id,
    sourceSegmentId: row.source_segment_id,
    assigneeName: row.assignee_name,
    description: row.description,
    dueDate: row.due_date,
    priority: row.priority,
    status: row.status,
    externalProvider: row.external_provider,
    externalIssueKey: row.external_issue_key,
    externalIssueUrl: row.external_issue_url,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapQuestion(row: QuestionRow): MeetingQuestionDto {
  return {
    id: row.id,
    meetingId: row.meeting_id,
    transcriptSegmentId: row.transcript_segment_id,
    answeredSegmentId: row.answered_segment_id,
    askedBy: row.asked_by,
    questionText: row.question_text,
    status: row.status,
    createdAt: row.created_at,
  };
}

export class SupabasePromisesRepository implements PromisesRepository {
  public async listPromises(
    userId: string,
    accessToken: string,
    query: ListPromisesQuery,
  ): Promise<ListPromisesResponse> {
    const db = createSupabaseUserClient(accessToken);
    let builder = db
      .from('promises')
      .select('*', { count: 'exact' })
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .range(query.offset, query.offset + query.limit - 1);

    if (query.status) {
      builder = builder.eq('status', query.status);
    }
    if (query.originMeetingId) {
      builder = builder.eq('origin_meeting_id', query.originMeetingId);
    }

    const { data, error, count } = await builder;
    if (error) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to list promises.',
      });
    }

    const rows = data ?? [];
    const meetingIds = Array.from(new Set(rows.map((r) => r.origin_meeting_id)));
    const titleMap = new Map<string, string>();

    if (meetingIds.length > 0) {
      const { data: meetingsData } = await db
        .from('meetings')
        .select('id, title')
        .in('id', meetingIds)
        .eq('user_id', userId);
      for (const m of meetingsData ?? []) {
        titleMap.set(m.id, m.title);
      }
    }

    return {
      promises: rows.map((row) => mapPromise(row, titleMap.get(row.origin_meeting_id) ?? null)),
      total: count ?? 0,
      limit: query.limit,
      offset: query.offset,
    };
  }

  public async updatePromise(
    userId: string,
    accessToken: string,
    promiseId: string,
    patch: UpdatePromiseRequest,
  ): Promise<PromiseDto | null> {
    const db = createSupabaseUserClient(accessToken);
    const updatePatch: {
      status?: 'open' | 'fulfilled' | 'overdue' | 'cancelled';
      fulfilled_meeting_id?: string | null;
      due_date?: string | null;
    } = {};

    if (patch.status !== undefined) updatePatch.status = patch.status;
    if (patch.fulfilledMeetingId !== undefined) {
      updatePatch.fulfilled_meeting_id = patch.fulfilledMeetingId;
    }
    if (patch.dueDate !== undefined) updatePatch.due_date = patch.dueDate;

    const { data, error } = await db
      .from('promises')
      .update(updatePatch)
      .eq('id', promiseId)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();

    if (error) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to update promise.',
      });
    }

    return data ? mapPromise(data) : null;
  }

  public async getHandoverData(
    userId: string,
    accessToken: string,
    seriesId?: string,
  ): Promise<HandoverRawData> {
    const db = createSupabaseUserClient(accessToken);

    let seriesName: string | null = null;
    if (seriesId) {
      const { data: seriesRow } = await db
        .from('meeting_series')
        .select('id, name')
        .eq('id', seriesId)
        .eq('user_id', userId)
        .maybeSingle();

      if (!seriesRow) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Meeting series not found.',
        });
      }
      seriesName = seriesRow.name;
    }

    let meetingsQuery = db
      .from('meetings')
      .select('id, title, started_at, status')
      .eq('user_id', userId)
      .eq('status', 'completed')
      .order('started_at', { ascending: false })
      .limit(10);

    if (seriesId) {
      meetingsQuery = meetingsQuery.eq('series_id', seriesId);
    }

    const { data: recentMeetings, error: meetingsErr } = await meetingsQuery;
    if (meetingsErr) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to load prior meetings for handover.',
      });
    }

    const meetingsList = recentMeetings ?? [];
    const latestMeeting = meetingsList[0] ?? null;
    const meetingTitleMap = new Map(meetingsList.map((m) => [m.id, m.title]));
    const meetingIds = meetingsList.map((m) => m.id);

    let previousSummaryOverview: string | null = null;
    if (latestMeeting) {
      const { data: sumRow } = await db
        .from('meeting_summaries')
        .select('overview')
        .eq('meeting_id', latestMeeting.id)
        .maybeSingle();
      previousSummaryOverview = sumRow?.overview ?? null;
    }

    let promisesQuery = db
      .from('promises')
      .select('*')
      .eq('user_id', userId)
      .in('status', ['open', 'overdue'])
      .order('created_at', { ascending: false })
      .limit(20);

    if (seriesId) {
      if (meetingIds.length === 0) {
        return {
          seriesId,
          seriesName,
          previousMeeting: null,
          openPromises: [],
          openActionItems: [],
          unresolvedQuestions: [],
        };
      }
      promisesQuery = promisesQuery.in('origin_meeting_id', meetingIds);
    }

    const { data: promiseRows } = await promisesQuery;
    const openPromises = (promiseRows ?? []).map((row) =>
      mapPromise(row, meetingTitleMap.get(row.origin_meeting_id) ?? null),
    );

    if (meetingIds.length === 0) {
      return {
        seriesId: seriesId ?? null,
        seriesName,
        previousMeeting: null,
        openPromises,
        openActionItems: [],
        unresolvedQuestions: [],
      };
    }

    const [actionsRes, questionsRes] = await Promise.all([
      db
        .from('action_items')
        .select('*')
        .in('meeting_id', meetingIds)
        .in('status', ['open', 'in_progress'])
        .order('created_at', { ascending: false })
        .limit(20),
      db
        .from('meeting_questions')
        .select('*')
        .in('meeting_id', meetingIds)
        .in('status', ['unanswered', 'deferred'])
        .order('created_at', { ascending: false })
        .limit(15),
    ]);

    return {
      seriesId: seriesId ?? null,
      seriesName,
      previousMeeting: latestMeeting
        ? {
            id: latestMeeting.id,
            title: latestMeeting.title,
            startedAt: latestMeeting.started_at,
            summaryOverview: previousSummaryOverview,
          }
        : null,
      openPromises,
      openActionItems: (actionsRes.data ?? []).map((row) => ({
        ...mapActionItem(row),
        meetingTitle: meetingTitleMap.get(row.meeting_id) ?? 'Previous Meeting',
      })),
      unresolvedQuestions: (questionsRes.data ?? []).map((row) => ({
        ...mapQuestion(row),
        meetingTitle: meetingTitleMap.get(row.meeting_id) ?? 'Previous Meeting',
      })),
    };
  }
}
