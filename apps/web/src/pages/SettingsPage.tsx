import { useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  CheckCircle2,
  KeyRound,
  Plug,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  IntegrationDto,
  IntegrationProvider,
  TestIntegrationResponse,
  WebhookDeliveryDto,
} from '@meetscribe/shared';
import { ApiClientError } from '../api/client';
import {
  createIntegration,
  deleteIntegration,
  listIntegrations,
  listWebhookDeliveries,
  testIntegration,
} from '../api/integrations';
import { LayoutShell } from '../components/LayoutShell';
import { PrivacyControlsCard } from '../components/PrivacyControlsCard';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../hooks/useAuth';
import { useWebPrivacySettings } from '../lib/privacy';

export function SettingsPage() {
  const { accessToken } = useAuth();
  const { privacy, updatePrivacy } = useWebPrivacySettings();
  const [integrations, setIntegrations] = useState<IntegrationDto[]>([]);
  const [deliveries, setDeliveries] = useState<WebhookDeliveryDto[]>([]);
  const [loading, setLoading] = useState(Boolean(accessToken));
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const [provider, setProvider] = useState<IntegrationProvider>('jira');
  const [name, setName] = useState('');
  const [endpointUrl, setEndpointUrl] = useState('');
  const [projectKey, setProjectKey] = useState('');
  const [usernameOrEmail, setUsernameOrEmail] = useState('');
  const [apiToken, setApiToken] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, TestIntegrationResponse>>({});
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    if (!accessToken) {
      return;
    }

    let cancelled = false;

    Promise.all([listIntegrations(accessToken), listWebhookDeliveries(accessToken)])
      .then(([intRes, delRes]) => {
        if (cancelled) return;
        setIntegrations(intRes.integrations);
        setDeliveries(delRes.deliveries);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof ApiClientError ? err.message : 'Failed to load integration settings.',
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [accessToken, refreshTick]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!accessToken) return;

    setSubmitting(true);
    setError(null);
    setBanner(null);
    try {
      const created = await createIntegration(accessToken, {
        provider,
        name: name.trim(),
        endpointUrl: endpointUrl.trim(),
        projectKey: projectKey.trim(),
        ...(provider === 'jira' ? { usernameOrEmail: usernameOrEmail.trim() } : {}),
        apiToken: apiToken.trim(),
        isActive: true,
      });

      setIntegrations((prev) => [created, ...prev]);
      setName('');
      setEndpointUrl('');
      setProjectKey('');
      setUsernameOrEmail('');
      setApiToken('');
      setBanner(
        `Saved "${created.name}" (${created.provider === 'jira' ? 'Jira Cloud' : 'Azure DevOps'}). Credentials encrypted at rest with AES-256-GCM.`,
      );
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Could not save integration configuration.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleTest(integrationId: string) {
    if (!accessToken) return;
    setTestingId(integrationId);
    setError(null);
    try {
      const result = await testIntegration(accessToken, integrationId);
      setTestResults((prev) => ({ ...prev, [integrationId]: result }));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to test integration.');
    } finally {
      setTestingId(null);
    }
  }

  async function handleDelete(integrationId: string) {
    if (!accessToken) return;
    setDeletingId(integrationId);
    setError(null);
    setBanner(null);
    try {
      await deleteIntegration(accessToken, integrationId);
      setIntegrations((prev) => prev.filter((item) => item.id !== integrationId));
      setDeliveries((prev) => prev.filter((d) => d.integrationId !== integrationId));
      setBanner('Integration removed.');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to delete integration.');
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <LayoutShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white">
              Integrations & Security Settings
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Connect Jira Cloud or Azure DevOps to export action items with AES-256-GCM encrypted
              credentials and strict SSRF URL validation.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setRefreshTick((v) => v + 1);
            }}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
            {error}
          </div>
        )}

        {banner && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
            {banner}
          </div>
        )}

        <PrivacyControlsCard
          privacy={privacy}
          onChange={(next) => {
            updatePrivacy(next);
            setBanner('On-device privacy and PII redaction preferences saved.');
          }}
        />

        <div className="grid gap-6 lg:grid-cols-12">
          <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-lg lg:col-span-5">
            <div className="flex items-center gap-2">
              <Plug className="h-4 w-4 text-indigo-400" />
              <h2 className="text-base font-semibold text-white">Add Webhook Integration</h2>
            </div>

            <form onSubmit={(e) => void handleCreate(e)} className="mt-4 space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">Provider</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setProvider('jira')}
                    className={`rounded-lg border px-3 py-2 text-xs font-medium transition ${
                      provider === 'jira'
                        ? 'border-indigo-500 bg-indigo-500/15 text-indigo-200'
                        : 'border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    Jira Cloud (REST v3)
                  </button>
                  <button
                    type="button"
                    onClick={() => setProvider('azure_devops')}
                    className={`rounded-lg border px-3 py-2 text-xs font-medium transition ${
                      provider === 'azure_devops'
                        ? 'border-indigo-500 bg-indigo-500/15 text-indigo-200'
                        : 'border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    Azure DevOps (Work Items)
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Label</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={provider === 'jira' ? 'Engineering Jira' : 'Platform ADO'}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Base Endpoint URL (HTTPS required)
                </label>
                <input
                  type="url"
                  required
                  value={endpointUrl}
                  onChange={(e) => setEndpointUrl(e.target.value)}
                  placeholder={
                    provider === 'jira'
                      ? 'https://your-org.atlassian.net'
                      : 'https://dev.azure.com/your-org'
                  }
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  {provider === 'jira' ? 'Jira Project Key' : 'Azure DevOps Project Name'}
                </label>
                <input
                  type="text"
                  required
                  value={projectKey}
                  onChange={(e) => setProjectKey(e.target.value)}
                  placeholder={provider === 'jira' ? 'ENG' : 'MeetScribe'}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 outline-none focus:border-indigo-500"
                />
              </div>

              {provider === 'jira' && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Atlassian Account Email
                  </label>
                  <input
                    type="email"
                    required
                    value={usernameOrEmail}
                    onChange={(e) => setUsernameOrEmail(e.target.value)}
                    placeholder="you@company.com"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 outline-none focus:border-indigo-500"
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  {provider === 'jira' ? 'Jira API Token' : 'Personal Access Token (PAT)'}
                </label>
                <input
                  type="password"
                  required
                  value={apiToken}
                  onChange={(e) => setApiToken(e.target.value)}
                  placeholder="Encrypted on server with AES-256-GCM"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex items-start gap-2 rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs text-slate-400">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <span>
                  Credentials are encrypted server-side using AES-256-GCM and never returned in API
                  responses. Loopback, private, and cloud metadata IPs are blocked.
                </span>
              </div>

              <button
                type="submit"
                disabled={submitting || !accessToken}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                {submitting ? 'Encrypting & Saving...' : 'Save Integration'}
              </button>
            </form>
          </section>

          <section className="space-y-6 lg:col-span-7">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-lg">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-indigo-400" />
                  <h2 className="text-base font-semibold text-white">
                    Configured Integrations ({integrations.length})
                  </h2>
                </div>
              </div>

              {loading ? (
                <p className="mt-4 text-sm text-slate-400">Loading integrations...</p>
              ) : integrations.length === 0 ? (
                <p className="mt-4 text-sm text-slate-400">
                  No integrations configured yet. Add Jira Cloud or Azure DevOps on the left to
                  export meeting action items.
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  {integrations.map((integration) => {
                    const testResult = testResults[integration.id];
                    return (
                      <div
                        key={integration.id}
                        className="rounded-xl border border-slate-800 bg-slate-950/60 p-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-sm font-semibold text-white">
                                {integration.name}
                              </h3>
                              <StatusBadge
                                label={
                                  integration.provider === 'jira' ? 'Jira Cloud' : 'Azure DevOps'
                                }
                                variant="ok"
                              />
                              <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                                {integration.projectKey}
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-slate-400">{integration.endpointUrl}</p>
                            <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                              Credentials: {integration.credentialMask}
                            </p>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleTest(integration.id)}
                              disabled={testingId === integration.id}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                            >
                              <RefreshCw
                                className={`h-3.5 w-3.5 ${
                                  testingId === integration.id ? 'animate-spin' : ''
                                }`}
                              />
                              Test Handshake
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDelete(integration.id)}
                              disabled={deletingId === integration.id}
                              aria-label={`Delete ${integration.name}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {testResult && (
                          <div
                            className={`mt-3 flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
                              testResult.ok
                                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                                : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                            }`}
                          >
                            {testResult.ok ? (
                              <CheckCircle2 className="h-4 w-4 shrink-0" />
                            ) : (
                              <XCircle className="h-4 w-4 shrink-0" />
                            )}
                            <span>
                              {testResult.message}
                              {testResult.statusCode !== null
                                ? ` (HTTP ${testResult.statusCode})`
                                : ''}{' '}
                              · {testResult.latencyMs}ms
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-lg">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-indigo-400" />
                <h2 className="text-base font-semibold text-white">
                  Webhook Delivery Audit Log ({deliveries.length})
                </h2>
              </div>

              {deliveries.length === 0 ? (
                <p className="mt-3 text-xs text-slate-400">
                  No action item exports attempted yet. Export an action item from any completed
                  meeting to record delivery attempts here.
                </p>
              ) : (
                <div className="mt-4 space-y-2.5">
                  {deliveries.slice(0, 15).map((delivery) => (
                    <div
                      key={delivery.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <StatusBadge
                          label={delivery.status}
                          variant={delivery.status === 'succeeded' ? 'ok' : 'warn'}
                        />
                        <span className="font-mono text-slate-200">{delivery.eventType}</span>
                        <span className="text-slate-400">
                          {delivery.attemptCount} attempt{delivery.attemptCount === 1 ? '' : 's'}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 text-slate-400">
                        {delivery.responseStatus !== null && (
                          <span className="font-mono">HTTP {delivery.responseStatus}</span>
                        )}
                        <span>{new Date(delivery.createdAt).toLocaleString()}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </LayoutShell>
  );
}
