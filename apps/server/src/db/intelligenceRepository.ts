import type {
  ActionItemDto,
  PublicMeetingNotesDto,
  UpdateActionItemRequest,
} from '@meetscribe/shared';
import type {
  ActionItemRow,
  DecisionEvidenceRow,
  DecisionRow,
  HighlightRow,
  ParticipantRow,
  SegmentRow,
} from './database.types.js';
import { createSupabaseUserClient, getSupabaseAdminClient } from './supabase.js';
import type { GroundedMeetingAnalysis } from '../providers/ai/types.js';
import { AppError } from '../utils/errors.js';

interface DecisionWithEvidenceRow extends DecisionRow {
  decision_evidence: DecisionEvidenceRow[];
}

export interface IntelligenceRepository {
  setMeetingStatus(
    userId: string,
    accessToken: string,
    meetingId: string,
    status: 'processing' | 'completed' | 'failed',
    options?: { errorMessage?: string | null; durationSeconds?: number | null },
  ): Promise<void>;
  saveMeetingIntelligence(
    userId: string,
    accessToken: string,
    meetingId: string,
    analysis: GroundedMeetingAnalysis,
    durationSeconds: number | null,
  ): Promise<void>;
  updateActionItem(
    userId: string,
    accessToken: string,
    actionItemId: string,
    patch: UpdateActionItemRequest,
  ): Promise<ActionItemDto | null>;
  enableShareLink(
    userId: string,
    accessToken: string,
    meetingId: string,
    tokenHash: string,
  ): Promise<{ shareEnabled: boolean; shareExpiresAt: string | null } | null>;
  disableShareLink(userId: string, accessToken: string, meetingId: string): Promise<boolean>;
  getPublicMeetingByTokenHash(tokenHash: string): Promise<PublicMeetingNotesDto | null>;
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

export class SupabaseIntelligenceRepository implements IntelligenceRepository {
  public async setMeetingStatus(
    userId: string,
    accessToken: string,
    meetingId: string,
    status: 'processing' | 'completed' | 'failed',
    options?: { errorMessage?: string | null; durationSeconds?: number | null },
  ): Promise<void> {
    const db = createSupabaseUserClient(accessToken);
    const updateData: {
      status: 'processing' | 'completed' | 'failed';
      error_message?: string | null;
      ended_at?: string;
      duration_seconds?: number | null;
    } = {
      status,
      error_message: options?.errorMessage ?? null,
    };

    if (status === 'completed') {
      updateData.ended_at = new Date().toISOString();
      if (options?.durationSeconds !== undefined) {
        updateData.duration_seconds = options.durationSeconds;
      }
    }

    const { error } = await db
      .from('meetings')
      .update(updateData)
      .eq('id', meetingId)
      .eq('user_id', userId);

    if (error) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to update meeting status.',
      });
    }
  }

  public async saveMeetingIntelligence(
    userId: string,
    accessToken: string,
    meetingId: string,
    analysis: GroundedMeetingAnalysis,
    durationSeconds: number | null,
  ): Promise<void> {
    const db = createSupabaseUserClient(accessToken);

    // Clear prior AI outputs for idempotent regeneration
    await Promise.all([
      db.from('decisions').delete().eq('meeting_id', meetingId),
      db.from('action_items').delete().eq('meeting_id', meetingId),
      db.from('promises').delete().eq('origin_meeting_id', meetingId).eq('user_id', userId),
    ]);

    const { error: summaryErr } = await db.from('meeting_summaries').upsert(
      {
        meeting_id: meetingId,
        overview: analysis.overview,
        key_topics: analysis.keyTopics,
        health_snapshot: analysis.healthSnapshot ?? {},
        model_name: analysis.modelName,
      },
      { onConflict: 'meeting_id' },
    );
    if (summaryErr) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to save meeting summary.',
      });
    }

    if (analysis.decisions.length > 0) {
      const { data: insertedDecisions, error: decErr } = await db
        .from('decisions')
        .insert(
          analysis.decisions.map((d) => ({
            meeting_id: meetingId,
            title: d.title,
            description: d.description,
            rationale: d.rationale,
            status: d.status,
          })),
        )
        .select('*');

      if (decErr || !insertedDecisions) {
        throw new AppError({
          statusCode: 500,
          code: 'INTERNAL_ERROR',
          message: 'Failed to save extracted decisions.',
        });
      }

      const evidenceRows: Array<{
        decision_id: string;
        transcript_segment_id: string;
        quote_text: string;
        start_ms: number;
        end_ms: number;
      }> = [];

      insertedDecisions.forEach((decRow, idx) => {
        const sourceDecision = analysis.decisions[idx];
        if (!sourceDecision) return;
        for (const ev of sourceDecision.evidence) {
          evidenceRows.push({
            decision_id: decRow.id,
            transcript_segment_id: ev.transcriptSegmentId,
            quote_text: ev.quoteText,
            start_ms: ev.startMs,
            end_ms: ev.endMs,
          });
        }
      });

      if (evidenceRows.length > 0) {
        const { error: evErr } = await db.from('decision_evidence').insert(evidenceRows);
        if (evErr) {
          throw new AppError({
            statusCode: 500,
            code: 'INTERNAL_ERROR',
            message: 'Failed to save decision evidence links.',
          });
        }
      }
    }

    if (analysis.actionItems.length > 0) {
      const { error: actionErr } = await db.from('action_items').insert(
        analysis.actionItems.map((item) => ({
          meeting_id: meetingId,
          source_segment_id: item.sourceSegmentId,
          assignee_name: item.assigneeName,
          description: item.description,
          due_date: item.dueDate,
          priority: item.priority,
          status: 'open' as const,
        })),
      );
      if (actionErr) {
        throw new AppError({
          statusCode: 500,
          code: 'INTERNAL_ERROR',
          message: 'Failed to save action items.',
        });
      }
    }

    if (analysis.promises.length > 0) {
      const { error: promiseErr } = await db.from('promises').insert(
        analysis.promises.map((p) => ({
          user_id: userId,
          origin_meeting_id: meetingId,
          source_segment_id: p.sourceSegmentId,
          promisor: p.promisor,
          promisee: p.promisee,
          commitment_text: p.commitmentText,
          due_date: p.dueDate,
          status: 'open' as const,
        })),
      );
      if (promiseErr) {
        throw new AppError({
          statusCode: 500,
          code: 'INTERNAL_ERROR',
          message: 'Failed to save promises.',
        });
      }
    }

    const { error: meetingErr } = await db
      .from('meetings')
      .update({
        status: 'completed',
        ai_provider: 'gemini',
        ended_at: new Date().toISOString(),
        duration_seconds: durationSeconds,
        error_message: null,
      })
      .eq('id', meetingId)
      .eq('user_id', userId);

    if (meetingErr) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to update meeting completion metadata.',
      });
    }
  }

  public async updateActionItem(
    _userId: string,
    accessToken: string,
    actionItemId: string,
    patch: UpdateActionItemRequest,
  ): Promise<ActionItemDto | null> {
    const db = createSupabaseUserClient(accessToken);
    const updatePatch: {
      status?: 'open' | 'in_progress' | 'done' | 'cancelled';
      assignee_name?: string | null;
      due_date?: string | null;
      priority?: 'low' | 'medium' | 'high';
    } = {};

    if (patch.status !== undefined) updatePatch.status = patch.status;
    if (patch.assigneeName !== undefined) updatePatch.assignee_name = patch.assigneeName;
    if (patch.dueDate !== undefined) updatePatch.due_date = patch.dueDate;
    if (patch.priority !== undefined) updatePatch.priority = patch.priority;

    const { data, error } = await db
      .from('action_items')
      .update(updatePatch)
      .eq('id', actionItemId)
      .select('*')
      .maybeSingle();

    if (error) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to update action item.',
      });
    }

    return data ? mapActionItem(data) : null;
  }

  public async enableShareLink(
    userId: string,
    accessToken: string,
    meetingId: string,
    tokenHash: string,
  ): Promise<{ shareEnabled: boolean; shareExpiresAt: string | null } | null> {
    const db = createSupabaseUserClient(accessToken);
    const { data, error } = await db
      .from('meetings')
      .update({
        share_enabled: true,
        share_token_hash: tokenHash,
        share_expires_at: null,
      })
      .eq('id', meetingId)
      .eq('user_id', userId)
      .select('share_enabled, share_expires_at')
      .maybeSingle();

    if (error) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to enable share link.',
      });
    }

    return data
      ? {
          shareEnabled: data.share_enabled,
          shareExpiresAt: data.share_expires_at,
        }
      : null;
  }

  public async disableShareLink(
    userId: string,
    accessToken: string,
    meetingId: string,
  ): Promise<boolean> {
    const db = createSupabaseUserClient(accessToken);
    const { data, error } = await db
      .from('meetings')
      .update({
        share_enabled: false,
        share_token_hash: null,
        share_expires_at: null,
      })
      .eq('id', meetingId)
      .eq('user_id', userId)
      .select('id');

    if (error) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to revoke share link.',
      });
    }

    return (data ?? []).length > 0;
  }

  public async getPublicMeetingByTokenHash(
    tokenHash: string,
  ): Promise<PublicMeetingNotesDto | null> {
    const adminDb = getSupabaseAdminClient();

    const { data: meeting, error: meetingErr } = await adminDb
      .from('meetings')
      .select(
        'id, title, status, language_code, started_at, ended_at, duration_seconds, share_enabled, share_expires_at',
      )
      .eq('share_token_hash', tokenHash)
      .eq('share_enabled', true)
      .maybeSingle();

    if (meetingErr) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to load shared meeting notes.',
      });
    }
    if (!meeting) {
      return null;
    }

    if (meeting.share_expires_at && new Date(meeting.share_expires_at) <= new Date()) {
      return null;
    }

    const meetingId = meeting.id;
    const [participantsRes, segmentsRes, summaryRes, decisionsRes, actionItemsRes, highlightsRes] =
      await Promise.all([
        adminDb.from('meeting_participants').select('*').eq('meeting_id', meetingId),
        adminDb
          .from('transcript_segments')
          .select('*')
          .eq('meeting_id', meetingId)
          .order('sequence_num', { ascending: true }),
        adminDb.from('meeting_summaries').select('*').eq('meeting_id', meetingId).maybeSingle(),
        adminDb
          .from('decisions')
          .select('*, decision_evidence(*)')
          .eq('meeting_id', meetingId)
          .order('created_at', { ascending: true })
          .returns<DecisionWithEvidenceRow[]>(),
        adminDb
          .from('action_items')
          .select('*')
          .eq('meeting_id', meetingId)
          .order('created_at', { ascending: true }),
        adminDb
          .from('highlights')
          .select('*')
          .eq('meeting_id', meetingId)
          .order('timestamp_ms', { ascending: true }),
      ]);

    const participants = (participantsRes.data ?? []) as ParticipantRow[];
    const nameMap = new Map(participants.map((p) => [p.speaker_key, p.display_name]));
    const summaryData = summaryRes.data;

    return {
      id: meeting.id,
      title: meeting.title,
      status: meeting.status,
      languageCode: meeting.language_code,
      startedAt: meeting.started_at,
      endedAt: meeting.ended_at,
      durationSeconds: meeting.duration_seconds,
      participants: participants.map((p) => ({
        speakerKey: p.speaker_key,
        displayName: p.display_name,
        sourceChannel: p.source_channel,
        speakingMs: p.speaking_ms,
      })),
      segments: ((segmentsRes.data ?? []) as SegmentRow[]).map((s) => ({
        id: s.id,
        speakerKey: s.speaker_key,
        displayName: nameMap.get(s.speaker_key) ?? s.speaker_key,
        sourceChannel: s.source_channel,
        sequenceNum: s.sequence_num,
        text: s.text,
        startMs: s.start_ms,
        endMs: s.end_ms,
      })),
      summary: summaryData
        ? {
            overview: summaryData.overview,
            keyTopics: Array.isArray(summaryData.key_topics) ? summaryData.key_topics : [],
            modelName: summaryData.model_name,
          }
        : null,
      decisions: (decisionsRes.data ?? []).map((d) => ({
        id: d.id,
        meetingId: d.meeting_id,
        title: d.title,
        description: d.description,
        rationale: d.rationale,
        status: d.status,
        evidence: (d.decision_evidence ?? []).map((ev) => ({
          id: ev.id,
          decisionId: ev.decision_id,
          transcriptSegmentId: ev.transcript_segment_id,
          quoteText: ev.quote_text,
          startMs: ev.start_ms,
          endMs: ev.end_ms,
        })),
        createdAt: d.created_at,
      })),
      actionItems: ((actionItemsRes.data ?? []) as ActionItemRow[]).map(mapActionItem),
      highlights: ((highlightsRes.data ?? []) as HighlightRow[]).map((h) => ({
        id: h.id,
        meetingId: h.meeting_id,
        transcriptSegmentId: h.transcript_segment_id,
        label: h.label,
        note: h.note,
        timestampMs: h.timestamp_ms,
        createdAt: h.created_at,
      })),
    };
  }
}
