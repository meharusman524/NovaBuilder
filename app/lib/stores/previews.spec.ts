import type { WebContainer } from '@webcontainer/api';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PreviewsStore, resolveActivePreviewIndex } from './previews';

type ServerReadyHandler = (port: number, url: string) => void;
type PortHandler = (port: number, type: 'open' | 'close', url: string) => void;

function createMockWebContainer() {
  const listeners = {
    'server-ready': [] as ServerReadyHandler[],
    port: [] as PortHandler[],
  };

  const wc = {
    on(event: 'server-ready' | 'port', handler: ServerReadyHandler | PortHandler) {
      if (event === 'server-ready') {
        listeners['server-ready'].push(handler as ServerReadyHandler);
      } else {
        listeners.port.push(handler as PortHandler);
      }
    },
    emitServerReady(port: number, url: string) {
      for (const handler of listeners['server-ready']) {
        handler(port, url);
      }
    },
    emitPort(port: number, type: 'open' | 'close', url: string) {
      for (const handler of listeners.port) {
        handler(port, type, url);
      }
    },
  };

  return wc;
}

describe('PreviewsStore lifecycle & regression tests', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('extracts preview IDs from credentialless, corp, and standard WebContainer hosts', () => {
    const wc = createMockWebContainer();
    const store = new PreviewsStore(Promise.resolve(wc as unknown as WebContainer));

    expect(store.getPreviewId('https://abc-123.local-credentialless.webcontainer-api.io')).toBe('abc-123');
    expect(store.getPreviewId('https://xyz-9.local-corp.webcontainer-api.io/app')).toBe('xyz-9');
    expect(store.getPreviewId('https://std-01.local.webcontainer-api.io')).toBe('std-01');
    expect(store.getPreviewId('https://example.com')).toBeNull();

    store.dispose();
  });

  it('registers previews on server-ready and updates immutably with incremented refreshVersion', async () => {
    const wc = createMockWebContainer();
    const store = new PreviewsStore(Promise.resolve(wc as unknown as WebContainer));
    await Promise.resolve();

    const url = 'https://app-1.local-credentialless.webcontainer-api.io';
    wc.emitServerReady(3000, url);

    const first = store.previews.get();
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ port: 3000, ready: true, baseUrl: url, refreshVersion: 1 });

    // Re-emitting server-ready produces a new object reference and bumps refreshVersion.
    wc.emitServerReady(3000, url);

    const second = store.previews.get();
    expect(second).toHaveLength(1);
    expect(second[0]).not.toBe(first[0]);
    expect(second[0].refreshVersion).toBe(2);

    store.dispose();
  });

  it('keeps multiple previews isolated when one port closes or refreshes', async () => {
    const wc = createMockWebContainer();
    const store = new PreviewsStore(Promise.resolve(wc as unknown as WebContainer));
    await Promise.resolve();

    const urlA = 'https://port-a.local-credentialless.webcontainer-api.io';
    const urlB = 'https://port-b.local-credentialless.webcontainer-api.io';
    wc.emitServerReady(3000, urlA);
    wc.emitServerReady(5173, urlB);

    store.refreshPreview('port-a');
    vi.advanceTimersByTime(350);

    const afterRefresh = store.previews.get();
    expect(afterRefresh.find((p) => p.port === 3000)?.refreshVersion).toBe(2);
    expect(afterRefresh.find((p) => p.port === 5173)?.refreshVersion).toBe(1);

    // Closing port 3000 must leave port 5173 intact.
    wc.emitPort(3000, 'close', urlA);

    const afterClose = store.previews.get();
    expect(afterClose).toHaveLength(1);
    expect(afterClose[0].port).toBe(5173);

    store.dispose();
  });

  it('cancels pending refresh timers when a preview closes so closed previews never reappear', async () => {
    const wc = createMockWebContainer();
    const store = new PreviewsStore(Promise.resolve(wc as unknown as WebContainer));
    await Promise.resolve();

    const url = 'https://temp-preview.local-credentialless.webcontainer-api.io';
    wc.emitServerReady(4173, url);
    store.refreshPreview('temp-preview');
    wc.emitPort(4173, 'close', url);

    vi.advanceTimersByTime(500);
    expect(store.previews.get()).toHaveLength(0);

    store.dispose();
  });

  it('refreshes without throwing when requestAnimationFrame is unavailable', async () => {
    const wc = createMockWebContainer();
    const store = new PreviewsStore(Promise.resolve(wc as unknown as WebContainer));
    await Promise.resolve();

    const url = 'https://no-raf.local-credentialless.webcontainer-api.io';
    wc.emitServerReady(3000, url);
    store.refreshPreview('no-raf');

    expect(() => vi.advanceTimersByTime(350)).not.toThrow();
    expect(store.previews.get()[0].ready).toBe(true);
    expect(store.previews.get()[0].refreshVersion).toBe(2);

    store.dispose();
  });

  it('resolves valid active preview indices when previews shrink or reorder', () => {
    const twoPreviews = [
      { port: 3000, ready: true, baseUrl: 'https://a.local-credentialless.webcontainer-api.io' },
      { port: 5173, ready: true, baseUrl: 'https://b.local-credentialless.webcontainer-api.io' },
    ];

    const onlySecond = [twoPreviews[1]];

    // Preserves selected port 5173 when port 3000 closes and shifts index from 1 -> 0.
    expect(resolveActivePreviewIndex(onlySecond, 1, 5173)).toBe(0);

    // Clamps out-of-bounds index when preferred port was closed.
    expect(resolveActivePreviewIndex(onlySecond, 4, 3000)).toBe(0);

    // Returns 0 when no previews remain.
    expect(resolveActivePreviewIndex([], 2, 3000)).toBe(0);
  });
});
