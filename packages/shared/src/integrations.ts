import { z } from 'zod';
import { UuidSchema } from './contracts.js';
import { ActionItemDtoSchema } from './meetings.js';

export const IntegrationProviderSchema = z.enum(['jira', 'azure_devops']);
export type IntegrationProvider = z.infer<typeof IntegrationProviderSchema>;

export const CreateIntegrationRequestSchema = z
  .object({
    provider: IntegrationProviderSchema,
    name: z.string().trim().min(1, 'Integration name is required.').max(80),
    endpointUrl: z
      .string()
      .trim()
      .url('Please enter a valid base URL (e.g. https://yourorg.atlassian.net).')
      .max(300),
    projectKey: z
      .string()
      .trim()
      .min(1, 'Project key or name is required.')
      .max(100)
      .regex(/^[A-Za-z0-9._\-\s]+$/, 'Project key contains invalid characters.'),
    usernameOrEmail: z.string().trim().max(180).optional(),
    apiToken: z.string().trim().min(1, 'API token / PAT is required.').max(512),
    isActive: z.boolean().default(true),
  })
  .superRefine((data, ctx) => {
    if (
      data.provider === 'jira' &&
      (!data.usernameOrEmail || !data.usernameOrEmail.includes('@'))
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['usernameOrEmail'],
        message: 'Jira Cloud requires your Atlassian account email.',
      });
    }
  });

export type CreateIntegrationRequest = z.infer<typeof CreateIntegrationRequestSchema>;

export const IntegrationDtoSchema = z.object({
  id: UuidSchema,
  userId: UuidSchema,
  provider: IntegrationProviderSchema,
  name: z.string(),
  endpointUrl: z.string(),
  projectKey: z.string(),
  credentialMask: z.string(),
  isActive: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type IntegrationDto = z.infer<typeof IntegrationDtoSchema>;

export const ListIntegrationsResponseSchema = z.object({
  integrations: z.array(IntegrationDtoSchema),
});
export type ListIntegrationsResponse = z.infer<typeof ListIntegrationsResponseSchema>;

export const TestIntegrationResponseSchema = z.object({
  integrationId: UuidSchema,
  provider: IntegrationProviderSchema,
  ok: z.boolean(),
  statusCode: z.number().int().nullable(),
  message: z.string(),
  latencyMs: z.number().int().nonnegative(),
});
export type TestIntegrationResponse = z.infer<typeof TestIntegrationResponseSchema>;

export const ExportActionItemRequestSchema = z.object({
  integrationId: UuidSchema,
});
export type ExportActionItemRequest = z.infer<typeof ExportActionItemRequestSchema>;

export const WebhookDeliveryStatusSchema = z.enum(['pending', 'succeeded', 'failed']);
export type WebhookDeliveryStatus = z.infer<typeof WebhookDeliveryStatusSchema>;

export const WebhookDeliveryDtoSchema = z.object({
  id: UuidSchema,
  integrationId: UuidSchema,
  meetingId: UuidSchema,
  actionItemId: UuidSchema.nullable(),
  eventType: z.string(),
  responseStatus: z.number().int().nullable(),
  responseBody: z.string().nullable(),
  attemptCount: z.number().int().nonnegative(),
  status: WebhookDeliveryStatusSchema,
  nextRetryAt: z.string().nullable(),
  createdAt: z.string(),
});
export type WebhookDeliveryDto = z.infer<typeof WebhookDeliveryDtoSchema>;

export const ListWebhookDeliveriesResponseSchema = z.object({
  deliveries: z.array(WebhookDeliveryDtoSchema),
});
export type ListWebhookDeliveriesResponse = z.infer<typeof ListWebhookDeliveriesResponseSchema>;

export const ExportActionItemResponseSchema = z.object({
  actionItem: ActionItemDtoSchema,
  delivery: WebhookDeliveryDtoSchema,
  externalIssueKey: z.string(),
  externalIssueUrl: z.string(),
});
export type ExportActionItemResponse = z.infer<typeof ExportActionItemResponseSchema>;
