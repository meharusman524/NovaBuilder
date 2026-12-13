import type { UIMessage } from 'ai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  backupChatRecordsMetadata,
  clearActiveCrashRecovery,
  loadActiveCrashRecovery,
  loadBackupChatRecordsMetadata,
  markCrashRecoveryCommitted,
  saveCrashRecoveryCheckpoint,
} from './crashRecovery';

function createMemoryStorage(options?: { failFirstSetCount?: number }) {
  const store = new Map<string, string>();

  let failRemaining = options?.failFirstSetCount ?? 0;

  return {
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      if (failRemaining > 0) {
        failRemaining -= 1;
        throw new DOMException('QuotaExceededError', 'QuotaExceededError');
      }

      store.set(key, value);
    },
    removeItem(key: string) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('crashRecovery persistence journal', () => {
  it('saves, reloads, marks committed, and clears active draft recovery state', () => {
    const storage = createMemoryStorage();
    vi.stubGlobal('window', { localStorage: storage });

    const messages: UIMessage[] = [
      { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'Create a counter app' }] },
      { id: 'm2', role: 'assistant', parts: [{ type: 'text', text: 'Created src/App.tsx' }] },
    ];

    saveCrashRecoveryCheckpoint({
      chatId: '42',
      urlId: 'counter-app',
      description: 'Counter App',
      messages,
      files: {
        '/home/project/src/App.tsx': { type: 'file', content: 'export const App = () => null;', isBinary: false },
        '/home/project/node_modules/pkg/index.js': { type: 'file', content: 'ignored', isBinary: false },
        '/home/project/logo.png': { type: 'file', content: 'base64...', isBinary: true },
      },
      committed: false,
    });

    const loaded = loadActiveCrashRecovery();
    expect(loaded).toBeDefined();
    expect(loaded?.committed).toBe(false);
    expect(loaded?.messages).toHaveLength(2);
    expect(Object.keys(loaded?.files ?? {})).toEqual(['/home/project/src/App.tsx']);

    markCrashRecoveryCommitted('42');
    expect(loadActiveCrashRecovery()?.committed).toBe(true);

    clearActiveCrashRecovery();
    expect(loadActiveCrashRecovery()).toBeUndefined();
  });

  it('falls back to compact checkpoint when localStorage throws QuotaExceededError', () => {
    const storage = createMemoryStorage({ failFirstSetCount: 2 });
    vi.stubGlobal('window', { localStorage: storage });

    const manyMessages: UIMessage[] = Array.from({ length: 25 }, (_, i) => ({
      id: `m-${i}`,
      role: 'user',
      parts: [{ type: 'text', text: `msg ${i}` }],
    }));

    saveCrashRecoveryCheckpoint({
      chatId: '7',
      description: 'Large draft',
      messages: manyMessages,
      files: {
        '/home/project/src/index.ts': { type: 'file', content: 'console.log(1);', isBinary: false },
      },
      committed: false,
    });

    const loaded = loadActiveCrashRecovery();
    expect(loaded).toBeDefined();
    expect(loaded?.messages).toHaveLength(20);
    expect(loaded?.messages[0]?.id).toBe('m-5');
    expect(loaded?.files).toEqual({});
  });

  it('backs up chat record metadata and falls back to metadata-only on quota failure', () => {
    const storage = createMemoryStorage({ failFirstSetCount: 1 });
    vi.stubGlobal('window', { localStorage: storage });

    backupChatRecordsMetadata([
      {
        id: '10',
        urlId: 'my-project',
        description: 'My Project',
        timestamp: '2026-01-01T00:00:00.000Z',
        messages: [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'hello' }] }],
      },
    ]);

    const restored = loadBackupChatRecordsMetadata();
    expect(restored).toEqual([
      {
        id: '10',
        urlId: 'my-project',
        description: 'My Project',
        timestamp: '2026-01-01T00:00:00.000Z',
      },
    ]);
  });
});
