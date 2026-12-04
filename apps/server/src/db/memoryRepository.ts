import { createSupabaseUserClient } from './supabase.js';
import type { RetrievedMemoryChunk } from '../providers/ai/types.js';
import type { TranscriptChunk } from '../services/ragChunker.js';
import { AppError } from '../utils/errors.js';

export interface IndexedChunkInput extends TranscriptChunk {
  embedding: number[];
}

export interface MemoryRepository {
  replaceMeetingEmbeddings(
    userId: string,
    accessToken: string,
    meetingId: string,
    chunks: IndexedChunkInput[],
  ): Promise<void>;
  searchMeetingChunks(
    userId: string,
    accessToken: string,
    queryEmbedding: number[],
    topK: number,
    meetingId?: string,
  ): Promise<RetrievedMemoryChunk[]>;
}

function toVectorLiteral(vec: number[]): string {
  return `[${vec.join(',')}]`;
}

export class SupabaseMemoryRepository implements MemoryRepository {
  public async replaceMeetingEmbeddings(
    userId: string,
    accessToken: string,
    meetingId: string,
    chunks: IndexedChunkInput[],
  ): Promise<void> {
    const db = createSupabaseUserClient(accessToken);

    const { error: delErr } = await db
      .from('meeting_embeddings')
      .delete()
      .eq('meeting_id', meetingId)
      .eq('user_id', userId);

    if (delErr) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to clear previous meeting embeddings.',
      });
    }

    if (chunks.length === 0) return;

    const { error: insErr } = await db.from('meeting_embeddings').insert(
      chunks.map((c) => ({
        user_id: userId,
        meeting_id: meetingId,
        chunk_index: c.chunkIndex,
        start_ms: c.startMs,
        end_ms: c.endMs,
        speaker_summary: c.speakerSummary,
        content: c.content,
        embedding: toVectorLiteral(c.embedding),
      })),
    );

    if (insErr) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to save meeting embeddings.',
      });
    }
  }

  public async searchMeetingChunks(
    userId: string,
    accessToken: string,
    queryEmbedding: number[],
    topK: number,
    meetingId?: string,
  ): Promise<RetrievedMemoryChunk[]> {
    const db = createSupabaseUserClient(accessToken);
    const { data, error } = await db.rpc('match_meeting_chunks', {
      query_embedding: toVectorLiteral(queryEmbedding),
      match_user_id: userId,
      match_count: meetingId ? Math.max(topK * 3, 18) : topK,
      similarity_threshold: 0.35,
    });

    if (error) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to search meeting embeddings.',
      });
    }

    const mapped: RetrievedMemoryChunk[] = (data ?? []).map((row) => ({
      meetingId: row.meeting_id,
      meetingTitle: row.meeting_title,
      startedAt: row.meeting_started_at,
      startMs: row.start_ms,
      endMs: row.end_ms,
      content: row.content,
      similarity: Math.max(0, Math.min(1, row.similarity)),
    }));

    const filtered = meetingId ? mapped.filter((c) => c.meetingId === meetingId) : mapped;
    return filtered.slice(0, topK);
  }
}
