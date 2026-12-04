import type {
  CreateHighlightRequest,
  HighlightDto,
  MeetingQuestionDto,
  UpdateQuestionStatusRequest,
} from '@meetscribe/shared';
import type { HighlightRow, QuestionRow } from './database.types.js';
import { createSupabaseUserClient } from './supabase.js';
import { AppError } from '../utils/errors.js';

export interface HighlightsRepository {
  createHighlight(
    userId: string,
    accessToken: string,
    meetingId: string,
    input: CreateHighlightRequest,
  ): Promise<HighlightDto | null>;
  deleteHighlight(
    userId: string,
    accessToken: string,
    meetingId: string,
    highlightId: string,
  ): Promise<boolean>;
  insertQuestion(
    accessToken: string,
    input: {
      meetingId: string;
      transcriptSegmentId: string;
      askedBy: string;
      questionText: string;
    },
  ): Promise<MeetingQuestionDto>;
  markQuestionAnswered(
    accessToken: string,
    questionId: string,
    answeredSegmentId: string,
  ): Promise<void>;
  updateQuestionStatus(
    userId: string,
    accessToken: string,
    meetingId: string,
    questionId: string,
    patch: UpdateQuestionStatusRequest,
  ): Promise<MeetingQuestionDto | null>;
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

export class SupabaseHighlightsRepository implements HighlightsRepository {
  private async verifyMeetingOwnership(
    userId: string,
    accessToken: string,
    meetingId: string,
  ): Promise<boolean> {
    const db = createSupabaseUserClient(accessToken);
    const { data, error } = await db
      .from('meetings')
      .select('id')
      .eq('id', meetingId)
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to verify meeting ownership.',
      });
    }
    return data !== null;
  }

  public async createHighlight(
    userId: string,
    accessToken: string,
    meetingId: string,
    input: CreateHighlightRequest,
  ): Promise<HighlightDto | null> {
    const owns = await this.verifyMeetingOwnership(userId, accessToken, meetingId);
    if (!owns) return null;

    const db = createSupabaseUserClient(accessToken);
    const { data, error } = await db
      .from('highlights')
      .insert({
        meeting_id: meetingId,
        transcript_segment_id: input.transcriptSegmentId ?? null,
        label: input.label,
        note: input.note ?? null,
        timestamp_ms: input.timestampMs,
      })
      .select('*')
      .single();

    if (error || !data) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to create highlight.',
      });
    }

    return mapHighlight(data);
  }

  public async deleteHighlight(
    userId: string,
    accessToken: string,
    meetingId: string,
    highlightId: string,
  ): Promise<boolean> {
    const owns = await this.verifyMeetingOwnership(userId, accessToken, meetingId);
    if (!owns) return false;

    const db = createSupabaseUserClient(accessToken);
    const { data, error } = await db
      .from('highlights')
      .delete()
      .eq('id', highlightId)
      .eq('meeting_id', meetingId)
      .select('id');

    if (error) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to delete highlight.',
      });
    }

    return (data ?? []).length > 0;
  }

  public async insertQuestion(
    accessToken: string,
    input: {
      meetingId: string;
      transcriptSegmentId: string;
      askedBy: string;
      questionText: string;
    },
  ): Promise<MeetingQuestionDto> {
    const db = createSupabaseUserClient(accessToken);
    const { data, error } = await db
      .from('meeting_questions')
      .insert({
        meeting_id: input.meetingId,
        transcript_segment_id: input.transcriptSegmentId,
        asked_by: input.askedBy,
        question_text: input.questionText,
        status: 'unanswered',
      })
      .select('*')
      .single();

    if (error || !data) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to store detected question.',
      });
    }

    return mapQuestion(data);
  }

  public async markQuestionAnswered(
    accessToken: string,
    questionId: string,
    answeredSegmentId: string,
  ): Promise<void> {
    const db = createSupabaseUserClient(accessToken);
    const { error } = await db
      .from('meeting_questions')
      .update({
        status: 'answered',
        answered_segment_id: answeredSegmentId,
      })
      .eq('id', questionId);

    if (error) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to mark question as answered.',
      });
    }
  }

  public async updateQuestionStatus(
    userId: string,
    accessToken: string,
    meetingId: string,
    questionId: string,
    patch: UpdateQuestionStatusRequest,
  ): Promise<MeetingQuestionDto | null> {
    const owns = await this.verifyMeetingOwnership(userId, accessToken, meetingId);
    if (!owns) return null;

    const db = createSupabaseUserClient(accessToken);
    const updatePatch: {
      status: 'unanswered' | 'answered' | 'deferred';
      answered_segment_id?: string | null;
    } = {
      status: patch.status,
    };
    if (patch.answeredSegmentId !== undefined) {
      updatePatch.answered_segment_id = patch.answeredSegmentId;
    }

    const { data, error } = await db
      .from('meeting_questions')
      .update(updatePatch)
      .eq('id', questionId)
      .eq('meeting_id', meetingId)
      .select('*')
      .maybeSingle();

    if (error) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to update question status.',
      });
    }

    return data ? mapQuestion(data) : null;
  }
}
