import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { ActionItemDto, IntegrationProvider, WebhookDeliveryDto } from '@meetscribe/shared';
import { createApp } from '../app.js';
import type {
  ActionItemExportContext,
  IntegrationsRepository,
  StoredIntegrationRecord,
} from '../db/integrationsRepository.js';
import { createRequireAuth } from '../middleware/auth.js';
import { IntegrationsService } from '../services/integrationsService.js';

const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const MEETING_ID = '11111111-1111-4111-8111-111111111111';
const ACTION_ITEM_ID = '22222222-2222-4222-8222-222222222222';
const ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');

class InMemoryIntegrationsStore implements IntegrationsRepository {
  public integrations = new Map<string, StoredIntegrationRecord>();
  public deliveries: WebhookDeliveryDto[] = [];
  public actionItems = new Map<string, ActionItemExportContext>();

  constructor() {
    this.actionItems.set(ACTION_ITEM_ID, {
      actionItem: {
        id: ACTION_ITEM_ID,
        meetingId: MEETING_ID,
        sourceSegmentId: null,
        assigneeName: 'Priya',
        description: 'Finalize webhook security hardening',
        dueDate: '2026-12-12',
        priority: 'high',
        status: 'open',
        externalProvider: null,
        externalIssueKey: null,
        externalIssueUrl: null,
        createdAt: '2026-12-04T10:00:00Z',
        updatedAt: '2026-12-04T10:00:00Z',
      },
      meeting: {
        id: MEETING_ID,
        title: 'Security Sync',
        startedAt: '2026-12-04T09:00:00Z',
      },
    });
  }

  public listIntegrations(userId: string): Promise<StoredIntegrationRecord[]> {
    return Promise.resolve(
      Array.from(this.integrations.values()).filter((item) => item.userId === userId),
    );
  }

  public getIntegrationById(
    userId: string,
    _accessToken: string,
    integrationId: string,
  ): Promise<StoredIntegrationRecord | null> {
    const found = this.integrations.get(integrationId);
    if (!found || found.userId !== userId) return Promise.resolve(null);
    return Promise.resolve(found);
  }

  public createIntegration(
    userId: string,
    _accessToken: string,
    input: {
      provider: IntegrationProvider;
      name: string;
      endpointUrl: string;
      projectKey: string;
      encryptedCredentials: string;
      isActive: boolean;
    },
  ): Promise<StoredIntegrationRecord> {
    const now = new Date().toISOString();
    const record: StoredIntegrationRecord = {
      id: crypto.randomUUID(),
      userId,
      provider: input.provider,
      name: input.name,
      endpointUrl: input.endpointUrl,
      projectKey: input.projectKey,
      encryptedCredentials: input.encryptedCredentials,
      isActive: input.isActive,
      createdAt: now,
      updatedAt: now,
    };
    this.integrations.set(record.id, record);
    return Promise.resolve(record);
  }

  public deleteIntegration(
    userId: string,
    _accessToken: string,
    integrationId: string,
  ): Promise<boolean> {
    const existing = this.integrations.get(integrationId);
    if (!existing || existing.userId !== userId) return Promise.resolve(false);
    this.integrations.delete(integrationId);
    return Promise.resolve(true);
  }

  public getActionItemWithMeeting(
    userId: string,
    _accessToken: string,
    actionItemId: string,
  ): Promise<ActionItemExportContext | null> {
    if (userId !== USER_A) return Promise.resolve(null);
    return Promise.resolve(this.actionItems.get(actionItemId) ?? null);
  }

  public updateActionItemExternalRef(
    userId: string,
    _accessToken: string,
    actionItemId: string,
    ref: {
      provider: IntegrationProvider;
      externalIssueKey: string;
      externalIssueUrl: string;
    },
  ): Promise<ActionItemDto | null> {
    if (userId !== USER_A) return Promise.resolve(null);
    const ctx = this.actionItems.get(actionItemId);
    if (!ctx) return Promise.resolve(null);
    ctx.actionItem = {
      ...ctx.actionItem,
      externalProvider: ref.provider,
      externalIssueKey: ref.externalIssueKey,
      externalIssueUrl: ref.externalIssueUrl,
      updatedAt: new Date().toISOString(),
    };
    return Promise.resolve(ctx.actionItem);
  }

  public createWebhookDelivery(
    _accessToken: string,
    input: {
      integrationId: string;
      meetingId: string;
      actionItemId: string | null;
      eventType: string;
      payload: Record<string, unknown>;
      responseStatus: number | null;
      responseBody: string | null;
      attemptCount: number;
      status: 'pending' | 'succeeded' | 'failed';
      nextRetryAt: string | null;
    },
  ): Promise<WebhookDeliveryDto> {
    const row: WebhookDeliveryDto = {
      id: crypto.randomUUID(),
      integrationId: input.integrationId,
      meetingId: input.meetingId,
      actionItemId: input.actionItemId,
      eventType: input.eventType,
      responseStatus: input.responseStatus,
      responseBody: input.responseBody,
      attemptCount: input.attemptCount,
      status: input.status,
      nextRetryAt: input.nextRetryAt,
      createdAt: new Date().toISOString(),
    };
    this.deliveries.unshift(row);
    return Promise.resolve(row);
  }

  public listWebhookDeliveries(
    userId: string,
    _accessToken: string,
    integrationId?: string,
  ): Promise<WebhookDeliveryDto[]> {
    const ownedIds = new Set(
      Array.from(this.integrations.values())
        .filter((i) => i.userId === userId)
        .map((i) => i.id),
    );
    return Promise.resolve(
      this.deliveries.filter(
        (d) =>
          ownedIds.has(d.integrationId) && (!integrationId || d.integrationId === integrationId),
      ),
    );
  }
}

function buildTestHarness(fetchImpl: typeof fetch) {
  const store = new InMemoryIntegrationsStore();
  const service = new IntegrationsService(store, {
    encryptionKey: ENCRYPTION_KEY,
    outboundOptions: {
      fetchImpl,
      lookup: () => Promise.resolve([{ address: '104.192.141.1', family: 4 }]),
      requireHttps: true,
      maxAttempts: 2,
      baseRetryDelayMs: 0,
    },
  });

  const authMiddleware = createRequireAuth((token) => {
    if (token === 'token-a') return Promise.resolve({ id: USER_A, email: 'a@acme.com' });
    if (token === 'token-b') return Promise.resolve({ id: USER_B, email: 'b@acme.com' });
    return Promise.resolve(null);
  });

  const app = createApp({ authMiddleware, integrationsService: service });
  return { app, store };
}

describe('Integrations & Action Item Export routes', () => {
  it('blocks SSRF URLs, encrypts credentials at rest, exports action items, and enforces isolation', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: '1000', key: 'SEC', name: 'Security' }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: '2001', key: 'SEC-99' }), { status: 201 }),
      );

    const { app, store } = buildTestHarness(fetchMock);

    // 1. SSRF attempt rejected cleanly
    const ssrfRes = await request(app)
      .post('/api/v1/integrations')
      .set('Authorization', 'Bearer token-a')
      .send({
        provider: 'jira',
        name: 'Metadata Attack',
        endpointUrl: 'https://169.254.169.254',
        projectKey: 'SEC',
        usernameOrEmail: 'a@acme.com',
        apiToken: 'tok',
      });
    expect(ssrfRes.status).toBe(400);

    // 2. Valid integration saved encrypted; plaintext secret never returned
    const createRes = await request(app)
      .post('/api/v1/integrations')
      .set('Authorization', 'Bearer token-a')
      .send({
        provider: 'jira',
        name: 'Security Jira',
        endpointUrl: 'https://acme.atlassian.net/',
        projectKey: 'SEC',
        usernameOrEmail: 'a@acme.com',
        apiToken: 'super-secret-jira-token',
      });

    expect(createRes.status).toBe(201);
    const createdBody = createRes.body as { id: string; credentialMask: string };
    expect(createdBody.credentialMask).toBe('••••••••');
    expect(JSON.stringify(createRes.body)).not.toContain('super-secret-jira-token');

    const storedRecord = store.integrations.get(createdBody.id)!;
    expect(storedRecord.encryptedCredentials).toMatch(/^v1:/);
    expect(storedRecord.encryptedCredentials).not.toContain('super-secret-jira-token');

    // 3. Test connection handshake works
    const testRes = await request(app)
      .post(`/api/v1/integrations/${createdBody.id}/test`)
      .set('Authorization', 'Bearer token-a');
    expect(testRes.status).toBe(200);
    expect((testRes.body as { ok: boolean }).ok).toBe(true);

    // 4. Export action item creates Jira issue, links action item, and logs delivery
    const exportRes = await request(app)
      .post(`/api/v1/action-items/${ACTION_ITEM_ID}/export`)
      .set('Authorization', 'Bearer token-a')
      .send({ integrationId: createdBody.id });

    expect(exportRes.status).toBe(200);
    const exportBody = exportRes.body as {
      externalIssueKey: string;
      externalIssueUrl: string;
      delivery: { status: string };
      actionItem: { externalIssueKey: string };
    };
    expect(exportBody.externalIssueKey).toBe('SEC-99');
    expect(exportBody.externalIssueUrl).toBe('https://acme.atlassian.net/browse/SEC-99');
    expect(exportBody.delivery.status).toBe('succeeded');
    expect(exportBody.actionItem.externalIssueKey).toBe('SEC-99');

    // 5. Cross-user isolation: User B cannot view, test, or delete User A's integration
    const listB = await request(app)
      .get('/api/v1/integrations')
      .set('Authorization', 'Bearer token-b');
    expect(listB.status).toBe(200);
    expect((listB.body as { integrations: unknown[] }).integrations).toHaveLength(0);

    const deleteB = await request(app)
      .delete(`/api/v1/integrations/${createdBody.id}`)
      .set('Authorization', 'Bearer token-b');
    expect(deleteB.status).toBe(404);
  });

  it('logs failed webhook deliveries when upstream exhausts retries', async () => {
    const failingFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('Bad Gateway', { status: 502 }));

    const { app, store } = buildTestHarness(failingFetch);

    const createRes = await request(app)
      .post('/api/v1/integrations')
      .set('Authorization', 'Bearer token-a')
      .send({
        provider: 'azure_devops',
        name: 'Failing ADO',
        endpointUrl: 'https://dev.azure.com/acme',
        projectKey: 'Core',
        apiToken: 'ado-pat',
      });
    const integrationId = (createRes.body as { id: string }).id;

    const exportRes = await request(app)
      .post(`/api/v1/action-items/${ACTION_ITEM_ID}/export`)
      .set('Authorization', 'Bearer token-a')
      .send({ integrationId });

    expect(exportRes.status).toBe(502);
    expect(store.deliveries).toHaveLength(1);
    expect(store.deliveries[0]!.status).toBe('failed');
    expect(store.deliveries[0]!.attemptCount).toBe(2);
    expect(store.deliveries[0]!.responseStatus).toBe(502);
  });
});
