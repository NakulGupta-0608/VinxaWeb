import {
  IndexMeetingMemoryResponseSchema,
  MemoryQueryResponseSchema,
  type IndexMeetingMemoryResponse,
  type MemoryQueryRequest,
  type MemoryQueryResponse,
} from '@meetscribe/shared';
import { apiRequest } from './client';

export async function queryMeetingMemory(
  accessToken: string,
  payload: MemoryQueryRequest,
): Promise<MemoryQueryResponse> {
  return apiRequest('/memory/query', MemoryQueryResponseSchema, {
    method: 'POST',
    accessToken,
    body: JSON.stringify(payload),
  });
}

export async function indexMeetingMemory(
  accessToken: string,
  meetingId: string,
): Promise<IndexMeetingMemoryResponse> {
  return apiRequest(`/meetings/${meetingId}/index-memory`, IndexMeetingMemoryResponseSchema, {
    method: 'POST',
    accessToken,
  });
}
