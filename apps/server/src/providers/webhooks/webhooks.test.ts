import { describe, expect, it, vi } from 'vitest';
import type { ActionItemDto } from '@meetscribe/shared';
import { AzureDevOpsWebhookClient } from './azureDevOpsClient.js';
import { JiraWebhookClient } from './jiraClient.js';

const publicLookup = () => Promise.resolve([{ address: '104.192.141.1', family: 4 }]);

const sampleActionItem: ActionItemDto = {
  id: '22222222-2222-4222-8222-222222222222',
  meetingId: '11111111-1111-4111-8111-111111111111',
  sourceSegmentId: null,
  assigneeName: 'Priya Nair',
  description: 'Ship webhook encryption audit and SSRF tests',
  dueDate: '2026-12-10',
  priority: 'high',
  status: 'open',
  externalProvider: null,
  externalIssueKey: null,
  externalIssueUrl: null,
  createdAt: '2026-12-04T10:00:00Z',
  updatedAt: '2026-12-04T10:00:00Z',
};

describe('JiraWebhookClient & AzureDevOpsWebhookClient', () => {
  it('builds valid Jira REST v3 payload, sends Basic auth, and retries on 503/429', async () => {
    const client = new JiraWebhookClient();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('rate limited', { status: 429 }))
      .mockResolvedValueOnce(new Response('unavailable', { status: 503 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: '10042', key: 'ENG-42' }), { status: 201 }),
      );

    const outcome = await client.exportActionItem(
      {
        integration: {
          id: '33333333-3333-4333-8333-333333333333',
          provider: 'jira',
          endpointUrl: 'https://acme.atlassian.net',
          projectKey: 'ENG',
        },
        credentials: {
          usernameOrEmail: 'owner@acme.com',
          apiToken: 'jira-secret-token',
        },
        meeting: {
          id: '11111111-1111-4111-8111-111111111111',
          title: 'Architecture Review',
          startedAt: '2026-12-04T09:00:00Z',
        },
        actionItem: sampleActionItem,
      },
      {
        fetchImpl: fetchMock,
        lookup: publicLookup,
        maxAttempts: 3,
        baseRetryDelayMs: 0,
      },
    );

    expect(outcome.ok).toBe(true);
    expect(outcome.attemptCount).toBe(3);
    expect(outcome.externalIssueKey).toBe('ENG-42');
    expect(outcome.externalIssueUrl).toBe('https://acme.atlassian.net/browse/ENG-42');

    const [calledUrl, init] = fetchMock.mock.calls[0]!;
    expect(calledUrl).toBe('https://acme.atlassian.net/rest/api/3/issue');
    const headers = init?.headers as Record<string, string>;
    expect(headers['Authorization']).toBe(
      `Basic ${Buffer.from('owner@acme.com:jira-secret-token').toString('base64')}`,
    );
    const parsedBody = JSON.parse(init?.body as string) as {
      fields: { project: { key: string }; priority: { name: string }; duedate: string };
    };
    expect(parsedBody.fields.project.key).toBe('ENG');
    expect(parsedBody.fields.priority.name).toBe('High');
    expect(parsedBody.fields.duedate).toBe('2026-12-10');
  });

  it('builds Azure DevOps JSON Patch work item payload and rejects redirects', async () => {
    const client = new AzureDevOpsWebhookClient();
    const okFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: 981,
          _links: { html: { href: 'https://dev.azure.com/acme/Platform/_workitems/edit/981' } },
        }),
        { status: 200 },
      ),
    );

    const okOutcome = await client.exportActionItem(
      {
        integration: {
          id: '44444444-4444-4444-8444-444444444444',
          provider: 'azure_devops',
          endpointUrl: 'https://dev.azure.com/acme',
          projectKey: 'Platform',
        },
        credentials: { apiToken: 'ado-pat-secret' },
        meeting: {
          id: '11111111-1111-4111-8111-111111111111',
          title: 'Sprint Planning',
          startedAt: '2026-12-04T09:00:00Z',
        },
        actionItem: sampleActionItem,
      },
      {
        fetchImpl: okFetch,
        lookup: publicLookup,
        baseRetryDelayMs: 0,
      },
    );

    expect(okOutcome.ok).toBe(true);
    expect(okOutcome.externalIssueKey).toBe('AB#981');
    expect(okOutcome.externalIssueUrl).toBe(
      'https://dev.azure.com/acme/Platform/_workitems/edit/981',
    );
    const [, adoInit] = okFetch.mock.calls[0]!;
    expect((adoInit?.headers as Record<string, string>)['Content-Type']).toBe(
      'application/json-patch+json',
    );

    const redirectFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 302 }));
    const redirectOutcome = await client.testConnection(
      'https://dev.azure.com/acme',
      'Platform',
      { apiToken: 'ado-pat-secret' },
      { fetchImpl: redirectFetch, lookup: publicLookup, baseRetryDelayMs: 0 },
    );

    expect(redirectOutcome.ok).toBe(false);
    expect(redirectOutcome.message).toMatch(/redirect/i);
  });
});
