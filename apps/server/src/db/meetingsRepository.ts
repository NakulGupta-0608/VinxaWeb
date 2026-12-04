import type { PostgrestError } from '@supabase/supabase-js';
import {
  detectMeetingProvider,
  type ActionItemDto,
  type CreateMeetingRequest,
  type CreateMeetingSeriesRequest,
  type DecisionDto,
  type DecisionEvidenceDto,
  type HighlightDto,
  type ListMeetingsQuery,
  type ListMeetingsResponse,
  type MeetingDetailDto,
  type MeetingDto,
  type MeetingParticipantDto,
  type MeetingQuestionDto,
  type MeetingSeriesDto,
  type MeetingSummaryDto,
  type TranscriptSegmentDto,
  type UpdateMeetingRequest,
} from '@meetscribe/shared';
import type {
  ActionItemRow,
  Database,
  DecisionEvidenceRow,
  DecisionRow,
  HighlightRow,
  MeetingRow,
  MeetingSeriesRow,
  ParticipantRow,
  PromiseRow,
  QuestionRow,
  SegmentRow,
  SummaryRow,
} from './database.types.js';
import { createSupabaseUserClient } from './supabase.js';
import { AppError } from '../utils/errors.js';

interface DecisionWithEvidenceRow extends DecisionRow {
  decision_evidence: DecisionEvidenceRow[];
}

export interface MeetingsRepository {
  listSeries(userId: string, accessToken: string): Promise<MeetingSeriesDto[]>;
  createSeries(
    userId: string,
    accessToken: string,
    input: CreateMeetingSeriesRequest,
  ): Promise<MeetingSeriesDto>;
  findSeriesById(
    userId: string,
    accessToken: string,
    seriesId: string,
  ): Promise<MeetingSeriesDto | null>;
  listMeetings(
    userId: string,
    accessToken: string,
    query: ListMeetingsQuery,
  ): Promise<ListMeetingsResponse>;
  createMeeting(
    userId: string,
    accessToken: string,
    input: CreateMeetingRequest,
    sttProvider: 'deepgram' | 'assemblyai',
  ): Promise<MeetingDto>;
  getMeetingDetail(
    userId: string,
    accessToken: string,
    meetingId: string,
  ): Promise<MeetingDetailDto | null>;
  updateMeeting(
    userId: string,
    accessToken: string,
    meetingId: string,
    input: UpdateMeetingRequest,
  ): Promise<MeetingDto | null>;
  deleteMeeting(userId: string, accessToken: string, meetingId: string): Promise<boolean>;
}

function mapSeries(row: MeetingSeriesRow): MeetingSeriesDto {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    description: row.description,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapMeeting(row: MeetingRow): MeetingDto {
  return {
    id: row.id,
    userId: row.user_id,
    seriesId: row.series_id,
    title: row.title,
    status: row.status,
    languageCode: row.language_code,
    sttProvider: row.stt_provider,
    aiProvider: row.ai_provider,
    captureMode: row.capture_mode,
    meetingUrl: row.meeting_url ?? null,
    meetingProvider: row.meeting_provider ?? 'custom',
    startedAt: row.started_at,
    endedAt: row.ended_at,
    durationSeconds: row.duration_seconds,
    shareEnabled: row.share_enabled,
    shareExpiresAt: row.share_expires_at,
    errorMessage: row.error_message,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapParticipant(row: ParticipantRow): MeetingParticipantDto {
  return {
    id: row.id,
    meetingId: row.meeting_id,
    speakerKey: row.speaker_key,
    displayName: row.display_name,
    sourceChannel: row.source_channel,
    speakingMs: row.speaking_ms,
    wordCount: row.word_count,
    createdAt: row.created_at,
  };
}

function mapSegment(row: SegmentRow): TranscriptSegmentDto {
  return {
    id: row.id,
    meetingId: row.meeting_id,
    participantId: row.participant_id,
    speakerKey: row.speaker_key,
    sourceChannel: row.source_channel,
    sequenceNum: row.sequence_num,
    text: row.text,
    startMs: row.start_ms,
    endMs: row.end_ms,
    confidence: row.confidence,
    detectedLanguage: row.detected_language,
    createdAt: row.created_at,
  };
}

function mapSummary(row: SummaryRow): MeetingSummaryDto {
  return {
    id: row.id,
    meetingId: row.meeting_id,
    overview: row.overview,
    keyTopics: Array.isArray(row.key_topics) ? row.key_topics : [],
    healthSnapshot: row.health_snapshot ?? {},
    handoverSummary: row.handover_summary,
    modelName: row.model_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapDecisionEvidence(row: DecisionEvidenceRow): DecisionEvidenceDto {
  return {
    id: row.id,
    decisionId: row.decision_id,
    transcriptSegmentId: row.transcript_segment_id,
    quoteText: row.quote_text,
    startMs: row.start_ms,
    endMs: row.end_ms,
  };
}

function mapDecision(row: DecisionWithEvidenceRow): DecisionDto {
  return {
    id: row.id,
    meetingId: row.meeting_id,
    title: row.title,
    description: row.description,
    rationale: row.rationale,
    status: row.status,
    evidence: (row.decision_evidence ?? []).map(mapDecisionEvidence),
    createdAt: row.created_at,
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

function mapHighlight(row: HighlightRow): HighlightDto {
  return {
    id: row.id,
    meetingId: row.meeting_id,
    transcriptSegmentId: row.transcript_segment_id,
    label: row.label,
    note: row.note,
    timestampMs: row.timestamp_ms,
    createdAt: row.created_at,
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

function throwDbError(error: PostgrestError, context: string): never {
  if (error.code === '23503') {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: `${context}: referenced resource does not exist.`,
    });
  }
  if (error.code === '23505') {
    throw new AppError({
      statusCode: 409,
      code: 'CONFLICT',
      message: `${context}: duplicate resource conflict.`,
    });
  }
  throw new AppError({
    statusCode: 500,
    code: 'INTERNAL_ERROR',
    message: `${context}: database operation failed.`,
  });
}

export class SupabaseMeetingsRepository implements MeetingsRepository {
  public async listSeries(userId: string, accessToken: string): Promise<MeetingSeriesDto[]> {
    const db = createSupabaseUserClient(accessToken);
    const { data, error } = await db
      .from('meeting_series')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (error) {
      throwDbError(error, 'Failed to list meeting series');
    }

    return (data ?? []).map(mapSeries);
  }

  public async createSeries(
    userId: string,
    accessToken: string,
    input: CreateMeetingSeriesRequest,
  ): Promise<MeetingSeriesDto> {
    const db = createSupabaseUserClient(accessToken);
    const { data, error } = await db
      .from('meeting_series')
      .insert({
        user_id: userId,
        name: input.name,
        description: input.description ?? null,
      })
      .select('*')
      .single();

    if (error || !data) {
      if (error) throwDbError(error, 'Failed to create meeting series');
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to create meeting series.',
      });
    }

    return mapSeries(data);
  }

  public async findSeriesById(
    userId: string,
    accessToken: string,
    seriesId: string,
  ): Promise<MeetingSeriesDto | null> {
    const db = createSupabaseUserClient(accessToken);
    const { data, error } = await db
      .from('meeting_series')
      .select('*')
      .eq('id', seriesId)
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      throwDbError(error, 'Failed to fetch meeting series');
    }

    return data ? mapSeries(data) : null;
  }

  public async listMeetings(
    userId: string,
    accessToken: string,
    query: ListMeetingsQuery,
  ): Promise<ListMeetingsResponse> {
    const db = createSupabaseUserClient(accessToken);
    let builder = db
      .from('meetings')
      .select('*', { count: 'exact' })
      .eq('user_id', userId)
      .order('started_at', { ascending: false })
      .range(query.offset, query.offset + query.limit - 1);

    if (query.seriesId) {
      builder = builder.eq('series_id', query.seriesId);
    }
    if (query.q && query.q.length > 0) {
      builder = builder.ilike('title', `%${query.q}%`);
    }

    const { data, error, count } = await builder;
    if (error) {
      throwDbError(error, 'Failed to list meetings');
    }

    return {
      meetings: (data ?? []).map(mapMeeting),
      total: count ?? 0,
      limit: query.limit,
      offset: query.offset,
    };
  }

  public async createMeeting(
    userId: string,
    accessToken: string,
    input: CreateMeetingRequest,
    sttProvider: 'deepgram' | 'assemblyai',
  ): Promise<MeetingDto> {
    const db = createSupabaseUserClient(accessToken);
    const meetingUrl = input.meetingUrl ?? null;
    const meetingProvider = input.meetingProvider ?? detectMeetingProvider(meetingUrl);

    const baseInsert = {
      user_id: userId,
      series_id: input.seriesId ?? null,
      title: input.title,
      status: 'recording' as const,
      language_code: input.languageCode,
      stt_provider: sttProvider,
      capture_mode: input.captureMode,
    };

    const { data, error } = await db
      .from('meetings')
      .insert({
        ...baseInsert,
        meeting_url: meetingUrl,
        meeting_provider: meetingProvider,
      })
      .select('*')
      .single();

    if (error && (error.code === '42703' || error.code === 'PGRST204')) {
      // Fallback gracefully if 0003_meeting_links.sql has not yet been applied
      const fallback = await db.from('meetings').insert(baseInsert).select('*').single();
      if (fallback.error || !fallback.data) {
        if (fallback.error) throwDbError(fallback.error, 'Failed to create meeting');
        throw new AppError({
          statusCode: 500,
          code: 'INTERNAL_ERROR',
          message: 'Failed to create meeting.',
        });
      }
      return {
        ...mapMeeting(fallback.data),
        meetingUrl,
        meetingProvider,
      };
    }

    if (error || !data) {
      if (error) throwDbError(error, 'Failed to create meeting');
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to create meeting.',
      });
    }

    return mapMeeting(data);
  }

  public async getMeetingDetail(
    userId: string,
    accessToken: string,
    meetingId: string,
  ): Promise<MeetingDetailDto | null> {
    const db = createSupabaseUserClient(accessToken);

    const { data: meetingData, error: meetingError } = await db
      .from('meetings')
      .select('*')
      .eq('id', meetingId)
      .eq('user_id', userId)
      .maybeSingle();

    if (meetingError) {
      throwDbError(meetingError, 'Failed to fetch meeting');
    }
    if (!meetingData) {
      return null;
    }

    const [
      participantsRes,
      segmentsRes,
      summaryRes,
      decisionsRes,
      actionItemsRes,
      highlightsRes,
      questionsRes,
      promisesRes,
    ] = await Promise.all([
      db.from('meeting_participants').select('*').eq('meeting_id', meetingId),
      db
        .from('transcript_segments')
        .select('*')
        .eq('meeting_id', meetingId)
        .order('sequence_num', { ascending: true }),
      db.from('meeting_summaries').select('*').eq('meeting_id', meetingId).maybeSingle(),
      db
        .from('decisions')
        .select('*, decision_evidence(*)')
        .eq('meeting_id', meetingId)
        .order('created_at', { ascending: true })
        .returns<DecisionWithEvidenceRow[]>(),
      db
        .from('action_items')
        .select('*')
        .eq('meeting_id', meetingId)
        .order('created_at', { ascending: true }),
      db
        .from('highlights')
        .select('*')
        .eq('meeting_id', meetingId)
        .order('timestamp_ms', { ascending: true }),
      db
        .from('meeting_questions')
        .select('*')
        .eq('meeting_id', meetingId)
        .order('created_at', { ascending: true }),
      db
        .from('promises')
        .select('*')
        .eq('origin_meeting_id', meetingId)
        .eq('user_id', userId)
        .order('created_at', { ascending: true }),
    ]);

    if (participantsRes.error) throwDbError(participantsRes.error, 'Failed to load participants');
    if (segmentsRes.error) throwDbError(segmentsRes.error, 'Failed to load transcript');
    if (summaryRes.error) throwDbError(summaryRes.error, 'Failed to load summary');
    if (decisionsRes.error) throwDbError(decisionsRes.error, 'Failed to load decisions');
    if (actionItemsRes.error) throwDbError(actionItemsRes.error, 'Failed to load action items');
    if (highlightsRes.error) throwDbError(highlightsRes.error, 'Failed to load highlights');
    if (questionsRes.error) throwDbError(questionsRes.error, 'Failed to load questions');
    if (promisesRes.error) throwDbError(promisesRes.error, 'Failed to load promises');

    return {
      meeting: mapMeeting(meetingData),
      participants: (participantsRes.data ?? []).map(mapParticipant),
      segments: (segmentsRes.data ?? []).map(mapSegment),
      summary: summaryRes.data ? mapSummary(summaryRes.data) : null,
      decisions: (decisionsRes.data ?? []).map(mapDecision),
      actionItems: (actionItemsRes.data ?? []).map(mapActionItem),
      highlights: (highlightsRes.data ?? []).map(mapHighlight),
      questions: (questionsRes.data ?? []).map(mapQuestion),
      promises: ((promisesRes.data ?? []) as PromiseRow[]).map((p) => ({
        id: p.id,
        userId: p.user_id,
        originMeetingId: p.origin_meeting_id,
        fulfilledMeetingId: p.fulfilled_meeting_id,
        sourceSegmentId: p.source_segment_id,
        promisor: p.promisor,
        promisee: p.promisee,
        commitmentText: p.commitment_text,
        dueDate: p.due_date,
        status: p.status,
        createdAt: p.created_at,
        updatedAt: p.updated_at,
      })),
    };
  }

  public async updateMeeting(
    userId: string,
    accessToken: string,
    meetingId: string,
    input: UpdateMeetingRequest,
  ): Promise<MeetingDto | null> {
    const db = createSupabaseUserClient(accessToken);
    const patch: Database['public']['Tables']['meetings']['Update'] = {};
    if (input.title !== undefined) {
      patch.title = input.title;
    }
    if (input.seriesId !== undefined) {
      patch.series_id = input.seriesId;
    }
    if (input.meetingUrl !== undefined) {
      patch.meeting_url = input.meetingUrl;
      patch.meeting_provider = detectMeetingProvider(input.meetingUrl);
    }

    let { data, error } = await db
      .from('meetings')
      .update(patch)
      .eq('id', meetingId)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();

    if (error && (error.code === '42703' || error.code === 'PGRST204')) {
      const safePatch: Database['public']['Tables']['meetings']['Update'] = {};
      if (patch.title !== undefined) safePatch.title = patch.title;
      if (patch.series_id !== undefined) safePatch.series_id = patch.series_id;

      if (Object.keys(safePatch).length === 0) {
        const current = await db
          .from('meetings')
          .select('*')
          .eq('id', meetingId)
          .eq('user_id', userId)
          .maybeSingle();
        data = current.data;
        error = current.error;
      } else {
        const retried = await db
          .from('meetings')
          .update(safePatch)
          .eq('id', meetingId)
          .eq('user_id', userId)
          .select('*')
          .maybeSingle();
        data = retried.data;
        error = retried.error;
      }
    }

    if (error) {
      throwDbError(error, 'Failed to update meeting');
    }

    return data ? mapMeeting(data) : null;
  }

  public async deleteMeeting(
    userId: string,
    accessToken: string,
    meetingId: string,
  ): Promise<boolean> {
    const db = createSupabaseUserClient(accessToken);
    const { data, error } = await db
      .from('meetings')
      .delete()
      .eq('id', meetingId)
      .eq('user_id', userId)
      .select('id');

    if (error) {
      throwDbError(error, 'Failed to delete meeting');
    }

    return (data ?? []).length > 0;
  }
}
