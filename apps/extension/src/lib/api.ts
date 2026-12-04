import type { z } from 'zod';
import {
  ActionItemDtoSchema,
  ApiErrorEnvelopeSchema,
  CatchUpResponseSchema,
  HandoverContextResponseSchema,
  HealthResponseSchema,
  ListMeetingsResponseSchema,
  ListPromisesResponseSchema,
  MeetingDetailDtoSchema,
  MeetingDtoSchema,
  PromiseDtoSchema,
  StopMeetingResponseSchema,
  type ActionItemDto,
  type CatchUpRequest,
  type CatchUpResponse,
  type CreateMeetingRequest,
  type HandoverContextResponse,
  type HealthResponse,
  type ListMeetingsResponse,
  type ListPromisesResponse,
  type MeetingDetailDto,
  type MeetingDto,
  type PromiseDto,
  type PromiseStatus,
  type StopMeetingResponse,
  type StopOrAnalyzeMeetingRequest,
  type UpdateActionItemRequest,
} from '@meetscribe/shared';

async function extensionRequest<T>(
  serverUrl: string,
  path: string,
  schema: z.ZodType<T>,
  options: { method?: string; accessToken?: string; body?: string } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.accessToken) {
    headers['Authorization'] = `Bearer ${options.accessToken}`;
  }
  if (options.body) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`${serverUrl}/api/v1${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body,
  });

  if (res.status === 204) {
    return schema.parse(undefined);
  }

  const payload = (await res.json()) as unknown;
  if (!res.ok) {
    const errEnv = ApiErrorEnvelopeSchema.safeParse(payload);
    throw new Error(errEnv.success ? errEnv.data.error.message : `HTTP ${res.status}`);
  }

  return schema.parse(payload);
}

export function fetchHealth(serverUrl: string): Promise<HealthResponse> {
  return extensionRequest(serverUrl, '/health', HealthResponseSchema);
}

export function listRecentMeetings(
  serverUrl: string,
  accessToken: string,
): Promise<ListMeetingsResponse> {
  return extensionRequest(serverUrl, '/meetings?limit=15', ListMeetingsResponseSchema, {
    accessToken,
  });
}

export function createCompanionSession(
  serverUrl: string,
  accessToken: string,
  payload: CreateMeetingRequest,
): Promise<MeetingDto> {
  return extensionRequest(serverUrl, '/meetings', MeetingDtoSchema, {
    method: 'POST',
    accessToken,
    body: JSON.stringify(payload),
  });
}

export function getMeetingDetail(
  serverUrl: string,
  accessToken: string,
  meetingId: string,
): Promise<MeetingDetailDto> {
  return extensionRequest(serverUrl, `/meetings/${meetingId}`, MeetingDetailDtoSchema, {
    accessToken,
  });
}

export function stopAndSummarize(
  serverUrl: string,
  accessToken: string,
  meetingId: string,
  payload?: StopOrAnalyzeMeetingRequest,
): Promise<StopMeetingResponse> {
  return extensionRequest(serverUrl, `/meetings/${meetingId}/stop`, StopMeetingResponseSchema, {
    method: 'POST',
    accessToken,
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
}

export function generateCatchUp(
  serverUrl: string,
  accessToken: string,
  meetingId: string,
  payload: CatchUpRequest = {},
): Promise<CatchUpResponse> {
  return extensionRequest(serverUrl, `/meetings/${meetingId}/catch-up`, CatchUpResponseSchema, {
    method: 'POST',
    accessToken,
    body: JSON.stringify(payload),
  });
}

export function updateActionItem(
  serverUrl: string,
  accessToken: string,
  actionItemId: string,
  patch: UpdateActionItemRequest,
): Promise<ActionItemDto> {
  return extensionRequest(serverUrl, `/action-items/${actionItemId}`, ActionItemDtoSchema, {
    method: 'PATCH',
    accessToken,
    body: JSON.stringify(patch),
  });
}

export function listOpenPromises(
  serverUrl: string,
  accessToken: string,
): Promise<ListPromisesResponse> {
  return extensionRequest(serverUrl, '/promises?status=open', ListPromisesResponseSchema, {
    accessToken,
  });
}

export function updatePromiseStatus(
  serverUrl: string,
  accessToken: string,
  promiseId: string,
  status: PromiseStatus,
): Promise<PromiseDto> {
  return extensionRequest(serverUrl, `/promises/${promiseId}`, PromiseDtoSchema, {
    method: 'PATCH',
    accessToken,
    body: JSON.stringify({ status }),
  });
}

export function fetchHandover(
  serverUrl: string,
  accessToken: string,
): Promise<HandoverContextResponse> {
  return extensionRequest(serverUrl, '/meetings/handover-context', HandoverContextResponseSchema, {
    accessToken,
  });
}
