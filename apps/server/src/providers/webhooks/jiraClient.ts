import { z } from 'zod';
import { executeWebhookHttp, normalizeBaseUrl } from './httpClient.js';
import type {
  DecryptedIntegrationCredentials,
  ExportActionItemPayloadInput,
  OutboundRequestOptions,
  TestConnectionOutcome,
  WebhookExportOutcome,
  WebhookProviderClient,
} from './types.js';

const JiraIssueCreateResponseSchema = z.object({
  id: z.string().optional(),
  key: z.string().min(1),
  self: z.string().optional(),
});

const JiraProjectResponseSchema = z.object({
  id: z.string().optional(),
  key: z.string().optional(),
  name: z.string().optional(),
});

function buildJiraAuthHeader(credentials: DecryptedIntegrationCredentials): string {
  const user = credentials.usernameOrEmail?.trim() ?? '';
  const encoded = Buffer.from(`${user}:${credentials.apiToken}`, 'utf8').toString('base64');
  return `Basic ${encoded}`;
}

function mapPriorityToJira(priority: 'low' | 'medium' | 'high'): string {
  switch (priority) {
    case 'high':
      return 'High';
    case 'low':
      return 'Low';
    default:
      return 'Medium';
  }
}

function buildJiraPayload(input: ExportActionItemPayloadInput): Record<string, unknown> {
  const { actionItem, integration, meeting } = input;
  const summary =
    actionItem.description.length > 240
      ? `${actionItem.description.slice(0, 237)}...`
      : actionItem.description;

  const lines = [
    `Meeting: ${meeting.title} (${meeting.startedAt})`,
    `Meeting ID: ${meeting.id}`,
    `Action Item ID: ${actionItem.id}`,
    `Owner: ${actionItem.assigneeName ?? 'Unassigned'}`,
    `Priority: ${actionItem.priority}`,
    ...(actionItem.dueDate ? [`Due Date: ${actionItem.dueDate}`] : []),
    '',
    actionItem.description,
  ];

  const fields: Record<string, unknown> = {
    project: { key: integration.projectKey },
    summary,
    issuetype: { name: 'Task' },
    priority: { name: mapPriorityToJira(actionItem.priority) },
    labels: ['meetscribe-ai'],
    description: {
      type: 'doc',
      version: 1,
      content: lines.map((line) => ({
        type: 'paragraph',
        content: line.length > 0 ? [{ type: 'text', text: line }] : [],
      })),
    },
  };

  if (actionItem.dueDate) {
    fields['duedate'] = actionItem.dueDate;
  }

  return { fields };
}

export class JiraWebhookClient implements WebhookProviderClient {
  public readonly provider = 'jira' as const;

  public async testConnection(
    endpointUrl: string,
    projectKey: string,
    credentials: DecryptedIntegrationCredentials,
    options?: OutboundRequestOptions,
  ): Promise<TestConnectionOutcome> {
    const baseUrl = normalizeBaseUrl(endpointUrl);
    const targetUrl = `${baseUrl}/rest/api/3/project/${encodeURIComponent(projectKey)}`;

    const result = await executeWebhookHttp(
      targetUrl,
      {
        method: 'GET',
        headers: {
          Authorization: buildJiraAuthHeader(credentials),
          Accept: 'application/json',
        },
      },
      { ...options, maxAttempts: options?.maxAttempts ?? 2 },
    );

    if (!result.ok) {
      return {
        ok: false,
        statusCode: result.statusCode,
        message: result.errorMessage ?? 'Jira connection test failed.',
        latencyMs: result.latencyMs,
      };
    }

    let projectLabel = projectKey;
    if (result.bodyText) {
      try {
        const parsed = JiraProjectResponseSchema.safeParse(JSON.parse(result.bodyText));
        if (parsed.success && parsed.data.name) {
          projectLabel = `${parsed.data.name} (${parsed.data.key ?? projectKey})`;
        }
      } catch {
        // Keep fallback project label if JSON body wasn't returned.
      }
    }

    return {
      ok: true,
      statusCode: result.statusCode,
      message: `Connected to Jira project ${projectLabel}.`,
      latencyMs: result.latencyMs,
    };
  }

  public async exportActionItem(
    input: ExportActionItemPayloadInput,
    options?: OutboundRequestOptions,
  ): Promise<WebhookExportOutcome> {
    const baseUrl = normalizeBaseUrl(input.integration.endpointUrl);
    const targetUrl = `${baseUrl}/rest/api/3/issue`;
    const payload = buildJiraPayload(input);

    const result = await executeWebhookHttp(
      targetUrl,
      {
        method: 'POST',
        headers: {
          Authorization: buildJiraAuthHeader(input.credentials),
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      },
      options,
    );

    if (!result.ok) {
      return {
        ok: false,
        attemptCount: result.attemptCount,
        statusCode: result.statusCode,
        responseBody: result.bodyText,
        requestPayload: payload,
        externalIssueKey: null,
        externalIssueUrl: null,
        errorMessage: result.errorMessage ?? 'Failed to create Jira issue.',
      };
    }

    try {
      const parsedJson = result.bodyText ? (JSON.parse(result.bodyText) as unknown) : null;
      const parsed = JiraIssueCreateResponseSchema.safeParse(parsedJson);
      if (!parsed.success) {
        return {
          ok: false,
          attemptCount: result.attemptCount,
          statusCode: result.statusCode,
          responseBody: result.bodyText,
          requestPayload: payload,
          externalIssueKey: null,
          externalIssueUrl: null,
          errorMessage: 'Jira responded with an unexpected issue payload.',
        };
      }

      const key = parsed.data.key;
      return {
        ok: true,
        attemptCount: result.attemptCount,
        statusCode: result.statusCode,
        responseBody: result.bodyText,
        requestPayload: payload,
        externalIssueKey: key,
        externalIssueUrl: `${baseUrl}/browse/${encodeURIComponent(key)}`,
        errorMessage: null,
      };
    } catch {
      return {
        ok: false,
        attemptCount: result.attemptCount,
        statusCode: result.statusCode,
        responseBody: result.bodyText,
        requestPayload: payload,
        externalIssueKey: null,
        externalIssueUrl: null,
        errorMessage: 'Jira returned non-JSON issue creation response.',
      };
    }
  }
}
