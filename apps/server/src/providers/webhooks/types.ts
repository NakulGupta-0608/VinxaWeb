import type { ActionItemDto, IntegrationProvider } from '@meetscribe/shared';
import type { DnsLookupFn } from '../../utils/ssrf.js';

export interface DecryptedIntegrationCredentials {
  usernameOrEmail?: string;
  apiToken: string;
}

export interface WebhookTargetConfig {
  id: string;
  provider: IntegrationProvider;
  endpointUrl: string;
  projectKey: string;
}

export interface ExportActionItemPayloadInput {
  integration: WebhookTargetConfig;
  credentials: DecryptedIntegrationCredentials;
  meeting: {
    id: string;
    title: string;
    startedAt: string;
  };
  actionItem: ActionItemDto;
}

export interface OutboundRequestOptions {
  fetchImpl?: typeof fetch;
  lookup?: DnsLookupFn;
  requireHttps?: boolean;
  maxAttempts?: number;
  baseRetryDelayMs?: number;
  timeoutMs?: number;
}

export interface TestConnectionOutcome {
  ok: boolean;
  statusCode: number | null;
  message: string;
  latencyMs: number;
}

export interface WebhookExportOutcome {
  ok: boolean;
  attemptCount: number;
  statusCode: number | null;
  responseBody: string | null;
  requestPayload: Record<string, unknown>;
  externalIssueKey: string | null;
  externalIssueUrl: string | null;
  errorMessage: string | null;
}

export interface WebhookProviderClient {
  readonly provider: IntegrationProvider;
  testConnection(
    endpointUrl: string,
    projectKey: string,
    credentials: DecryptedIntegrationCredentials,
    options?: OutboundRequestOptions,
  ): Promise<TestConnectionOutcome>;
  exportActionItem(
    input: ExportActionItemPayloadInput,
    options?: OutboundRequestOptions,
  ): Promise<WebhookExportOutcome>;
}
