export interface ExtensionTabInfo {
  id?: number;
  url?: string;
  title?: string;
  active?: boolean;
}

export interface ChromeExtensionRuntimeApi {
  action?: {
    setBadgeText?: (details: { text: string }) => Promise<void>;
    setBadgeBackgroundColor?: (details: { color: string }) => Promise<void>;
    onClicked?: {
      addListener: (listener: (tab: ExtensionTabInfo & { windowId?: number }) => void) => void;
    };
  };
  sidePanel?: {
    setPanelBehavior?: (options: { openPanelOnActionClick: boolean }) => Promise<void>;
    open?: (options: { tabId?: number; windowId?: number }) => Promise<void>;
  };
  tabs?: {
    query: (
      queryInfo: { active: boolean; currentWindow: boolean },
      callback?: (tabs: ExtensionTabInfo[]) => void,
    ) => Promise<ExtensionTabInfo[]>;
    create?: (createProperties: { url: string }) => Promise<ExtensionTabInfo>;
    onActivated?: {
      addListener: (listener: () => void) => void;
      removeListener: (listener: () => void) => void;
    };
    onUpdated?: {
      addListener: (
        listener: (tabId: number, changeInfo: { url?: string; title?: string }) => void,
      ) => void;
      removeListener: (
        listener: (tabId: number, changeInfo: { url?: string; title?: string }) => void,
      ) => void;
    };
  };
  storage?: {
    local: {
      get: (keys: string | string[]) => Promise<Record<string, unknown>>;
      set: (items: Record<string, unknown>) => Promise<void>;
    };
  };
  runtime?: {
    getURL: (path: string) => string;
    sendMessage?: (message: unknown) => Promise<unknown>;
    onMessage?: {
      addListener: (listener: (message: unknown) => void) => void;
      removeListener: (listener: (message: unknown) => void) => void;
    };
  };
}

export function getChromeApi(): ChromeExtensionRuntimeApi | null {
  const scope = globalThis as typeof globalThis & { chrome?: ChromeExtensionRuntimeApi };
  return scope.chrome ?? null;
}
