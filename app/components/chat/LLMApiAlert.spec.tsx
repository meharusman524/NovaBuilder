import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatBox } from './ChatBox';
import LlmErrorAlert from './LLMApiAlert';
import ProgressCompilation from './ProgressCompilation';
import type { ProgressAnnotation } from '~/types/context';
import type { ProviderInfo } from '~/types/model';

const { providerHealthStoreMock } = await vi.hoisted(async () => {
  const { map: createMap } = await import('nanostores');

  return {
    providerHealthStoreMock: createMap<
      Record<string, { provider: string; status: string; message?: string; color?: string; badgeStatus?: string }>
    >({}),
  };
});

vi.mock('remix-utils/client-only', () => ({
  ClientOnly: ({ children }: { children: () => ReactNode }) => <>{children()}</>,
}));
vi.mock('./AttachmentMenu', () => ({ AttachmentMenu: () => null }));
vi.mock('./TerminalContextAttachments', () => ({ TerminalContextAttachments: () => null }));
vi.mock('./ToolAccessMenu', () => ({ ToolAccessMenu: () => null }));
vi.mock('./SupabaseConnection', () => ({ SupabaseConnection: () => null }));
vi.mock('./ModelSelector', () => ({ ModelSelector: () => <div data-testid="model-selector" /> }));
vi.mock('./APIKeyManager', () => ({ APIKeyManager: () => <div data-testid="api-key-manager" /> }));
vi.mock('./OllamaModelSettings', () => ({ OllamaModelSettings: () => null }));
vi.mock('./ScreenshotStateManager', () => ({ ScreenshotStateManager: () => null }));
vi.mock('~/lib/stores/workbench', () => ({ workbenchStore: {} }));
vi.mock('~/lib/services/providerHealthClient', () => ({
  providerHealthStore: providerHealthStoreMock,
  checkProviderHealth: vi.fn(),
}));

describe('Chat prompt workflow reliability & recovery UI', () => {
  beforeEach(() => {
    providerHealthStoreMock.set({});
  });

  it('renders actionable recovery steps and one-click fix buttons in LlmErrorAlert', async () => {
    const onOpenModelSettings = vi.fn();
    const onRetry = vi.fn();
    const onSwitchProvider = vi.fn();

    const onCheckConnection = vi.fn(async () => ({
      provider: 'OpenAI',
      status: 'connected' as const,
      color: 'green' as const,
      badgeStatus: 'healthy' as const,
      message: 'Connected cleanly',
      latencyMs: 42,
    }));

    const clearAlert = vi.fn();

    const freeProvider: ProviderInfo = {
      name: 'FreeAI',
      staticModels: [{ name: 'free-coder', label: 'Free Coder', provider: 'FreeAI', maxTokenAllowed: 8192 }],
    };

    render(
      <LlmErrorAlert
        alert={{
          type: 'error',
          title: 'OpenAI API Key Required',
          description: 'No API key configured for OpenAI.',
          provider: 'OpenAI',
          errorType: 'authentication',
        }}
        clearAlert={clearAlert}
        onOpenModelSettings={onOpenModelSettings}
        onRetry={onRetry}
        canRetry
        fallbackOption={{ provider: freeProvider, model: 'free-coder', reason: 'Free built-in model available' }}
        onSwitchProvider={onSwitchProvider}
        onCheckConnection={onCheckConnection}
      />,
    );

    expect(screen.getByText('OpenAI API Key Required')).toBeInTheDocument();
    expect(screen.getByText(/Add \/ Check Key/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Retry Prompt/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Add \/ Check Key/i }));
    expect(onOpenModelSettings).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Switch to FreeAI/i }));
    expect(onSwitchProvider).toHaveBeenCalledWith(freeProvider, 'free-coder');

    fireEvent.click(screen.getByRole('button', { name: /Check Connection/i }));

    await waitFor(() => {
      expect(onCheckConnection).toHaveBeenCalledWith('OpenAI');
      expect(screen.getByText(/OpenAI verified online \(42ms\)/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /^Dismiss$/i }));
    expect(clearAlert).toHaveBeenCalledTimes(1);
  });

  it('displays live step counter and expandable timeline in ProgressCompilation', () => {
    const steps: ProgressAnnotation[] = [
      {
        type: 'progress',
        label: '__client-connect',
        status: 'complete',
        order: 1,
        message: 'Connected to OpenAI (gpt-4o)',
      },
      {
        type: 'progress',
        label: '__client-generate',
        status: 'in-progress',
        order: 2,
        message: 'Streaming response from OpenAI (gpt-4o)...',
      },
    ];

    render(<ProgressCompilation data={steps} />);

    expect(screen.getByText('Step 2/2')).toBeInTheDocument();
    expect(screen.getByText(/Streaming response from OpenAI/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Expand progress steps/i }));
    expect(screen.getByText(/Connected to OpenAI/i)).toBeInTheDocument();
  });

  it('surfaces real provider readiness instead of a hardcoded green dot in ChatBox', () => {
    const openAiProvider: ProviderInfo = {
      name: 'OpenAI',
      staticModels: [{ name: 'gpt-4o', label: 'GPT-4o', provider: 'OpenAI', maxTokenAllowed: 128000 }],
    };

    providerHealthStoreMock.set({
      OpenAI: {
        provider: 'OpenAI',
        status: 'unconfigured',
        color: 'neutral',
        badgeStatus: 'unknown',
        message: 'Missing OPENAI_API_KEY',
      },
    });

    const { rerender } = render(
      <ChatBox
        isModelSettingsCollapsed
        setIsModelSettingsCollapsed={vi.fn()}
        provider={openAiProvider}
        providerList={[openAiProvider]}
        modelList={openAiProvider.staticModels}
        model="gpt-4o"
        apiKeys={{}}
        isModelLoading={undefined}
        onApiKeysChange={vi.fn()}
        uploadedFiles={[]}
        imageDataList={[]}
        textareaRef={undefined}
        input=""
        handlePaste={vi.fn()}
        TEXTAREA_MIN_HEIGHT={30}
        TEXTAREA_MAX_HEIGHT={120}
        isStreaming={false}
        handleSendMessage={vi.fn()}
        isListening={false}
        startListening={vi.fn()}
        stopListening={vi.fn()}
        chatStarted
        qrModalOpen={false}
        setQrModalOpen={vi.fn()}
        handleFileUpload={vi.fn()}
      />,
    );

    expect(screen.getByText('Setup')).toBeInTheDocument();

    providerHealthStoreMock.set({
      OpenAI: {
        provider: 'OpenAI',
        status: 'connected',
        color: 'green',
        badgeStatus: 'healthy',
        message: 'Connected',
      },
    });

    rerender(
      <ChatBox
        isModelSettingsCollapsed
        setIsModelSettingsCollapsed={vi.fn()}
        provider={openAiProvider}
        providerList={[openAiProvider]}
        modelList={openAiProvider.staticModels}
        model="gpt-4o"
        apiKeys={{ OpenAI: 'sk-test' }}
        isModelLoading={undefined}
        onApiKeysChange={vi.fn()}
        uploadedFiles={[]}
        imageDataList={[]}
        textareaRef={undefined}
        input=""
        handlePaste={vi.fn()}
        TEXTAREA_MIN_HEIGHT={30}
        TEXTAREA_MAX_HEIGHT={120}
        isStreaming={false}
        handleSendMessage={vi.fn()}
        isListening={false}
        startListening={vi.fn()}
        stopListening={vi.fn()}
        chatStarted
        qrModalOpen={false}
        setQrModalOpen={vi.fn()}
        handleFileUpload={vi.fn()}
      />,
    );

    expect(screen.queryByText('Setup')).not.toBeInTheDocument();
  });
});
