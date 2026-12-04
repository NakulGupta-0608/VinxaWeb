import { z } from 'zod';
import {
  ActionItemDtoSchema,
  CatchUpResponseSchema,
  HighlightDtoSchema,
  ListMeetingSeriesResponseSchema,
  ListMeetingsResponseSchema,
  MeetingDetailDtoSchema,
  MeetingDtoSchema,
  MeetingParticipantDtoSchema,
  MeetingQuestionDtoSchema,
  MeetingSeriesDtoSchema,
  PublicMeetingNotesDtoSchema,
  ShareLinkResponseSchema,
  StopMeetingResponseSchema,
  type ActionItemDto,
  type CatchUpRequest,
  type CatchUpResponse,
  type CreateHighlightRequest,
  type CreateMeetingRequest,
  type CreateMeetingSeriesRequest,
  type HighlightDto,
  type ListMeetingSeriesResponse,
  type ListMeetingsResponse,
  type MeetingDetailDto,
  type MeetingDto,
  type MeetingParticipantDto,
  type MeetingQuestionDto,
  type MeetingSeriesDto,
  type PublicMeetingNotesDto,
  type ShareLinkResponse,
  type StopMeetingResponse,
  type StopOrAnalyzeMeetingRequest,
  type UpdateActionItemRequest,
  type UpdateMeetingRequest,
  type UpdateQuestionStatusRequest,
} from '@meetscribe/shared';
import { apiRequest } from './client';

export async function listMeetings(
  accessToken: string,
  params?: { q?: string; seriesId?: string; limit?: number; offset?: number },
): Promise<ListMeetingsResponse> {
  const search = new URLSearchParams();
  if (params?.q) search.set('q', params.q);
  if (params?.seriesId) search.set('seriesId', params.seriesId);
  if (params?.limit !== undefined) search.set('limit', String(params.limit));
  if (params?.offset !== undefined) search.set('offset', String(params.offset));
  const suffix = search.toString() ? `?${search.toString()}` : '';

  return apiRequest(`/meetings${suffix}`, ListMeetingsResponseSchema, {
    method: 'GET',
    accessToken,
  });
}

export async function createMeeting(
  accessToken: string,
  payload: CreateMeetingRequest,
): Promise<MeetingDto> {
  return apiRequest('/meetings', MeetingDtoSchema, {
    method: 'POST',
    accessToken,
    body: JSON.stringify(payload),
  });
}

export async function getMeetingDetail(
  accessToken: string,
  meetingId: string,
): Promise<MeetingDetailDto> {
  return apiRequest(`/meetings/${meetingId}`, MeetingDetailDtoSchema, {
    method: 'GET',
    accessToken,
  });
}

export async function updateMeeting(
  accessToken: string,
  meetingId: string,
  payload: UpdateMeetingRequest,
): Promise<MeetingDto> {
  return apiRequest(`/meetings/${meetingId}`, MeetingDtoSchema, {
    method: 'PATCH',
    accessToken,
    body: JSON.stringify(payload),
  });
}

export async function deleteMeeting(accessToken: string, meetingId: string): Promise<void> {
  await apiRequest(`/meetings/${meetingId}`, z.undefined(), {
    method: 'DELETE',
    accessToken,
  });
}

export async function listMeetingSeries(accessToken: string): Promise<ListMeetingSeriesResponse> {
  return apiRequest('/meeting-series', ListMeetingSeriesResponseSchema, {
    method: 'GET',
    accessToken,
  });
}

export async function createMeetingSeries(
  accessToken: string,
  payload: CreateMeetingSeriesRequest,
): Promise<MeetingSeriesDto> {
  return apiRequest('/meeting-series', MeetingSeriesDtoSchema, {
    method: 'POST',
    accessToken,
    body: JSON.stringify(payload),
  });
}

export async function renameParticipant(
  accessToken: string,
  meetingId: string,
  speakerKey: string,
  displayName: string,
): Promise<MeetingParticipantDto> {
  return apiRequest(
    `/meetings/${meetingId}/participants/${encodeURIComponent(speakerKey)}`,
    MeetingParticipantDtoSchema,
    {
      method: 'PATCH',
      accessToken,
      body: JSON.stringify({ displayName }),
    },
  );
}

export async function stopAndAnalyzeMeeting(
  accessToken: string,
  meetingId: string,
  payload?: StopOrAnalyzeMeetingRequest,
): Promise<StopMeetingResponse> {
  return apiRequest(`/meetings/${meetingId}/stop`, StopMeetingResponseSchema, {
    method: 'POST',
    accessToken,
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
}

export async function regenerateMeetingSummary(
  accessToken: string,
  meetingId: string,
  payload?: StopOrAnalyzeMeetingRequest,
): Promise<StopMeetingResponse> {
  return apiRequest(`/meetings/${meetingId}/summary/regenerate`, StopMeetingResponseSchema, {
    method: 'POST',
    accessToken,
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
}

export async function generateMeetingCatchUp(
  accessToken: string,
  meetingId: string,
  payload: CatchUpRequest = {},
): Promise<CatchUpResponse> {
  return apiRequest(`/meetings/${meetingId}/catch-up`, CatchUpResponseSchema, {
    method: 'POST',
    accessToken,
    body: JSON.stringify(payload),
  });
}

export async function createShareLink(
  accessToken: string,
  meetingId: string,
): Promise<ShareLinkResponse> {
  return apiRequest(`/meetings/${meetingId}/share`, ShareLinkResponseSchema, {
    method: 'POST',
    accessToken,
  });
}

export async function revokeShareLink(
  accessToken: string,
  meetingId: string,
): Promise<ShareLinkResponse> {
  return apiRequest(`/meetings/${meetingId}/share`, ShareLinkResponseSchema, {
    method: 'DELETE',
    accessToken,
  });
}

export async function updateActionItem(
  accessToken: string,
  actionItemId: string,
  patch: UpdateActionItemRequest,
): Promise<ActionItemDto> {
  return apiRequest(`/action-items/${actionItemId}`, ActionItemDtoSchema, {
    method: 'PATCH',
    accessToken,
    body: JSON.stringify(patch),
  });
}

export async function fetchPublicMeetingNotes(token: string): Promise<PublicMeetingNotesDto> {
  return apiRequest(`/public/meetings/${encodeURIComponent(token)}`, PublicMeetingNotesDtoSchema, {
    method: 'GET',
  });
}

export async function createHighlight(
  accessToken: string,
  meetingId: string,
  payload: CreateHighlightRequest,
): Promise<HighlightDto> {
  return apiRequest(`/meetings/${meetingId}/highlights`, HighlightDtoSchema, {
    method: 'POST',
    accessToken,
    body: JSON.stringify(payload),
  });
}

export async function deleteHighlight(
  accessToken: string,
  meetingId: string,
  highlightId: string,
): Promise<void> {
  await apiRequest(`/meetings/${meetingId}/highlights/${highlightId}`, z.undefined(), {
    method: 'DELETE',
    accessToken,
  });
}

export async function updateQuestionStatus(
  accessToken: string,
  meetingId: string,
  questionId: string,
  patch: UpdateQuestionStatusRequest,
): Promise<MeetingQuestionDto> {
  return apiRequest(`/meetings/${meetingId}/questions/${questionId}`, MeetingQuestionDtoSchema, {
    method: 'PATCH',
    accessToken,
    body: JSON.stringify(patch),
  });
}
