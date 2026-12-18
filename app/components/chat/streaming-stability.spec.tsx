import { act, render } from '@testing-library/react';
import { atom, map } from 'nanostores';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Artifact } from './Artifact';
import { AssistantMessage } from './AssistantMessage';
import { ModelSelector } from './ModelSelector';
import ProgressCompilation from './ProgressCompilation';
import type { AnyPart } from '~/lib/persistence/messageMigration';
import type { ArtifactState } from '~/lib/stores/workbench';
import type { ProgressAnnotation } from '~/types/context';
import type { ProviderInfo } from '~/types/model';

const { artifacts, checkProviderHealthMock, providerHealthStore, providersStore } = await vi.hoisted(async () => {
  const { atom, map } = await import('nanostores');

  return {
    artifacts: map<Record<string, unknown>>({}),
    checkProviderHealthMock: vi.fn(async () => ({
      provider: 'Ollama',
      status: 'connected' as const,
      configured: true,
    })),
    providerHealthStore: map<Record<string, { status: string; message?: string }>>({}),
    providersStore: map<Record<string, { settings: Record<string, unknown> }>>({
      Ollama: { settings: { enabled: true, baseUrl: 'http://127.0.0.1:11434' } },
    }),
    themeAtom: atom('dark'),
  };
});

vi.mock('~/lib/stores/workbench', () => ({
  workbenchStore: {
    artifacts,
    showWorkbench: { get: () => false, set: vi.fn() },
    currentView: { get: () => 'code', set: vi.fn() },
    setSelectedFile: vi.fn(),
  },
}));

vi.mock('~/lib/services/providerHealthClient', () => ({
  providerHealthStore,
  checkProviderHealth: checkProviderHealthMock,
}));

vi.mock('~/lib/stores/settings', () => ({
  LOCAL_PROVIDERS: ['Ollama', 'LMStudio', 'OpenAILike'],
  providersStore,
}));

vi.mock('~/lib/stores/theme', () => ({
  themeStore: atom('dark'),
}));

describe('streaming UI update depth stability', () => {
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    checkProviderHealthMock.mockClear();
    providerHealthStore.set({});
    artifacts.set({});
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  const assertNoMaximumUpdateDepth = () => {
    const errors = consoleErrorSpy.mock.calls.flat().map(String);
    expect(errors.some((entry: string) => entry.includes('Maximum update depth exceeded'))).toBe(false);
  };

  it('renders non-bundled Artifact with streaming actions without triggering update depth errors', () => {
    const actions = map<Record<string, unknown>>({
      '0': { type: 'file', filePath: 'src/App.tsx', status: 'running', content: 'export default function App() {}' },
    });

    artifacts.set({
      'artifact-stream': {
        id: 'artifact-stream',
        title: 'App Files',
        type: 'default',
        closed: false,
        runner: { actions },
      } as unknown as ArtifactState,
    });

    const { container, unmount } = render(<Artifact messageId="msg-1" artifactId="artifact-stream" />);

    try {
      for (let step = 1; step <= 25; step++) {
        act(() => {
          actions.set({
            ...actions.get(),
            [String(step)]: {
              type: 'file',
              filePath: `src/file-${step}.ts`,
              status: step % 2 === 0 ? 'complete' : 'running',
              content: `export const step = ${step};`,
            },
          });
        });
      }

      expect(container).toHaveTextContent('App Files');
      assertNoMaximumUpdateDepth();
    } finally {
      unmount();
    }
  });

  it('streams AssistantMessage tool parts cleanly without ToolInvocations update loops', () => {
    const baseParts: AnyPart[] = [
      { type: 'text', text: 'Checking project files' },
      {
        type: 'tool-project_read_file',
        toolCallId: 'call-1',
        state: 'input-available',
        input: { path: 'package.json' },
      } as unknown as AnyPart,
    ];

    const addToolResult = vi.fn();

    const { rerender, unmount } = render(
      <AssistantMessage
        messageId="msg-tool"
        chatMode="build"
        content="Checking project files"
        parts={baseParts}
        addToolResult={addToolResult}
        isStreaming
      />,
    );

    try {
      for (let i = 0; i < 30; i++) {
        rerender(
          <AssistantMessage
            messageId="msg-tool"
            chatMode="build"
            content={`Checking project files (${i})`}
            parts={[...baseParts]}
            addToolResult={addToolResult}
            isStreaming
          />,
        );
      }

      assertNoMaximumUpdateDepth();
    } finally {
      unmount();
    }
  });

  it('handles repeated empty and active ProgressCompilation data updates without infinite re-renders', () => {
    const { rerender, unmount } = render(<ProgressCompilation data={[]} />);

    try {
      for (let i = 0; i < 20; i++) {
        rerender(<ProgressCompilation data={[]} />);
      }

      const active: ProgressAnnotation[] = [
        { type: 'progress', label: 'context', status: 'in-progress', order: 1, message: 'Analyzing...' },
      ];

      for (let i = 0; i < 20; i++) {
        rerender(<ProgressCompilation data={[...active]} />);
      }

      assertNoMaximumUpdateDepth();
    } finally {
      unmount();
    }
  });

  it('does not re-trigger ModelSelector health check in a loop when health store or model changes', () => {
    const ollamaProvider: ProviderInfo = {
      name: 'Ollama',
      staticModels: [{ name: 'llama3.2', label: 'llama3.2', provider: 'Ollama', maxTokenAllowed: 8192 }],
    };

    checkProviderHealthMock.mockImplementation(async () => {
      providerHealthStore.setKey('Ollama', { status: 'checking' });
      providerHealthStore.setKey('Ollama', { status: 'connected', message: 'Connected' });

      return { provider: 'Ollama', status: 'connected' as const, configured: true };
    });

    const setModel = vi.fn();
    const setProvider = vi.fn();

    const { rerender, unmount } = render(
      <ModelSelector
        provider={ollamaProvider}
        setProvider={setProvider}
        model="llama3.2"
        setModel={setModel}
        providerList={[ollamaProvider]}
        modelList={ollamaProvider.staticModels}
        apiKeys={{}}
      />,
    );

    try {
      act(() => {
        providerHealthStore.setKey('Ollama', { status: 'connected', message: 'Connected' });
      });

      rerender(
        <ModelSelector
          provider={ollamaProvider}
          setProvider={setProvider}
          model="qwen2.5-coder"
          setModel={setModel}
          providerList={[ollamaProvider]}
          modelList={ollamaProvider.staticModels}
          apiKeys={{}}
        />,
      );

      expect(checkProviderHealthMock).toHaveBeenCalledTimes(1);
      assertNoMaximumUpdateDepth();
    } finally {
      unmount();
    }
  });
});
