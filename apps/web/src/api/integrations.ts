import { z } from 'zod';
import {
  ExportActionItemResponseSchema,
  IntegrationDtoSchema,
  ListIntegrationsResponseSchema,
  ListWebhookDeliveriesResponseSchema,
  TestIntegrationResponseSchema,
  type CreateIntegrationRequest,
  type ExportActionItemResponse,
  type IntegrationDto,
  type ListIntegrationsResponse,
  type ListWebhookDeliveriesResponse,
  type TestIntegrationResponse,
} from '@meetscribe/shared';
import { apiRequest } from './client';

export async function listIntegrations(accessToken: string): Promise<ListIntegrationsResponse> {
  return apiRequest('/integrations', ListIntegrationsResponseSchema, {
    method: 'GET',
    accessToken,
  });
}

export async function createIntegration(
  accessToken: string,
  payload: CreateIntegrationRequest,
): Promise<IntegrationDto> {
  return apiRequest('/integrations', IntegrationDtoSchema, {
    method: 'POST',
    accessToken,
    body: JSON.stringify(payload),
  });
}

export async function testIntegration(
  accessToken: string,
  integrationId: string,
): Promise<TestIntegrationResponse> {
  return apiRequest(`/integrations/${integrationId}/test`, TestIntegrationResponseSchema, {
    method: 'POST',
    accessToken,
  });
}

export async function deleteIntegration(accessToken: string, integrationId: string): Promise<void> {
  await apiRequest(`/integrations/${integrationId}`, z.undefined(), {
    method: 'DELETE',
    accessToken,
  });
}

export async function listWebhookDeliveries(
  accessToken: string,
  integrationId?: string,
): Promise<ListWebhookDeliveriesResponse> {
  const suffix = integrationId ? `?integrationId=${encodeURIComponent(integrationId)}` : '';
  return apiRequest(`/integrations/deliveries${suffix}`, ListWebhookDeliveriesResponseSchema, {
    method: 'GET',
    accessToken,
  });
}

export async function exportActionItem(
  accessToken: string,
  actionItemId: string,
  integrationId: string,
): Promise<ExportActionItemResponse> {
  return apiRequest(`/action-items/${actionItemId}/export`, ExportActionItemResponseSchema, {
    method: 'POST',
    accessToken,
    body: JSON.stringify({ integrationId }),
  });
}
