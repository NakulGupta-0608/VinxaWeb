import {
  HandoverContextResponseSchema,
  ListPromisesResponseSchema,
  PromiseDtoSchema,
  type HandoverContextResponse,
  type ListPromisesResponse,
  type PromiseDto,
  type PromiseStatus,
  type UpdatePromiseRequest,
} from '@meetscribe/shared';
import { apiRequest } from './client';

export async function listPromises(
  accessToken: string,
  params?: { status?: PromiseStatus; limit?: number; offset?: number },
): Promise<ListPromisesResponse> {
  const search = new URLSearchParams();
  if (params?.status) search.set('status', params.status);
  if (params?.limit !== undefined) search.set('limit', String(params.limit));
  if (params?.offset !== undefined) search.set('offset', String(params.offset));
  const suffix = search.toString() ? `?${search.toString()}` : '';

  return apiRequest(`/promises${suffix}`, ListPromisesResponseSchema, {
    method: 'GET',
    accessToken,
  });
}

export async function updatePromise(
  accessToken: string,
  promiseId: string,
  patch: UpdatePromiseRequest,
): Promise<PromiseDto> {
  return apiRequest(`/promises/${promiseId}`, PromiseDtoSchema, {
    method: 'PATCH',
    accessToken,
    body: JSON.stringify(patch),
  });
}

export async function fetchHandoverContext(
  accessToken: string,
  seriesId?: string | null,
): Promise<HandoverContextResponse> {
  const suffix = seriesId ? `?seriesId=${encodeURIComponent(seriesId)}` : '';
  return apiRequest(`/meetings/handover-context${suffix}`, HandoverContextResponseSchema, {
    method: 'GET',
    accessToken,
  });
}
