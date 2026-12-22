import { act, render } from '@testing-library/react';
import fc from 'fast-check';
import { map } from 'nanostores';
import { describe, expect, it, vi } from 'vitest';
import { Artifact } from './Artifact';
import type { ArtifactState } from '~/lib/stores/workbench';

/*
 * Hoisted above the imports, and nanostores is imported inside it because the
 * factory runs before the file's own imports are initialised.
 */
const { artifacts, lastAiEditCheckpoint, isRestoringCheckpoint, rollbackToCheckpoint } = await vi.hoisted(async () => {
  const { atom, map } = await import('nanostores');

  return {
    artifacts: map<Record<string, unknown>>({}),
    lastAiEditCheckpoint: atom<unknown>(undefined),
    isRestoringCheckpoint: atom<boolean>(false),
    rollbackToCheckpoint: vi.fn(async () => ({ restoredCount: 1, removedCount: 0 })),
  };
});

/*
 * `~/lib/stores/workbench` reads `import.meta.hot.data`, which vitest does not
 * provide, so only the members this component touches are stubbed.
 */
vi.mock('~/lib/stores/workbench', () => ({
  workbenchStore: {
    artifacts,
    lastAiEditCheckpoint,
    isRestoringCheckpoint,
    rollbackToCheckpoint,
    showWorkbench: { get: () => false, set: vi.fn() },
    currentView: { get: () => 'code', set: vi.fn() },
    setSelectedFile: vi.fn(),
  },
}));

function artifactState(id: string, title: string) {
  return {
    id,
    title,
    closed: true,

    // Not bundled, so the title is rendered as-is instead of the setup status.
    type: 'text',
    runner: { actions: map({}) },
  } as unknown as ArtifactState;
}

describe('Artifact', () => {
  it('completes bundled setup only after every action is finished or serving a preview (902166e)', () => {
    const action = fc.constantFrom(
      { type: 'file', status: 'complete' },
      { type: 'shell', status: 'complete' },
      { type: 'start', status: 'running' },
      { type: 'shell', status: 'running' },
      { type: 'file', status: 'pending' },
    );

    fc.assert(
      fc.property(fc.array(action, { minLength: 1, maxLength: 8 }), (generated) => {
        const actions = map(Object.fromEntries(generated.map((action, index) => [String(index), action])));
        const done = generated.every((action) => action.status === 'complete' || action.type === 'start');
        artifacts.set({ setup: { id: 'setup', title: 'Setup', type: 'bundled', closed: true, runner: { actions } } });

        const { container, unmount } = render(<Artifact messageId="message" artifactId="setup" />);

        try {
          expect(container).toHaveTextContent(done ? 'Project Created' : 'Creating Project...');
        } finally {
          unmount();
        }
      }),
      { examples: [[[{ type: 'start', status: 'running' }]], [[{ type: 'shell', status: 'running' }]]], numRuns: 30 },
    );
  });

  /*
   * The artifact id is parsed out of the rendered message text, while the
   * artifacts map is filled by a parse pass that runs after render. They are out
   * of step for a render or two whenever the workbench is emptied, e.g. when
   * another chat is opened, and that must not take the tree down.
   */
  it('should render nothing when the workbench has no entry for the id yet', () => {
    artifacts.set({});

    const { container } = render(<Artifact messageId="message-1" artifactId="artifact-1" />);

    expect(container).toBeEmptyDOMElement();
  });

  it('should render the artifact once its entry arrives', () => {
    artifacts.set({ 'artifact-1': artifactState('artifact-1', 'Project A') });

    const { container } = render(<Artifact messageId="message-1" artifactId="artifact-1" />);

    expect(container).toHaveTextContent('Project A');
  });

  it('should survive its entry being emptied out from under it', () => {
    const { rerender, container } = render(<Artifact messageId="message-1" artifactId="artifact-1" />);

    act(() => {
      artifacts.set({ 'artifact-1': artifactState('artifact-1', 'Project A') });
    });
    rerender(<Artifact messageId="message-1" artifactId="artifact-1" />);

    expect(container).toHaveTextContent('Project A');

    // What a chat switch looks like to this component.
    act(() => {
      artifacts.set({});
    });
    rerender(<Artifact messageId="message-1" artifactId="artifact-1" />);

    expect(container).toBeEmptyDOMElement();
  });

  it.each([
    ['empty', [], 'Project Setup Incomplete', 'No setup actions were generated.'],
    ['failed', [{ type: 'shell', status: 'failed' }], 'Project Setup Failed', 'One or more setup actions failed.'],
    ['aborted', [{ type: 'file', status: 'aborted' }], 'Project Setup Incomplete', 'Project setup was interrupted.'],
  ])(
    'shows a terminal setup status for %s artifacts instead of an endless spinner',
    (_name, actions, title, detail) => {
      artifacts.set({
        setup: {
          id: 'setup',
          title: 'Create initial files',
          type: 'bundled',
          closed: true,
          runner: { actions: map(Object.fromEntries(actions.map((action, index) => [String(index), action]))) },
        },
      });

      const { container } = render(<Artifact messageId="message" artifactId="setup" />);

      expect(container).toHaveTextContent(title);
      expect(container).toHaveTextContent(detail);
      expect(container).not.toHaveTextContent('Creating Project...');
      expect(container.getElementsByClassName('i-svg-spinners:90-ring-with-bg')).toHaveLength(0);
    },
  );

  it('keeps queued setup actions loading until they finish, including a running dev server', () => {
    const actions = map<Record<string, unknown>>({ install: { type: 'shell', status: 'pending' } });
    artifacts.set({
      setup: { id: 'setup', title: 'Setup', type: 'bundled', closed: true, runner: { actions } },
    });

    const { container } = render(<Artifact messageId="message" artifactId="setup" />);
    expect(container).toHaveTextContent('Creating Project...');

    act(() => {
      actions.set({ install: { type: 'shell', status: 'complete' }, server: { type: 'start', status: 'running' } });
    });

    expect(container).toHaveTextContent('Project Created');
    expect(container).toHaveTextContent('Initial files created');
    expect(container.getElementsByClassName('i-svg-spinners:90-ring-with-bg')).toHaveLength(0);
  });

  it('shows instant Rollback button when lastAiEditCheckpoint matches messageId and triggers rollback', () => {
    lastAiEditCheckpoint.set({
      id: 'cp-ai-1',
      messageId: 'message-ai',
      label: 'Before AI edits',
      createdAt: Date.now(),
      filePaths: ['src/App.tsx', 'src/index.css'],
    });
    artifacts.set({
      setup: {
        id: 'setup',
        title: 'AI Build',
        type: 'text',
        closed: true,
        runner: { actions: map({ f1: { type: 'file', filePath: 'src/App.tsx', status: 'complete', content: '' } }) },
      },
    });

    const { getByRole, container } = render(<Artifact messageId="message-ai" artifactId="setup" />);
    expect(container).toHaveTextContent('Checkpoint saved before applying 2 files');

    const rollbackButton = getByRole('button', { name: 'Rollback' });
    act(() => {
      rollbackButton.click();
    });

    expect(rollbackToCheckpoint).toHaveBeenCalledWith('cp-ai-1');
    act(() => {
      lastAiEditCheckpoint.set(undefined);
    });
  });
});
