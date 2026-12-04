import type { IntegrationProvider } from '@meetscribe/shared';
import { AzureDevOpsWebhookClient } from './azureDevOpsClient.js';
import { JiraWebhookClient } from './jiraClient.js';
import type { WebhookProviderClient } from './types.js';

const jiraClient = new JiraWebhookClient();
const adoClient = new AzureDevOpsWebhookClient();

export function getWebhookClient(provider: IntegrationProvider): WebhookProviderClient {
  return provider === 'jira' ? jiraClient : adoClient;
}
