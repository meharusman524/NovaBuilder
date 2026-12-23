import { useStore } from '@nanostores/react';
import type { UIMessage } from 'ai';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  BookOpenText,
  Briefcase,
  Building2,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  Cpu,
  Download,
  Edit3,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Globe,
  HelpCircle,
  Home,
  Image as ImageIcon,
  Info,
  LayoutGrid,
  Loader2,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  Minus,
  PanelLeft,
  PanelLeftClose,
  Paperclip,
  Rocket,
  Search,
  Send,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { AppUpdateModal } from '~/components/chat/AppUpdateModal';
import LlmErrorAlert from '~/components/chat/LLMApiAlert';
import { LiveVoiceModal } from '~/components/chat/LiveVoiceModal';
import { OllamaModelSettings } from '~/components/chat/OllamaModelSettings';
import { APP_BLUEPRINTS, WEBSITE_TEMPLATES } from '~/components/templates/TemplatesModal';
import type { ModelInfo } from '~/lib/modules/llm/types';
import {
  db,
  getAllChatRecords,
  getChatHistoryTitle,
  migrateChatMessages,
  openDatabase,
  type ChatHistoryEntry,
} from '~/lib/persistence';
import { providerHealthStore, type ProviderHealthRecord } from '~/lib/services/providerHealthClient';
import { getProviderReadinessState, type FallbackProviderOption } from '~/lib/services/providerRecovery';
import { chatStore } from '~/lib/stores/chat';
import { DEFAULT_AVATAR, profileStore } from '~/lib/stores/profile';
import { requestCloseProject } from '~/lib/stores/projectExitGuard';
import { providersStore, updateProviderSettings } from '~/lib/stores/settings';
import { initSidebarPreference, setSidebarOpen, sidebarOpenStore } from '~/lib/stores/sidebar';
import { workbenchStore } from '~/lib/stores/workbench';
import type { LlmErrorAlertType } from '~/types/actions';
import type { ProviderInfo } from '~/types/model';
import { PROVIDER_LIST } from '~/utils/constants';
import { MAX_FILES, isBinaryFile, shouldIncludeFile } from '~/utils/fileUtils';
import { createChatFromFolder } from '~/utils/folderImport';

export interface UserHomeAppProps {
  sendMessage?: (event: React.UIEvent, messageInput?: string) => void;
  importChat?: (description: string, messages: UIMessage[]) => Promise<void>;
  model?: string;
  setModel?: (model: string) => void;
  provider?: ProviderInfo;
  setProvider?: (provider: ProviderInfo) => void;
  providerList?: ProviderInfo[];
  modelList?: ModelInfo[];
  apiKeys?: Record<string, string>;
  isModelLoading?: string;
  chatMode?: 'discuss' | 'build';
  setChatMode?: (mode: 'discuss' | 'build') => void;
  agentMode?: boolean;
  setAgentMode?: (enabled: boolean) => void;
  uploadedFiles?: File[];
  setUploadedFiles?: (files: File[]) => void;
  imageDataList?: string[];
  setImageDataList?: (dataList: string[]) => void;
  llmErrorAlert?: LlmErrorAlertType;
  clearLlmErrorAlert?: () => void;
  onRetryLlmRequest?: () => void;
  canRetryLlmRequest?: boolean;
  fallbackOption?: FallbackProviderOption | null;
  onSwitchProviderAndModel?: (provider: ProviderInfo, model: string) => void;
  onCheckProviderConnection?: (providerName: string) => Promise<ProviderHealthRecord | void>;
}

type ComposerTabName = 'Chat' | 'Build App' | 'Edit Project' | 'Ask Question' | 'Blog Article';

const LOCAL_MODEL_PRESETS = ['Qwen3.5 4B', 'Llama 3.2 8B', 'DeepSeek Coder V2', 'CodeGemma 7B'];

export default function UserHomeApp({
  sendMessage,
  importChat,
  model,
  setModel,
  provider,
  setProvider,
  providerList,
  modelList = [],
  apiKeys = {},
  isModelLoading,
  chatMode,
  setChatMode,
  agentMode,
  setAgentMode,
  uploadedFiles = [],
  setUploadedFiles,
  imageDataList = [],
  setImageDataList,
  llmErrorAlert,
  clearLlmErrorAlert,
  onRetryLlmRequest,
  canRetryLlmRequest = false,
  fallbackOption,
  onSwitchProviderAndModel,
  onCheckProviderConnection,
}: UserHomeAppProps) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const isSidebarOpen = useStore(sidebarOpenStore);
  const healthMap = useStore(providerHealthStore);
  const providerSettings = useStore(providersStore);
  const profile = useStore(profileStore);
  const prefersReducedMotion = useReducedMotion();

  const [activeNav, setActiveNav] = useState('Home');

  const [activeTab, setActiveTab] = useState<ComposerTabName>(
    chatMode === 'discuss' ? 'Chat' : agentMode ? 'Edit Project' : 'Build App',
  );

  const [prompt, setPrompt] = useState('');
  const [selectedModel, setSelectedModel] = useState(model || 'Qwen3.5 4B');
  const [showModelDropdown, setShowModelDropdown] = useState(false);
  const [modelSearch, setModelSearch] = useState('');
  const [showProviderDropdown, setShowProviderDropdown] = useState(false);
  const [providerSearch, setProviderSearch] = useState('');
  const [toastMessage, setToastMessage] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isLiveVoiceModalOpen, setIsLiveVoiceModalOpen] = useState(false);
  const [hasMounted, setHasMounted] = useState(false);
  const shouldReduceMotion = hasMounted && Boolean(prefersReducedMotion);
  const [templateCategory, setTemplateCategory] = useState<'apps' | 'websites'>('apps');

  const [showProjectsModal, setShowProjectsModal] = useState(false);
  const [projectEntries, setProjectEntries] = useState<ChatHistoryEntry[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [projectSearch, setProjectSearch] = useState('');

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const modelDropdownRef = useRef<HTMLDivElement>(null);
  const modelSearchInputRef = useRef<HTMLInputElement>(null);
  const providerDropdownRef = useRef<HTMLDivElement>(null);
  const providerSearchInputRef = useRef<HTMLInputElement>(null);

  const triggerToast = useCallback((msg: string) => {
    setToastMessage(msg);

    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }

    toastTimerRef.current = setTimeout(() => setToastMessage(''), 3200);
  }, []);

  useEffect(() => {
    setHasMounted(true);
    initSidebarPreference();

    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };

    document.addEventListener('fullscreenchange', onFullscreenChange);

    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);

      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (model && model.trim().length > 0) {
      setSelectedModel(model);
    }
  }, [model]);

  useEffect(() => {
    const handleStarterPromptEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ prompt?: string; title?: string }>).detail;

      if (detail?.prompt) {
        setPrompt(detail.prompt);
        setActiveTab('Build App');
        setChatMode?.('build');
        setAgentMode?.(false);
        triggerToast(`Loaded ${detail.title || 'template'} into Build App`);
      }
    };

    document.addEventListener('select-starter-prompt', handleStarterPromptEvent);

    return () => document.removeEventListener('select-starter-prompt', handleStarterPromptEvent);
  }, [setAgentMode, setChatMode, triggerToast]);

  useEffect(() => {
    const templatePrompt = searchParams.get('templatePrompt');
    const templateTitle = searchParams.get('templateTitle');

    if (templatePrompt) {
      setPrompt(templatePrompt);
      setActiveTab('Build App');
      setChatMode?.('build');
      setAgentMode?.(false);
      triggerToast(`Loaded ${templateTitle || 'template'} into Build App`);

      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('templatePrompt');
      nextParams.delete('templateTitle');
      setSearchParams(nextParams, { replace: true });
    }
  }, [searchParams, setAgentMode, setChatMode, setSearchParams, triggerToast]);

  useEffect(() => {
    if (!showModelDropdown && !showProviderDropdown) {
      return undefined;
    }

    if (showModelDropdown) {
      setTimeout(() => {
        modelSearchInputRef.current?.focus();
      }, 10);
    }

    if (showProviderDropdown) {
      setTimeout(() => {
        providerSearchInputRef.current?.focus();
      }, 10);
    }

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;

      if (modelDropdownRef.current && !modelDropdownRef.current.contains(target)) {
        setShowModelDropdown(false);
      }

      if (providerDropdownRef.current && !providerDropdownRef.current.contains(target)) {
        setShowProviderDropdown(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowModelDropdown(false);
        setShowProviderDropdown(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [showModelDropdown, showProviderDropdown]);

  const loadAndOpenProjects = useCallback(async () => {
    setShowProjectsModal(true);
    setLoadingProjects(true);

    try {
      const database = db ?? (await openDatabase());

      if (!database) {
        setProjectEntries([]);
        return;
      }

      const records = await getAllChatRecords(database);

      const mapped = records
        .filter((item) => item && Array.isArray(item.messages) && item.messages.length > 0)
        .map((raw) => {
          const item = migrateChatMessages(raw);
          const resolvedUrlId = item.urlId || item.id;

          return {
            id: item.id,
            urlId: resolvedUrlId,
            description: getChatHistoryTitle(item),
            timestamp: item.timestamp,
            useRecordId: !item.urlId,
          } satisfies ChatHistoryEntry;
        })
        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

      setProjectEntries(mapped);
    } catch (error) {
      console.error('Failed to load saved projects:', error);
      setProjectEntries([]);
    } finally {
      setLoadingProjects(false);
    }
  }, []);

  const handleToggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        triggerToast('Exited fullscreen mode');
      } else {
        await document.documentElement.requestFullscreen();
        triggerToast('Entered fullscreen mode');
      }
    } catch {
      setIsFullscreen((prev) => !prev);
      triggerToast('Toggled fullscreen view');
    }
  };

  const handleSelectComposerTab = (tabName: ComposerTabName) => {
    setActiveTab(tabName);

    if (tabName === 'Blog Article') {
      return;
    }

    if (tabName === 'Chat' || tabName === 'Ask Question') {
      setChatMode?.('discuss');
      setAgentMode?.(false);
    } else if (tabName === 'Edit Project') {
      setChatMode?.('build');
      setAgentMode?.(true);
    } else {
      setChatMode?.('build');
      setAgentMode?.(false);
    }
  };

  const handleRun = (e?: React.UIEvent) => {
    const query = prompt.trim();

    if (activeTab === 'Blog Article') {
      document.dispatchEvent(
        new CustomEvent('open-blog-studio', {
          detail: { topic: query || undefined },
        }),
      );
      return;
    }

    if (!query && uploadedFiles.length === 0) {
      triggerToast('Enter a prompt or attach files to begin');
      return;
    }

    if (activeTab === 'Chat' || activeTab === 'Ask Question') {
      setChatMode?.('discuss');
      setAgentMode?.(false);
    } else if (activeTab === 'Edit Project') {
      setChatMode?.('build');
      setAgentMode?.(true);
    } else {
      setChatMode?.('build');
      setAgentMode?.(false);
    }

    triggerToast(`Running in ${activeTab} mode with ${selectedModel}...`);

    if (isListening || isLiveVoiceModalOpen) {
      setIsLiveVoiceModalOpen(false);
      setIsListening(false);
    }

    if (sendMessage) {
      sendMessage(e || ({} as React.UIEvent), query || `Start ${activeTab} mode with ${selectedModel}`);
    }
  };

  const handleVoiceToggle = () => {
    if (typeof window === 'undefined') {
      return;
    }

    if (isLiveVoiceModalOpen || isListening) {
      setIsLiveVoiceModalOpen(false);
      setIsListening(false);

      return;
    }

    setIsListening(true);
    setIsLiveVoiceModalOpen(true);
  };

  const handleAttachFiles = (files: FileList | null) => {
    if (!files || files.length === 0) {
      return;
    }

    const incoming = Array.from(files);
    const nextFiles = [...uploadedFiles, ...incoming];
    setUploadedFiles?.(nextFiles);

    const imageFiles = incoming.filter((file) => file.type.startsWith('image/'));

    if (imageFiles.length > 0 && setImageDataList) {
      const loadedImages: string[] = [];

      let processed = 0;

      imageFiles.forEach((file) => {
        const reader = new FileReader();

        reader.onload = (ev) => {
          const dataUrl = ev.target?.result;

          if (typeof dataUrl === 'string') {
            loadedImages.push(dataUrl);
          }

          processed += 1;

          if (processed === imageFiles.length && loadedImages.length > 0) {
            setImageDataList([...imageDataList, ...loadedImages]);
          }
        };

        reader.onerror = () => {
          processed += 1;

          if (processed === imageFiles.length && loadedImages.length > 0) {
            setImageDataList([...imageDataList, ...loadedImages]);
          }
        };
        reader.readAsDataURL(file);
      });
    }

    triggerToast(`Attached ${incoming.length} file${incoming.length === 1 ? '' : 's'}`);
  };

  const handleAttachImages = (files: FileList | null) => {
    if (!files || files.length === 0) {
      return;
    }

    const incomingImages = Array.from(files).filter((file) => file.type.startsWith('image/'));

    if (incomingImages.length === 0) {
      triggerToast('Please select a valid image file');
      return;
    }

    setUploadedFiles?.([...uploadedFiles, ...incomingImages]);

    const loadedImages: string[] = [];

    let processed = 0;

    incomingImages.forEach((file) => {
      const reader = new FileReader();

      reader.onload = (ev) => {
        const dataUrl = ev.target?.result;

        if (typeof dataUrl === 'string') {
          loadedImages.push(dataUrl);
        }

        processed += 1;

        if (processed === incomingImages.length && loadedImages.length > 0) {
          setImageDataList?.([...imageDataList, ...loadedImages]);
        }
      };
      reader.readAsDataURL(file);
    });

    triggerToast(`Uploaded ${incomingImages.length} UI image${incomingImages.length === 1 ? '' : 's'}`);
  };

  const handleFolderSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const allFiles = Array.from(event.target.files || []);
    event.target.value = '';

    if (allFiles.length === 0) {
      return;
    }

    const filteredFiles = allFiles.filter((file) => {
      const relativePath = file.webkitRelativePath.split('/').slice(1).join('/');
      return shouldIncludeFile(relativePath);
    });

    if (filteredFiles.length === 0) {
      triggerToast('No supported source files found in that folder');
      return;
    }

    if (filteredFiles.length > MAX_FILES) {
      triggerToast(`Folder has ${filteredFiles.length.toLocaleString()} files (max ${MAX_FILES.toLocaleString()})`);
      return;
    }

    const folderName = filteredFiles[0]?.webkitRelativePath.split('/')[0] || 'Imported Folder';
    triggerToast(`Importing ${folderName} (${filteredFiles.length} files)...`);

    try {
      const checks = await Promise.all(
        filteredFiles.map(async (file) => ({
          file,
          isBinary: await isBinaryFile(file),
        })),
      );

      const textFiles = checks.filter((entry) => !entry.isBinary).map((entry) => entry.file);

      const binaryPaths = checks
        .filter((entry) => entry.isBinary)
        .map((entry) => entry.file.webkitRelativePath.split('/').slice(1).join('/'));

      if (textFiles.length === 0) {
        triggerToast('No readable text files found in that folder');
        return;
      }

      if (importChat) {
        const messages = await createChatFromFolder(textFiles, binaryPaths, folderName);
        await importChat(folderName, messages);
        triggerToast(`Imported ${folderName}`);
      } else if (sendMessage) {
        sendMessage(event as unknown as React.UIEvent, `Analyze imported project folder: ${folderName}`);
      }
    } catch (error) {
      console.error('Folder import failed:', error);
      triggerToast('Failed to import folder');
    }
  };

  const handleNewProject = () => {
    requestCloseProject(() => {
      setPrompt('');
      setUploadedFiles?.([]);
      setImageDataList?.([]);
      setActiveTab('Build App');
      setChatMode?.('build');
      setAgentMode?.(false);
      chatStore.setKey('started', false);
      navigate('/');
      triggerToast('Started a clean new workspace');
    });
  };

  const removeAttachment = (indexToRemove: number) => {
    const fileToRemove = uploadedFiles[indexToRemove];
    const imageOrderIndex = uploadedFiles.slice(0, indexToRemove).filter((f) => f.type.startsWith('image/')).length;
    setUploadedFiles?.(uploadedFiles.filter((_, idx) => idx !== indexToRemove));

    if (fileToRemove?.type.startsWith('image/') && imageDataList.length > 0) {
      setImageDataList?.(imageDataList.filter((_, idx) => idx !== imageOrderIndex));
    }
  };

  const activeProvidersList = useMemo(() => {
    return providerList && providerList.length > 0 ? providerList : (PROVIDER_LIST as ProviderInfo[]);
  }, [providerList]);

  const currentProvider = useMemo(() => {
    if (provider?.name) {
      const match = activeProvidersList.find((p) => p.name === provider.name);

      if (match) {
        return match;
      }

      return provider;
    }

    return activeProvidersList[0] || (PROVIDER_LIST[0] as ProviderInfo);
  }, [provider, activeProvidersList]);

  const getProviderDotClass = useCallback(
    (providerName: string) => {
      return getProviderReadinessState(providerName, hasMounted ? healthMap : {}, modelList, apiKeys).dotClass;
    },
    [apiKeys, hasMounted, healthMap, modelList],
  );

  const filteredProviders = useMemo(() => {
    const query = providerSearch.trim().toLowerCase();

    if (!query) {
      return activeProvidersList;
    }

    return activeProvidersList.filter((p) => {
      const name = p.name.toLowerCase();
      const displayName = ((p as any).displayName || '').toLowerCase();

      return name.includes(query) || displayName.includes(query);
    });
  }, [activeProvidersList, providerSearch]);

  const handleSelectProvider = (newProvider: ProviderInfo) => {
    setProvider?.(newProvider);
    setShowProviderDropdown(false);
    setProviderSearch('');

    const currentConfig = providersStore.get()[newProvider.name];

    if (!currentConfig?.settings?.enabled) {
      updateProviderSettings(newProvider.name, {
        ...(currentConfig?.settings || {}),
        enabled: true,
      });
    }

    const provModels = modelList.filter((m) => m.provider === newProvider.name && m.name);

    if (provModels.length > 0) {
      const first = provModels[0].name;
      setSelectedModel(first);
      setModel?.(first);
    } else if (newProvider.name === 'Ollama') {
      const first = LOCAL_MODEL_PRESETS[0] || 'qwen2.5-coder:7b';
      setSelectedModel(first);
      setModel?.(first);
    } else {
      const fallback = `${newProvider.name} Model`;
      setSelectedModel(fallback);
      setModel?.(fallback);
    }
  };

  const currentProviderModels = useMemo(() => {
    const pName = currentProvider?.name || 'Ollama';
    const models = modelList.filter((m) => m.provider === pName && m.name);

    if (models.length === 0) {
      if (pName === 'Ollama') {
        return LOCAL_MODEL_PRESETS.map((name) => ({
          name,
          label: name,
          provider: 'Ollama',
          isFree: true,
        }));
      }

      return [
        {
          name: selectedModel || `${pName} Model`,
          label: selectedModel || `${pName} Model`,
          provider: pName,
          isFree: false,
        },
      ];
    }

    return models.map((m) => ({
      name: m.name,
      label: m.label || m.name,
      provider: m.provider,
      isFree: m.isFree,
    }));
  }, [currentProvider?.name, modelList, selectedModel]);

  const filteredCurrentModels = useMemo(() => {
    const query = modelSearch.trim().toLowerCase();

    if (!query) {
      return currentProviderModels;
    }

    return currentProviderModels.filter(
      (m) => m.name.toLowerCase().includes(query) || m.label.toLowerCase().includes(query),
    );
  }, [currentProviderModels, modelSearch]);

  const selectedModelMeta = useMemo(
    () => currentProviderModels.find((m) => m.name === selectedModel),
    [currentProviderModels, selectedModel],
  );

  const handleSelectModel = (modelName: string) => {
    setSelectedModel(modelName);
    setModel?.(modelName);
    setShowModelDropdown(false);
    setModelSearch('');
  };

  const effectiveProviderName = currentProvider?.name || selectedModelMeta?.provider || 'Ollama';

  const activeHealthEntry = useMemo(() => {
    const activeMap = hasMounted ? healthMap : {};
    const currentProviderHealth = provider?.name ? activeMap[provider.name] : undefined;

    if (currentProviderHealth) {
      return [provider!.name, currentProviderHealth] as const;
    }

    return (
      Object.entries(activeMap).find(([, health]) => health?.status === 'connected') ||
      Object.entries(activeMap).find(([, health]) => health?.status === 'checking' || health?.status === 'error')
    );
  }, [hasMounted, healthMap, provider]);

  const statusProviderName = activeHealthEntry?.[0] || provider?.name || 'Ollama';

  const isLocalProviderActive =
    statusProviderName === 'Ollama' ||
    statusProviderName === 'LMStudio' ||
    (hasMounted &&
      Object.values(providerSettings).some(
        (p) => (p.name === 'Ollama' || p.name === 'LMStudio') && p.settings?.enabled,
      ));

  const headerReadiness = getProviderReadinessState(
    statusProviderName,
    hasMounted ? healthMap : {},
    modelList,
    apiKeys,
  );

  const statusDotClass = headerReadiness.dotClass;

  const statusLabel = `${statusProviderName} - ${headerReadiness.badgeLabel}`;

  const navItems = [
    {
      name: 'Home',
      icon: Home,
      action: () => {
        requestCloseProject(() => {
          chatStore.setKey('started', false);
          navigate('/');
        });
      },
    },
    {
      name: 'Projects',
      icon: Folder,
      action: () => {
        document.dispatchEvent(new CustomEvent('open-projects'));
      },
    },
    {
      name: 'Templates',
      icon: LayoutGrid,
      action: () => {
        document.dispatchEvent(new CustomEvent('open-templates'));
      },
    },
    {
      name: 'Blog Studio',
      icon: BookOpenText,
      action: () => {
        document.dispatchEvent(new CustomEvent('open-blog-studio'));
      },
    },
    {
      name: 'Models',
      icon: Cpu,
      action: () => {
        document.dispatchEvent(
          new CustomEvent('open-models', {
            detail: { section: isLocalProviderActive ? 'local' : 'cloud' },
          }),
        );
      },
    },
    {
      name: 'Terminal',
      icon: Terminal,
      action: () => {
        const hasFiles = Object.keys(workbenchStore.files.get()).length > 0;

        if (hasFiles) {
          workbenchStore.showWorkbench.set(true);
          workbenchStore.toggleTerminal(true);
        } else {
          triggerToast('Start a build or open a project to launch the terminal');
        }
      },
    },
    {
      name: 'Settings',
      icon: Settings,
      action: () => {
        document.dispatchEvent(new CustomEvent('open-settings-tab', { detail: { tab: 'settings' } }));
      },
    },
    {
      name: 'About',
      icon: Info,
      action: () => {
        document.dispatchEvent(new CustomEvent('open-about'));
      },
    },
  ];

  const tabs: Array<{
    name: ComposerTabName;
    icon: typeof MessageSquare;
    placeholder: string;
    actionLabel: string;
    badge: string;
  }> = [
    {
      name: 'Chat',
      icon: MessageSquare,
      placeholder: 'Ask AI to brainstorm ideas, debug code, or explain concepts...',
      actionLabel: 'Send',
      badge: 'Conversational AI',
    },
    {
      name: 'Build App',
      icon: Rocket,
      placeholder: 'Describe the full web application you want to generate from scratch...',
      actionLabel: 'Build App',
      badge: 'Full-Stack Scaffolding',
    },
    {
      name: 'Edit Project',
      icon: Edit3,
      placeholder: 'Specify files, components, or features to refactor in your active workspace...',
      actionLabel: 'Apply Edit',
      badge: 'Multi-File Refactor',
    },
    {
      name: 'Ask Question',
      icon: HelpCircle,
      placeholder: 'Ask anything about your local codebase, architecture, or dependencies...',
      actionLabel: 'Ask AI',
      badge: 'Codebase Q&A',
    },
    {
      name: 'Blog Article',
      icon: BookOpenText,
      placeholder: 'Enter a blog topic, keyword, or outline idea to generate an SEO article...',
      actionLabel: 'Open Blog Studio',
      badge: 'SEO Blog & Article Studio',
    },
  ];

  const currentTabConfig = tabs.find((t) => t.name === activeTab) || tabs[1];

  const featuredTemplates =
    templateCategory === 'websites' ? WEBSITE_TEMPLATES.slice(0, 4) : APP_BLUEPRINTS.slice(0, 4);

  const filteredProjects = useMemo(() => {
    const query = projectSearch.trim().toLowerCase();

    if (!query) {
      return projectEntries;
    }

    return projectEntries.filter((item) => item.description.toLowerCase().includes(query));
  }, [projectEntries, projectSearch]);

  const effectiveProfile = hasMounted ? profile : { username: '', bio: '', avatar: DEFAULT_AVATAR };

  const userInitials = effectiveProfile.username?.trim()
    ? effectiveProfile.username
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() || '')
        .join('')
    : 'NB';

  const hasCustomAvatar = Boolean(effectiveProfile.avatar && effectiveProfile.avatar !== DEFAULT_AVATAR);

  return (
    <div className="flex flex-col h-screen w-screen bg-[#070612] text-white font-sans overflow-hidden select-none relative">
      {/* Hidden File Pickers */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          handleAttachFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          handleAttachImages(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        className="hidden"
        onChange={handleFolderSelected}
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
      />

      {/* Floating Notification Toast */}
      {toastMessage && (
        <div className="fixed bottom-4 right-4 z-[120] flex items-center gap-2.5 bg-[#1b1635]/95 border border-purple-500/40 text-purple-100 px-3.5 py-2 rounded-xl shadow-[0_10px_35px_rgba(124,58,237,0.45)] backdrop-blur-md text-xs font-medium">
          <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
          <button
            type="button"
            onClick={() => setToastMessage('')}
            style={{ backgroundColor: 'transparent' }}
            className="text-gray-400 hover:text-white ml-1 cursor-pointer"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {/* Open Saved Projects Modal */}
      {showProjectsModal && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/75 backdrop-blur-md">
          <div className="w-full max-w-2xl rounded-2xl border border-purple-500/35 bg-[#130f28] text-white shadow-[0_25px_75px_rgba(0,0,0,0.8)] overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.08] bg-[#0e0b1f]">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-purple-600/20 border border-purple-400/35 text-purple-300">
                  <FolderOpen size={16} />
                </span>
                <div>
                  <h2 className="text-sm font-semibold text-white">Open Saved Project</h2>
                  <p className="text-[11px] text-gray-400">Resume any previous workspace or conversation</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowProjectsModal(false)}
                style={{ backgroundColor: '#1a1533' }}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-gray-300 hover:text-white cursor-pointer"
                aria-label="Close Open Project dialog"
              >
                <X size={15} />
              </button>
            </div>

            <div className="p-5 space-y-3">
              <div className="relative">
                <Search
                  size={14}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                />
                <input
                  type="search"
                  value={projectSearch}
                  onChange={(e) => setProjectSearch(e.target.value)}
                  placeholder="Search saved chats and projects..."
                  className="w-full rounded-xl border border-white/10 bg-[#0b0918] pl-9 pr-3 py-2 text-xs text-white placeholder-gray-500 focus:border-purple-500/50 focus:outline-none"
                />
              </div>

              <div className="max-h-[340px] overflow-y-auto space-y-2 pr-1">
                {loadingProjects ? (
                  <div className="flex items-center justify-center gap-2 py-12 text-xs text-gray-400">
                    <Loader2 size={15} className="animate-spin text-purple-400" />
                    <span>Loading saved projects...</span>
                  </div>
                ) : filteredProjects.length === 0 ? (
                  <div className="rounded-xl border border-white/[0.07] bg-[#0b0918] px-4 py-10 text-center text-xs text-gray-400">
                    {projectEntries.length === 0
                      ? 'No saved projects or chats yet. Start building or import a folder below.'
                      : 'No matching projects found.'}
                  </div>
                ) : (
                  filteredProjects.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setShowProjectsModal(false);
                        navigate(`/chat/${item.urlId}${item.useRecordId ? '?by=record' : ''}`);
                      }}
                      style={{ backgroundColor: '#191432' }}
                      className="w-full flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] hover:border-purple-500/45 px-4 py-3 text-left transition cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">{item.description}</div>
                        <div className="text-[11px] text-gray-400 mt-0.5">
                          {new Date(item.timestamp).toLocaleString()}
                        </div>
                      </div>
                      <span className="shrink-0 inline-flex items-center gap-1 text-[11px] font-medium text-purple-300">
                        Open
                        <ArrowRight size={13} />
                      </span>
                    </button>
                  ))
                )}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => {
                    setShowProjectsModal(false);
                    document.dispatchEvent(new CustomEvent('open-projects'));
                  }}
                  style={{ backgroundColor: 'transparent' }}
                  className="text-xs font-medium text-purple-300 hover:text-purple-200 cursor-pointer"
                >
                  Open full history sidebar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowProjectsModal(false);
                    folderInputRef.current?.click();
                  }}
                  style={{ backgroundColor: '#4c2889' }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-purple-400/35 px-3.5 py-2 text-xs font-medium text-white hover:opacity-95 cursor-pointer"
                >
                  <Download size={13} />
                  Import Local Folder
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Unified Top Desktop Bar */}
      <header className="h-12 px-4 bg-[#0b0918] border-b border-white/[0.06] flex items-center justify-between shrink-0 z-30">
        <div className="flex items-center gap-3">
          <div className="relative group">
            <button
              type="button"
              onClick={() => setSidebarOpen(!isSidebarOpen)}
              aria-label={isSidebarOpen ? 'Hide sidebar' : 'Open sidebar'}
              style={{ backgroundColor: 'transparent' }}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-300 hover:text-white hover:bg-white/[0.08] border border-transparent hover:border-white/[0.08] transition cursor-pointer"
            >
              <PanelLeft size={17} />
            </button>
            <div className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute left-0 top-10 px-2.5 py-1 rounded-md bg-[#16132b] border border-white/15 text-[11px] font-medium text-gray-100 whitespace-nowrap shadow-xl z-50">
              {isSidebarOpen ? 'Hide sidebar' : 'Open sidebar'}
            </div>
          </div>

          <button
            type="button"
            onClick={handleNewProject}
            style={{ backgroundColor: 'transparent' }}
            className="flex items-center gap-2.5 cursor-pointer"
          >
            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#4f46e5] via-[#7c3aed] to-[#a855f7] flex items-center justify-center shadow-md shadow-purple-600/30">
              <span className="font-black text-sm tracking-tighter text-white">N</span>
            </div>
            <span className="text-base font-bold tracking-tight text-white">
              Nova<span className="text-[#8b5cf6]">Builder</span>
            </span>
          </button>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() =>
              document.dispatchEvent(
                new CustomEvent('open-models', {
                  detail: { section: isLocalProviderActive ? 'local' : 'cloud' },
                }),
              )
            }
            style={{ backgroundColor: 'rgba(255, 255, 255, 0.05)' }}
            className="flex items-center gap-2 hover:bg-white/[0.09] border border-white/[0.09] px-3 py-1 rounded-full text-xs text-gray-200 transition cursor-pointer"
          >
            <span className={`w-2 h-2 rounded-full ${statusDotClass}`} />
            <span>{statusLabel}</span>
            <ChevronDown size={12} className="text-gray-400" />
          </button>

          <div className="flex items-center gap-1.5 text-gray-400">
            <button
              type="button"
              onClick={() => {
                setSidebarOpen(!isSidebarOpen);
                triggerToast(isSidebarOpen ? 'Sidebar collapsed for focus view' : 'Sidebar restored');
              }}
              title="Minimize sidebar"
              style={{ backgroundColor: 'transparent' }}
              className="p-1.5 hover:text-white hover:bg-white/10 rounded-lg transition cursor-pointer"
            >
              <Minus size={14} />
            </button>
            <button
              type="button"
              onClick={handleToggleFullscreen}
              title={isFullscreen ? 'Exit fullscreen' : 'Toggle fullscreen'}
              style={{ backgroundColor: 'transparent' }}
              className="p-1.5 hover:text-white hover:bg-white/10 rounded-lg transition cursor-pointer"
            >
              {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            </button>
            <button
              type="button"
              onClick={() => {
                document.dispatchEvent(new CustomEvent('open-profile-settings'));
                triggerToast('Opening profile settings');
              }}
              style={{ backgroundColor: 'transparent' }}
              className="w-7 h-7 rounded-full bg-gradient-to-tr from-purple-500 to-indigo-400 p-[1.5px] cursor-pointer ml-1 shadow-md overflow-hidden"
              title="Profile Settings"
            >
              {hasCustomAvatar ? (
                <img
                  src={effectiveProfile.avatar}
                  alt={effectiveProfile.username || 'Profile'}
                  className="w-full h-full rounded-full object-cover"
                />
              ) : (
                <div className="w-full h-full rounded-full bg-[#161329] flex items-center justify-center text-[11px] font-bold text-purple-200">
                  {userInitials}
                </div>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Body Container: Collapsible Left Sidebar + Main Workspace */}
      <div className="flex flex-1 min-h-0 w-full overflow-hidden">
        <aside
          className={`${
            isSidebarOpen ? 'w-[210px] p-3.5 border-r opacity-100' : 'w-0 p-0 border-r-0 opacity-0 overflow-hidden'
          } bg-[#0c0a1a] border-white/[0.06] flex flex-col justify-between shrink-0 transition-all duration-200 ease-in-out z-20`}
        >
          <nav className="space-y-1 min-w-[182px]">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeNav === item.name;

              return (
                <button
                  key={item.name}
                  type="button"
                  onClick={() => {
                    setActiveNav(item.name);
                    item.action?.();
                  }}
                  style={
                    isActive
                      ? { background: 'linear-gradient(90deg, #4c2889 0%, #2e1a5b 100%)' }
                      : { backgroundColor: 'transparent' }
                  }
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all duration-150 cursor-pointer ${
                    isActive
                      ? 'text-white shadow-md shadow-purple-950/50 border border-purple-400/25'
                      : 'text-gray-400 hover:text-gray-100 hover:bg-white/[0.05] border border-transparent'
                  }`}
                >
                  <Icon size={17} className={isActive ? 'text-purple-300' : 'text-gray-400'} />
                  <span>{item.name}</span>
                </button>
              );
            })}
          </nav>

          <div className="space-y-2.5 min-w-[182px]">
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              style={{ backgroundColor: 'rgba(255, 255, 255, 0.03)' }}
              className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-xl text-xs font-medium text-gray-300 hover:text-white hover:bg-white/[0.07] border border-white/[0.07] transition cursor-pointer"
            >
              <PanelLeftClose size={15} className="text-gray-400" />
              <span>Hide sidebar</span>
            </button>

            <div className="bg-gradient-to-b from-[#1a1333] to-[#120d24] border border-purple-500/20 rounded-xl p-3 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#4f46e5] to-[#9333ea] flex items-center justify-center font-black text-sm text-white shrink-0">
                N
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-gray-100 truncate">NovaBuilder v2.0</div>
                <div className="text-[11px] text-purple-300/70 truncate">Local AI Coding Agent</div>
              </div>
            </div>
          </div>
        </aside>

        {/* Main Content Area */}
        <main className="flex-1 min-w-0 h-full flex flex-col relative overflow-y-auto bg-[#080714]">
          {/* Cosmic / Aurora Hero Backdrop */}
          <div className="pointer-events-none absolute inset-0 overflow-hidden z-0">
            <div className="absolute -top-20 right-[2%] w-[620px] h-[420px] rounded-full bg-[radial-gradient(circle,rgba(124,58,237,0.35)_0%,rgba(59,130,246,0.14)_45%,transparent_72%)] blur-2xl" />
            <div className="absolute top-8 left-[22%] w-[420px] h-[280px] rounded-full bg-[radial-gradient(circle,rgba(79,70,229,0.22)_0%,transparent_70%)] blur-2xl" />

            <svg
              className="w-full h-[420px] object-cover opacity-90"
              viewBox="0 0 1200 420"
              fill="none"
              preserveAspectRatio="none"
            >
              <defs>
                <linearGradient id="wave1" x1="150" y1="300" x2="1150" y2="30" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#3b82f6" stopOpacity="0" />
                  <stop offset="40%" stopColor="#7c3aed" stopOpacity="0.45" />
                  <stop offset="75%" stopColor="#c026d3" stopOpacity="0.52" />
                  <stop offset="100%" stopColor="#6366f1" stopOpacity="0.1" />
                </linearGradient>
                <linearGradient id="wave2" x1="250" y1="360" x2="1200" y2="80" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#1d4ed8" stopOpacity="0" />
                  <stop offset="50%" stopColor="#9333ea" stopOpacity="0.34" />
                  <stop offset="100%" stopColor="#ec4899" stopOpacity="0.35" />
                </linearGradient>
              </defs>

              <path
                d="M120 320 C 380 300, 520 175, 780 140 C 960 115, 1080 55, 1220 15 L 1220 260 C 1020 290, 840 310, 620 340 Z"
                fill="url(#wave1)"
              />
              <path
                d="M280 360 C 520 320, 680 220, 910 175 C 1050 150, 1130 95, 1230 60 L 1230 310 L 280 380 Z"
                fill="url(#wave2)"
              />
              <path
                d="M220 310 C 490 280, 650 160, 920 125 C 1050 110, 1135 70, 1210 35"
                stroke="#c084fc"
                strokeOpacity="0.42"
                strokeWidth="1.5"
              />
            </svg>
          </div>

          <div className="flex-1 min-h-0 max-w-5xl w-full mx-auto px-5 sm:px-8 py-4 lg:py-5 flex flex-col justify-between gap-4 z-10">
            {/* 1. Hero Banner Row */}
            <section className="flex flex-nowrap items-center justify-between gap-6 pt-1">
              <div className="flex items-center gap-4 sm:gap-5 min-w-0">
                <motion.div
                  data-testid="hero-brand-badge"
                  initial={shouldReduceMotion ? false : { opacity: 0, scale: 0.88, y: 12 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  transition={{ duration: shouldReduceMotion ? 0 : 0.45, ease: [0.16, 1, 0.3, 1] }}
                  className="relative w-16 h-16 sm:w-20 sm:h-20 lg:w-24 lg:h-24 rounded-2xl lg:rounded-3xl bg-gradient-to-br from-[#2b1f5c] via-[#191338] to-[#110d26] border border-purple-400/35 shadow-[0_12px_35px_rgba(124,58,237,0.45)] flex items-center justify-center shrink-0"
                >
                  <div className="absolute inset-0 rounded-2xl lg:rounded-3xl bg-gradient-to-tr from-blue-500/20 via-purple-500/25 to-fuchsia-500/20 blur-md" />
                  <svg className="relative w-10 h-10 sm:w-12 sm:h-12 lg:w-14 lg:h-14" viewBox="0 0 64 64" fill="none">
                    <defs>
                      <linearGradient id="novaNGrad" x1="10" y1="10" x2="54" y2="54" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor="#60a5fa" />
                        <stop offset="50%" stopColor="#a855f7" />
                        <stop offset="100%" stopColor="#e879f9" />
                      </linearGradient>
                    </defs>
                    <path d="M14 50V14H22.5L41.5 39.5V14H50V50H41.5L22.5 24.5V50H14Z" fill="url(#novaNGrad)" />
                  </svg>
                </motion.div>

                <div className="min-w-0">
                  <motion.h1
                    data-testid="hero-title"
                    initial={shouldReduceMotion ? false : { opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: shouldReduceMotion ? 0 : 0.5,
                      delay: shouldReduceMotion ? 0 : 0.06,
                      ease: [0.16, 1, 0.3, 1],
                    }}
                    className="text-2xl sm:text-3xl lg:text-[38px] font-extrabold tracking-tight text-white leading-[1.12]"
                  >
                    Build web apps
                    <br />
                    with{' '}
                    <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#a78bfa] via-[#c084fc] to-[#818cf8]">
                      AI
                    </span>
                  </motion.h1>
                  <motion.p
                    data-testid="hero-subtitle"
                    initial={shouldReduceMotion ? false : { opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: shouldReduceMotion ? 0 : 0.5,
                      delay: shouldReduceMotion ? 0 : 0.14,
                      ease: [0.16, 1, 0.3, 1],
                    }}
                    className="text-xs sm:text-sm text-gray-300/85 mt-2 max-w-sm leading-relaxed"
                  >
                    Create, edit and run your projects with the power of local AI. Fast. Private. Powerful.
                  </motion.p>
                </div>
              </div>

              {/* Right: Glowing 3D Laptop + </> Code Hologram */}
              <div className="hidden md:flex items-center justify-end relative shrink-0">
                <motion.div
                  initial={shouldReduceMotion ? false : { opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{
                    duration: shouldReduceMotion ? 0 : 0.65,
                    delay: shouldReduceMotion ? 0 : 0.12,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  className="absolute -inset-4 bg-gradient-to-r from-indigo-600/30 via-purple-600/35 to-fuchsia-600/30 blur-2xl rounded-full"
                />

                <motion.div
                  data-testid="hero-laptop-preview"
                  initial={shouldReduceMotion ? false : { opacity: 0, x: 26, y: 10, scale: 0.95 }}
                  animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
                  whileHover={shouldReduceMotion ? undefined : { y: -4, scale: 1.015 }}
                  transition={{
                    duration: shouldReduceMotion ? 0 : 0.58,
                    delay: shouldReduceMotion ? 0 : 0.15,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  className="relative flex flex-col items-center"
                >
                  <motion.div
                    initial={
                      shouldReduceMotion ? false : { transformPerspective: 850, rotateY: -20, rotateX: 9, opacity: 0 }
                    }
                    animate={{ transformPerspective: 850, rotateY: -12, rotateX: 3, opacity: 1 }}
                    transition={{
                      duration: shouldReduceMotion ? 0 : 0.62,
                      delay: shouldReduceMotion ? 0 : 0.18,
                      ease: [0.16, 1, 0.3, 1],
                    }}
                    className="w-52 lg:w-64 h-32 lg:h-36 rounded-t-xl bg-[#0b091c]/95 border-2 border-indigo-400/50 shadow-[0_0_30px_rgba(124,58,237,0.45)] p-3 flex flex-col justify-between overflow-hidden backdrop-blur-md"
                  >
                    <div className="flex items-center justify-between border-b border-white/[0.06] pb-1">
                      <div className="flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full bg-rose-500" />
                        <span className="w-2 h-2 rounded-full bg-amber-400" />
                        <span className="w-2 h-2 rounded-full bg-emerald-400" />
                      </div>
                      <span className="text-[9px] font-mono text-indigo-300/80">NovaAgent.tsx</span>
                    </div>

                    <div className="font-mono text-[9px] lg:text-[10px] leading-snug space-y-0.5 my-auto">
                      <div>
                        <span className="text-fuchsia-400">export default</span>{' '}
                        <span className="text-sky-300">function</span> <span className="text-amber-200">AIApp</span>(){' '}
                        {'{'}
                      </div>
                      <div className="pl-2.5 text-purple-300 truncate">
                        <span className="text-indigo-400">const</span> model ={' '}
                        <span className="text-emerald-300">"{selectedModel}"</span>;
                      </div>
                      <div className="pl-2.5 text-gray-300">
                        <span className="text-fuchsia-400">return</span> &lt;
                        <span className="text-sky-300">Workspace</span> local /&gt;;
                      </div>
                      <div>{'}'}</div>
                    </div>
                  </motion.div>

                  <div
                    style={{
                      transform: 'perspective(850px) rotateY(-12deg)',
                    }}
                    className="w-60 lg:w-72 h-2.5 bg-gradient-to-r from-indigo-400/50 via-purple-300/85 to-indigo-400/50 rounded-b-xl shadow-[0_8px_20px_rgba(139,92,246,0.5)]"
                  />
                </motion.div>

                <motion.div
                  data-testid="hero-code-hologram"
                  initial={shouldReduceMotion ? false : { opacity: 0, x: 16, scale: 0.85 }}
                  animate={{ opacity: 1, x: 0, scale: 1 }}
                  transition={{
                    duration: shouldReduceMotion ? 0 : 0.52,
                    delay: shouldReduceMotion ? 0 : 0.25,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  className="ml-3 flex items-center justify-center"
                >
                  <svg
                    className="w-11 h-11 lg:w-13 lg:h-13 drop-shadow-[0_0_16px_rgba(192,132,252,0.85)]"
                    viewBox="0 0 64 64"
                    fill="none"
                  >
                    <defs>
                      <linearGradient id="codeGrad" x1="8" y1="12" x2="56" y2="52" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor="#c084fc" />
                        <stop offset="50%" stopColor="#a855f7" />
                        <stop offset="100%" stopColor="#6366f1" />
                      </linearGradient>
                    </defs>
                    <path
                      d="M22 20L10 32L22 44M42 20L54 32L42 44M36 15L28 49"
                      stroke="url(#codeGrad)"
                      strokeWidth="5.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </motion.div>
              </div>
            </section>

            {/* 2. AI Prompt Box & Quick Action Buttons */}
            <section className="flex-1 flex flex-col justify-center min-h-0">
              {llmErrorAlert && (
                <div className="mb-3">
                  <LlmErrorAlert
                    alert={llmErrorAlert}
                    clearAlert={() => clearLlmErrorAlert?.()}
                    onOpenModelSettings={() =>
                      document.dispatchEvent(
                        new CustomEvent('open-models', {
                          detail: { section: isLocalProviderActive ? 'local' : 'cloud' },
                        }),
                      )
                    }
                    onRetry={onRetryLlmRequest}
                    canRetry={canRetryLlmRequest}
                    fallbackOption={fallbackOption}
                    onSwitchProvider={onSwitchProviderAndModel}
                    onCheckConnection={onCheckProviderConnection}
                    healthRecord={llmErrorAlert.provider ? healthMap[llmErrorAlert.provider] : undefined}
                  />
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                  {tabs.map((tab) => {
                    const Icon = tab.icon;
                    const isActive = activeTab === tab.name;

                    return (
                      <button
                        key={tab.name}
                        type="button"
                        onClick={() => handleSelectComposerTab(tab.name)}
                        style={{ backgroundColor: isActive ? '#1a1630' : 'transparent' }}
                        className={`flex items-center gap-2 px-3.5 sm:px-4 lg:px-5 py-2 lg:py-2.5 rounded-t-xl text-xs lg:text-sm font-medium transition-all cursor-pointer whitespace-nowrap ${
                          isActive
                            ? 'text-white border-t border-x border-purple-500/35 shadow-[0_-4px_18px_rgba(124,58,237,0.2)]'
                            : 'text-gray-400 hover:text-gray-200 hover:bg-white/[0.04]'
                        }`}
                      >
                        <Icon size={15} className={isActive ? 'text-purple-400' : 'text-gray-400'} />
                        <span>{tab.name}</span>
                      </button>
                    );
                  })}
                </div>

                <span className="hidden md:inline-flex items-center gap-1.5 text-[11px] font-medium text-purple-300/90 bg-purple-500/10 border border-purple-500/25 px-2.5 py-1 rounded-full mb-1 shrink-0">
                  <Sparkles size={11} className="text-purple-400" />
                  {currentTabConfig.badge}
                </span>
              </div>

              <div className="bg-[#1a1630]/95 border border-purple-500/30 rounded-b-2xl rounded-tr-2xl p-3.5 sm:p-4 lg:p-5 shadow-[0_20px_50px_rgba(0,0,0,0.65)] backdrop-blur-xl flex flex-col justify-between min-h-[130px] lg:min-h-[155px]">
                <textarea
                  rows={3}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleRun(e);
                    }
                  }}
                  placeholder={currentTabConfig.placeholder}
                  className="w-full flex-1 bg-transparent text-gray-100 placeholder-gray-400/75 text-sm resize-none focus:outline-none"
                />

                {/* Attachment Chips & Image Previews */}
                {(uploadedFiles.length > 0 || imageDataList.length > 0) && (
                  <div className="flex flex-wrap items-center gap-2 pt-2.5">
                    {imageDataList.map((imgSrc, idx) => (
                      <div
                        key={`img-${idx}`}
                        className="relative h-10 w-10 rounded-lg overflow-hidden border border-purple-400/35 bg-[#110d24]"
                      >
                        <img src={imgSrc} alt={`Upload ${idx + 1}`} className="h-full w-full object-cover" />
                      </div>
                    ))}
                    {uploadedFiles.map((file, idx) => (
                      <span
                        key={`${file.name}-${idx}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-purple-400/25 bg-[#120f24] px-2.5 py-1 text-[11px] text-gray-200"
                      >
                        <FileText size={12} className="text-purple-400 shrink-0" />
                        <span className="max-w-[140px] truncate">{file.name}</span>
                        <button
                          type="button"
                          onClick={() => removeAttachment(idx)}
                          style={{ backgroundColor: 'transparent' }}
                          className="text-gray-400 hover:text-white cursor-pointer"
                          aria-label={`Remove ${file.name}`}
                        >
                          <X size={11} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between pt-3 mt-1 border-t border-white/[0.07]">
                  <div className="flex items-center gap-1.5 text-gray-400">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      title="Attach context file"
                      style={{ backgroundColor: 'transparent' }}
                      className="p-2 hover:text-white hover:bg-white/[0.07] rounded-lg transition cursor-pointer"
                    >
                      <Paperclip size={16} />
                    </button>
                    <button
                      type="button"
                      onClick={handleVoiceToggle}
                      title={isListening ? 'Stop voice dictation' : 'Start voice dictation (works online & offline)'}
                      style={{
                        backgroundColor: isListening ? 'rgba(225, 29, 72, 0.22)' : 'transparent',
                      }}
                      className={`p-2 rounded-lg transition cursor-pointer ${
                        isListening
                          ? 'text-rose-300 border border-rose-500/40 animate-pulse'
                          : 'hover:text-white hover:bg-white/[0.07]'
                      }`}
                    >
                      {isListening ? <MicOff size={16} /> : <Mic size={16} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => imageInputRef.current?.click()}
                      title="Upload UI mockup image"
                      style={{ backgroundColor: 'transparent' }}
                      className="p-2 hover:text-white hover:bg-white/[0.07] rounded-lg transition cursor-pointer"
                    >
                      <ImageIcon size={16} />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 relative">
                    {/* Provider Selector */}
                    <div className="relative" ref={providerDropdownRef}>
                      <button
                        type="button"
                        onClick={() => {
                          setShowProviderDropdown((prev) => !prev);
                          setShowModelDropdown(false);
                        }}
                        style={{ backgroundColor: '#120f24' }}
                        className="flex items-center gap-2 hover:bg-[#16122c] border border-white/10 hover:border-purple-500/40 px-3 py-2 rounded-xl text-xs font-medium text-gray-200 transition cursor-pointer"
                        title="Select AI Provider"
                      >
                        <span
                          className={`w-2 h-2 rounded-full ${getProviderDotClass(currentProvider.name)} shrink-0`}
                        />
                        <span className="max-w-[120px] truncate">
                          {(currentProvider as any)?.displayName || currentProvider.name}
                        </span>
                        <ChevronDown
                          size={14}
                          className={`text-gray-400 shrink-0 transition-transform ${showProviderDropdown ? 'rotate-180' : ''}`}
                        />
                      </button>

                      {showProviderDropdown && (
                        <div className="absolute left-0 bottom-11 w-64 bg-[#16122b] border border-purple-500/35 rounded-xl shadow-[0_20px_50px_rgba(0,0,0,0.85)] z-50 overflow-hidden">
                          <div className="p-2 border-b border-white/[0.08] bg-[#100c22]">
                            <div className="relative">
                              <Search
                                size={13}
                                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                              />
                              <input
                                ref={providerSearchInputRef}
                                type="search"
                                value={providerSearch}
                                onChange={(e) => setProviderSearch(e.target.value)}
                                placeholder="Search providers..."
                                className="w-full rounded-lg border border-white/10 bg-[#0b0918] pl-8 pr-2.5 py-1.5 text-xs text-white placeholder-gray-500 focus:border-purple-500/50 focus:outline-none"
                              />
                            </div>
                          </div>

                          <div className="max-h-56 overflow-y-auto py-1">
                            {filteredProviders.length === 0 ? (
                              <div className="px-3.5 py-4 text-center text-xs text-gray-400">No matching providers</div>
                            ) : (
                              filteredProviders.map((prov) => {
                                const isChosen = currentProvider.name === prov.name;

                                return (
                                  <button
                                    key={prov.name}
                                    type="button"
                                    onClick={() => handleSelectProvider(prov)}
                                    style={{
                                      backgroundColor: isChosen ? 'rgba(124, 58, 237, 0.22)' : 'transparent',
                                    }}
                                    className="w-full text-left px-3.5 py-2 text-xs text-gray-200 hover:bg-purple-600/20 flex items-center justify-between gap-2 cursor-pointer"
                                  >
                                    <div className="flex items-center gap-2 min-w-0">
                                      <span
                                        className={`w-2 h-2 rounded-full shrink-0 ${getProviderDotClass(prov.name)}`}
                                      />
                                      <span className="truncate font-medium">
                                        {(prov as any)?.displayName || prov.name}
                                      </span>
                                    </div>
                                    {isChosen && (
                                      <span className="text-[10px] text-purple-300 font-medium">Active</span>
                                    )}
                                  </button>
                                );
                              })
                            )}
                          </div>

                          <div className="border-t border-white/[0.08] bg-[#100c22] p-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setShowProviderDropdown(false);
                                document.dispatchEvent(
                                  new CustomEvent('open-models', { detail: { section: 'cloud' } }),
                                );
                              }}
                              style={{ backgroundColor: 'transparent' }}
                              className="w-full flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-purple-300 hover:bg-purple-500/15 transition cursor-pointer"
                            >
                              <SlidersHorizontal size={12} />
                              <span>Configure Providers</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Model Selector */}
                    <div className="relative" ref={modelDropdownRef}>
                      <button
                        type="button"
                        onClick={() => {
                          setShowModelDropdown((prev) => !prev);
                          setShowProviderDropdown(false);
                        }}
                        style={{ backgroundColor: '#120f24' }}
                        className="flex items-center gap-2 hover:bg-[#16122c] border border-white/10 hover:border-purple-500/40 px-3 py-2 rounded-xl text-xs font-medium text-gray-200 transition cursor-pointer"
                        title="Select Model"
                      >
                        {isModelLoading ? (
                          <Loader2 size={12} className="animate-spin text-purple-400 shrink-0" />
                        ) : (
                          <span className="w-1.5 h-1.5 rounded-full bg-purple-400 shrink-0" />
                        )}
                        <span className="max-w-[150px] truncate">{selectedModelMeta?.label || selectedModel}</span>
                        <ChevronDown
                          size={14}
                          className={`text-gray-400 shrink-0 transition-transform ${showModelDropdown ? 'rotate-180' : ''}`}
                        />
                      </button>

                      {showModelDropdown && (
                        <div className="absolute right-0 sm:right-auto sm:left-0 bottom-11 w-72 bg-[#16122b] border border-purple-500/35 rounded-xl shadow-[0_20px_50px_rgba(0,0,0,0.85)] z-50 overflow-hidden">
                          <div className="p-2 border-b border-white/[0.08] bg-[#100c22]">
                            <div className="relative">
                              <Search
                                size={13}
                                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                              />
                              <input
                                ref={modelSearchInputRef}
                                type="search"
                                value={modelSearch}
                                onChange={(e) => setModelSearch(e.target.value)}
                                placeholder={`Search ${currentProvider.name} models...`}
                                className="w-full rounded-lg border border-white/10 bg-[#0b0918] pl-8 pr-2.5 py-1.5 text-xs text-white placeholder-gray-500 focus:border-purple-500/50 focus:outline-none"
                              />
                            </div>
                          </div>

                          <div className="max-h-56 overflow-y-auto py-1">
                            {filteredCurrentModels.length === 0 ? (
                              <div className="px-3.5 py-4 text-center text-xs text-gray-400">
                                No models found for {currentProvider.name}
                              </div>
                            ) : (
                              filteredCurrentModels.map((item) => {
                                const isChosen = selectedModel === item.name;

                                return (
                                  <button
                                    key={`${item.provider}-${item.name}`}
                                    type="button"
                                    onClick={() => handleSelectModel(item.name)}
                                    style={{
                                      backgroundColor: isChosen ? 'rgba(124, 58, 237, 0.22)' : 'transparent',
                                    }}
                                    className="w-full text-left px-3.5 py-2 text-xs text-gray-200 hover:bg-purple-600/20 flex items-center justify-between gap-2 cursor-pointer"
                                  >
                                    <div className="flex items-center gap-2 min-w-0">
                                      <span
                                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                          isChosen ? 'bg-emerald-400' : 'bg-gray-500'
                                        }`}
                                      />
                                      <span className="truncate font-medium">{item.label}</span>
                                    </div>
                                    {item.isFree && (
                                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-medium shrink-0">
                                        Free
                                      </span>
                                    )}
                                  </button>
                                );
                              })
                            )}
                          </div>

                          {effectiveProviderName === 'Ollama' && <OllamaModelSettings compact model={selectedModel} />}

                          <div className="border-t border-white/[0.08] bg-[#100c22] p-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setShowModelDropdown(false);
                                document.dispatchEvent(
                                  new CustomEvent('open-models', {
                                    detail: { section: isLocalProviderActive ? 'local' : 'cloud' },
                                  }),
                                );
                              }}
                              style={{ backgroundColor: 'transparent' }}
                              className="w-full flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-purple-300 hover:bg-purple-500/15 transition cursor-pointer"
                            >
                              <SlidersHorizontal size={12} />
                              <span>Manage Models &amp; Providers</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={(e) => handleRun(e)}
                      style={{ background: 'linear-gradient(90deg, #6d28d9 0%, #7c3aed 100%)' }}
                      className="flex items-center gap-2 hover:opacity-95 text-white text-sm font-medium px-5 py-2 rounded-xl shadow-[0_0_20px_rgba(124,58,237,0.45)] transition cursor-pointer"
                    >
                      <Send size={15} />
                      <span>{currentTabConfig.actionLabel}</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Quick Action Buttons */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 mt-4">
                <button
                  type="button"
                  onClick={handleNewProject}
                  style={{ backgroundColor: '#17132b' }}
                  className="flex items-center justify-center gap-2.5 hover:bg-[#211b3d] border border-white/[0.1] hover:border-purple-500/40 px-4 py-3 rounded-xl text-xs lg:text-sm font-semibold text-gray-100 shadow-md transition cursor-pointer"
                >
                  <FolderPlus size={17} className="text-purple-400 shrink-0" />
                  <span>New Project</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void loadAndOpenProjects();
                  }}
                  style={{ backgroundColor: '#17132b' }}
                  className="flex items-center justify-center gap-2.5 hover:bg-[#211b3d] border border-white/[0.1] hover:border-purple-500/40 px-4 py-3 rounded-xl text-xs lg:text-sm font-semibold text-gray-100 shadow-md transition cursor-pointer"
                >
                  <FolderOpen size={17} className="text-purple-400 shrink-0" />
                  <span>Open Project</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveNav('Templates');
                    document.dispatchEvent(new CustomEvent('open-templates'));
                  }}
                  style={{ backgroundColor: '#17132b' }}
                  className="flex items-center justify-center gap-2.5 hover:bg-[#211b3d] border border-white/[0.1] hover:border-purple-500/40 px-4 py-3 rounded-xl text-xs lg:text-sm font-semibold text-gray-100 shadow-md transition cursor-pointer"
                >
                  <LayoutGrid size={17} className="text-purple-400 shrink-0" />
                  <span>Templates</span>
                </button>
                <button
                  type="button"
                  onClick={() => folderInputRef.current?.click()}
                  style={{ backgroundColor: '#17132b' }}
                  className="flex items-center justify-center gap-2.5 hover:bg-[#211b3d] border border-white/[0.1] hover:border-purple-500/40 px-4 py-3 rounded-xl text-xs lg:text-sm font-semibold text-gray-100 shadow-md transition cursor-pointer"
                >
                  <Download size={17} className="text-purple-400 shrink-0" />
                  <span>Import Folder</span>
                </button>
              </div>
            </section>

            {/* 3. Popular Templates Grid */}
            <section className="pb-1">
              <div className="flex items-center justify-between mb-2.5 gap-3">
                <div className="flex items-center gap-3">
                  <h2 className="text-sm lg:text-base font-semibold text-gray-100">Popular Templates</h2>
                  <div className="inline-flex items-center rounded-lg border border-white/[0.08] bg-[#120f24] p-0.5">
                    <button
                      type="button"
                      onClick={() => setTemplateCategory('apps')}
                      style={{
                        backgroundColor: templateCategory === 'apps' ? '#6d28d9' : 'transparent',
                        color: templateCategory === 'apps' ? '#ffffff' : '#9ca3af',
                      }}
                      className="rounded-md px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Apps
                    </button>
                    <button
                      type="button"
                      onClick={() => setTemplateCategory('websites')}
                      style={{
                        backgroundColor: templateCategory === 'websites' ? '#6d28d9' : 'transparent',
                        color: templateCategory === 'websites' ? '#ffffff' : '#9ca3af',
                      }}
                      className="rounded-md px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Websites
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveNav('Templates');
                    document.dispatchEvent(
                      new CustomEvent('open-templates', {
                        detail: { filter: templateCategory === 'websites' ? 'websites' : 'all' },
                      }),
                    );
                  }}
                  style={{ backgroundColor: 'transparent' }}
                  className="flex items-center gap-1 text-xs font-medium text-purple-400 hover:text-purple-300 transition cursor-pointer whitespace-nowrap"
                >
                  <span>View All</span>
                  <ArrowRight size={13} />
                </button>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                {featuredTemplates.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => navigate(`/starter?blueprint=${encodeURIComponent(tpl.id)}`)}
                    style={{ backgroundColor: 'rgba(20, 17, 38, 0.9)' }}
                    className="group text-left hover:bg-[#1b1733] border border-white/[0.07] hover:border-purple-500/40 rounded-2xl p-3 lg:p-4 flex items-center gap-3 transition-all cursor-pointer shadow-md hover:-translate-y-0.5 min-w-0"
                  >
                    <div className="w-10 h-10 lg:w-11 lg:h-11 rounded-xl bg-white/[0.04] border border-white/[0.06] flex items-center justify-center shrink-0">
                      {tpl.id === 'react-dashboard' && (
                        <div className="w-6 h-6 lg:w-7 lg:h-7 rounded-full border-2 border-cyan-400 flex items-center justify-center">
                          <div className="w-2 h-2 rounded-full bg-cyan-400" />
                        </div>
                      )}
                      {tpl.id === 'nextjs-saas' && (
                        <div className="w-7 h-7 lg:w-8 lg:h-8 rounded-full bg-black border border-white/20 flex items-center justify-center font-bold text-sm text-white">
                          N
                        </div>
                      )}
                      {tpl.id === 'todo-kanban' && <CheckSquare size={20} className="text-sky-400" />}
                      {tpl.id === 'developer-portfolio' && <Briefcase size={20} className="text-purple-400" />}
                      {tpl.id === 'saas-landing' && <Globe size={20} className="text-indigo-400" />}
                      {tpl.id === 'agency-showcase' && <Building2 size={20} className="text-violet-400" />}
                      {tpl.id === 'restaurant-bistro' && <UtensilsCrossed size={20} className="text-amber-400" />}
                      {tpl.id === 'real-estate' && <Home size={20} className="text-emerald-400" />}
                    </div>

                    <div className="min-w-0">
                      <div className="text-xs lg:text-sm font-semibold text-gray-100 group-hover:text-white truncate">
                        {tpl.title}
                      </div>
                      <div className="text-[11px] lg:text-xs text-gray-400 mt-0.5 truncate">{tpl.subtitle}</div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          </div>
        </main>
      </div>
      {hasMounted && <AppUpdateModal />}
      {hasMounted && (
        <LiveVoiceModal
          open={isLiveVoiceModalOpen}
          onClose={() => {
            setIsLiveVoiceModalOpen(false);
            setIsListening(false);
          }}
          onTranscriptComplete={(transcriptText) => {
            setIsLiveVoiceModalOpen(false);
            setIsListening(false);

            if (transcriptText) {
              setPrompt((prev) => (prev ? `${prev} ${transcriptText}` : transcriptText));
              triggerToast('Voice transcript inserted into prompt!');
            }
          }}
        />
      )}
    </div>
  );
}
