import { useStore } from '@nanostores/react';
import * as Tooltip from '@radix-ui/react-tooltip';
import type { UIMessage } from 'ai';
import { computed } from 'nanostores';
import React, { lazy, Suspense, type RefCallback, useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import { ClientOnly } from 'remix-utils/client-only';
import { getApiKeysFromCookies } from './APIKeyManager';
import styles from './BaseChat.module.scss';
import ChatAlert from './ChatAlert';
import { ChatBox } from './ChatBox';
import LlmErrorAlert from './LLMApiAlert';
import { LiveVoiceModal } from './LiveVoiceModal';
import type { DisplayMessage } from './Messages.client';
import ProgressCompilation from './ProgressCompilation';
import { ToolApprovalTray } from './ToolApprovalTray';
import UserHomeApp from './UserHomeApp';
import { loadTranscript, transcriptModule } from './load-transcript';
import { AppErrorBoundary } from '~/components/common/AppErrorBoundary';
import DeployChatAlert from '~/components/deploy/DeployAlert';
import { Menu } from '~/components/sidebar/Menu.client';
import type { ElementInfo } from '~/components/workbench/Inspector';
import { WorkbenchReopenButton } from '~/components/workbench/WorkbenchReopenButton';
import { API_KEYS_UPDATED_EVENT, type ApiKeysUpdatedDetail } from '~/lib/api/apiKeys';
import { removeSecureCookie, setSecureCookie } from '~/lib/api/secure-cookies';

const LazyWorkbench = lazy(() =>
  import('~/components/workbench/Workbench.client').then((m) => ({ default: m.Workbench })),
);

import { StickToBottom, useStickToBottomContext } from '~/lib/hooks';
import {
  LOCAL_MODELS_UPDATED_EVENT,
  type LocalModelsUpdatedDetail,
  PROVIDER_SETTINGS_UPDATED_EVENT,
  probeLocalProviderModels,
} from '~/lib/modules/llm/local-discovery';
import type { ModelInfo } from '~/lib/modules/llm/types';
import { providerHealthStore, type ProviderHealthRecord } from '~/lib/services/providerHealthClient';
import { findReadyFallbackProvider } from '~/lib/services/providerRecovery';
import { expoUrlAtom } from '~/lib/stores/qrCodeStore';
import { providersStore } from '~/lib/stores/settings';
import { sidebarOpenStore } from '~/lib/stores/sidebar';
import { workbenchStore } from '~/lib/stores/workbench';
import type { ActionAlert, DeployAlert, LlmErrorAlertType } from '~/types/actions';
import type { ProgressAnnotation } from '~/types/context';
import type { DesignScheme } from '~/types/design-scheme';
import type { ProviderInfo } from '~/types/model';
import { classNames } from '~/utils/classNames';
import { PROVIDER_LIST } from '~/utils/constants';

const TEXTAREA_MIN_HEIGHT = 76;

function shallowEqualRecord(a: Record<string, string>, b: Record<string, string>): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);

  if (keysA.length !== keysB.length) {
    return false;
  }

  return keysA.every((key) => a[key] === b[key]);
}

const hasWorkbenchContent = computed(
  [workbenchStore.files, workbenchStore.artifacts],
  (files, artifacts) => Object.keys(files).length > 0 || Object.keys(artifacts).length > 0,
);

interface BaseChatProps {
  textareaRef?: React.RefObject<HTMLTextAreaElement | null> | undefined;
  messageRef?: RefCallback<HTMLDivElement> | undefined;
  scrollRef?: RefCallback<HTMLDivElement> | undefined;
  showChat?: boolean;
  chatStarted?: boolean;
  showSidebar?: boolean;
  isSavedChat?: boolean;
  isStreaming?: boolean;
  onStreamingChange?: (streaming: boolean) => void;
  messages?: DisplayMessage[];
  archivedMessages?: UIMessage[];
  description?: string;
  enhancingPrompt?: boolean;
  promptEnhanced?: boolean;
  input?: string;
  model?: string;
  setModel?: (model: string) => void;
  provider?: ProviderInfo;
  setProvider?: (provider: ProviderInfo) => void;
  providerList?: ProviderInfo[];
  handleStop?: () => void;
  sendMessage?: (event: React.UIEvent, messageInput?: string) => void;
  handleInputChange?: (event: React.ChangeEvent<HTMLTextAreaElement>) => void;
  enhancePrompt?: () => void;
  importChat?: (description: string, messages: UIMessage[]) => Promise<void>;
  exportChat?: () => void;
  uploadedFiles?: File[];
  setUploadedFiles?: (files: File[]) => void;
  imageDataList?: string[];
  setImageDataList?: (dataList: string[]) => void;
  actionAlert?: ActionAlert;
  clearAlert?: () => void;
  deployAlert?: DeployAlert;
  _clearDeployAlert?: () => void;
  llmErrorAlert?: LlmErrorAlertType;
  clearLlmErrorAlert?: () => void;
  onRetryLlmRequest?: () => void;
  canRetryLlmRequest?: boolean;
  onSwitchProviderAndModel?: (provider: ProviderInfo, model: string) => void;
  onCheckProviderConnection?: (providerName: string) => Promise<ProviderHealthRecord | void>;
  progressAnnotations?: ProgressAnnotation[];
  chatMode?: 'discuss' | 'build';
  setChatMode?: (mode: 'discuss' | 'build') => void;
  agentMode?: boolean;
  setAgentMode?: (enabled: boolean) => void;
  append?: (message: UIMessage) => void;
  designScheme?: DesignScheme;
  setDesignScheme?: (scheme: DesignScheme) => void;
  selectedElement?: ElementInfo | null;
  setSelectedElement?: (element: ElementInfo | null) => void;
  addToolOutput?: (options: { tool: string; toolCallId: string; output: unknown }) => void;
}

export const BaseChat = React.forwardRef<HTMLDivElement, BaseChatProps>(
  (
    {
      textareaRef,
      showChat = true,
      chatStarted = false,
      showSidebar = true,
      isSavedChat = false,
      isStreaming = false,
      onStreamingChange,
      model,
      setModel,
      provider,
      setProvider,
      providerList,
      input = '',
      enhancingPrompt,
      handleInputChange,

      // promptEnhanced,
      enhancePrompt,
      sendMessage,
      handleStop,
      importChat,
      exportChat,
      uploadedFiles = [],
      setUploadedFiles,
      imageDataList = [],
      setImageDataList,
      messages,
      archivedMessages,
      actionAlert,
      clearAlert,
      deployAlert,
      _clearDeployAlert,
      llmErrorAlert,
      clearLlmErrorAlert,
      onRetryLlmRequest,
      canRetryLlmRequest = false,
      onSwitchProviderAndModel,
      onCheckProviderConnection,
      progressAnnotations: incomingProgressAnnotations,
      chatMode,
      setChatMode,
      agentMode,
      setAgentMode,
      append,
      designScheme,
      setDesignScheme,
      selectedElement,
      setSelectedElement,
      addToolOutput = () => {
        throw new Error('addToolOutput not implemented');
      },
    },
    ref,
  ) => {
    const TEXTAREA_MAX_HEIGHT = chatStarted ? 400 : 200;
    const [apiKeys, setApiKeys] = useState<Record<string, string>>({});
    const [modelList, setModelList] = useState<ModelInfo[]>([]);
    const [isModelSettingsCollapsed, setIsModelSettingsCollapsed] = useState(true);
    const [isListening, setIsListening] = useState(false);
    const [isLiveVoiceModalOpen, setIsLiveVoiceModalOpen] = useState(false);
    const [isModelLoading, setIsModelLoading] = useState<string | undefined>('all');

    const expoUrl = useStore(expoUrlAtom);
    const healthMap = useStore(providerHealthStore);
    const showWorkbench = useStore(workbenchStore.showWorkbench);
    const isSidebarRailOpen = useStore(sidebarOpenStore);
    const workbenchHasContent = useStore(hasWorkbenchContent);
    const [requestedWorkbench, setRequestedWorkbench] = useState(false);
    const shouldLoadWorkbench = !isSavedChat || requestedWorkbench || workbenchHasContent || !showChat;
    const [qrModalOpen, setQrModalOpen] = useState(false);
    const { component: Transcript, failed: transcriptError } = useStore(transcriptModule);
    const resolvedProviderList = providerList || (PROVIDER_LIST as ProviderInfo[]);

    const fallbackProviderOption = findReadyFallbackProvider({
      providerList: resolvedProviderList,
      currentProviderName: llmErrorAlert?.provider || provider?.name,
      healthMap,
      apiKeys,
      modelList,
    });

    useEffect(() => {
      const handleOpenTerminal = () => {
        setRequestedWorkbench(true);
        workbenchStore.showWorkbench.set(true);
        workbenchStore.currentView.set('code');
        workbenchStore.toggleTerminal(true);
      };

      document.addEventListener('open-terminal', handleOpenTerminal);

      return () => {
        document.removeEventListener('open-terminal', handleOpenTerminal);
      };
    }, []);

    useEffect(() => {
      const storedKeys = getApiKeysFromCookies();

      if (Object.keys(storedKeys).length > 0) {
        setApiKeys(storedKeys);
      }
    }, []);

    useEffect(() => {
      if (chatStarted) {
        void loadTranscript().catch((error) => console.error('Failed to load chat transcript', error));
      }
    }, [chatStarted]);

    useEffect(() => {
      if (expoUrl) {
        setQrModalOpen(true);
      }
    }, [expoUrl]);

    useEffect(() => {
      onStreamingChange?.(isStreaming);
    }, [isStreaming, onStreamingChange]);

    const browserLocalModelsRef = useRef<Partial<Record<'Ollama' | 'LMStudio', ModelInfo[]>>>({});

    const mergeBrowserLocalModels = useCallback(
      (serverModels: ModelInfo[], activeProviderList?: ProviderInfo[]) => {
        const activeNames = new Set((activeProviderList || providerList || []).map((p) => p.name));
        const mergedMap = new Map<string, ModelInfo>();

        for (const item of serverModels) {
          mergedMap.set(`${item.provider}::${item.name}`, item);
        }

        (['Ollama', 'LMStudio'] as const).forEach((localProvider) => {
          if (!activeNames.has(localProvider)) {
            return;
          }

          for (const localModel of browserLocalModelsRef.current[localProvider] || []) {
            const key = `${localModel.provider}::${localModel.name}`;

            if (!mergedMap.has(key)) {
              mergedMap.set(key, localModel);
            }
          }
        });

        return Array.from(mergedMap.values()).sort((a, b) => a.name.localeCompare(b.name));
      },
      [providerList],
    );

    const refreshAllModels = useCallback(async () => {
      if (typeof window === 'undefined') {
        return;
      }

      try {
        const parsedApiKeys = getApiKeysFromCookies();
        setApiKeys((prev) => (shallowEqualRecord(prev, parsedApiKeys) ? prev : parsedApiKeys));
      } catch (error) {
        console.error('Error loading API keys from cookies:', error);
        removeSecureCookie('apiKeys');
      }

      setIsModelLoading('all');

      if (!providerList?.length) {
        setModelList([]);
        setIsModelLoading(undefined);

        return;
      }

      const activeProviderNames = providerList.map((activeProvider) => activeProvider.name).join(',');
      const keys = getApiKeysFromCookies();
      const allSettings = providersStore.get();
      const providerSettingMap: Record<string, any> = {};
      Object.keys(allSettings).forEach((k) => {
        providerSettingMap[k] = allSettings[k].settings;
      });

      const localProbes: Array<Promise<void>> = [];

      (['Ollama', 'LMStudio'] as const).forEach((localName) => {
        if (providerList.some((p) => p.name === localName)) {
          localProbes.push(
            probeLocalProviderModels(localName, providerSettingMap[localName]?.baseUrl).then((models) => {
              browserLocalModelsRef.current[localName] = models;
            }),
          );
        }
      });

      try {
        const [modelsRes] = await Promise.all([
          fetch(`/api/models?providers=${encodeURIComponent(activeProviderNames)}`, {
            headers: {
              'X-Api-Keys': JSON.stringify(keys),
              'X-Provider-Settings': JSON.stringify(providerSettingMap),
            },
          }),
          ...localProbes,
        ]);

        const contentType = modelsRes.headers.get('content-type') || '';

        if (!modelsRes.ok || !contentType.includes('application/json')) {
          setModelList((current) => mergeBrowserLocalModels(current, providerList));
          return;
        }

        const data = (await modelsRes.json()) as { modelList?: ModelInfo[] };
        setModelList(mergeBrowserLocalModels(data.modelList || [], providerList));
      } catch (error) {
        console.error('Error fetching model list:', error);
        await Promise.allSettled(localProbes);
        setModelList((current) => mergeBrowserLocalModels(current, providerList));
      } finally {
        setIsModelLoading(undefined);
      }
    }, [mergeBrowserLocalModels, providerList]);

    useEffect(() => {
      void refreshAllModels();
    }, [refreshAllModels]);

    const onApiKeysChange = async (providerName: string, apiKey: string) => {
      const newApiKeys = { ...apiKeys, [providerName]: apiKey };
      setApiKeys(newApiKeys);
      setSecureCookie('apiKeys', JSON.stringify(newApiKeys));

      setIsModelLoading(providerName);

      let providerModels: ModelInfo[] = [];

      try {
        const keys = getApiKeysFromCookies();
        const allSettings = providersStore.get();
        const providerSettingMap: Record<string, any> = {};
        Object.keys(allSettings).forEach((k) => {
          providerSettingMap[k] = allSettings[k].settings;
        });

        const response = await fetch(`/api/models/${encodeURIComponent(providerName)}`, {
          headers: {
            'X-Api-Keys': JSON.stringify(keys),
            'X-Provider-Settings': JSON.stringify(providerSettingMap),
          },
        });

        const contentType = response.headers.get('content-type') || '';

        if (response.ok && contentType.includes('application/json')) {
          const data = await response.json();
          providerModels = (data as { modelList: ModelInfo[] }).modelList || [];
        }
      } catch (error) {
        console.error('Error loading dynamic models for:', providerName, error);
      }

      // Only update models for the specific provider
      setModelList((prevModels) => {
        const otherModels = prevModels.filter((model) => model.provider !== providerName);
        return mergeBrowserLocalModels([...otherModels, ...providerModels]);
      });
      setIsModelLoading(undefined);
    };

    useEffect(() => {
      const handleApiKeysUpdated = (event: Event) => {
        const { apiKeys: updatedKeys, providerName } = (event as CustomEvent<ApiKeysUpdatedDetail>).detail;
        setApiKeys(updatedKeys);
        setIsModelLoading(providerName);

        const allSettings = providersStore.get();
        const providerSettingMap: Record<string, any> = {};
        Object.keys(allSettings).forEach((k) => {
          providerSettingMap[k] = allSettings[k].settings;
        });

        fetch(`/api/models/${encodeURIComponent(providerName)}`, {
          headers: {
            'X-Api-Keys': JSON.stringify(updatedKeys),
            'X-Provider-Settings': JSON.stringify(providerSettingMap),
          },
        })
          .then(async (response) => {
            const contentType = response.headers.get('content-type') || '';

            if (!response.ok || !contentType.includes('application/json')) {
              return { modelList: [] };
            }

            return response.json();
          })
          .then((data) => {
            const providerModels = (data as { modelList: ModelInfo[] }).modelList || [];
            setModelList((currentModels) =>
              mergeBrowserLocalModels([
                ...currentModels.filter((model) => model.provider !== providerName),
                ...providerModels,
              ]),
            );
          })
          .catch((error) => {
            console.error('Error loading dynamic models for:', providerName, error);
          })
          .finally(() => setIsModelLoading(undefined));
      };

      const handleLocalModelsUpdated = (event: Event) => {
        const detail = (event as CustomEvent<LocalModelsUpdatedDetail>).detail;

        if (!detail?.provider) {
          return;
        }

        browserLocalModelsRef.current[detail.provider] = detail.models || [];
        setModelList((currentModels) =>
          mergeBrowserLocalModels([
            ...currentModels.filter((model) => model.provider !== detail.provider),
            ...(detail.models || []),
          ]),
        );
      };

      const handleProviderSettingsUpdated = (event: Event) => {
        const detail = (event as CustomEvent<{ provider?: string; reason?: 'models' | 'options' }>).detail;

        if (detail?.reason === 'options') {
          return;
        }

        void refreshAllModels();
      };

      window.addEventListener(API_KEYS_UPDATED_EVENT, handleApiKeysUpdated);
      window.addEventListener(LOCAL_MODELS_UPDATED_EVENT, handleLocalModelsUpdated);
      window.addEventListener(PROVIDER_SETTINGS_UPDATED_EVENT, handleProviderSettingsUpdated);

      return () => {
        window.removeEventListener(API_KEYS_UPDATED_EVENT, handleApiKeysUpdated);
        window.removeEventListener(LOCAL_MODELS_UPDATED_EVENT, handleLocalModelsUpdated);
        window.removeEventListener(PROVIDER_SETTINGS_UPDATED_EVENT, handleProviderSettingsUpdated);
      };
    }, [mergeBrowserLocalModels, refreshAllModels]);

    const startListening = () => {
      setIsLiveVoiceModalOpen(true);
      setIsListening(true);
    };

    const stopListening = () => {
      setIsLiveVoiceModalOpen(false);
      setIsListening(false);
    };

    const handleSendMessage = (event: React.UIEvent, messageInput?: string) => {
      if (sendMessage) {
        sendMessage(event, messageInput);
        setSelectedElement?.(null);
      }
    };

    const handleFileUpload = () => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';

      input.onchange = async (e) => {
        const file = (e.target as HTMLInputElement).files?.[0];

        if (file) {
          const reader = new FileReader();

          reader.onload = (e) => {
            const base64Image = e.target?.result as string;
            setUploadedFiles?.([...uploadedFiles, file]);
            setImageDataList?.([...imageDataList, base64Image]);
          };
          reader.readAsDataURL(file);
        }
      };

      input.click();
    };

    const handlePaste = async (e: React.ClipboardEvent) => {
      const items = e.clipboardData?.items;

      if (!items) {
        return;
      }

      for (const item of items) {
        if (item.type.startsWith('image/')) {
          e.preventDefault();

          const file = item.getAsFile();

          if (file) {
            const reader = new FileReader();

            reader.onload = (e) => {
              const base64Image = e.target?.result as string;
              setUploadedFiles?.([...uploadedFiles, file]);
              setImageDataList?.([...imageDataList, base64Image]);
            };
            reader.readAsDataURL(file);
          }

          break;
        }
      }
    };

    const baseChat = (
      <div
        ref={ref}
        style={!isSidebarRailOpen ? ({ '--sidebar-rail-width': '0px' } as React.CSSProperties) : undefined}
        className={classNames(
          styles.BaseChat,
          'relative flex h-full w-full overflow-hidden bg-[#080714] text-white',
          chatStarted && isSidebarRailOpen ? 'lg:pl-[var(--sidebar-rail-width)]' : 'pl-0',
        )}
        data-chat-visible={showChat}
      >
        {chatStarted && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden z-0">
            <div className="absolute -top-28 right-[8%] w-[520px] h-[340px] rounded-full bg-[radial-gradient(circle,rgba(124,58,237,0.22)_0%,rgba(59,130,246,0.08)_50%,transparent_75%)] blur-2xl" />
            <div className="absolute bottom-0 left-[15%] w-[420px] h-[260px] rounded-full bg-[radial-gradient(circle,rgba(79,70,229,0.14)_0%,transparent_72%)] blur-2xl" />
          </div>
        )}
        {showSidebar && <ClientOnly>{() => <Menu />}</ClientOnly>}
        {chatStarted && showChat && (!showWorkbench || !shouldLoadWorkbench) && (
          <WorkbenchReopenButton
            onClick={() => {
              setRequestedWorkbench(true);
              workbenchStore.showWorkbench.set(true);
            }}
          />
        )}
        <div className="relative z-[1] flex flex-col lg:flex-row overflow-y-auto w-full h-full modern-scrollbar">
          <div className={classNames(styles.Chat, 'flex flex-col flex-grow lg:min-w-[var(--chat-min-width)] h-full')}>
            {!chatStarted ? (
              <UserHomeApp
                sendMessage={sendMessage}
                model={model}
                setModel={setModel}
                provider={provider}
                setProvider={setProvider}
                providerList={resolvedProviderList}
                modelList={modelList}
                apiKeys={apiKeys}
                isModelLoading={isModelLoading}
                importChat={importChat}
                chatMode={chatMode}
                setChatMode={setChatMode}
                agentMode={agentMode}
                setAgentMode={setAgentMode}
                uploadedFiles={uploadedFiles}
                setUploadedFiles={setUploadedFiles}
                imageDataList={imageDataList}
                setImageDataList={setImageDataList}
                llmErrorAlert={llmErrorAlert}
                clearLlmErrorAlert={clearLlmErrorAlert}
                onRetryLlmRequest={onRetryLlmRequest}
                canRetryLlmRequest={canRetryLlmRequest}
                fallbackOption={fallbackProviderOption}
                onSwitchProviderAndModel={onSwitchProviderAndModel}
                onCheckProviderConnection={onCheckProviderConnection}
              />
            ) : (
              <>
                <StickToBottom
                  className={classNames('pt-6 px-2 sm:px-6 relative', {
                    'h-full flex flex-col modern-scrollbar': chatStarted,
                  })}
                  resize={isSavedChat && !isStreaming ? 'instant' : 'smooth'}
                  initial={isSavedChat ? 'instant' : 'smooth'}
                >
                  <StickToBottom.Content className="flex flex-col gap-4 relative ">
                    {chatStarted && Transcript && (
                      <AppErrorBoundary
                        sectionName="Chat Transcript"
                        onReset={() => {
                          handleStop?.();
                          clearAlert?.();
                        }}
                      >
                        <Transcript
                          className="flex flex-col w-full flex-1 max-w-chat pb-4 mx-auto z-1"
                          messages={messages}
                          archivedMessages={archivedMessages}
                          isStreaming={isStreaming}
                          append={append}
                          chatMode={chatMode}
                          setChatMode={setChatMode}
                          provider={provider}
                          model={model}
                          addToolResult={addToolOutput}
                        />
                      </AppErrorBoundary>
                    )}
                    {chatStarted && !Transcript && (
                      <p
                        role={transcriptError ? 'alert' : 'status'}
                        className="mx-auto text-sm text-bolt-elements-textSecondary"
                      >
                        {transcriptError ? 'Couldn’t load the transcript.' : 'Loading transcript…'}
                      </p>
                    )}
                    <ScrollToBottom />
                  </StickToBottom.Content>
                  <div
                    className={classNames('my-auto flex flex-col gap-2 w-full max-w-chat mx-auto z-prompt mb-6', {
                      'sticky bottom-2': chatStarted,
                    })}
                  >
                    <div className="flex flex-col gap-2">
                      {deployAlert && (
                        <DeployChatAlert
                          alert={deployAlert}
                          clearAlert={() => _clearDeployAlert?.()}
                          postMessage={(message: string | undefined) => {
                            sendMessage?.({} as any, message);
                          }}
                        />
                      )}
                      {actionAlert && (
                        <ChatAlert
                          alert={actionAlert}
                          clearAlert={() => clearAlert?.()}
                          postMessage={(message) => {
                            sendMessage?.({} as any, message);
                            clearAlert?.();
                          }}
                        />
                      )}
                      {llmErrorAlert && (
                        <LlmErrorAlert
                          alert={llmErrorAlert}
                          clearAlert={() => clearLlmErrorAlert?.()}
                          onOpenModelSettings={() => setIsModelSettingsCollapsed(false)}
                          onRetry={onRetryLlmRequest}
                          canRetry={canRetryLlmRequest}
                          fallbackOption={fallbackProviderOption}
                          onSwitchProvider={onSwitchProviderAndModel}
                          onCheckConnection={onCheckProviderConnection}
                          healthRecord={llmErrorAlert.provider ? healthMap[llmErrorAlert.provider] : undefined}
                        />
                      )}
                    </div>
                    {chatMode === 'build' && <ToolApprovalTray messages={messages} addToolOutput={addToolOutput} />}
                    {incomingProgressAnnotations && <ProgressCompilation data={incomingProgressAnnotations} />}
                    <ChatBox
                      isModelSettingsCollapsed={isModelSettingsCollapsed}
                      setIsModelSettingsCollapsed={setIsModelSettingsCollapsed}
                      provider={provider}
                      setProvider={setProvider}
                      providerList={providerList || (PROVIDER_LIST as ProviderInfo[])}
                      model={model}
                      setModel={setModel}
                      modelList={modelList}
                      apiKeys={apiKeys}
                      isModelLoading={isModelLoading}
                      onApiKeysChange={onApiKeysChange}
                      uploadedFiles={uploadedFiles}
                      setUploadedFiles={setUploadedFiles}
                      imageDataList={imageDataList}
                      setImageDataList={setImageDataList}
                      textareaRef={textareaRef}
                      input={input}
                      handleInputChange={handleInputChange}
                      handlePaste={handlePaste}
                      TEXTAREA_MIN_HEIGHT={TEXTAREA_MIN_HEIGHT}
                      TEXTAREA_MAX_HEIGHT={TEXTAREA_MAX_HEIGHT}
                      isStreaming={isStreaming}
                      handleStop={handleStop}
                      handleSendMessage={handleSendMessage}
                      enhancingPrompt={enhancingPrompt}
                      enhancePrompt={enhancePrompt}
                      isListening={isListening}
                      startListening={startListening}
                      stopListening={stopListening}
                      chatStarted={chatStarted}
                      exportChat={exportChat}
                      qrModalOpen={qrModalOpen}
                      setQrModalOpen={setQrModalOpen}
                      handleFileUpload={handleFileUpload}
                      chatMode={chatMode}
                      setChatMode={setChatMode}
                      agentMode={agentMode}
                      setAgentMode={setAgentMode}
                      designScheme={designScheme}
                      setDesignScheme={setDesignScheme}
                      selectedElement={selectedElement}
                      setSelectedElement={setSelectedElement}
                    />
                  </div>
                </StickToBottom>
              </>
            )}
          </div>
          {chatStarted && shouldLoadWorkbench && (requestedWorkbench || Transcript || transcriptError) && (
            <ClientOnly>
              {() => (
                <AppErrorBoundary
                  sectionName="Workspace"
                  onReset={() => {
                    workbenchStore.abortAllActions();
                    workbenchStore.clearAlert();
                  }}
                >
                  <Suspense
                    fallback={
                      showWorkbench ? (
                        <div className="fixed top-[calc(var(--header-height)+1.2rem)] bottom-6 right-4 left-2 lg:left-[var(--workbench-left)] lg:w-[var(--workbench-inner-width)] z-workbench flex items-center justify-center rounded-2xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1/95 shadow-2xl">
                          <div className="flex items-center gap-2.5 text-sm text-bolt-elements-textSecondary">
                            <span className="i-ph:spinner animate-spin text-lg" />
                            <span>Loading workbench…</span>
                          </div>
                        </div>
                      ) : null
                    }
                  >
                    <LazyWorkbench
                      chatStarted={chatStarted}
                      isStreaming={isStreaming}
                      selectedElement={selectedElement}
                      setSelectedElement={setSelectedElement}
                      exportChat={exportChat}
                    />
                  </Suspense>
                </AppErrorBoundary>
              )}
            </ClientOnly>
          )}
          <LiveVoiceModal
            open={isLiveVoiceModalOpen}
            onClose={() => {
              setIsLiveVoiceModalOpen(false);
              setIsListening(false);
            }}
            onTranscriptComplete={(transcriptText) => {
              setIsLiveVoiceModalOpen(false);
              setIsListening(false);

              if (transcriptText && handleInputChange) {
                const syntheticEvent = {
                  target: { value: input ? `${input} ${transcriptText}` : transcriptText },
                } as React.ChangeEvent<HTMLTextAreaElement>;
                handleInputChange(syntheticEvent);
                toast.success('Voice transcript inserted into input!');
              }
            }}
          />
        </div>
      </div>
    );

    return <Tooltip.Provider delayDuration={200}>{baseChat}</Tooltip.Provider>;
  },
);

function ScrollToBottom() {
  const { isAtBottom, scrollToBottom } = useStickToBottomContext();

  return (
    !isAtBottom && (
      <>
        <div className="sticky bottom-0 left-0 right-0 bg-gradient-to-t from-[#080714] to-transparent h-20 z-10 pointer-events-none" />
        <button
          type="button"
          style={{ backgroundColor: '#15112b' }}
          className="sticky z-50 bottom-1 left-0 right-0 rounded-xl px-3.5 py-1.5 flex items-center justify-center mx-auto gap-2 bg-[#15112b] hover:bg-[#1e183d] border border-purple-500/35 text-gray-100 text-xs font-medium shadow-lg transition-colors cursor-pointer"
          onClick={() => scrollToBottom()}
        >
          Go to last message
          <span className="i-ph:arrow-down animate-bounce" />
        </button>
      </>
    )
  );
}
