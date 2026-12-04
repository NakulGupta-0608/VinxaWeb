import { useEffect, useState, type FormEvent } from 'react';
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import {
  Bookmark,
  CheckCircle2,
  ExternalLink,
  Handshake,
  Link2,
  ListChecks,
  LogOut,
  Mic,
  Pause,
  Play,
  RefreshCw,
  Settings,
  ShieldOff,
  Sparkles,
  Square,
} from 'lucide-react';
import {
  DEFAULT_PRIVACY_SETTINGS,
  LocalPiiUnavailableError,
  SUPPORTED_LANGUAGES,
  mapSessionPhaseToRecordingState,
  type ActionItemDto,
  type CaptureMode,
  type CatchUpResponse,
  type HandoverContextResponse,
  type MeetingDetailDto,
  type MeetingDto,
  type PrivacySettings,
  type PromiseDto,
  type RecordingConsentRecord,
} from '@meetscribe/shared';
import { getChromeApi } from './chromeTypes';
import { CatchMeUpPanel } from './components/CatchMeUpPanel';
import { PrivacyControlsCard } from './components/PrivacyControlsCard';
import { RecordingConsentModal } from './components/RecordingConsentModal';
import { RecordingLedIndicator } from './components/RecordingLedIndicator';
import { formatElapsedMs, useSidePanelSession } from './hooks/useSidePanelSession';
import {
  createCompanionSession,
  fetchHandover,
  fetchHealth,
  generateCatchUp,
  getMeetingDetail,
  listOpenPromises,
  listRecentMeetings,
  stopAndSummarize,
  updateActionItem,
  updatePromiseStatus,
} from './lib/api';
import { readActiveChromeOrEdgeTab, type DetectedMeetingTab } from './lib/meetingTab';
import { processSegmentsOnDevice, redactTextForDisplay } from './lib/privacy';
import {
  EMPTY_CONSENT_RECORD,
  broadcastExtensionRecordingState,
  getDefaultSettings,
  loadExtensionConsent,
  loadExtensionPrivacySettings,
  loadExtensionSettings,
  saveExtensionConsent,
  saveExtensionPrivacySettings,
  saveExtensionSettings,
  type ExtensionSettings,
} from './lib/storage';

type PanelTab = 'capture' | 'live' | 'summary' | 'tracker' | 'settings';

function isValidSupabaseConfig(url: string, anonKey: string): boolean {
  return (url.startsWith('https://') || url.startsWith('http://')) && anonKey.length > 10;
}

export function App() {
  const [settings, setSettings] = useState<ExtensionSettings>(() => getDefaultSettings());
  const [settingsForm, setSettingsForm] = useState<ExtensionSettings>(() => getDefaultSettings());
  const [privacy, setPrivacy] = useState<PrivacySettings>(DEFAULT_PRIVACY_SETTINGS);
  const [consent, setConsent] = useState<RecordingConsentRecord>(EMPTY_CONSENT_RECORD);
  const [pendingConsentAction, setPendingConsentAction] = useState<{
    mode: 'new_session' | 'existing_session';
    title: string;
    captureMode: CaptureMode;
  } | null>(null);
  const [supabase, setSupabase] = useState<SupabaseClient | null>(null);
  const [session, setSession] = useState<Session | null>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  const [activeNav, setActiveNav] = useState<PanelTab>('capture');
  const [detectedTab, setDetectedTab] = useState<DetectedMeetingTab>({
    rawUrl: null,
    rawTitle: null,
    provider: 'custom',
    providerLabel: 'Browser Tab',
    isSupportedMeetingTab: false,
    suggestedTitle: 'Meeting Notes',
  });

  const [sessionTitle, setSessionTitle] = useState('Meeting Notes');
  const [meetingUrlInput, setMeetingUrlInput] = useState('');
  const [languageCode, setLanguageCode] = useState('multi');
  const [captureMode, setCaptureMode] = useState<CaptureMode>('mic_and_tab');

  const [activeMeeting, setActiveMeeting] = useState<MeetingDto | null>(null);
  const [detail, setDetail] = useState<MeetingDetailDto | null>(null);
  const [recentMeetings, setRecentMeetings] = useState<MeetingDto[]>([]);
  const [openPromises, setOpenPromises] = useState<PromiseDto[]>([]);
  const [handover, setHandover] = useState<HandoverContextResponse | null>(null);

  const [serverHealthy, setServerHealthy] = useState<boolean | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [catchUp, setCatchUp] = useState<CatchUpResponse | null>(null);
  const [catchUpLoading, setCatchUpLoading] = useState(false);
  const [catchUpError, setCatchUpError] = useState<string | null>(null);
  const [piiLocalNotice, setPiiLocalNotice] = useState<string | null>(null);
  const [highlightNote, setHighlightNote] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [micPermissionMsg, setMicPermissionMsg] = useState<string | null>(null);
  const isMicOnboardingTab =
    typeof window !== 'undefined' && window.location.search.includes('grantMic=1');

  const accessToken = session?.access_token ?? null;
  const live = useSidePanelSession({ serverUrl: settings.serverUrl, accessToken });

  const recordingState = mapSessionPhaseToRecordingState({
    phase: live.phase,
    consentPending: pendingConsentAction !== null,
    hasError: Boolean(live.error),
  });

  useEffect(() => {
    broadcastExtensionRecordingState(recordingState);
  }, [recordingState]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([loadExtensionSettings(), loadExtensionPrivacySettings(), loadExtensionConsent()])
      .then(([loaded, loadedPrivacy, loadedConsent]) => {
        if (cancelled) return;
        setSettings(loaded);
        setSettingsForm(loaded);
        setPrivacy(loadedPrivacy);
        setConsent(loadedConsent);
        if (isValidSupabaseConfig(loaded.supabaseUrl, loaded.supabaseAnonKey)) {
          setSupabase(createClient(loaded.supabaseUrl, loaded.supabaseAnonKey));
        }
        return fetchHealth(loaded.serverUrl)
          .then(() => {
            if (!cancelled) setServerHealthy(true);
          })
          .catch(() => {
            if (!cancelled) setServerHealthy(false);
          });
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!supabase) return;
    let active = true;

    void supabase.auth.getSession().then(({ data }) => {
      if (active) setSession(data.session ?? null);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (active) setSession(nextSession);
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [supabase]);

  useEffect(() => {
    let cancelled = false;
    const refreshTab = () => {
      void readActiveChromeOrEdgeTab().then((info) => {
        if (cancelled) return;
        setDetectedTab(info);
        if (info.rawUrl && info.isSupportedMeetingTab) {
          setMeetingUrlInput(info.rawUrl);
          setSessionTitle((prev) =>
            prev === 'Meeting Notes' || !prev.trim() ? info.suggestedTitle : prev,
          );
        }
      });
    };

    refreshTab();
    const chromeApi = getChromeApi();
    const listener = (msg: unknown) => {
      if (
        typeof msg === 'object' &&
        msg !== null &&
        (msg as { type?: unknown }).type === 'MEETSCRIBE_TAB_CHANGED'
      ) {
        refreshTab();
      }
    };
    chromeApi?.runtime?.onMessage?.addListener(listener);
    return () => {
      cancelled = true;
      chromeApi?.runtime?.onMessage?.removeListener(listener);
    };
  }, []);

  useEffect(() => {
    if (!accessToken) return;
    let cancelled = false;

    Promise.all([
      listRecentMeetings(settings.serverUrl, accessToken),
      listOpenPromises(settings.serverUrl, accessToken),
      fetchHandover(settings.serverUrl, accessToken),
    ])
      .then(([meetingsRes, promisesRes, handoverRes]) => {
        if (cancelled) return;
        setRecentMeetings(meetingsRes.meetings);
        setOpenPromises(promisesRes.promises);
        setHandover(handoverRes);
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [accessToken, settings.serverUrl]);

  async function handleSignIn(e: FormEvent) {
    e.preventDefault();
    if (!supabase) {
      setError('Configure Supabase URL and Anon Key in Settings first.');
      setActiveNav('settings');
      return;
    }
    setAuthBusy(true);
    setError(null);
    try {
      const { error: signInErr } = await supabase.auth.signInWithPassword({ email, password });
      if (signInErr) {
        setError(signInErr.message);
      }
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);
    try {
      const saved = await saveExtensionSettings(settingsForm);
      setSettings(saved);
      if (isValidSupabaseConfig(saved.supabaseUrl, saved.supabaseAnonKey)) {
        setSupabase(createClient(saved.supabaseUrl, saved.supabaseAnonKey));
      } else {
        setSupabase(null);
      }
      await fetchHealth(saved.serverUrl)
        .then(() => setServerHealthy(true))
        .catch(() => setServerHealthy(false));
      setStatusMessage('Extension connection settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save extension settings.');
    }
  }

  async function handleSavePrivacy(nextPrivacy: PrivacySettings) {
    const saved = await saveExtensionPrivacySettings(nextPrivacy);
    setPrivacy(saved);
    setPiiLocalNotice(null);
  }

  function handleRequestStartNoteTaker(e: FormEvent) {
    e.preventDefault();
    if (!accessToken || !sessionTitle.trim()) return;
    setError(null);
    setStatusMessage(null);
    setPendingConsentAction({
      mode: 'new_session',
      title: sessionTitle.trim(),
      captureMode,
    });
  }

  function handleRequestStartExisting() {
    if (!activeMeeting) return;
    setError(null);
    setPendingConsentAction({
      mode: 'existing_session',
      title: activeMeeting.title,
      captureMode: activeMeeting.captureMode,
    });
  }

  function handleDeclineConsent() {
    setPendingConsentAction(null);
    setStatusMessage('Recording consent declined. Audio capture did not start.');
  }

  async function handleAcceptConsent(participantNoticeConfirmed: boolean) {
    const pending = pendingConsentAction;
    if (!pending || !accessToken) return;

    const nextConsent: RecordingConsentRecord = {
      granted: true,
      grantedAt: new Date().toISOString(),
      participantNoticeConfirmed,
      scope: pending.captureMode,
    };
    await saveExtensionConsent(nextConsent);
    setConsent(nextConsent);
    setPendingConsentAction(null);

    if (pending.mode === 'existing_session' && activeMeeting) {
      await live.start({
        meetingId: activeMeeting.id,
        languageCode: activeMeeting.languageCode,
        captureMode: activeMeeting.captureMode,
      });
      return;
    }

    setBusyAction(true);
    setCatchUp(null);
    setCatchUpError(null);
    try {
      const created = await createCompanionSession(settings.serverUrl, accessToken, {
        title: pending.title,
        languageCode,
        captureMode: pending.captureMode,
        ...(meetingUrlInput.trim() ? { meetingUrl: meetingUrlInput.trim() } : {}),
      });
      setActiveMeeting(created);
      setRecentMeetings((prev) => [created, ...prev]);
      setActiveNav('live');

      await live.start({
        meetingId: created.id,
        languageCode: created.languageCode,
        captureMode: created.captureMode,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to attach note-taker.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleRevokeConsentAndStop() {
    await live.stop();
    const revoked = await saveExtensionConsent(EMPTY_CONSENT_RECORD);
    setConsent(revoked);
    setStatusMessage('Recording consent revoked and audio capture stopped.');
  }

  async function handleCatchMeUp() {
    if (!accessToken || !activeMeeting) return;
    setCatchUpLoading(true);
    setCatchUpError(null);
    setPiiLocalNotice(null);

    try {
      const rawSegments = live.segments.map((s) => ({ id: s.id, text: s.text }));
      let localResult;
      try {
        localResult = processSegmentsOnDevice(rawSegments, privacy);
      } catch (piiErr) {
        if (piiErr instanceof LocalPiiUnavailableError) {
          setCatchUpError(
            `${piiErr.message} External AI Catch Me Up was paused to protect your privacy.`,
          );
          return;
        }
        throw piiErr;
      }

      if (localResult.totalMatches > 0 && privacy.redactBeforeExternalAi) {
        setPiiLocalNotice(
          `On-device scanner redacted ${localResult.totalMatches} sensitive item(s) before Gemini Catch Me Up.`,
        );
      }

      const res = await generateCatchUp(settings.serverUrl, accessToken, activeMeeting.id, {
        ...(catchUp && !catchUp.isEmpty
          ? { previousCatchUp: catchUp.summary, sinceSequenceNum: catchUp.lastSequenceNum }
          : {}),
        ...(localResult.piiRedactedOnDevice
          ? {
              redactedSegments: localResult.redactedPayload,
              piiRedactedOnDevice: true,
            }
          : {}),
      });
      setCatchUp(res);
    } catch (err) {
      setCatchUpError(err instanceof Error ? err.message : 'Unable to generate Catch Me Up.');
    } finally {
      setCatchUpLoading(false);
    }
  }

  async function handleStopAndSummarize() {
    if (!accessToken || !activeMeeting) return;
    setBusyAction(true);
    setError(null);
    try {
      await live.stop();
      const rawSegments = live.segments.map((s) => ({ id: s.id, text: s.text }));
      let localResult;
      try {
        localResult = processSegmentsOnDevice(rawSegments, privacy);
      } catch (piiErr) {
        if (piiErr instanceof LocalPiiUnavailableError) {
          setError(
            `${piiErr.message} Summary upload cancelled so raw personal details are not sent externally.`,
          );
          return;
        }
        throw piiErr;
      }

      await stopAndSummarize(
        settings.serverUrl,
        accessToken,
        activeMeeting.id,
        localResult.piiRedactedOnDevice
          ? {
              redactedSegments: localResult.redactedPayload,
              piiRedactedOnDevice: true,
            }
          : undefined,
      );
      const updatedDetail = await getMeetingDetail(
        settings.serverUrl,
        accessToken,
        activeMeeting.id,
      );
      setDetail(updatedDetail);
      const [promisesRes] = await Promise.all([listOpenPromises(settings.serverUrl, accessToken)]);
      setOpenPromises(promisesRes.promises);
      setActiveNav('summary');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to summarize meeting.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleLoadMeetingSummary(meetingId: string) {
    if (!accessToken) return;
    setBusyAction(true);
    setError(null);
    try {
      const fetched = await getMeetingDetail(settings.serverUrl, accessToken, meetingId);
      setDetail(fetched);
      setActiveMeeting(fetched.meeting);
      setActiveNav('summary');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load summary.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleToggleActionItem(item: ActionItemDto) {
    if (!accessToken) return;
    const nextStatus = item.status === 'done' ? 'open' : 'done';
    const updated = await updateActionItem(settings.serverUrl, accessToken, item.id, {
      status: nextStatus,
    });
    setDetail((prev) =>
      prev
        ? {
            ...prev,
            actionItems: prev.actionItems.map((entry) => (entry.id === item.id ? updated : entry)),
          }
        : null,
    );
  }

  async function handleFulfillPromise(promiseId: string) {
    if (!accessToken) return;
    await updatePromiseStatus(settings.serverUrl, accessToken, promiseId, 'fulfilled');
    setOpenPromises((prev) => prev.filter((p) => p.id !== promiseId));
  }

  function handleOpenMicSetupTab() {
    const chromeApi = getChromeApi();
    const targetUrl =
      chromeApi?.runtime?.getURL('index.html?grantMic=1') ??
      `${window.location.origin}/index.html?grantMic=1`;
    if (chromeApi?.tabs?.create) {
      void chromeApi.tabs.create({ url: targetUrl });
    } else {
      window.open(targetUrl, '_blank', 'noopener,noreferrer');
    }
  }

  async function handleRequestMicInTab() {
    setMicPermissionMsg(null);
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      stream.getTracks().forEach((track) => track.stop());
      setMicPermissionMsg(
        'Microphone access is enabled for the extension. You can now close this tab and return to your MeetScribe Side Panel.',
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? `Microphone permission blocked: ${err.message}`
          : 'Microphone permission was denied.',
      );
    }
  }

  function handleBookmarkHighlight() {
    live.createHighlight('Highlight', highlightNote.trim() || null);
    setHighlightNote('');
  }

  if (isMicOnboardingTab) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 p-6 text-slate-100">
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-xl">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white">
              <Mic className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-white">Enable Extension Microphone Access</h1>
              <p className="text-xs text-slate-400">
                One-time Chrome/Edge setup for MeetScribe Side Panel
              </p>
            </div>
          </div>

          <p className="text-xs leading-relaxed text-slate-300">
            Chrome &amp; Edge require microphone access to be approved once in a regular browser tab
            before Side Panels can capture live audio.
          </p>

          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
              {error}
            </div>
          )}

          {micPermissionMsg && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
              {micPermissionMsg}
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleRequestMicInTab()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500"
          >
            <Mic className="h-4 w-4" />
            Allow Microphone for MeetScribe
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-950 px-3.5 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-white">
              <Mic className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-sm font-bold text-white">MeetScribe AI</h1>
              <p className="text-[10px] text-slate-400">
                Meeting Note-Taker &amp; Summarizer · Side Panel
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <RecordingLedIndicator state={recordingState} compact />
            <span
              className={`h-2 w-2 rounded-full ${
                serverHealthy === true
                  ? 'bg-emerald-400'
                  : serverHealthy === false
                    ? 'bg-rose-400'
                    : 'bg-slate-500'
              }`}
              title={serverHealthy ? 'Server connected' : 'Check backend connection'}
            />
            <button
              type="button"
              onClick={() => setActiveNav('settings')}
              aria-label="Extension settings"
              className="rounded-md p-1.5 text-slate-400 hover:bg-slate-900 hover:text-white"
            >
              <Settings className="h-3.5 w-3.5" />
            </button>
            {session && (
              <button
                type="button"
                onClick={() => void supabase?.auth.signOut()}
                aria-label="Sign out"
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-900 hover:text-white"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {session && (
          <nav className="mt-2.5 grid grid-cols-4 gap-1 rounded-lg bg-slate-900 p-1 text-[11px] font-medium">
            {(
              [
                ['capture', 'Attach'],
                ['live', 'Live Notes'],
                ['summary', 'Summary'],
                ['tracker', 'To-Dos'],
              ] as const
            ).map(([tabKey, label]) => (
              <button
                key={tabKey}
                type="button"
                onClick={() => setActiveNav(tabKey)}
                className={`rounded-md py-1.5 transition ${
                  activeNav === tabKey
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>
        )}
      </header>

      <main className="flex-1 space-y-3 p-3.5">
        {error && (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}
        {statusMessage && (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs text-emerald-200">
            {statusMessage}
          </div>
        )}

        {activeNav === 'settings' ? (
          <div className="space-y-3">
            <PrivacyControlsCard
              privacy={privacy}
              onChange={(next) => void handleSavePrivacy(next)}
              compact
            />

            <form
              onSubmit={(e) => void handleSaveSettings(e)}
              className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/80 p-3.5"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-white">Extension Connection</h2>
                {session && (
                  <button
                    type="button"
                    onClick={() => setActiveNav('capture')}
                    className="text-[11px] text-indigo-400 hover:underline"
                  >
                    Back
                  </button>
                )}
              </div>

              <div>
                <label className="block text-[11px] text-slate-300">Server API URL</label>
                <input
                  type="url"
                  required
                  value={settingsForm.serverUrl}
                  onChange={(e) => setSettingsForm((p) => ({ ...p, serverUrl: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-300">Web App URL</label>
                <input
                  type="url"
                  required
                  value={settingsForm.webAppUrl}
                  onChange={(e) => setSettingsForm((p) => ({ ...p, webAppUrl: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-300">Supabase Project URL</label>
                <input
                  type="url"
                  value={settingsForm.supabaseUrl}
                  onChange={(e) => setSettingsForm((p) => ({ ...p, supabaseUrl: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-300">Supabase Anon Key</label>
                <input
                  type="password"
                  value={settingsForm.supabaseAnonKey}
                  onChange={(e) =>
                    setSettingsForm((p) => ({ ...p, supabaseAnonKey: e.target.value }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                />
              </div>

              <button
                type="submit"
                className="w-full rounded-lg bg-indigo-600 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                Save Connection
              </button>
            </form>
          </div>
        ) : !session ? (
          <form
            onSubmit={(e) => void handleSignIn(e)}
            className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/80 p-4"
          >
            <h2 className="text-sm font-semibold text-white">Sign in to MeetScribe AI</h2>
            <p className="text-xs text-slate-400">
              Use your MeetScribe account to capture notes &amp; summaries right alongside Chrome or
              Edge meeting tabs.
            </p>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            />
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            />
            <button
              type="submit"
              disabled={authBusy}
              className="w-full rounded-lg bg-indigo-600 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {authBusy ? 'Signing in...' : 'Sign In'}
            </button>
          </form>
        ) : pendingConsentAction ? (
          <RecordingConsentModal
            meetingTitle={pendingConsentAction.title}
            captureMode={pendingConsentAction.captureMode}
            privacy={privacy}
            onAccept={(confirmed) => void handleAcceptConsent(confirmed)}
            onDecline={handleDeclineConsent}
          />
        ) : activeNav === 'capture' ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-medium text-indigo-300">
                  <Link2 className="h-3.5 w-3.5" />
                  <span>
                    {detectedTab.isSupportedMeetingTab
                      ? `Detected ${detectedTab.providerLabel} Tab`
                      : 'Active Tab Detection'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void readActiveChromeOrEdgeTab().then((info) => {
                      setDetectedTab(info);
                      if (info.rawUrl) setMeetingUrlInput(info.rawUrl);
                      setSessionTitle(info.suggestedTitle);
                    });
                  }}
                  className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-white"
                >
                  <RefreshCw className="h-3 w-3" />
                  Sync Tab
                </button>
              </div>
              <p className="mt-1 truncate text-[11px] text-slate-400">
                {detectedTab.rawUrl ?? 'Open Google Meet, Zoom, or Teams in Chrome/Edge'}
              </p>
            </div>

            <form
              onSubmit={handleRequestStartNoteTaker}
              className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-900/80 p-3.5"
            >
              <div>
                <label className="block text-[11px] font-medium text-slate-300">
                  Note Session Title
                </label>
                <input
                  type="text"
                  required
                  value={sessionTitle}
                  onChange={(e) => setSessionTitle(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-300">
                  Meeting Link (Optional)
                </label>
                <input
                  type="url"
                  value={meetingUrlInput}
                  onChange={(e) => setMeetingUrlInput(e.target.value)}
                  placeholder="https://meet.google.com/..."
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-300">Language</label>
                  <select
                    value={languageCode}
                    onChange={(e) => setLanguageCode(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-[11px] text-white"
                  >
                    {SUPPORTED_LANGUAGES.map((lang) => (
                      <option key={lang.code} value={lang.code}>
                        {lang.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-300">Audio</label>
                  <select
                    value={captureMode}
                    onChange={(e) => setCaptureMode(e.target.value as CaptureMode)}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-[11px] text-white"
                  >
                    <option value="mic_and_tab">Mic + Tab Audio</option>
                    <option value="mic_only">Mic Only</option>
                  </select>
                </div>
              </div>

              <button
                type="submit"
                disabled={busyAction}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                <Mic className="h-3.5 w-3.5" />
                {busyAction ? 'Connecting...' : 'Start Live Note-Taker'}
              </button>

              <button
                type="button"
                onClick={handleOpenMicSetupTab}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 py-1.5 text-[11px] font-medium text-slate-300 hover:bg-slate-800"
              >
                1-Time Setup: Allow Microphone Permission
              </button>
            </form>

            {handover &&
              (handover.openPromises.length > 0 || handover.openActionItems.length > 0) && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs">
                  <p className="font-semibold text-amber-200">Pre-Meeting Carryover</p>
                  <p className="mt-1 text-[11px] text-amber-100/90">
                    {handover.openPromises.length} open commitment(s) ·{' '}
                    {handover.openActionItems.length} open action to-do(s) from previous meetings.
                  </p>
                </div>
              )}
          </div>
        ) : activeNav === 'live' ? (
          <div className="space-y-3">
            {live.error && (
              <div className="space-y-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-200">
                <p>{live.error}</p>
                {live.error.toLowerCase().includes('microphone') && (
                  <button
                    type="button"
                    onClick={handleOpenMicSetupTab}
                    className="rounded-md border border-indigo-400/40 bg-indigo-500/20 px-2.5 py-1 text-[11px] font-medium text-indigo-100 hover:bg-indigo-500/30"
                  >
                    Grant Microphone Permission in Tab →
                  </button>
                )}
              </div>
            )}

            <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="truncate text-xs font-semibold text-white">
                    {activeMeeting?.title ?? 'No active note session'}
                  </p>
                  <div className="mt-1 flex items-center gap-2">
                    <RecordingLedIndicator state={recordingState} compact />
                    {consent.grantedAt && (
                      <span className="text-[10px] text-emerald-300/90">Consent active</span>
                    )}
                  </div>
                </div>
                <span className="font-mono text-base font-bold text-white">
                  {formatElapsedMs(live.elapsedSeconds * 1000)}
                </span>
              </div>

              <div className="mt-2.5 grid grid-cols-2 gap-2 text-[10px] text-slate-300">
                <div className="rounded bg-slate-950 p-1.5">
                  Mic: {Math.round(live.levels.mic * 100)}%
                </div>
                <div className="rounded bg-slate-950 p-1.5">
                  Tab: {Math.round(live.levels.tab * 100)}%
                </div>
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                {activeMeeting && (live.phase === 'idle' || live.phase === 'stopped') && (
                  <button
                    type="button"
                    onClick={handleRequestStartExisting}
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                  >
                    <Mic className="h-3.5 w-3.5" />
                    Start Capture
                  </button>
                )}
                {live.phase === 'recording' && (
                  <button
                    type="button"
                    onClick={live.pause}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 text-xs font-medium text-amber-200"
                  >
                    <Pause className="h-3.5 w-3.5" />
                    Pause
                  </button>
                )}
                {live.phase === 'paused' && (
                  <button
                    type="button"
                    onClick={live.resume}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Resume
                  </button>
                )}
                {(live.phase === 'recording' || live.phase === 'paused') && (
                  <>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => void handleStopAndSummarize()}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      <Square className="h-3.5 w-3.5" />
                      {busyAction ? 'Summarizing...' : 'Stop & Summarize'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRevokeConsentAndStop()}
                      className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 py-1 text-[11px] font-medium text-rose-200 hover:bg-rose-500/20"
                    >
                      <ShieldOff className="h-3 w-3" />
                      Revoke Consent &amp; Stop Recording
                    </button>
                  </>
                )}
              </div>

              {live.health && (
                <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-400">
                  <span>Balance: {live.health.balanceScore}%</span>
                  <span>Unanswered Qs: {live.health.unansweredQuestionsCount}</span>
                </div>
              )}
            </div>

            {(live.phase === 'recording' || live.phase === 'paused') && (
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={highlightNote}
                  onChange={(e) => setHighlightNote(e.target.value)}
                  placeholder="Quick note / highlight label..."
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={handleBookmarkHighlight}
                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1.5 text-xs font-medium text-indigo-200"
                >
                  <Bookmark className="h-3.5 w-3.5" />
                  Mark
                </button>
              </div>
            )}

            {piiLocalNotice && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2 text-[11px] text-emerald-200">
                {piiLocalNotice}
              </div>
            )}

            {activeMeeting && (
              <CatchMeUpPanel
                catchUp={catchUp}
                loading={catchUpLoading}
                error={catchUpError}
                disabled={!accessToken}
                privacy={privacy}
                onCatchMeUp={() => void handleCatchMeUp()}
              />
            )}

            <div className="max-h-72 space-y-2 overflow-y-auto rounded-xl border border-slate-800 bg-slate-900/70 p-2.5">
              {live.segments.length === 0 && !live.interimText ? (
                <p className="text-xs text-slate-400">
                  Live diarized notes will stream here in real time...
                </p>
              ) : (
                <>
                  {live.segments.map((seg) => (
                    <div
                      key={seg.id}
                      className="rounded-lg border border-slate-800/80 bg-slate-950/70 p-2 text-xs"
                    >
                      <div className="flex justify-between text-[10px] text-slate-400">
                        <span className="font-semibold text-indigo-300">{seg.displayName}</span>
                        <span className="font-mono">{formatElapsedMs(seg.startMs)}</span>
                      </div>
                      <p className="mt-0.5 text-slate-200">
                        {redactTextForDisplay(seg.text, privacy)}
                      </p>
                    </div>
                  ))}
                  {live.interimText && (
                    <p className="text-xs italic text-slate-400">
                      {redactTextForDisplay(live.interimText, privacy)}
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
        ) : activeNav === 'summary' ? (
          <div className="space-y-3">
            {!detail ? (
              <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 text-xs text-slate-400">
                Finish a live session with &ldquo;Stop &amp; Summarize&rdquo; or select a meeting in
                To-Dos to view its AI Summary, Action To-Do List, and Commitments.
              </div>
            ) : (
              <>
                <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-xs font-semibold text-white">{detail.meeting.title}</h2>
                    <a
                      href={`${settings.webAppUrl}/meetings/${detail.meeting.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex shrink-0 items-center gap-1 text-[11px] text-indigo-400 hover:underline"
                    >
                      <ExternalLink className="h-3 w-3" />
                      Full Notes
                    </a>
                  </div>
                  {detail.summary ? (
                    <div className="mt-2 space-y-2 text-xs text-slate-200">
                      <p>{redactTextForDisplay(detail.summary.overview, privacy)}</p>
                      {detail.summary.keyTopics.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {detail.summary.keyTopics.map((topic) => (
                            <span
                              key={topic}
                              className="rounded-full border border-slate-700 bg-slate-950 px-2 py-0.5 text-[10px] text-slate-300"
                            >
                              {topic}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-slate-400">No AI summary generated yet.</p>
                  )}
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                    <ListChecks className="h-3.5 w-3.5 text-indigo-400" />
                    <span>Action To-Do List ({detail.actionItems.length})</span>
                  </div>
                  <div className="mt-2 space-y-2">
                    {detail.actionItems.map((item) => (
                      <label
                        key={item.id}
                        className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-800 bg-slate-950/60 p-2 text-xs"
                      >
                        <input
                          type="checkbox"
                          checked={item.status === 'done'}
                          onChange={() => void handleToggleActionItem(item)}
                          className="mt-0.5 rounded border-slate-600"
                        />
                        <div className="min-w-0 flex-1">
                          <p
                            className={
                              item.status === 'done'
                                ? 'text-slate-500 line-through'
                                : 'text-slate-100'
                            }
                          >
                            {item.description}
                          </p>
                          <p className="mt-0.5 text-[10px] text-slate-400">
                            {item.assigneeName ?? 'Unassigned'} · {item.priority}
                          </p>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                    <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                    <span>Decisions ({detail.decisions.length})</span>
                  </div>
                  <div className="mt-2 space-y-2">
                    {detail.decisions.map((dec) => (
                      <div
                        key={dec.id}
                        className="rounded-lg border border-slate-800 bg-slate-950/60 p-2 text-xs"
                      >
                        <p className="font-semibold text-white">{dec.title}</p>
                        <p className="mt-0.5 text-[11px] text-slate-300">{dec.description}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <Handshake className="h-3.5 w-3.5 text-indigo-400" />
                <span>Open Commitments ({openPromises.length})</span>
              </div>
              {openPromises.length === 0 ? (
                <p className="mt-2 text-xs text-slate-400">All tracked commitments are closed.</p>
              ) : (
                <div className="mt-2 space-y-2">
                  {openPromises.slice(0, 8).map((p) => (
                    <div
                      key={p.id}
                      className="flex items-start justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/60 p-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-slate-100">{p.commitmentText}</p>
                        <p className="mt-0.5 text-[10px] text-slate-400">
                          {p.promisor}
                          {p.promisee ? ` -> ${p.promisee}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleFulfillPromise(p.id)}
                        aria-label={`Fulfill commitment ${p.commitmentText}`}
                        className="shrink-0 rounded border border-emerald-500/30 bg-emerald-500/10 p-1 text-emerald-300 hover:bg-emerald-500/20"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3.5">
              <h2 className="text-xs font-semibold text-white">Recent Summarized Meetings</h2>
              <div className="mt-2 space-y-1.5">
                {recentMeetings.slice(0, 8).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => void handleLoadMeetingSummary(m.id)}
                    className="flex w-full items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-2 text-left text-xs hover:border-indigo-500/40"
                  >
                    <span className="truncate font-medium text-indigo-300">{m.title}</span>
                    <span className="ml-2 shrink-0 text-[10px] text-slate-400">{m.status}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
