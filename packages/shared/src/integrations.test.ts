import { describe, expect, it } from 'vitest';
import { CreateIntegrationRequestSchema, ExportActionItemRequestSchema } from './integrations.js';

describe('integration schemas', () => {
  it('requires Atlassian account email for Jira integrations', () => {
    const missingEmail = CreateIntegrationRequestSchema.safeParse({
      provider: 'jira',
      name: 'Engineering Jira',
      endpointUrl: 'https://acme.atlassian.net',
      projectKey: 'ENG',
      apiToken: 'jira-token-123',
    });

    expect(missingEmail.success).toBe(false);

    const validJira = CreateIntegrationRequestSchema.safeParse({
      provider: 'jira',
      name: 'Engineering Jira',
      endpointUrl: 'https://acme.atlassian.net',
      projectKey: 'ENG',
      usernameOrEmail: 'owner@acme.com',
      apiToken: 'jira-token-123',
    });

    expect(validJira.success).toBe(true);
  });

  it('allows Azure DevOps PAT configuration without usernameOrEmail', () => {
    const validAdo = CreateIntegrationRequestSchema.safeParse({
      provider: 'azure_devops',
      name: 'Core ADO',
      endpointUrl: 'https://dev.azure.com/acme',
      projectKey: 'Platform',
      apiToken: 'ado-pat-token-xyz',
    });

    expect(validAdo.success).toBe(true);

    const exportReq = ExportActionItemRequestSchema.safeParse({
      integrationId: '11111111-1111-4111-8111-111111111111',
    });
    expect(exportReq.success).toBe(true);
  });
});
