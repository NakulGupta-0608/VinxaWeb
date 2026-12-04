import type {
  ActionItemDto,
  IntegrationProvider,
  WebhookDeliveryDto,
  WebhookDeliveryStatus,
} from '@meetscribe/shared';
import { AppError } from '../utils/errors.js';
import type {
  ActionItemRow,
  Json,
  WebhookDeliveryRow,
  WebhookIntegrationRow,
} from './database.types.js';
import { createSupabaseUserClient } from './supabase.js';

export interface StoredIntegrationRecord {
  id: string;
  userId: string;
  provider: IntegrationProvider;
  name: string;
  endpointUrl: string;
  projectKey: string;
  encryptedCredentials: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ActionItemExportContext {
  actionItem: ActionItemDto;
  meeting: {
    id: string;
    title: string;
    startedAt: string;
  };
}

export interface IntegrationsRepository {
  listIntegrations(userId: string, accessToken: string): Promise<StoredIntegrationRecord[]>;
  getIntegrationById(
    userId: string,
    accessToken: string,
    integrationId: string,
  ): Promise<StoredIntegrationRecord | null>;
  createIntegration(
    userId: string,
    accessToken: string,
    input: {
      provider: IntegrationProvider;
      name: string;
      endpointUrl: string;
      projectKey: string;
      encryptedCredentials: string;
      isActive: boolean;
    },
  ): Promise<StoredIntegrationRecord>;
  deleteIntegration(userId: string, accessToken: string, integrationId: string): Promise<boolean>;
  getActionItemWithMeeting(
    userId: string,
    accessToken: string,
    actionItemId: string,
  ): Promise<ActionItemExportContext | null>;
  updateActionItemExternalRef(
    userId: string,
    accessToken: string,
    actionItemId: string,
    ref: {
      provider: IntegrationProvider;
      externalIssueKey: string;
      externalIssueUrl: string;
    },
  ): Promise<ActionItemDto | null>;
  createWebhookDelivery(
    accessToken: string,
    input: {
      integrationId: string;
      meetingId: string;
      actionItemId: string | null;
      eventType: string;
      payload: Record<string, unknown>;
      responseStatus: number | null;
      responseBody: string | null;
      attemptCount: number;
      status: WebhookDeliveryStatus;
      nextRetryAt: string | null;
    },
  ): Promise<WebhookDeliveryDto>;
  listWebhookDeliveries(
    userId: string,
    accessToken: string,
    integrationId?: string,
  ): Promise<WebhookDeliveryDto[]>;
}

function mapIntegrationRecord(row: WebhookIntegrationRow): StoredIntegrationRecord {
  return {
    id: row.id,
    userId: row.user_id,
    provider: row.provider,
    name: row.name,
    endpointUrl: row.endpoint_url,
    projectKey: row.project_key,
    encryptedCredentials: row.encrypted_credentials,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapActionItem(row: ActionItemRow): ActionItemDto {
  return {
    id: row.id,
    meetingId: row.meeting_id,
    sourceSegmentId: row.source_segment_id,
    assigneeName: row.assignee_name,
    description: row.description,
    dueDate: row.due_date,
    priority: row.priority,
    status: row.status,
    externalProvider: row.external_provider,
    externalIssueKey: row.external_issue_key,
    externalIssueUrl: row.external_issue_url,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapDelivery(row: WebhookDeliveryRow): WebhookDeliveryDto {
  return {
    id: row.id,
    integrationId: row.integration_id,
    meetingId: row.meeting_id,
    actionItemId: row.action_item_id,
    eventType: row.event_type,
    responseStatus: row.response_status,
    responseBody: row.response_body,
    attemptCount: row.attempt_count,
    status: row.status,
    nextRetryAt: row.next_retry_at,
    createdAt: row.created_at,
  };
}

export class SupabaseIntegrationsRepository implements IntegrationsRepository {
  public async listIntegrations(
    userId: string,
    accessToken: string,
  ): Promise<StoredIntegrationRecord[]> {
    const db = createSupabaseUserClient(accessToken);
    const { data, error } = await db
      .from('webhook_integrations')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (error) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to load webhook integrations.',
      });
    }

    return (data ?? []).map(mapIntegrationRecord);
  }

  public async getIntegrationById(
    userId: string,
    accessToken: string,
    integrationId: string,
  ): Promise<StoredIntegrationRecord | null> {
    const db = createSupabaseUserClient(accessToken);
    const { data, error } = await db
      .from('webhook_integrations')
      .select('*')
      .eq('id', integrationId)
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to retrieve webhook integration.',
      });
    }

    return data ? mapIntegrationRecord(data) : null;
  }

  public async createIntegration(
    userId: string,
    accessToken: string,
    input: {
      provider: IntegrationProvider;
      name: string;
      endpointUrl: string;
      projectKey: string;
      encryptedCredentials: string;
      isActive: boolean;
    },
  ): Promise<StoredIntegrationRecord> {
    const db = createSupabaseUserClient(accessToken);
    const { data, error } = await db
      .from('webhook_integrations')
      .insert({
        user_id: userId,
        provider: input.provider,
        name: input.name,
        endpoint_url: input.endpointUrl,
        project_key: input.projectKey,
        encrypted_credentials: input.encryptedCredentials,
        is_active: input.isActive,
      })
      .select('*')
      .single();

    if (error || !data) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to create webhook integration.',
      });
    }

    return mapIntegrationRecord(data);
  }

  public async deleteIntegration(
    userId: string,
    accessToken: string,
    integrationId: string,
  ): Promise<boolean> {
    const db = createSupabaseUserClient(accessToken);
    const { data, error } = await db
      .from('webhook_integrations')
      .delete()
      .eq('id', integrationId)
      .eq('user_id', userId)
      .select('id');

    if (error) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to delete webhook integration.',
      });
    }

    return (data ?? []).length > 0;
  }

  public async getActionItemWithMeeting(
    userId: string,
    accessToken: string,
    actionItemId: string,
  ): Promise<ActionItemExportContext | null> {
    const db = createSupabaseUserClient(accessToken);
    const { data: actionRow, error: actionErr } = await db
      .from('action_items')
      .select('*')
      .eq('id', actionItemId)
      .maybeSingle();

    if (actionErr) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to load action item.',
      });
    }
    if (!actionRow) {
      return null;
    }

    const { data: meetingRow, error: meetingErr } = await db
      .from('meetings')
      .select('id, title, started_at, user_id')
      .eq('id', actionRow.meeting_id)
      .eq('user_id', userId)
      .maybeSingle();

    if (meetingErr) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to verify parent meeting ownership.',
      });
    }
    if (!meetingRow) {
      return null;
    }

    return {
      actionItem: mapActionItem(actionRow),
      meeting: {
        id: meetingRow.id,
        title: meetingRow.title,
        startedAt: meetingRow.started_at,
      },
    };
  }

  public async updateActionItemExternalRef(
    _userId: string,
    accessToken: string,
    actionItemId: string,
    ref: {
      provider: IntegrationProvider;
      externalIssueKey: string;
      externalIssueUrl: string;
    },
  ): Promise<ActionItemDto | null> {
    const db = createSupabaseUserClient(accessToken);
    const { data, error } = await db
      .from('action_items')
      .update({
        external_provider: ref.provider,
        external_issue_key: ref.externalIssueKey,
        external_issue_url: ref.externalIssueUrl,
      })
      .eq('id', actionItemId)
      .select('*')
      .maybeSingle();

    if (error) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to link external ticket reference to action item.',
      });
    }

    return data ? mapActionItem(data) : null;
  }

  public async createWebhookDelivery(
    accessToken: string,
    input: {
      integrationId: string;
      meetingId: string;
      actionItemId: string | null;
      eventType: string;
      payload: Record<string, unknown>;
      responseStatus: number | null;
      responseBody: string | null;
      attemptCount: number;
      status: WebhookDeliveryStatus;
      nextRetryAt: string | null;
    },
  ): Promise<WebhookDeliveryDto> {
    const db = createSupabaseUserClient(accessToken);
    const { data, error } = await db
      .from('webhook_deliveries')
      .insert({
        integration_id: input.integrationId,
        meeting_id: input.meetingId,
        action_item_id: input.actionItemId,
        event_type: input.eventType,
        payload: input.payload as Json,
        response_status: input.responseStatus,
        response_body: input.responseBody,
        attempt_count: input.attemptCount,
        status: input.status,
        next_retry_at: input.nextRetryAt,
      })
      .select('*')
      .single();

    if (error || !data) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to record webhook delivery audit log.',
      });
    }

    return mapDelivery(data);
  }

  public async listWebhookDeliveries(
    _userId: string,
    accessToken: string,
    integrationId?: string,
  ): Promise<WebhookDeliveryDto[]> {
    const db = createSupabaseUserClient(accessToken);
    let query = db
      .from('webhook_deliveries')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50);

    if (integrationId) {
      query = query.eq('integration_id', integrationId);
    }

    const { data, error } = await query;
    if (error) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to load webhook delivery history.',
      });
    }

    return (data ?? []).map(mapDelivery);
  }
}
