import type {
  CreateIntegrationRequest,
  ExportActionItemResponse,
  IntegrationDto,
  IntegrationProvider,
  ListWebhookDeliveriesResponse,
  TestIntegrationResponse,
} from '@meetscribe/shared';
import { env } from '../config/env.js';
import type {
  IntegrationsRepository,
  StoredIntegrationRecord,
} from '../db/integrationsRepository.js';
import { getWebhookClient } from '../providers/webhooks/factory.js';
import type {
  DecryptedIntegrationCredentials,
  OutboundRequestOptions,
  WebhookProviderClient,
} from '../providers/webhooks/types.js';
import { decryptSecret, encryptSecret } from '../utils/crypto.js';
import { AppError } from '../utils/errors.js';
import { validateOutboundWebhookUrl } from '../utils/ssrf.js';

export interface IntegrationsServiceOptions {
  encryptionKey?: string;
  outboundOptions?: OutboundRequestOptions;
  getClient?: (provider: IntegrationProvider) => WebhookProviderClient;
}

function toPublicIntegrationDto(record: StoredIntegrationRecord): IntegrationDto {
  return {
    id: record.id,
    userId: record.userId,
    provider: record.provider,
    name: record.name,
    endpointUrl: record.endpointUrl,
    projectKey: record.projectKey,
    credentialMask: '••••••••',
    isActive: record.isActive,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function parseStoredCredentials(rawJson: string): DecryptedIntegrationCredentials {
  try {
    const parsed = JSON.parse(rawJson) as { usernameOrEmail?: unknown; apiToken?: unknown };
    if (typeof parsed.apiToken !== 'string' || parsed.apiToken.trim() === '') {
      throw new Error('Missing apiToken');
    }
    return {
      usernameOrEmail:
        typeof parsed.usernameOrEmail === 'string' ? parsed.usernameOrEmail : undefined,
      apiToken: parsed.apiToken,
    };
  } catch {
    throw new AppError({
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      message: 'Stored integration credentials payload is malformed.',
    });
  }
}

export class IntegrationsService {
  private readonly repository: IntegrationsRepository;
  private readonly getEncryptionKey: () => string | undefined;
  private readonly outboundOptions: OutboundRequestOptions;
  private readonly getClient: (provider: IntegrationProvider) => WebhookProviderClient;

  constructor(repository: IntegrationsRepository, options: IntegrationsServiceOptions = {}) {
    this.repository = repository;
    this.getEncryptionKey = () =>
      options.encryptionKey !== undefined ? options.encryptionKey : env.INTEGRATION_ENCRYPTION_KEY;
    this.outboundOptions = options.outboundOptions ?? { requireHttps: true };
    this.getClient = options.getClient ?? getWebhookClient;
  }

  public async listIntegrations(userId: string, accessToken: string): Promise<IntegrationDto[]> {
    const rows = await this.repository.listIntegrations(userId, accessToken);
    return rows.map(toPublicIntegrationDto);
  }

  public async createIntegration(
    userId: string,
    accessToken: string,
    input: CreateIntegrationRequest,
  ): Promise<IntegrationDto> {
    const validatedUrl = await validateOutboundWebhookUrl(input.endpointUrl, {
      requireHttps: this.outboundOptions.requireHttps ?? true,
      lookup: this.outboundOptions.lookup,
    });
    const normalizedEndpointUrl = validatedUrl.toString().replace(/\/+$/, '');

    const serializedCredentials = JSON.stringify({
      ...(input.usernameOrEmail ? { usernameOrEmail: input.usernameOrEmail } : {}),
      apiToken: input.apiToken,
    });
    const encryptedCredentials = encryptSecret(serializedCredentials, this.getEncryptionKey());

    const created = await this.repository.createIntegration(userId, accessToken, {
      provider: input.provider,
      name: input.name,
      endpointUrl: normalizedEndpointUrl,
      projectKey: input.projectKey,
      encryptedCredentials,
      isActive: input.isActive,
    });

    return toPublicIntegrationDto(created);
  }

  public async deleteIntegration(
    userId: string,
    accessToken: string,
    integrationId: string,
  ): Promise<void> {
    const deleted = await this.repository.deleteIntegration(userId, accessToken, integrationId);
    if (!deleted) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Integration not found.',
      });
    }
  }

  public async testIntegration(
    userId: string,
    accessToken: string,
    integrationId: string,
  ): Promise<TestIntegrationResponse> {
    const record = await this.repository.getIntegrationById(userId, accessToken, integrationId);
    if (!record) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Integration not found.',
      });
    }

    const decryptedJson = decryptSecret(record.encryptedCredentials, this.getEncryptionKey());
    const credentials = parseStoredCredentials(decryptedJson);
    const client = this.getClient(record.provider);

    const outcome = await client.testConnection(
      record.endpointUrl,
      record.projectKey,
      credentials,
      this.outboundOptions,
    );

    return {
      integrationId: record.id,
      provider: record.provider,
      ok: outcome.ok,
      statusCode: outcome.statusCode,
      message: outcome.message,
      latencyMs: outcome.latencyMs,
    };
  }

  public async listDeliveries(
    userId: string,
    accessToken: string,
    integrationId?: string,
  ): Promise<ListWebhookDeliveriesResponse> {
    if (integrationId) {
      const existing = await this.repository.getIntegrationById(userId, accessToken, integrationId);
      if (!existing) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Integration not found.',
        });
      }
    }

    const deliveries = await this.repository.listWebhookDeliveries(
      userId,
      accessToken,
      integrationId,
    );
    return { deliveries };
  }

  public async exportActionItem(
    userId: string,
    accessToken: string,
    actionItemId: string,
    integrationId: string,
  ): Promise<ExportActionItemResponse> {
    const context = await this.repository.getActionItemWithMeeting(
      userId,
      accessToken,
      actionItemId,
    );
    if (!context) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Action item not found.',
      });
    }

    const integration = await this.repository.getIntegrationById(
      userId,
      accessToken,
      integrationId,
    );
    if (!integration) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Target webhook integration not found.',
      });
    }

    if (!integration.isActive) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Selected webhook integration is inactive.',
      });
    }

    const decryptedJson = decryptSecret(integration.encryptedCredentials, this.getEncryptionKey());
    const credentials = parseStoredCredentials(decryptedJson);
    const client = this.getClient(integration.provider);

    const outcome = await client.exportActionItem(
      {
        integration: {
          id: integration.id,
          provider: integration.provider,
          endpointUrl: integration.endpointUrl,
          projectKey: integration.projectKey,
        },
        credentials,
        meeting: context.meeting,
        actionItem: context.actionItem,
      },
      this.outboundOptions,
    );

    const delivery = await this.repository.createWebhookDelivery(accessToken, {
      integrationId: integration.id,
      meetingId: context.meeting.id,
      actionItemId: context.actionItem.id,
      eventType: `action_item.export.${integration.provider}`,
      payload: outcome.requestPayload,
      responseStatus: outcome.statusCode,
      responseBody: outcome.responseBody,
      attemptCount: outcome.attemptCount,
      status: outcome.ok ? 'succeeded' : 'failed',
      nextRetryAt: null,
    });

    if (!outcome.ok || !outcome.externalIssueKey || !outcome.externalIssueUrl) {
      throw new AppError({
        statusCode: 502,
        code: 'UPSTREAM_ERROR',
        message:
          outcome.errorMessage ??
          `Failed to export action item to ${integration.provider} after ${outcome.attemptCount} attempt(s).`,
      });
    }

    const updatedActionItem = await this.repository.updateActionItemExternalRef(
      userId,
      accessToken,
      context.actionItem.id,
      {
        provider: integration.provider,
        externalIssueKey: outcome.externalIssueKey,
        externalIssueUrl: outcome.externalIssueUrl,
      },
    );

    return {
      actionItem: updatedActionItem ?? {
        ...context.actionItem,
        externalProvider: integration.provider,
        externalIssueKey: outcome.externalIssueKey,
        externalIssueUrl: outcome.externalIssueUrl,
      },
      delivery,
      externalIssueKey: outcome.externalIssueKey,
      externalIssueUrl: outcome.externalIssueUrl,
    };
  }
}
