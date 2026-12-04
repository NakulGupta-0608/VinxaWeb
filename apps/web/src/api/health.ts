import { HealthResponseSchema, type HealthResponse } from '@meetscribe/shared';
import { apiRequest } from './client';

export async function fetchBackendHealth(): Promise<HealthResponse> {
  return apiRequest('/health', HealthResponseSchema, {
    method: 'GET',
  });
}
