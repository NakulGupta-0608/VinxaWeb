import type {
  MeetingParticipantDto,
  SourceChannel,
  TranscriptSegmentDto,
} from '@meetscribe/shared';
import type { ParticipantRow, SegmentRow } from './database.types.js';
import { createSupabaseUserClient } from './supabase.js';
import { AppError } from '../utils/errors.js';

export interface SessionTranscriptState {
  participants: MeetingParticipantDto[];
  maxSequenceNum: number;
}

export interface UpsertParticipantInput {
  meetingId: string;
  speakerKey: string;
  displayName: string;
  sourceChannel: SourceChannel;
  speakingMs: number;
  wordCount: number;
}

export interface InsertSegmentInput {
  meetingId: string;
  participantId: string | null;
  speakerKey: string;
  sourceChannel: SourceChannel;
  sequenceNum: number;
  text: string;
  startMs: number;
  endMs: number;
  confidence: number | null;
  detectedLanguage: string | null;
}

export interface TranscriptRepository {
  getSessionState(
    userId: string,
    accessToken: string,
    meetingId: string,
  ): Promise<SessionTranscriptState | null>;
  upsertParticipant(
    accessToken: string,
    input: UpsertParticipantInput,
  ): Promise<MeetingParticipantDto>;
  insertSegment(accessToken: string, input: InsertSegmentInput): Promise<TranscriptSegmentDto>;
  renameParticipant(
    userId: string,
    accessToken: string,
    meetingId: string,
    speakerKey: string,
    displayName: string,
  ): Promise<MeetingParticipantDto | null>;
  markMeetingCompleted(
    userId: string,
    accessToken: string,
    meetingId: string,
    durationSeconds: number,
  ): Promise<void>;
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

export class SupabaseTranscriptRepository implements TranscriptRepository {
  public async getSessionState(
    userId: string,
    accessToken: string,
    meetingId: string,
  ): Promise<SessionTranscriptState | null> {
    const db = createSupabaseUserClient(accessToken);

    const { data: meeting, error: meetingErr } = await db
      .from('meetings')
      .select('id')
      .eq('id', meetingId)
      .eq('user_id', userId)
      .maybeSingle();

    if (meetingErr) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to verify meeting ownership.',
      });
    }
    if (!meeting) {
      return null;
    }

    const [participantsRes, lastSegmentRes] = await Promise.all([
      db.from('meeting_participants').select('*').eq('meeting_id', meetingId),
      db
        .from('transcript_segments')
        .select('sequence_num')
        .eq('meeting_id', meetingId)
        .order('sequence_num', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    if (participantsRes.error || lastSegmentRes.error) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to load existing meeting transcript state.',
      });
    }

    return {
      participants: (participantsRes.data ?? []).map(mapParticipant),
      maxSequenceNum: lastSegmentRes.data?.sequence_num ?? 0,
    };
  }

  public async upsertParticipant(
    accessToken: string,
    input: UpsertParticipantInput,
  ): Promise<MeetingParticipantDto> {
    const db = createSupabaseUserClient(accessToken);
    const { data, error } = await db
      .from('meeting_participants')
      .upsert(
        {
          meeting_id: input.meetingId,
          speaker_key: input.speakerKey,
          display_name: input.displayName,
          source_channel: input.sourceChannel,
          speaking_ms: input.speakingMs,
          word_count: input.wordCount,
        },
        { onConflict: 'meeting_id,speaker_key' },
      )
      .select('*')
      .single();

    if (error || !data) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to save meeting participant.',
      });
    }

    return mapParticipant(data);
  }

  public async insertSegment(
    accessToken: string,
    input: InsertSegmentInput,
  ): Promise<TranscriptSegmentDto> {
    const db = createSupabaseUserClient(accessToken);
    const { data, error } = await db
      .from('transcript_segments')
      .insert({
        meeting_id: input.meetingId,
        participant_id: input.participantId,
        speaker_key: input.speakerKey,
        source_channel: input.sourceChannel,
        sequence_num: input.sequenceNum,
        text: input.text,
        start_ms: input.startMs,
        end_ms: input.endMs,
        confidence: input.confidence,
        detected_language: input.detectedLanguage,
      })
      .select('*')
      .single();

    if (error || !data) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to store transcript segment.',
      });
    }

    return mapSegment(data);
  }

  public async renameParticipant(
    userId: string,
    accessToken: string,
    meetingId: string,
    speakerKey: string,
    displayName: string,
  ): Promise<MeetingParticipantDto | null> {
    const db = createSupabaseUserClient(accessToken);

    const { data: meeting, error: meetingErr } = await db
      .from('meetings')
      .select('id')
      .eq('id', meetingId)
      .eq('user_id', userId)
      .maybeSingle();

    if (meetingErr) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to verify meeting ownership.',
      });
    }
    if (!meeting) {
      return null;
    }

    const { data, error } = await db
      .from('meeting_participants')
      .update({ display_name: displayName })
      .eq('meeting_id', meetingId)
      .eq('speaker_key', speakerKey)
      .select('*')
      .maybeSingle();

    if (error) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to rename participant.',
      });
    }

    return data ? mapParticipant(data) : null;
  }

  public async markMeetingCompleted(
    userId: string,
    accessToken: string,
    meetingId: string,
    durationSeconds: number,
  ): Promise<void> {
    const db = createSupabaseUserClient(accessToken);
    const { error } = await db
      .from('meetings')
      .update({
        status: 'completed',
        ended_at: new Date().toISOString(),
        duration_seconds: Math.max(0, Math.round(durationSeconds)),
      })
      .eq('id', meetingId)
      .eq('user_id', userId);

    if (error) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to finalize meeting status.',
      });
    }
  }
}
