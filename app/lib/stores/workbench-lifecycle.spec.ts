import fc from 'fast-check';
import { atom, map } from 'nanostores';
import { describe, expect, it, vi } from 'vitest';
import { FilesStore } from './files';
import type { ArtifactState } from './workbench';
import { WorkbenchStore } from './workbench';
import type { ActionCallbackData } from '~/lib/runtime/message-parser';

vi.mock('~/lib/persistence', () => ({ description: atom(undefined), chatId: atom(undefined) }));
vi.mock('~/lib/webcontainer', () => ({
  webcontainer: Promise.resolve({ workdir: '/home/project' }),
  webcontainerContext: { loaded: true },
}));
vi.mock('./files', () => ({
  FilesStore: class {
    files = map({});
    getFile = vi.fn(() => ({}));
    createFile = vi.fn(async () => true);
    saveFile = vi.fn(async () => true);
    resetFileModifications = vi.fn();
    reset() {
      return Promise.resolve();
    }
  },
}));
vi.mock('./editor', () => ({
  EditorStore: class {
    documents = map({});
    currentDocument = atom(undefined);
    selectedFile = atom(undefined);
    updateFile = vi.fn();
    setDocuments = vi.fn();
    setSelectedFile = vi.fn();
  },
}));
vi.mock('./previews', () => ({
  PreviewsStore: class {
    previews = atom([]);
    reset = vi.fn();
  },
}));
vi.mock('./terminal', () => ({
  TerminalStore: class {
    boltTerminal = { executionState: atom(undefined), stop: vi.fn(async () => undefined) };
  },
}));

describe('WorkbenchStore actions', () => {
  it('serializes every queued action and continues after failures (3584871, 8c53804)', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(fc.boolean(), { minLength: 2, maxLength: 12 }), async (failures) => {
        const store = new WorkbenchStore();
        const events: string[] = [];
        using log = vi.spyOn(console, 'log').mockImplementation(() => undefined);

        for (const [index, fails] of failures.entries()) {
          store.addToExecutionQueue(async () => {
            events.push(`start ${index}`);
            await Promise.resolve();
            events.push(`finish ${index}`);

            if (fails) {
              throw new Error('Fixture failure');
            }
          });
        }

        await store.waitForExecutionQueue();
        expect(events).toEqual(failures.flatMap((_, index) => [`start ${index}`, `finish ${index}`]));
        expect(log.mock.calls).toHaveLength(failures.filter(Boolean).length);
      }),
      { numRuns: 30 },
    );
  });

  const pathlessAction = { type: 'file' as const, content: 'const a = 1;' };

  const pathlessActionData = {
    artifactId: 'artifact',
    messageId: 'message',
    actionId: 'file',
    action: pathlessAction,
  } as ActionCallbackData;

  it('skips file actions with no path and warns once across streamed samples', async () => {
    const store = new WorkbenchStore();
    const runAction = vi.fn(async () => undefined);
    store.artifacts.setKey('artifact', {
      runner: { actions: map({ file: pathlessAction }), runAction },
    } as unknown as ArtifactState);

    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    try {
      await expect(store._runAction(pathlessActionData)).resolves.toBeUndefined();

      for (let sample = 0; sample < 25; sample++) {
        await store._runAction(pathlessActionData, true);
      }

      expect(runAction).not.toHaveBeenCalled();
      expect(log.mock.calls.filter((args) => args.join(' ').includes('File action has no filePath'))).toHaveLength(1);
    } finally {
      log.mockRestore();
    }
  });

  it('continues processing queued callbacks after a rejection', async () => {
    const store = new WorkbenchStore();
    const executed: string[] = [];
    store.addToExecutionQueue(async () => {
      executed.push('first');
      throw new Error('boom');
    });
    store.addToExecutionQueue(async () => {
      executed.push('second');
    });

    await store.waitForExecutionQueue();

    expect(executed).toEqual(['first', 'second']);
  });

  it('aborts every artifact runner and clears the action alert', () => {
    const store = new WorkbenchStore();
    const first = vi.fn();
    const second = vi.fn();
    store.artifacts.setKey('first', { runner: { abortAllActions: first } } as unknown as ArtifactState);
    store.artifacts.setKey('second', { runner: { abortAllActions: second } } as unknown as ArtifactState);
    store.actionAlert.set({ type: 'preview', title: 'Alert', description: 'Test alert', content: 'Test content' });

    store.abortAllActions();

    expect(first).toHaveBeenCalledOnce();
    expect(second).toHaveBeenCalledOnce();
    expect(store.actionAlert.get()).toBeUndefined();
  });

  it('aborts every active artifact runner independently of artifact count and order (3871057)', () => {
    const ids = fc.uniqueArray(fc.stringMatching(/^[a-z][a-z0-9-]{0,16}$/), { maxLength: 10 });

    fc.assert(
      fc.property(ids, (ids) => {
        const store = new WorkbenchStore();
        const aborted: string[] = [];

        for (const id of ids) {
          store.artifacts.setKey(id, {
            runner: { abortAllActions: () => aborted.push(id) },
          } as unknown as ArtifactState);
        }

        store.actionAlert.set({ type: 'preview', title: 'Alert', description: 'Test alert', content: 'Test content' });
        store.abortAllActions();

        expect(aborted.toSorted()).toEqual(ids.toSorted());
        expect(store.actionAlert.get()).toBeUndefined();
      }),
    );
  });
});

describe('WorkbenchStore view selection', () => {
  it('starts open and preserves the user choice through a programmatic view change', () => {
    const store = new WorkbenchStore();
    expect(store.showWorkbench.get()).toBe(true);
    expect(store.currentView.get()).toBe('code');
    expect(store.userSelectedView.get()).toBeUndefined();

    store.selectWorkbenchView('diff', { userInitiated: true });
    expect(store.currentView.get()).toBe('diff');
    expect(store.userSelectedView.get()).toBe('diff');

    store.selectWorkbenchView('preview');
    expect(store.currentView.get()).toBe('preview');
    expect(store.userSelectedView.get()).toBe('diff');
  });

  it('clears the user choice and opens the code view on reset', async () => {
    const store = new WorkbenchStore();
    store.selectWorkbenchView('diff', { userInitiated: true });
    store.showWorkbench.set(false);

    await store.resetWorkbench();

    expect(store.userSelectedView.get()).toBeUndefined();
    expect(store.currentView.get()).toBe('code');
    expect(store.showWorkbench.get()).toBe(true);
  });
});

describe('WorkbenchStore chat lifecycle', () => {
  it('waits for the outgoing server exit before clearing the project', async () => {
    const store = new WorkbenchStore();
    const abortAllActions = vi.fn();
    store.artifacts.setKey('outgoing', { runner: { abortAllActions } } as unknown as ArtifactState);
    store.boltTerminal.executionState.set({ sessionId: 'outgoing', active: true });

    let finishStop!: () => void;
    vi.mocked(store.boltTerminal.stop).mockImplementationOnce(
      () => new Promise<void>((resolve) => (finishStop = resolve)),
    );

    const clearFiles = vi.spyOn(FilesStore.prototype, 'reset');
    const resetting = store.resetWorkbench();

    expect(abortAllActions).toHaveBeenCalledOnce();
    expect(store.boltTerminal.stop).toHaveBeenCalledWith('outgoing');
    expect(clearFiles).not.toHaveBeenCalled();

    finishStop();
    await resetting;
    expect(clearFiles).toHaveBeenCalledOnce();
  });

  it('does not clear incoming files when a reset becomes stale while waiting', async () => {
    const store = new WorkbenchStore();

    let current = true;
    let drain!: () => void;
    vi.spyOn(store, 'waitForExecutionQueue').mockImplementationOnce(
      () => new Promise<void>((resolve) => (drain = resolve)),
    );

    const clearFiles = vi.spyOn(FilesStore.prototype, 'reset');
    const resetting = store.resetWorkbench(() => current);

    current = false;
    drain();
    await resetting;

    expect(clearFiles).not.toHaveBeenCalled();
  });

  it('keeps Preview selected while incoming file actions stream', async () => {
    const store = new WorkbenchStore();
    const action = { type: 'file' as const, filePath: 'src/App.tsx', content: 'export default function App() {}' };
    const runAction = vi.fn(async () => undefined);
    const abortAllActions = vi.fn();
    store.artifacts.setKey('incoming', {
      runner: { actions: map({ file: action }), runAction, abortAllActions },
    } as unknown as ArtifactState);
    store.selectWorkbenchView('preview', { userInitiated: true });

    await store._runAction({ artifactId: 'incoming', messageId: 'message', actionId: 'file', action }, true);

    expect(store.currentView.get()).toBe('preview');
    expect(runAction).toHaveBeenCalled();
    expect(abortAllActions).not.toHaveBeenCalled();
  });

  it('initializes autoHealState, checkpoints, and isRestoringCheckpoint atoms', async () => {
    const store = new WorkbenchStore();

    expect(store.autoHealState.get()).toMatchObject({ isHealing: false, attempts: 0, maxAttempts: 3 });
    expect(store.checkpoints.get()).toEqual([]);
    expect(store.isRestoringCheckpoint.get()).toBe(false);

    const heal = await store.prepareAutoHeal({
      type: 'error',
      title: 'Command Failed',
      description: 'npm run dev exited with 1',
      content: 'Error: missing dependency',
      source: 'terminal',
    });

    expect(heal.allowed).toBe(true);
    expect(heal.prompt).toContain('npm run dev exited with 1');
    expect(store.autoHealState.get().attempts).toBe(1);

    store.resetAutoHeal();
    expect(store.autoHealState.get().attempts).toBe(0);
  });

  it('reports, deduplicates, auto-clears preview errors, and dispatches one-click AI fix requests', async () => {
    const store = new WorkbenchStore();

    expect(
      store.reportPreviewError({
        kind: 'uncaught-exception',
        message: 'ResizeObserver loop limit exceeded',
      }),
    ).toBeNull();
    expect(store.actionAlert.get()).toBeUndefined();

    const first = store.reportPreviewError({
      kind: 'vite-overlay',
      title: 'Vite Build Error',
      message: 'Failed to resolve import "./Widget" from "src/App.tsx"',
    });
    expect(first).not.toBeNull();
    expect(store.actionAlert.get()?.title).toBe('Vite Build Error');

    const duplicate = store.reportPreviewError({
      kind: 'vite-overlay',
      title: 'Vite Build Error',
      message: 'Failed to resolve import "./Widget" from "src/App.tsx"',
    });
    expect(duplicate).toEqual(store.actionAlert.get());

    const fixResult = await store.requestAiErrorFix();
    expect(fixResult.started).toBe(true);
    expect(store.pendingAiFixRequest.get()?.prompt).toContain('Vite Build Error');
    expect(store.autoHealState.get().attempts).toBe(1);

    store.clearResolvedPreviewAlert();
    expect(store.actionAlert.get()).toBeUndefined();

    store.actionAlert.set({
      type: 'error',
      title: 'Command Failed',
      description: 'npm install failed',
      content: 'ERR! 404',
      source: 'terminal',
    });
    store.clearResolvedPreviewAlert();
    expect(store.actionAlert.get()?.source).toBe('terminal');
  });

  it('creates one automatic pre-AI-edit checkpoint per message, skips template artifacts, and clears on rollback', async () => {
    const store = new WorkbenchStore();
    const runAction = vi.fn(async () => undefined);

    store.artifacts.setKey('imported-files', {
      id: 'imported-files',
      runner: {
        actions: map({ f0: { type: 'file', filePath: 'package.json', content: '{}' } }),
        runAction,
      },
    } as unknown as ArtifactState);

    await store.loadCheckpoints();

    const initialAiCount = store.checkpoints.get().filter((cp) => cp.reason === 'ai-artifact').length;

    await store._runAction({
      artifactId: 'imported-files',
      messageId: 'msg-import',
      actionId: 'f0',
      action: { type: 'file', filePath: 'package.json', content: '{}' },
    });

    expect(store.lastAiEditCheckpoint.get()).toBeUndefined();

    store.artifacts.setKey('ai-art', {
      id: 'ai-art',
      runner: {
        actions: map({
          f1: { type: 'file', filePath: 'src/App.tsx', content: 'export default 1;' },
          f2: { type: 'file', filePath: 'src/main.tsx', content: 'export default 2;' },
        }),
        runAction,
      },
    } as unknown as ArtifactState);

    await store._runAction({
      artifactId: 'ai-art',
      messageId: 'msg-ai-1',
      actionId: 'f1',
      action: { type: 'file', filePath: 'src/App.tsx', content: 'export default 1;' },
    });
    await store._runAction({
      artifactId: 'ai-art',
      messageId: 'msg-ai-1',
      actionId: 'f2',
      action: { type: 'file', filePath: 'src/main.tsx', content: 'export default 2;' },
    });

    const summary = store.lastAiEditCheckpoint.get();
    expect(summary).toBeDefined();
    expect(summary?.messageId).toBe('msg-ai-1');
    expect(summary?.filePaths).toEqual(['src/App.tsx', 'src/main.tsx']);
    expect(store.checkpoints.get().filter((cp) => cp.reason === 'ai-artifact')).toHaveLength(initialAiCount + 1);

    await store.rollbackToCheckpoint(summary!.id);
    expect(store.lastAiEditCheckpoint.get()).toBeUndefined();
  });

  it('automatically schedules AI auto-heal on preview errors when autoInstallAndHealEnabled is true', async () => {
    vi.useFakeTimers();

    try {
      const store = new WorkbenchStore();
      store.setAutoInstallAndHealEnabled(true);

      store.reportPreviewError({
        kind: 'vite-overlay',
        title: 'Vite Syntax Error',
        message: 'Unexpected token in src/App.tsx',
      });

      await vi.advanceTimersByTimeAsync(900);

      expect(store.pendingAiFixRequest.get()?.prompt).toContain('Vite Syntax Error');
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not auto-trigger AI auto-heal when autoInstallAndHealEnabled is disabled', async () => {
    vi.useFakeTimers();

    try {
      const store = new WorkbenchStore();
      store.setAutoInstallAndHealEnabled(false);

      store.reportPreviewError({
        kind: 'vite-overlay',
        title: 'Vite Syntax Error',
        message: 'Unexpected token in src/App.tsx',
      });

      await vi.advanceTimersByTimeAsync(1000);

      expect(store.pendingAiFixRequest.get()).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
});
