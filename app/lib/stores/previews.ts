import type { WebContainer } from '@webcontainer/api';
import { atom } from 'nanostores';
import type { PreviewErrorPayload } from '~/lib/runtime/preview-error-detector';
import { webcontainer } from '~/lib/webcontainer';

// Extend Window interface to include our custom property
declare global {
  interface Window {
    _tabId?: string;
  }
}

export interface PreviewInfo {
  port: number;
  ready: boolean;
  baseUrl: string;
  refreshVersion?: number;
}

// Create a broadcast channel for preview updates
const PREVIEW_CHANNEL = 'preview-updates';
const WEBCONTAINER_HOST_RE = /^https?:\/\/([A-Za-z0-9-]+)\.local(?:-credentialless|-corp)?\.webcontainer-api\.io/;

// Guard against wrapping localStorage.setItem multiple times across store instances.
let originalLocalStorageSetItem: typeof localStorage.setItem | null = null;

const storageSyncListeners = new Set<() => void>();

function registerStorageSyncListener(listener: () => void): () => void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return () => {
      // No-op in non-browser environments.
    };
  }

  if (!originalLocalStorageSetItem) {
    originalLocalStorageSetItem = localStorage.setItem.bind(localStorage);

    localStorage.setItem = (key: string, value: string) => {
      originalLocalStorageSetItem?.(key, value);

      for (const callback of storageSyncListeners) {
        callback();
      }
    };
  }

  storageSyncListeners.add(listener);

  return () => {
    storageSyncListeners.delete(listener);
  };
}

/**
 * Resolves a valid active preview index after previews are added, updated, or closed.
 * Preserves the previously selected port whenever it is still present.
 */
export function resolveActivePreviewIndex(
  previews: PreviewInfo[],
  currentIndex: number,
  preferredPort?: number | null,
): number {
  if (previews.length === 0) {
    return 0;
  }

  if (preferredPort !== undefined && preferredPort !== null) {
    const portIndex = previews.findIndex((preview) => preview.port === preferredPort);

    if (portIndex !== -1) {
      return portIndex;
    }
  }

  if (currentIndex >= 0 && currentIndex < previews.length) {
    return currentIndex;
  }

  return Math.max(0, previews.length - 1);
}

export interface PreviewsStoreOptions {
  onPreviewError?: (payload: PreviewErrorPayload) => void;
  onPreviewErrorCleared?: () => void;
}

export class PreviewsStore {
  #availablePreviews = new Map<number, PreviewInfo>();
  #webcontainer: Promise<WebContainer>;
  #broadcastChannel?: BroadcastChannel;
  #lastUpdate = new Map<string, number>();
  #refreshTimeouts = new Map<string, ReturnType<typeof setTimeout>>();
  #REFRESH_DELAY = 300;
  #storageChannel?: BroadcastChannel;
  #unregisterStorageSync?: () => void;
  #disposed = false;
  #options: PreviewsStoreOptions;

  previews = atom<PreviewInfo[]>([]);

  constructor(webcontainerPromise: Promise<WebContainer>, options: PreviewsStoreOptions = {}) {
    this.#webcontainer = webcontainerPromise;
    this.#options = options;
    this.#broadcastChannel = this.#maybeCreateChannel(PREVIEW_CHANNEL);
    this.#storageChannel = this.#maybeCreateChannel('storage-sync-channel');

    if (this.#broadcastChannel) {
      this.#broadcastChannel.onmessage = (event) => {
        const data = event?.data;

        if (!data || typeof data !== 'object') {
          return;
        }

        const { type, previewId, timestamp, error } = data as {
          type?: string;
          previewId?: string;
          timestamp?: number;
          error?: PreviewErrorPayload;
        };

        if (type === 'file-change' && typeof previewId === 'string') {
          const eventTimestamp = typeof timestamp === 'number' ? timestamp : Date.now();
          const lastUpdate = this.#lastUpdate.get(previewId) || 0;

          if (eventTimestamp >= lastUpdate) {
            this.#lastUpdate.set(previewId, eventTimestamp);
            this.refreshPreview(previewId);
          }
        } else if (type === 'preview-error' && error && typeof error === 'object') {
          this.#options.onPreviewError?.(error);
        } else if (type === 'preview-error-cleared') {
          this.#options.onPreviewErrorCleared?.();
        }
      };
    }

    if (this.#storageChannel) {
      this.#storageChannel.onmessage = (event) => {
        const data = event?.data;

        if (!data || typeof data !== 'object') {
          return;
        }

        const { storage, source } = data as { storage?: Record<string, string>; source?: string };

        if (storage && typeof storage === 'object' && source !== this._getTabId()) {
          this._syncStorage(storage);
        }
      };
    }

    this.#unregisterStorageSync = registerStorageSyncListener(() => {
      if (!this.#disposed) {
        this._broadcastStorageSync();
      }
    });

    this.#init();
  }

  #maybeCreateChannel(name: string): BroadcastChannel | undefined {
    if (typeof globalThis === 'undefined') {
      return undefined;
    }

    const globalBroadcastChannel = (
      globalThis as typeof globalThis & {
        BroadcastChannel?: typeof BroadcastChannel;
      }
    ).BroadcastChannel;

    if (typeof globalBroadcastChannel !== 'function') {
      return undefined;
    }

    try {
      return new globalBroadcastChannel(name);
    } catch (error) {
      console.warn('[Preview] BroadcastChannel unavailable:', error);
      return undefined;
    }
  }

  // Generate a unique ID for this tab
  private _getTabId(): string {
    if (typeof window !== 'undefined') {
      if (!window._tabId) {
        window._tabId = Math.random().toString(36).substring(2, 15);
      }

      return window._tabId;
    }

    return '';
  }

  // Sync storage data between tabs without triggering recursive broadcasts or touching unrelated iframes.
  private _syncStorage(storage: Record<string, string>) {
    if (typeof window !== 'undefined') {
      const setItem = originalLocalStorageSetItem ?? Object.getPrototypeOf(localStorage).setItem;

      Object.entries(storage).forEach(([key, value]) => {
        try {
          setItem.call(localStorage, key, value);
        } catch (error) {
          console.error('[Preview] Error syncing storage:', error);
        }
      });

      const previews = this.previews.get();
      previews.forEach((preview) => {
        const previewId = this.getPreviewId(preview.baseUrl);

        if (previewId) {
          this.refreshPreview(previewId);
        }
      });
    }
  }

  // Broadcast storage state to other tabs
  private _broadcastStorageSync() {
    if (typeof window !== 'undefined' && this.#storageChannel) {
      const storage: Record<string, string> = {};

      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);

        if (key) {
          storage[key] = localStorage.getItem(key) || '';
        }
      }

      this.#storageChannel.postMessage({
        type: 'storage-sync',
        storage,
        source: this._getTabId(),
        timestamp: Date.now(),
      });
    }
  }

  #upsertPreview(port: number, ready: boolean, baseUrl: string, bumpVersion = false) {
    if (this.#disposed) {
      return;
    }

    const existing = this.#availablePreviews.get(port);

    const shouldBumpVersion = bumpVersion || !existing || existing.baseUrl !== baseUrl || (!existing.ready && ready);
    const nextVersion = existing ? (existing.refreshVersion ?? 0) + (shouldBumpVersion ? 1 : 0) : 1;

    const updated: PreviewInfo = {
      port,
      ready,
      baseUrl,
      refreshVersion: nextVersion,
    };

    this.#availablePreviews.set(port, updated);

    const currentList = this.previews.get();
    const existingIndex = currentList.findIndex((preview) => preview.port === port);

    if (existingIndex === -1) {
      this.previews.set([...currentList, updated]);
    } else {
      const nextList = [...currentList];
      nextList[existingIndex] = updated;
      this.previews.set(nextList);
    }
  }

  #removePreview(port: number) {
    if (this.#disposed) {
      return;
    }

    const existing = this.#availablePreviews.get(port);

    if (existing) {
      const previewId = this.getPreviewId(existing.baseUrl);

      if (previewId) {
        const pendingTimeout = this.#refreshTimeouts.get(previewId);

        if (pendingTimeout) {
          clearTimeout(pendingTimeout);
          this.#refreshTimeouts.delete(previewId);
        }

        this.#lastUpdate.delete(previewId);
      }
    }

    this.#availablePreviews.delete(port);
    this.previews.set(this.previews.get().filter((preview) => preview.port !== port));
  }

  async #init() {
    let wc: WebContainer;

    try {
      wc = await this.#webcontainer;
    } catch (error) {
      console.warn('[Preview] WebContainer unavailable:', error);
      return;
    }

    if (this.#disposed) {
      return;
    }

    wc.on('server-ready', (port, url) => {
      if (this.#disposed) {
        return;
      }

      this.#upsertPreview(port, true, url, true);
      this.broadcastUpdate(url);
      this._broadcastStorageSync();
    });

    wc.on('port', (port, type, url) => {
      if (this.#disposed) {
        return;
      }

      if (type === 'close') {
        this.#removePreview(port);
        return;
      }

      this.#upsertPreview(port, type === 'open', url, type === 'open');

      if (type === 'open') {
        this.broadcastUpdate(url);
      }
    });
  }

  // Helper to extract preview ID from WebContainer URL
  getPreviewId(url: string): string | null {
    const match = url.match(WEBCONTAINER_HOST_RE);
    return match ? match[1] : null;
  }

  // Broadcast state change to all tabs
  broadcastStateChange(previewId: string) {
    const timestamp = Date.now();
    this.#lastUpdate.set(previewId, timestamp);

    this.#broadcastChannel?.postMessage({
      type: 'state-change',
      previewId,
      timestamp,
    });
  }

  // Broadcast file change to all tabs
  broadcastFileChange(previewId: string) {
    const timestamp = Date.now();
    this.#lastUpdate.set(previewId, timestamp);

    this.#broadcastChannel?.postMessage({
      type: 'file-change',
      previewId,
      timestamp,
    });
  }

  // Broadcast update to all tabs
  broadcastUpdate(url: string) {
    const previewId = this.getPreviewId(url);

    if (previewId) {
      const timestamp = Date.now();
      this.#lastUpdate.set(previewId, timestamp);

      this.#broadcastChannel?.postMessage({
        type: 'file-change',
        previewId,
        timestamp,
      });
    }
  }

  // Refresh a specific preview by incrementing its immutable refreshVersion.
  refreshPreview(previewId: string) {
    const existingTimeout = this.#refreshTimeouts.get(previewId);

    if (existingTimeout) {
      clearTimeout(existingTimeout);
    }

    const timeout = setTimeout(() => {
      this.#refreshTimeouts.delete(previewId);

      if (this.#disposed) {
        return;
      }

      const previews = this.previews.get();
      const targetIndex = previews.findIndex((p) => this.getPreviewId(p.baseUrl) === previewId);

      if (targetIndex === -1) {
        return;
      }

      const current = previews[targetIndex];

      const updated: PreviewInfo = {
        ...current,
        ready: true,
        refreshVersion: (current.refreshVersion ?? 0) + 1,
      };

      this.#availablePreviews.set(updated.port, updated);

      const nextList = [...previews];
      nextList[targetIndex] = updated;
      this.previews.set(nextList);
    }, this.#REFRESH_DELAY);

    this.#refreshTimeouts.set(previewId, timeout);
  }

  refreshAllPreviews() {
    const previews = this.previews.get();

    for (const preview of previews) {
      const previewId = this.getPreviewId(preview.baseUrl);

      if (previewId) {
        this.broadcastFileChange(previewId);
        this.refreshPreview(previewId);
      }
    }
  }

  reset() {
    for (const timeout of this.#refreshTimeouts.values()) {
      clearTimeout(timeout);
    }

    this.#refreshTimeouts.clear();
    this.#availablePreviews.clear();
    this.#lastUpdate.clear();
    this.previews.set([]);
  }

  dispose() {
    this.#disposed = true;
    this.reset();
    this.#unregisterStorageSync?.();
    this.#broadcastChannel?.close();
    this.#storageChannel?.close();
  }
}

// Create a singleton instance
let previewsStore: PreviewsStore | null = null;

export function usePreviewStore() {
  if (!previewsStore) {
    previewsStore = new PreviewsStore(webcontainer);
  }

  return previewsStore;
}
