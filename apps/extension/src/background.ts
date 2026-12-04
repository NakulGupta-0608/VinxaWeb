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

function notifyActiveTabChange(): void {
  void chromeApi?.runtime?.sendMessage?.({ type: 'MEETSCRIBE_TAB_CHANGED' }).catch(() => undefined);
}

chromeApi?.tabs?.onActivated?.addListener(notifyActiveTabChange);
chromeApi?.tabs?.onUpdated?.addListener((_tabId, changeInfo) => {
  if (changeInfo.url || changeInfo.title) {
    notifyActiveTabChange();
  }
});
