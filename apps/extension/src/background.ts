import { getChromeApi } from './chromeTypes';

const chromeApi = getChromeApi();

if (chromeApi?.sidePanel?.setPanelBehavior) {
  void chromeApi.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch(() => undefined);
}

chromeApi?.action?.onClicked?.addListener((tab) => {
  if (chromeApi.sidePanel?.open && tab.windowId !== undefined) {
    void chromeApi.sidePanel.open({ windowId: tab.windowId }).catch(() => undefined);
  }
});

function syncExtensionBadge(recordingState: unknown): void {
  const action = chromeApi?.action;
  if (!action?.setBadgeText || !action?.setBadgeBackgroundColor) return;

  if (recordingState === 'RECORDING') {
    void action.setBadgeText({ text: 'REC' }).catch(() => undefined);
    void action.setBadgeBackgroundColor({ color: '#e11d48' }).catch(() => undefined);
  } else if (recordingState === 'PAUSED') {
    void action.setBadgeText({ text: 'II' }).catch(() => undefined);
    void action.setBadgeBackgroundColor({ color: '#d97706' }).catch(() => undefined);
  } else if (recordingState === 'CONSENT_PENDING') {
    void action.setBadgeText({ text: '?' }).catch(() => undefined);
    void action.setBadgeBackgroundColor({ color: '#0284c7' }).catch(() => undefined);
  } else {
    void action.setBadgeText({ text: '' }).catch(() => undefined);
  }
}

function notifyActiveTabChange(): void {
  void chromeApi?.runtime?.sendMessage?.({ type: 'MEETSCRIBE_TAB_CHANGED' }).catch(() => undefined);
}

chromeApi?.tabs?.onActivated?.addListener(notifyActiveTabChange);
chromeApi?.tabs?.onUpdated?.addListener((_tabId, changeInfo) => {
  if (changeInfo.url || changeInfo.title) {
    notifyActiveTabChange();
  }
});

chromeApi?.runtime?.onMessage?.addListener((message) => {
  if (
    typeof message === 'object' &&
    message !== null &&
    (message as { type?: unknown }).type === 'MEETSCRIBE_RECORDING_STATE_CHANGED'
  ) {
    syncExtensionBadge((message as { state?: unknown }).state);
  }
});
