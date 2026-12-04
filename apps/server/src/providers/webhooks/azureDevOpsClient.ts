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

const AdoWorkItemResponseSchema = z.object({
  id: z.number().int().positive(),
  url: z.string().optional(),
  _links: z
    .object({
      html: z
        .object({
          href: z.string().url().optional(),
        })
        .optional(),
    })
    .optional(),
});

const AdoProjectResponseSchema = z.object({
  id: z.string().optional(),
  name: z.string().optional(),
});

function buildAdoAuthHeader(credentials: DecryptedIntegrationCredentials): string {
  const encoded = Buffer.from(`:${credentials.apiToken}`, 'utf8').toString('base64');
  return `Basic ${encoded}`;
}

function mapPriorityToAdo(priority: 'low' | 'medium' | 'high'): number {
  switch (priority) {
    case 'high':
      return 1;
    case 'low':
      return 3;
    default:
      return 2;
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildAdoPatchOperations(
  input: ExportActionItemPayloadInput,
): Array<{ op: 'add'; path: string; value: unknown }> {
  const { actionItem, meeting } = input;
  const title =
    actionItem.description.length > 120
      ? `${actionItem.description.slice(0, 117)}...`
      : actionItem.description;

  const htmlDescription = [
    `<p><strong>${escapeHtml(actionItem.description)}</strong></p>`,
    `<p>Meeting: ${escapeHtml(meeting.title)} (${escapeHtml(meeting.startedAt)})</p>`,
    `<p>Owner: ${escapeHtml(actionItem.assigneeName ?? 'Unassigned')} | Priority: ${escapeHtml(actionItem.priority)}</p>`,
    ...(actionItem.dueDate ? [`<p>Due Date: ${escapeHtml(actionItem.dueDate)}</p>`] : []),
    `<p><small>Exported by MeetScribe AI (Action Item ${escapeHtml(actionItem.id)})</small></p>`,
  ].join('\n');

  const ops: Array<{ op: 'add'; path: string; value: unknown }> = [
    { op: 'add', path: '/fields/System.Title', value: title },
    { op: 'add', path: '/fields/System.Description', value: htmlDescription },
    {
      op: 'add',
      path: '/fields/Microsoft.VSTS.Common.Priority',
      value: mapPriorityToAdo(actionItem.priority),
    },
    { op: 'add', path: '/fields/System.Tags', value: 'meetscribe-ai' },
  ];

  if (actionItem.dueDate) {
    ops.push({
      op: 'add',
      path: '/fields/Microsoft.VSTS.Scheduling.DueDate',
      value: `${actionItem.dueDate}T00:00:00Z`,
    });
  }

  return ops;
}

export class AzureDevOpsWebhookClient implements WebhookProviderClient {
  public readonly provider = 'azure_devops' as const;

  public async testConnection(
    endpointUrl: string,
    projectKey: string,
    credentials: DecryptedIntegrationCredentials,
    options?: OutboundRequestOptions,
  ): Promise<TestConnectionOutcome> {
    const baseUrl = normalizeBaseUrl(endpointUrl);
    const targetUrl = `${baseUrl}/_apis/projects/${encodeURIComponent(projectKey)}?api-version=7.1`;

    const result = await executeWebhookHttp(
      targetUrl,
      {
        method: 'GET',
        headers: {
          Authorization: buildAdoAuthHeader(credentials),
          Accept: 'application/json',
        },
      },
      { ...options, maxAttempts: options?.maxAttempts ?? 2 },
    );

    if (!result.ok) {
      return {
        ok: false,
        statusCode: result.statusCode,
        message: result.errorMessage ?? 'Azure DevOps connection test failed.',
        latencyMs: result.latencyMs,
      };
    }

    let projectName = projectKey;
    if (result.bodyText) {
      try {
        const parsed = AdoProjectResponseSchema.safeParse(JSON.parse(result.bodyText));
        if (parsed.success && parsed.data.name) {
          projectName = parsed.data.name;
        }
      } catch {
        // Keep fallback name
      }
    }

    return {
      ok: true,
      statusCode: result.statusCode,
      message: `Connected to Azure DevOps project ${projectName}.`,
      latencyMs: result.latencyMs,
    };
  }

  public async exportActionItem(
    input: ExportActionItemPayloadInput,
    options?: OutboundRequestOptions,
  ): Promise<WebhookExportOutcome> {
    const baseUrl = normalizeBaseUrl(input.integration.endpointUrl);
    const encodedProject = encodeURIComponent(input.integration.projectKey);
    const targetUrl = `${baseUrl}/${encodedProject}/_apis/wit/workitems/$Task?api-version=7.1`;
    const operations = buildAdoPatchOperations(input);
    const requestPayload = { operations };

    const result = await executeWebhookHttp(
      targetUrl,
      {
        method: 'POST',
        headers: {
          Authorization: buildAdoAuthHeader(input.credentials),
          Accept: 'application/json',
          'Content-Type': 'application/json-patch+json',
        },
        body: JSON.stringify(operations),
      },
      options,
    );

    if (!result.ok) {
      return {
        ok: false,
        attemptCount: result.attemptCount,
        statusCode: result.statusCode,
        responseBody: result.bodyText,
        requestPayload,
        externalIssueKey: null,
        externalIssueUrl: null,
        errorMessage: result.errorMessage ?? 'Failed to create Azure DevOps work item.',
      };
    }

    try {
      const parsedJson = result.bodyText ? (JSON.parse(result.bodyText) as unknown) : null;
      const parsed = AdoWorkItemResponseSchema.safeParse(parsedJson);
      if (!parsed.success) {
        return {
          ok: false,
          attemptCount: result.attemptCount,
          statusCode: result.statusCode,
          responseBody: result.bodyText,
          requestPayload,
          externalIssueKey: null,
          externalIssueUrl: null,
          errorMessage: 'Azure DevOps responded with an unexpected work item payload.',
        };
      }

      const id = parsed.data.id;
      const htmlUrl =
        parsed.data._links?.html?.href ?? `${baseUrl}/${encodedProject}/_workitems/edit/${id}`;

      return {
        ok: true,
        attemptCount: result.attemptCount,
        statusCode: result.statusCode,
        responseBody: result.bodyText,
        requestPayload,
        externalIssueKey: `AB#${id}`,
        externalIssueUrl: htmlUrl,
        errorMessage: null,
      };
    } catch {
      return {
        ok: false,
        attemptCount: result.attemptCount,
        statusCode: result.statusCode,
        responseBody: result.bodyText,
        requestPayload,
        externalIssueKey: null,
        externalIssueUrl: null,
        errorMessage: 'Azure DevOps returned non-JSON work item response.',
      };
    }
  }
}
