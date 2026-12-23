import { useStore } from '@nanostores/react';
import * as RadixDialog from '@radix-ui/react-dialog';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookOpenText,
  Check,
  Copy,
  Download,
  FileCode2,
  HelpCircle,
  Image as ImageIcon,
  LayoutTemplate,
  ListChecks,
  Loader2,
  Plus,
  RefreshCw,
  Rocket,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  Redo2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'react-toastify';
import type { GuidePlatform } from '~/components/blog/PublishGuideSection';
import { BlogTemplatesAndLayoutsTab } from '~/components/blog/studio/BlogTemplatesAndLayoutsTab';
import { getApiKeysFromCookies } from '~/components/chat/APIKeyManager';
import { API_KEYS_UPDATED_EVENT } from '~/lib/api/apiKeys';
import {
  buildOfflineStarterDraft,
  buildOfflineStructuredBlock,
  generateBlogOutlineAndSeo,
  generateFullBlogArticle,
  generateSingleBlogSection,
  generateStructuredBlock,
  persistBlogLlmSelection,
  resolveActiveLlmConfig,
  rewriteBlogSection,
} from '~/lib/blog/blogAiService';
import {
  activeBlogDraftIdStore,
  BLOG_LANGUAGES,
  BLOG_LENGTH_OPTIONS,
  BLOG_TONES,
  blogDraftsStore,
  compileDraftToHtml,
  compileDraftToJson,
  compileDraftToMarkdown,
  computeArticleMetrics,
  createEmptyDraft,
  createId,
  CURATED_COVER_PRESETS,
  deleteBlogDraft,
  getDefaultCoverImage,
  initBlogDrafts,
  isDeterministicSeedCover,
  isRtlLanguage,
  isUploadedCoverImage,
  loadSavedBloggerSitePrefs,
  loadSavedWordPressSitePrefs,
  readCustomCoverImageFile,
  sanitizeCoverImageUrl,
  saveBloggerSitePrefs,
  saveWordPressSitePrefs,
  selectBlogDraft,
  slugifyTitle,
  upsertBlogDraft,
} from '~/lib/blog/blogDraftStore';
import {
  compileDraftToBloggerAtom,
  compileDraftToExternalPostHtml,
  compileDraftToWordPressWxr,
  publishDraftToBlogger,
  publishDraftToWordPress,
} from '~/lib/blog/blogExternalPublish';
import {
  checkImageEngineStatusDetail,
  generateBlogImage,
  getPreferredImageEngineMode,
  setPreferredImageEngineMode,
  type ImageEngineMode,
  type ImageEngineStatus,
} from '~/lib/blog/blogImageService';
import {
  buildDraftPatchFromTemplate,
  type ApplyTemplateOptions,
  type BlogPostTemplate,
} from '~/lib/blog/blogPostTemplates';
import { analyzeBlogSeo } from '~/lib/blog/blogSeoAnalyzer';
import {
  insertDraftIntoActiveBlogProject,
  inspectWorkspaceBlogStatus,
  launchNewBlogSiteWithDraft,
  scaffoldBlogRouteInActiveProject,
} from '~/lib/blog/blogSiteBridge';
import { PROVIDER_SETTINGS_UPDATED_EVENT, probeLocalProviderModels } from '~/lib/modules/llm/local-discovery';
import { providersStore } from '~/lib/stores/settings';
import { workbenchStore } from '~/lib/stores/workbench';
import type {
  BlogArticleBrief,
  BlogArticleDraft,
  BlogLanguage,
  BlogLength,
  BlogRewriteAction,
  BlogSection,
  BlogTone,
  BloggerLayoutId,
} from '~/types/blog';
import { PROVIDER_LIST } from '~/utils/constants';

const LazyBlogAnalyticsDashboard = lazy(() =>
  import('~/components/blog/BlogAnalyticsDashboard').then((mod) => ({ default: mod.BlogAnalyticsDashboard })),
);
const LazySeoAnalyzerPanel = lazy(() =>
  import('~/components/blog/SeoAnalyzerPanel').then((mod) => ({ default: mod.SeoAnalyzerPanel })),
);

const LazyBlogSeoPreviewTab = lazy(() => import('~/components/blog/studio/BlogSeoPreviewTab'));
const LazyBlogExternalPublishTab = lazy(() => import('~/components/blog/studio/BlogExternalPublishTab'));
const LazyBlogImagePickerModal = lazy(() => import('~/components/blog/studio/BlogImagePickerModal'));

function StudioTabLoadingFallback({ label }: { label: string }) {
  return (
    <div className="flex-1 flex items-center justify-center p-10 text-xs text-gray-400">
      <div className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#130F28] px-4 py-2.5">
        <Loader2 size={14} className="animate-spin text-purple-300" />
        <span>{label}</span>
      </div>
    </div>
  );
}

function parseConfiguredCustomModels(raw?: string): string[] {
  if (!raw || typeof raw !== 'string') {
    return [];
  }

  return raw
    .split(/[;,]/)
    .map((entry) => entry.trim().split(':')[0]?.trim() || '')
    .filter(Boolean);
}

interface BlogStudioModalProps {
  open: boolean;
  onClose: () => void;
  initialTopic?: string;
}

type StudioViewTab = 'editor' | 'templates' | 'seo-preview' | 'seo-analyzer' | 'dashboard' | 'external-publish';

export function BlogStudioModal({ open, onClose, initialTopic }: BlogStudioModalProps) {
  const navigate = useNavigate();
  const drafts = useStore(blogDraftsStore);
  const activeDraftId = useStore(activeBlogDraftIdStore);
  const workbenchFiles = useStore(workbenchStore.files);

  const [viewTab, setViewTab] = useState<StudioViewTab>('editor');
  const [keywordInput, setKeywordInput] = useState('');
  const [isGenerating, setIsGenerating] = useState<'full' | 'outline' | 'takeaways' | 'faq' | null>(null);
  const [rewritingSectionId, setRewritingSectionId] = useState<string | null>(null);
  const [customInstructionTarget, setCustomInstructionTarget] = useState<string | null>(null);
  const [customInstructionText, setCustomInstructionText] = useState('');
  const [generationProgress, setGenerationProgress] = useState<string | null>(null);
  const generationAbortRef = useRef<AbortController | null>(null);
  const [retryingSectionId, setRetryingSectionId] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [coverImageError, setCoverImageError] = useState(false);
  const [coverImageLoading, setCoverImageLoading] = useState(false);

  const [sectionImageLoadState, setSectionImageLoadState] = useState<Record<string, 'loading' | 'loaded' | 'error'>>(
    {},
  );

  const [coverUploadBusy, setCoverUploadBusy] = useState(false);
  const [coverUploadError, setCoverUploadError] = useState<string | null>(null);
  const coverFileInputRef = useRef<HTMLInputElement | null>(null);

  const [imagePickerTarget, setImagePickerTarget] = useState<
    { mode: 'cover' } | { mode: 'section'; sectionId: string; heading: string } | null
  >(null);

  const [autoCoverBusy, setAutoCoverBusy] = useState(false);
  const [autoFillImagesBusy, setAutoFillImagesBusy] = useState(false);
  const [sectionImageBusyId, setSectionImageBusyId] = useState<string | null>(null);
  const [imageEngineStatus, setImageEngineStatus] = useState<ImageEngineStatus>('standard');
  const [imageEngineProgress, setImageEngineProgress] = useState<number | undefined>(undefined);
  const [imageEngineEndpoint, setImageEngineEndpoint] = useState<string>('http://127.0.0.1:7865');
  const [imageEngineCheckedPath, setImageEngineCheckedPath] = useState<string | null | undefined>(undefined);
  const [imageEngineChecking, setImageEngineChecking] = useState<boolean>(false);
  const [imageEngineMode, setImageEngineMode] = useState<ImageEngineMode>(() => getPreferredImageEngineMode());
  const [copiedFormat, setCopiedFormat] = useState<'md' | 'html' | 'blogger-html' | null>(null);
  const [isPublishing, setIsPublishing] = useState(false);
  const [showNonBlogPrompt, setShowNonBlogPrompt] = useState(false);

  const [wpSiteUrl, setWpSiteUrl] = useState(() => loadSavedWordPressSitePrefs().siteUrl);
  const [wpUsername, setWpUsername] = useState(() => loadSavedWordPressSitePrefs().username);
  const [wpAppPassword, setWpAppPassword] = useState('');
  const [wpStatus, setWpStatus] = useState<'draft' | 'publish'>('draft');
  const [wpBusy, setWpBusy] = useState(false);
  const [wpError, setWpError] = useState<string | null>(null);
  const [wpPublishedLink, setWpPublishedLink] = useState<string | null>(null);

  const [bloggerBlogId, setBloggerBlogId] = useState(() => loadSavedBloggerSitePrefs().blogId);
  const [bloggerBlogName, setBloggerBlogName] = useState(() => loadSavedBloggerSitePrefs().blogName || '');
  const [bloggerLookupUrl, setBloggerLookupUrl] = useState(() => loadSavedBloggerSitePrefs().blogUrl || '');
  const [bloggerToken, setBloggerToken] = useState('');
  const [bloggerApiKey, setBloggerApiKey] = useState('');
  const [bloggerLabelsInput, setBloggerLabelsInput] = useState('');
  const [bloggerOAuthConfigured, setBloggerOAuthConfigured] = useState(false);
  const [bloggerOAuthUsingCustomCredentials, setBloggerOAuthUsingCustomCredentials] = useState(false);
  const [bloggerOAuthCallbackUrl, setBloggerOAuthCallbackUrl] = useState('');
  const [bloggerOAuthSetupOpen, setBloggerOAuthSetupOpen] = useState(false);
  const [bloggerClientIdInput, setBloggerClientIdInput] = useState('');
  const [bloggerClientSecretInput, setBloggerClientSecretInput] = useState('');
  const [bloggerOAuthConfigBusy, setBloggerOAuthConfigBusy] = useState(false);
  const [bloggerOAuthConnected, setBloggerOAuthConnected] = useState(false);
  const [bloggerHasRefreshToken, setBloggerHasRefreshToken] = useState(false);
  const [bloggerOAuthSessionExpired, setBloggerOAuthSessionExpired] = useState(false);
  const [bloggerHasServerApiKey, setBloggerHasServerApiKey] = useState(false);
  const [bloggerOAuthBlogs, setBloggerOAuthBlogs] = useState<Array<{ id: string; name: string; url: string }>>([]);
  const [bloggerOAuthBlogsError, setBloggerOAuthBlogsError] = useState<string | null>(null);
  const [bloggerOAuthBusy, setBloggerOAuthBusy] = useState(false);
  const [bloggerLookupBusy, setBloggerLookupBusy] = useState(false);
  const [bloggerPublishMode, setBloggerPublishMode] = useState<'draft' | 'publish' | 'schedule'>('draft');
  const [bloggerScheduledAt, setBloggerScheduledAt] = useState('');
  const [bloggerIncludeCover, setBloggerIncludeCover] = useState(true);
  const [bloggerPostAction, setBloggerPostAction] = useState<'create' | 'update'>('create');
  const [bloggerBusy, setBloggerBusy] = useState(false);
  const [bloggerError, setBloggerError] = useState<string | null>(null);
  const [bloggerPublishedUrl, setBloggerPublishedUrl] = useState<string | null>(null);

  const [guidePlatform, setGuidePlatform] = useState<GuidePlatform>('wordpress');
  const guideSectionRef = useRef<HTMLDivElement | null>(null);

  const initialLlm = useMemo(() => resolveActiveLlmConfig(), [open]);
  const [selectedProviderName, setSelectedProviderName] = useState(initialLlm.providerName);
  const [selectedModelName, setSelectedModelName] = useState(initialLlm.modelName);

  const [discoveredModels, setDiscoveredModels] = useState<Record<string, string[]>>({});
  const [isProbingModels, setIsProbingModels] = useState(false);
  const [modelProbeStatus, setModelProbeStatus] = useState<string | null>(null);
  const [quotaWarning, setQuotaWarning] = useState<string | null>(null);

  const [history, setHistory] = useState<BlogArticleDraft[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const isHistoryNavigatingRef = useRef(false);

  const [selectionToolbar, setSelectionToolbar] = useState<{
    sectionId: string;
    text: string;
    start: number;
    end: number;
  } | null>(null);

  const activeDraft = useMemo(() => {
    return drafts.find((item) => item.id === activeDraftId) || drafts[0] || createEmptyDraft();
  }, [drafts, activeDraftId]);

  const isRtl = useMemo(() => isRtlLanguage(activeDraft.language), [activeDraft.language]);

  const activeLlm = useMemo(
    () =>
      resolveActiveLlmConfig({
        providerName: selectedProviderName,
        modelName: selectedModelName,
      }),
    [selectedProviderName, selectedModelName, open],
  );

  const probeProviderModels = useCallback(async (providerName: string, probeOptions?: { force?: boolean }) => {
    setIsProbingModels(true);
    setModelProbeStatus(null);

    try {
      const allSettings = providersStore.get();
      const providerConfig = allSettings[providerName];
      const baseUrl = providerConfig?.settings?.baseUrl;

      const customModels = parseConfiguredCustomModels(
        providerConfig?.settings?.customModels || providerConfig?.settings?.OPENAI_LIKE_API_MODELS,
      );

      const apiKeys = typeof document !== 'undefined' ? getApiKeysFromCookies() : {};
      const isLocalProvider = providerName === 'Ollama' || providerName === 'LMStudio';

      const isCustomProvider = Boolean(
        providerConfig?.isCustom || providerConfig?.settings?.isCustom || providerName === 'OpenAILike',
      );
      const isConfiguredEnabledCloud = Boolean(
        providerConfig?.settings?.enabled &&
        (Boolean(apiKeys[providerName]?.trim()) || Boolean(providerConfig?.settings?.baseUrl?.trim())),
      );

      if (isLocalProvider) {
        const probed = await probeLocalProviderModels(providerName, baseUrl, 3000);
        const probedNames = probed.map((m) => m.name).filter(Boolean);
        const combined = Array.from(new Set([...probedNames, ...customModels]));

        setDiscoveredModels((prev) => ({
          ...prev,
          [providerName]: combined,
        }));

        if (combined.length > 0) {
          setModelProbeStatus(`${combined.length} installed model(s) detected locally`);
          setSelectedModelName((curr) => {
            const next = combined.includes(curr) ? curr : combined[0];
            persistBlogLlmSelection(providerName, next);

            return next;
          });
        } else {
          const defaultPort = providerName === 'Ollama' ? '11434' : '1234';
          setModelProbeStatus(
            `No models detected in ${providerName} (${baseUrl || `http://127.0.0.1:${defaultPort}`}). Make sure ${providerName} is running with downloaded models.`,
          );
        }
      } else if (isCustomProvider || isConfiguredEnabledCloud || probeOptions?.force) {
        const providerSettingMap: Record<string, any> = {};
        Object.keys(allSettings).forEach((k) => {
          providerSettingMap[k] = allSettings[k].settings;
        });

        const staticNames = (providerConfig?.staticModels || []).map((m) => m.name).filter(Boolean);

        try {
          const res = await fetch(`/api/models/${encodeURIComponent(providerName)}`, {
            headers: {
              'X-Api-Keys': JSON.stringify(apiKeys),
              'X-Provider-Settings': JSON.stringify(providerSettingMap),
            },
          });

          const contentType = res.headers.get('content-type') || '';

          if (res.ok && contentType.includes('application/json')) {
            const data = (await res.json()) as { modelList?: Array<{ name: string; provider?: string }> };

            const fetched = (data.modelList || [])
              .filter((m) => !m.provider || m.provider === providerName)
              .map((m) => m.name)
              .filter(Boolean);

            const combined = Array.from(new Set([...customModels, ...fetched, ...staticNames]));

            if (combined.length > 0) {
              setDiscoveredModels((prev) => ({
                ...prev,
                [providerName]: combined,
              }));
              setModelProbeStatus(
                `${combined.length} model(s) loaded for ${providerConfig?.settings?.displayName || providerConfig?.displayName || providerName}`,
              );
              setSelectedModelName((curr) => {
                const next = combined.includes(curr) ? curr : combined[0];
                persistBlogLlmSelection(providerName, next);

                return next;
              });
            } else {
              setModelProbeStatus(
                `No models found for ${providerName}. Check your Base URL, API key, or Custom Models.`,
              );
            }
          } else if (customModels.length > 0) {
            setDiscoveredModels((prev) => ({
              ...prev,
              [providerName]: customModels,
            }));
          }
        } catch {
          if (customModels.length > 0) {
            setDiscoveredModels((prev) => ({
              ...prev,
              [providerName]: customModels,
            }));
          }
        }
      } else if (customModels.length > 0) {
        setDiscoveredModels((prev) => ({
          ...prev,
          [providerName]: customModels,
        }));
      }
    } catch (err: any) {
      setModelProbeStatus(`Probe error: ${err?.message || 'Connection failed'}`);
    } finally {
      setIsProbingModels(false);
    }
  }, []);

  const allProviderSettings = useStore(providersStore);

  const providerList = useMemo(() => {
    const all = Object.values(allProviderSettings);
    const enabled = all.filter((p) => p.settings?.enabled);

    const list = (enabled.length > 0 ? enabled : all).map((p) => ({
      name: p.name,
      displayName: p.settings?.displayName || p.displayName || p.name,
      isCustom: Boolean(p.isCustom || p.settings?.isCustom),
      staticModels: p.staticModels || [],
    }));

    if (list.length > 0) {
      return list;
    }

    return PROVIDER_LIST.map((p) => ({
      name: p.name,
      displayName: p.displayName || p.name,
      isCustom: (p as { isCustom?: boolean }).isCustom || false,
      staticModels: p.staticModels || [],
    }));
  }, [allProviderSettings]);

  const availableModelsForProvider = useMemo(() => {
    const providerConfig = allProviderSettings[selectedProviderName];
    const dynamic = discoveredModels[selectedProviderName] || [];

    const customModels = parseConfiguredCustomModels(
      providerConfig?.settings?.customModels || providerConfig?.settings?.OPENAI_LIKE_API_MODELS,
    );

    const providerMeta = providerList.find((p) => p.name === selectedProviderName);
    const staticModelsFromConfig = providerConfig?.staticModels?.map((m) => m.name).filter(Boolean) || [];
    const staticModelsFromList = providerMeta?.staticModels?.map((m) => m.name).filter(Boolean) || [];

    const combined = Array.from(
      new Set([...dynamic, ...customModels, ...staticModelsFromConfig, ...staticModelsFromList]),
    );

    if (combined.length > 0) {
      return combined;
    }

    if (selectedProviderName === 'Ollama' || selectedProviderName === 'LMStudio') {
      return selectedModelName ? [selectedModelName] : [];
    }

    return selectedModelName ? [selectedModelName] : ['local-model'];
  }, [selectedProviderName, selectedModelName, discoveredModels, providerList, allProviderSettings]);

  useEffect(() => {
    if (!open || providerList.length === 0) {
      return;
    }

    if (!providerList.some((p) => p.name === selectedProviderName)) {
      const nextProvider = providerList[0];
      const nextConfig = allProviderSettings[nextProvider.name];

      const nextCustom = parseConfiguredCustomModels(
        nextConfig?.settings?.customModels || nextConfig?.settings?.OPENAI_LIKE_API_MODELS,
      );
      const nextFirst =
        discoveredModels[nextProvider.name]?.[0] ||
        nextCustom[0] ||
        nextConfig?.staticModels?.[0]?.name ||
        nextProvider.staticModels?.[0]?.name ||
        '';

      setSelectedProviderName(nextProvider.name);

      if (nextFirst) {
        setSelectedModelName(nextFirst);
        persistBlogLlmSelection(nextProvider.name, nextFirst);
      }

      void probeProviderModels(nextProvider.name);

      return;
    }

    if (availableModelsForProvider.length > 0 && !availableModelsForProvider.includes(selectedModelName)) {
      const nextModel = availableModelsForProvider[0];
      setSelectedModelName(nextModel);
      persistBlogLlmSelection(selectedProviderName, nextModel);
    }
  }, [
    open,
    providerList,
    selectedProviderName,
    selectedModelName,
    availableModelsForProvider,
    allProviderSettings,
    discoveredModels,
    probeProviderModels,
  ]);

  useEffect(() => {
    if (open) {
      const next = resolveActiveLlmConfig();
      setSelectedProviderName(next.providerName);
      setSelectedModelName(next.modelName);
      void probeProviderModels(next.providerName);
    }
  }, [open, probeProviderModels]);

  useEffect(() => {
    if (!open || typeof window === 'undefined') {
      return undefined;
    }

    const handleSettingsOrKeyChange = () => {
      void probeProviderModels(selectedProviderName);
    };

    window.addEventListener(PROVIDER_SETTINGS_UPDATED_EVENT, handleSettingsOrKeyChange);
    window.addEventListener(API_KEYS_UPDATED_EVENT, handleSettingsOrKeyChange);

    return () => {
      window.removeEventListener(PROVIDER_SETTINGS_UPDATED_EVENT, handleSettingsOrKeyChange);
      window.removeEventListener(API_KEYS_UPDATED_EVENT, handleSettingsOrKeyChange);
    };
  }, [open, selectedProviderName, probeProviderModels]);

  const metrics = useMemo(() => computeArticleMetrics(activeDraft), [activeDraft]);
  const seoAnalysis = useMemo(() => analyzeBlogSeo(activeDraft), [activeDraft]);

  const workspaceStatus = useMemo(() => inspectWorkspaceBlogStatus(workbenchFiles), [workbenchFiles]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const current = initBlogDrafts();
    const cleanedInitialTopic = initialTopic?.trim();

    if (cleanedInitialTopic && cleanedInitialTopic !== current.topic) {
      const fresh = createEmptyDraft({
        topic: cleanedInitialTopic,
        title: cleanedInitialTopic,
        slug: slugifyTitle(cleanedInitialTopic),
      });
      upsertBlogDraft(fresh);
    }

    setAiError(null);
    setShowNonBlogPrompt(false);
  }, [open, initialTopic]);

  const handleImageEngineModeChange = useCallback((nextMode: ImageEngineMode) => {
    const saved = setPreferredImageEngineMode(nextMode);
    setImageEngineMode(saved);
  }, []);

  const handleVerifyImageEngine = useCallback(async () => {
    if (imageEngineChecking) {
      return;
    }

    setImageEngineChecking(true);

    try {
      const detail = await checkImageEngineStatusDetail({ allowHttpProbe: true });
      setImageEngineStatus(detail.status);
      setImageEngineProgress(detail.progress);
      setImageEngineEndpoint(detail.endpoint);
      setImageEngineCheckedPath(detail.checkedPath);
    } finally {
      setImageEngineChecking(false);
    }
  }, [imageEngineChecking]);

  useEffect(() => {
    if (!open) {
      return undefined;
    }

    let cancelled = false;

    void checkImageEngineStatusDetail({ allowHttpProbe: false }).then((detail) => {
      if (!cancelled) {
        setImageEngineStatus(detail.status);
        setImageEngineProgress(detail.progress);
        setImageEngineEndpoint(detail.endpoint);
        setImageEngineCheckedPath(detail.checkedPath);
      }
    });

    const electronBridge =
      typeof window !== 'undefined'
        ? (
            window as Window & {
              imageEngine?: {
                onStatusChange?: (
                  cb: (info: { status: ImageEngineStatus; progress?: number; port?: number }) => void,
                ) => () => void;
              };
            }
          ).imageEngine
        : undefined;

    const unsubscribe = electronBridge?.onStatusChange?.((info) => {
      if (!cancelled && info?.status) {
        setImageEngineStatus(info.status);
        setImageEngineProgress(typeof info.progress === 'number' ? info.progress : undefined);

        if (typeof info.port === 'number') {
          setImageEngineEndpoint(`http://127.0.0.1:${info.port}`);
        }
      }
    });

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [open]);

  useEffect(() => {
    setCoverImageError(false);
  }, [activeDraft.coverImage, activeDraft.id]);

  useEffect(() => {
    if (activeDraft.publishedToBlogger?.postId && activeDraft.publishedToBlogger.blogId === bloggerBlogId.trim()) {
      setBloggerPostAction('update');
    } else {
      setBloggerPostAction('create');
    }
  }, [activeDraft.id, activeDraft.publishedToBlogger, bloggerBlogId]);

  const bloggerPopupRef = useRef<Window | null>(null);
  const bloggerPollTimerRef = useRef<number | null>(null);

  const stopBloggerPopupPoll = () => {
    if (bloggerPollTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearInterval(bloggerPollTimerRef.current);
      bloggerPollTimerRef.current = null;
    }
  };

  const fetchBloggerOAuthStatus = async (): Promise<{
    connected: boolean;
    blogsCount: number;
    sessionExpired: boolean;
  } | null> => {
    if (typeof fetch !== 'function') {
      return null;
    }

    try {
      const response = await fetch('/api/blog/blogger-oauth/status', {
        method: 'GET',
        credentials: 'include',
      });

      if (!response.ok) {
        return null;
      }

      const data = (await response.json().catch(() => ({}))) as {
        configured?: boolean;
        usingCustomCredentials?: boolean;
        hasApiKey?: boolean;
        callbackUrl?: string;
        connected?: boolean;
        hasRefreshToken?: boolean;
        sessionExpired?: boolean;
        blogs?: Array<{ id: string; name: string; url: string }>;
        blogsError?: string;
      };

      const isConnected = Boolean(data.connected);
      const isExpired = Boolean(data.sessionExpired) && !isConnected;

      setBloggerOAuthConfigured(Boolean(data.configured));
      setBloggerOAuthUsingCustomCredentials(Boolean(data.usingCustomCredentials));
      setBloggerHasServerApiKey(Boolean(data.hasApiKey));

      if (typeof data.callbackUrl === 'string' && data.callbackUrl) {
        setBloggerOAuthCallbackUrl(data.callbackUrl);
      }

      setBloggerOAuthConnected(isConnected);
      setBloggerHasRefreshToken(Boolean(data.hasRefreshToken));
      setBloggerOAuthSessionExpired(isExpired);

      const blogs = Array.isArray(data.blogs) ? data.blogs : [];
      setBloggerOAuthBlogs(blogs);
      setBloggerOAuthBlogsError(typeof data.blogsError === 'string' && data.blogsError ? data.blogsError : null);

      if (isConnected && blogs.length > 0) {
        const saved = loadSavedBloggerSitePrefs();

        const preferred =
          blogs.find((b) => b.id === saved.blogId) || blogs.find((b) => b.id === bloggerBlogId.trim()) || blogs[0];

        if (preferred) {
          setBloggerBlogId(preferred.id);
          setBloggerBlogName(preferred.name);
          setBloggerLookupUrl(preferred.url || '');
          saveBloggerSitePrefs({
            blogId: preferred.id,
            blogName: preferred.name,
            blogUrl: preferred.url,
          });
        }
      }

      return {
        connected: isConnected,
        blogsCount: blogs.length,
        sessionExpired: isExpired,
      };
    } catch {
      // Ignore background OAuth status fetch failures
      return null;
    }
  };

  useEffect(() => {
    if (open && viewTab === 'external-publish') {
      void fetchBloggerOAuthStatus();
    }
  }, [open, viewTab]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }

    const handleOAuthMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) {
        return;
      }

      const payload = event.data as { type?: string; error?: string } | null;

      if (!payload?.type) {
        return;
      }

      if (payload.type === 'BLOGGER_OAUTH_SUCCESS') {
        stopBloggerPopupPoll();
        setBloggerError(null);
        setBloggerOAuthBusy(false);
        void fetchBloggerOAuthStatus();
        toast.success('Connected Google Blogger account!');
      } else if (payload.type === 'BLOGGER_OAUTH_ERROR') {
        stopBloggerPopupPoll();
        setBloggerOAuthBusy(false);
        setBloggerError(payload.error || 'Google Blogger OAuth authorization failed.');
      }
    };

    window.addEventListener('message', handleOAuthMessage);

    return () => {
      window.removeEventListener('message', handleOAuthMessage);
      stopBloggerPopupPoll();
      generationAbortRef.current?.abort();
    };
  }, []);

  const handleConnectBloggerOAuth = async () => {
    setBloggerError(null);
    setBloggerOAuthBusy(true);

    try {
      const response = await fetch('/api/blog/blogger-oauth/url', {
        method: 'GET',
        credentials: 'include',
      });

      const data = (await response.json().catch(() => ({}))) as {
        configured?: boolean;
        callbackUrl?: string;
        url?: string;
        error?: string;
      };

      if (typeof data.callbackUrl === 'string' && data.callbackUrl) {
        setBloggerOAuthCallbackUrl(data.callbackUrl);
      }

      if (!response.ok || !data.url) {
        if (data.configured === false) {
          setBloggerOAuthSetupOpen(true);
        }

        setBloggerError(
          data.error ||
            'Google Blogger OAuth credentials are not configured yet. Enter your Client ID & Client Secret in OAuth App Setup above, or paste a 1-hour OAuth Access Token below.',
        );
        setBloggerOAuthBusy(false);

        return;
      }

      const popup = window.open(data.url, 'novabuilder-blogger-oauth', 'width=560,height=680');

      if (!popup) {
        setBloggerError('Browser blocked the Google sign-in popup. Allow popups for this site and try again.');
        setBloggerOAuthBusy(false);

        return;
      }

      bloggerPopupRef.current = popup;
      stopBloggerPopupPoll();
      bloggerPollTimerRef.current = window.setInterval(() => {
        if (!bloggerPopupRef.current || bloggerPopupRef.current.closed) {
          stopBloggerPopupPoll();
          setBloggerOAuthBusy(false);
          void fetchBloggerOAuthStatus();
        }
      }, 600);
    } catch (error) {
      setBloggerOAuthBusy(false);
      setBloggerError(error instanceof Error ? error.message : 'Could not initiate Google Blogger OAuth.');
    }
  };

  const saveBloggerOAuthConfigInternal = async (): Promise<boolean> => {
    const cleanClientId = bloggerClientIdInput.trim();
    const cleanClientSecret = bloggerClientSecretInput.trim();

    if (!cleanClientId || !cleanClientSecret) {
      setBloggerError('Enter both your Google OAuth Client ID and Client Secret before saving.');

      return false;
    }

    if (/\s/.test(cleanClientId) || /\s/.test(cleanClientSecret)) {
      setBloggerError('Google OAuth Client ID and Client Secret cannot contain spaces.');

      return false;
    }

    setBloggerError(null);
    setBloggerOAuthConfigBusy(true);

    try {
      const response = await fetch('/api/blog/blogger-oauth/config', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: cleanClientId,
          clientSecret: cleanClientSecret,
          apiKey: bloggerApiKey.trim() || undefined,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        configured?: boolean;
        usingCustomCredentials?: boolean;
        hasApiKey?: boolean;
        callbackUrl?: string;
        error?: string;
      };

      if (!response.ok) {
        setBloggerError(data.error || 'Could not save Google Blogger OAuth credentials.');

        return false;
      }

      setBloggerOAuthConfigured(Boolean(data.configured));
      setBloggerOAuthUsingCustomCredentials(Boolean(data.usingCustomCredentials));
      setBloggerHasServerApiKey(Boolean(data.hasApiKey));
      setBloggerOAuthSessionExpired(false);

      if (typeof data.callbackUrl === 'string' && data.callbackUrl) {
        setBloggerOAuthCallbackUrl(data.callbackUrl);
      }

      setBloggerClientSecretInput('');
      setBloggerOAuthSetupOpen(false);

      return true;
    } catch (error) {
      setBloggerError(error instanceof Error ? error.message : 'Failed to save Google Blogger OAuth credentials.');

      return false;
    } finally {
      setBloggerOAuthConfigBusy(false);
    }
  };

  const handleSaveBloggerOAuthConfig = async () => {
    const saved = await saveBloggerOAuthConfigInternal();

    if (saved) {
      toast.success('Saved Google Blogger OAuth credentials! Click Connect Google Blogger to authorize.');
    }
  };

  const handleSaveAndConnectBloggerOAuth = async () => {
    const saved = await saveBloggerOAuthConfigInternal();

    if (saved) {
      await handleConnectBloggerOAuth();
    }
  };

  const handleRefreshBloggerOAuthStatus = async () => {
    setBloggerError(null);
    setBloggerOAuthBusy(true);

    try {
      const status = await fetchBloggerOAuthStatus();

      if (!status) {
        toast.info('Could not refresh Blogger status right now.');
      } else if (status.connected) {
        toast.success(
          status.blogsCount > 0
            ? `Refreshed Blogger account (${status.blogsCount} blog${status.blogsCount === 1 ? '' : 's'} found).`
            : 'Connected to Google Blogger, but no blogs were returned for this account yet.',
        );
      } else if (status.sessionExpired) {
        toast.warn('Your Google Blogger session expired. Click Connect Google Blogger to sign in again.');
      } else {
        toast.info('Not signed in to Google Blogger yet.');
      }
    } finally {
      setBloggerOAuthBusy(false);
    }
  };

  const handleClearBloggerOAuthConfig = async () => {
    setBloggerError(null);
    setBloggerOAuthConfigBusy(true);

    try {
      const response = await fetch('/api/blog/blogger-oauth/config', {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = (await response.json().catch(() => ({}))) as {
        configured?: boolean;
        usingCustomCredentials?: boolean;
        hasApiKey?: boolean;
        callbackUrl?: string;
      };

      setBloggerOAuthConfigured(Boolean(data.configured));
      setBloggerOAuthUsingCustomCredentials(Boolean(data.usingCustomCredentials));
      setBloggerHasServerApiKey(Boolean(data.hasApiKey));

      if (typeof data.callbackUrl === 'string' && data.callbackUrl) {
        setBloggerOAuthCallbackUrl(data.callbackUrl);
      }

      setBloggerOAuthConnected(false);
      setBloggerHasRefreshToken(false);
      setBloggerOAuthSessionExpired(false);
      setBloggerOAuthBlogs([]);
      setBloggerOAuthBlogsError(null);
      setBloggerClientIdInput('');
      setBloggerClientSecretInput('');
      toast.info('Cleared saved Blogger OAuth credentials.');
    } catch (error) {
      setBloggerError(error instanceof Error ? error.message : 'Failed to clear Blogger OAuth credentials.');
    } finally {
      setBloggerOAuthConfigBusy(false);
    }
  };

  const handleDisconnectBloggerOAuth = async () => {
    setBloggerError(null);
    setBloggerOAuthBusy(true);

    try {
      await fetch('/api/blog/blogger-oauth/disconnect', {
        method: 'POST',
        credentials: 'include',
      });
      setBloggerOAuthConnected(false);
      setBloggerHasRefreshToken(false);
      setBloggerOAuthSessionExpired(false);
      setBloggerOAuthBlogs([]);
      setBloggerOAuthBlogsError(null);
      toast.info('Disconnected Google Blogger account.');
    } catch (error) {
      setBloggerError(error instanceof Error ? error.message : 'Failed to disconnect Google Blogger.');
    } finally {
      setBloggerOAuthBusy(false);
    }
  };

  const handleLookupBloggerByUrl = async () => {
    const cleanUrl = bloggerLookupUrl.trim();

    if (!cleanUrl) {
      setBloggerError(
        'Enter your public Blogger URL (for example, https://yourblog.blogspot.com) to look up its Blog ID.',
      );
      return;
    }

    setBloggerError(null);
    setBloggerLookupBusy(true);

    try {
      const hasInlineCreds = Boolean(bloggerApiKey.trim() || bloggerToken.trim());

      const response = hasInlineCreds
        ? await fetch('/api/blog/blogger-lookup', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              url: cleanUrl,
              apiKey: bloggerApiKey.trim() || undefined,
              accessToken: bloggerToken.trim() || undefined,
            }),
          })
        : await fetch(`/api/blog/blogger-lookup?url=${encodeURIComponent(cleanUrl)}`, {
            method: 'GET',
            credentials: 'include',
          });
      const data = (await response.json().catch(() => ({}))) as {
        id?: string;
        name?: string;
        url?: string;
        error?: string;
      };

      if (!response.ok || !data.id) {
        setBloggerError(data.error || `Could not find a Blogger site at ${cleanUrl}.`);
        return;
      }

      setBloggerBlogId(data.id);
      setBloggerBlogName(data.name || 'Blogger Site');
      setBloggerLookupUrl(data.url || cleanUrl);
      saveBloggerSitePrefs({
        blogId: data.id,
        blogName: data.name || 'Blogger Site',
        blogUrl: data.url || cleanUrl,
      });
      toast.success(`Found Blogger site "${data.name || data.id}"!`);
    } catch (error) {
      setBloggerError(error instanceof Error ? error.message : 'Blogger URL lookup failed.');
    } finally {
      setBloggerLookupBusy(false);
    }
  };

  useEffect(() => {
    if (activeDraft?.id && (history.length === 0 || history[historyIndex]?.id !== activeDraft.id)) {
      setHistory([activeDraft]);
      setHistoryIndex(0);
    }
  }, [activeDraft?.id]);

  useEffect(() => {
    const handleQuota = (e: Event) => {
      const detail = (e as CustomEvent)?.detail?.message || 'Storage quota exceeded. Draft kept in memory only.';
      setQuotaWarning(detail);
      toast.warn(detail, { autoClose: 5000 });
    };

    window.addEventListener('novabuilder:storage-quota-exceeded', handleQuota);

    return () => window.removeEventListener('novabuilder:storage-quota-exceeded', handleQuota);
  }, []);

  const updateActiveDraft = (patch: Partial<BlogArticleDraft>) => {
    const updated = {
      ...activeDraft,
      ...patch,
    };

    if (!isHistoryNavigatingRef.current) {
      setHistory((prev) => {
        const nextSlice = prev.slice(0, historyIndex + 1);
        return [...nextSlice, updated].slice(-50);
      });
      setHistoryIndex((prev) => Math.min(prev + 1, 49));
    }

    upsertBlogDraft(updated);
  };

  const handleUndo = () => {
    if (historyIndex > 0) {
      isHistoryNavigatingRef.current = true;

      const prev = history[historyIndex - 1];
      setHistoryIndex(historyIndex - 1);
      upsertBlogDraft(prev);
      setTimeout(() => {
        isHistoryNavigatingRef.current = false;
      }, 50);
    }
  };

  const handleRedo = () => {
    if (historyIndex < history.length - 1) {
      isHistoryNavigatingRef.current = true;

      const next = history[historyIndex + 1];
      setHistoryIndex(historyIndex + 1);
      upsertBlogDraft(next);
      setTimeout(() => {
        isHistoryNavigatingRef.current = false;
      }, 50);
    }
  };

  const buildBriefFromDraft = (): BlogArticleBrief => ({
    topic: activeDraft.topic.trim() || activeDraft.title.trim(),
    language: activeDraft.language,
    audience: activeDraft.audience.trim() || 'Founders, developers, and creators',
    tone: activeDraft.tone,
    targetLength: activeDraft.targetLength,
    category: activeDraft.category.trim() || 'Guides',
    author: activeDraft.author.trim() || 'NovaBuilder Editorial',
    keywords: activeDraft.keywords,
  });

  const handleAddKeyword = () => {
    const clean = keywordInput.trim();

    if (!clean) {
      return;
    }

    const split = clean
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);

    const nextKeywords = Array.from(new Set([...activeDraft.keywords, ...split]));
    updateActiveDraft({ keywords: nextKeywords });
    setKeywordInput('');
  };

  const handleRemoveKeyword = (keyword: string) => {
    updateActiveDraft({
      keywords: activeDraft.keywords.filter((item) => item !== keyword),
    });
  };

  const handleGenerateOutline = async () => {
    const brief = buildBriefFromDraft();

    if (!brief.topic) {
      toast.info('Enter a blog topic first to generate an outline.');
      return;
    }

    setAiError(null);
    setIsGenerating('outline');

    try {
      const generated = await generateBlogOutlineAndSeo(brief, {
        providerName: selectedProviderName,
        modelName: selectedModelName,
      });
      const keepCustomCover =
        Boolean(activeDraft.coverImage.trim()) && !isDeterministicSeedCover(activeDraft.coverImage);
      updateActiveDraft({
        ...generated,
        coverImage: keepCustomCover ? activeDraft.coverImage : generated.coverImage,
        topic: brief.topic,
      });
      toast.success('Generated SEO outline, title ideas, and meta tags.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to generate outline.';
      setAiError(message);
    } finally {
      setIsGenerating(null);
    }
  };

  const handleCancelGeneration = () => {
    generationAbortRef.current?.abort();
    generationAbortRef.current = null;
  };

  const handleGenerateFullArticle = async () => {
    const brief = buildBriefFromDraft();

    if (!brief.topic) {
      toast.info('Enter a blog topic first to write a full article.');
      return;
    }

    generationAbortRef.current?.abort();

    const controller = new AbortController();
    generationAbortRef.current = controller;

    const targetDraftId = activeDraft.id;

    const applyPatchSafely = (patch: Partial<BlogArticleDraft>) => {
      const latest = blogDraftsStore.get().find((d) => d.id === targetDraftId) || activeDraft;
      const keepCustomCover = Boolean(latest.coverImage.trim()) && !isDeterministicSeedCover(latest.coverImage);
      upsertBlogDraft({
        ...latest,
        ...patch,
        coverImage: keepCustomCover ? latest.coverImage : (patch.coverImage ?? latest.coverImage),
        topic: brief.topic,
      });
    };

    setAiError(null);
    setIsGenerating('full');
    setGenerationProgress('Generating article outline & SEO metadata...');

    try {
      const generated = await generateFullBlogArticle(brief, activeDraft.sections, {
        providerName: selectedProviderName,
        modelName: selectedModelName,
        signal: controller.signal,
        onProgress: (progress) => setGenerationProgress(progress.message),
        onOutlineReady: (outlineSnapshot) => applyPatchSafely(outlineSnapshot),
        onSectionGenerated: (_idx, partialSnapshot) => applyPatchSafely(partialSnapshot),
      });

      applyPatchSafely(generated);
      setViewTab('editor');

      const failedCount = (generated.sections || []).filter((s) => Boolean(s.generationError)).length;

      if (failedCount > 0) {
        toast.warning(`Generated article with ${failedCount} section(s) needing retry.`);
      } else {
        toast.success('Full SEO blog article generated.');
      }
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        toast.info('Article generation stopped — completed sections were preserved.');
      } else {
        const message = error instanceof Error ? error.message : 'Failed to generate article.';
        setAiError(message);
      }
    } finally {
      if (generationAbortRef.current === controller) {
        generationAbortRef.current = null;
      }

      setGenerationProgress(null);
      setIsGenerating(null);
    }
  };

  const handleRetryFailedSection = async (section: BlogSection, index: number) => {
    setAiError(null);
    setRetryingSectionId(section.id);

    const targetDraftId = activeDraft.id;
    const brief = buildBriefFromDraft();

    try {
      const regenerated = await generateSingleBlogSection(
        brief,
        {
          articleTitle: activeDraft.title || brief.topic || 'Untitled Blog Article',
          keywords: activeDraft.keywords,
          sections: activeDraft.sections,
          sectionIndex: index,
        },
        {
          providerName: selectedProviderName,
          modelName: selectedModelName,
        },
      );

      const latest = blogDraftsStore.get().find((d) => d.id === targetDraftId) || activeDraft;
      upsertBlogDraft({
        ...latest,
        sections: latest.sections.map((item) =>
          item.id === section.id
            ? {
                ...item,
                heading: regenerated.heading,
                body: regenerated.body,
                generationError: undefined,
              }
            : item,
        ),
      });
      toast.success(`Regenerated section "${regenerated.heading}".`);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Section retry failed.';
      const latest = blogDraftsStore.get().find((d) => d.id === targetDraftId) || activeDraft;
      upsertBlogDraft({
        ...latest,
        sections: latest.sections.map((item) =>
          item.id === section.id ? { ...item, generationError: message } : item,
        ),
      });
    } finally {
      setRetryingSectionId(null);
    }
  };

  const handleUseOfflineStarter = () => {
    const brief = buildBriefFromDraft();

    const starter = buildOfflineStarterDraft({
      ...brief,
      topic: brief.topic || 'Modern Product Engineering Workflow',
    });

    const keepCustomCover = Boolean(activeDraft.coverImage.trim()) && !isDeterministicSeedCover(activeDraft.coverImage);

    upsertBlogDraft({
      ...starter,
      id: activeDraft.id,
      coverImage: keepCustomCover ? activeDraft.coverImage : starter.coverImage,
      publishedToProject: activeDraft.publishedToProject,
    });
    setAiError(null);
    toast.success('Created a structured article starter you can edit and publish.');
  };

  const handleAppendStructuredBlock = async (blockType: 'takeaways' | 'faq') => {
    setAiError(null);
    setIsGenerating(blockType);

    try {
      const block = await generateStructuredBlock(activeDraft, blockType, {
        providerName: selectedProviderName,
        modelName: selectedModelName,
      });
      updateActiveDraft({
        sections: [...activeDraft.sections, block],
      });
      toast.success(blockType === 'takeaways' ? 'Added Key Takeaways section.' : 'Added SEO FAQ section.');
    } catch {
      const fallbackBlock = buildOfflineStructuredBlock(activeDraft, blockType);
      updateActiveDraft({
        sections: [...activeDraft.sections, fallbackBlock],
      });
      toast.info(
        blockType === 'takeaways' ? 'Added structured Key Takeaways template.' : 'Added structured FAQ template.',
      );
    } finally {
      setIsGenerating(null);
    }
  };

  const handleRewriteSection = async (section: BlogSection, action: BlogRewriteAction, customInstruction?: string) => {
    setAiError(null);
    setRewritingSectionId(section.id);

    try {
      const rewritten = await rewriteBlogSection(activeDraft, section, action, customInstruction, {
        providerName: selectedProviderName,
        modelName: selectedModelName,
      });
      updateActiveDraft({
        sections: activeDraft.sections.map((item) =>
          item.id === section.id
            ? {
                ...item,
                heading: rewritten.heading,
                body: rewritten.body,
                generationError: undefined,
              }
            : item,
        ),
      });
      setCustomInstructionTarget(null);
      setCustomInstructionText('');
      toast.success('Updated section with AI.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to rewrite section.';
      setAiError(message);
    } finally {
      setRewritingSectionId(null);
    }
  };

  const handleApplyTemplate = (template: BlogPostTemplate, options: ApplyTemplateOptions) => {
    const patch = buildDraftPatchFromTemplate(template, activeDraft, options);
    updateActiveDraft(patch);
    setCoverImageError(false);
    setAiError(null);
    toast.success(`Applied "${template.name}" template.`);
  };

  const handleAddBlankSection = () => {
    const nextSection: BlogSection = {
      id: createId('sec'),
      heading: `New Section ${activeDraft.sections.length + 1}`,
      body: '',
      kind: 'standard',
    };
    updateActiveDraft({
      sections: [...activeDraft.sections, nextSection],
    });
  };

  const handleUpdateSection = (id: string, patch: Partial<BlogSection>) => {
    updateActiveDraft({
      sections: activeDraft.sections.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    });
  };

  const handleMoveSection = (index: number, direction: -1 | 1) => {
    const nextIndex = index + direction;

    if (nextIndex < 0 || nextIndex >= activeDraft.sections.length) {
      return;
    }

    const updated = [...activeDraft.sections];
    const [removed] = updated.splice(index, 1);
    updated.splice(nextIndex, 0, removed);
    updateActiveDraft({ sections: updated });
  };

  const handleDeleteSection = (id: string) => {
    updateActiveDraft({
      sections: activeDraft.sections.filter((item) => item.id !== id),
    });
  };

  const handleCopy = async (format: 'md' | 'html' | 'blogger-html') => {
    const content =
      format === 'md'
        ? compileDraftToMarkdown(activeDraft)
        : format === 'blogger-html'
          ? compileDraftToExternalPostHtml(activeDraft, true)
          : compileDraftToHtml(activeDraft);

    try {
      await navigator.clipboard.writeText(content);
      setCopiedFormat(format);
      toast.success(
        format === 'md'
          ? 'Copied Markdown to clipboard.'
          : format === 'blogger-html'
            ? 'Copied Blogger-ready HTML to clipboard.'
            : 'Copied HTML to clipboard.',
      );
      setTimeout(() => setCopiedFormat(null), 1800);
    } catch {
      toast.error('Clipboard access is unavailable in this browser context.');
    }
  };

  const triggerTextFileDownload = (filename: string, mimeType: string, content: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleDownloadMarkdown = () => {
    const content = compileDraftToMarkdown(activeDraft);
    triggerTextFileDownload(
      `${slugifyTitle(activeDraft.slug || activeDraft.title)}.md`,
      'text/markdown;charset=utf-8',
      content,
    );
  };

  const handleDownloadHtml = () => {
    const html = compileDraftToHtml(activeDraft);
    triggerTextFileDownload(
      `${slugifyTitle(activeDraft.slug || activeDraft.title)}.html`,
      'text/html;charset=utf-8',
      html,
    );
    toast.success('Downloaded standalone HTML file.');
  };

  const handleDownloadJson = () => {
    const json = compileDraftToJson(activeDraft);
    triggerTextFileDownload(
      `${slugifyTitle(activeDraft.slug || activeDraft.title)}.json`,
      'application/json;charset=utf-8',
      json,
    );
    toast.success('Downloaded draft JSON file.');
  };

  const handleSelectionAction = async (action: 'Rewrite' | 'Simplify' | 'Fix Grammar' | 'Humanize') => {
    if (!selectionToolbar) {
      return;
    }

    const { sectionId, text, start, end } = selectionToolbar;
    const sec = activeDraft.sections.find((s) => s.id === sectionId);

    if (!sec) {
      return;
    }

    setRewritingSectionId(sectionId);

    try {
      const instruction =
        action === 'Rewrite'
          ? `Rewrite this selected passage with high punch and natural flow: "${text}"`
          : action === 'Simplify'
            ? `Simplify this passage to be clear, direct, and easy to read: "${text}"`
            : action === 'Fix Grammar'
              ? `Fix grammatical errors, awkward phrasing, and flow in this text: "${text}"`
              : `Humanize this text so it sounds warm, authentic, natural, and conversational: "${text}"`;

      const customInstruction = `${instruction}

Output ONLY the revised snippet text inside "body". Do not wrap in quotes or add preamble.`;

      const rewritten = await rewriteBlogSection(
        activeDraft,
        { ...sec, body: text },
        'custom',
        customInstruction,
        activeLlm,
      );

      const cleaned = rewritten.body.trim();

      if (cleaned) {
        const nextBody = sec.body.substring(0, start) + cleaned + sec.body.substring(end);
        handleUpdateSection(sectionId, { body: nextBody });
        toast.success(`Applied AI ${action} to selection.`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI selection polish failed.';
      setAiError(message);
    } finally {
      setRewritingSectionId(null);
      setSelectionToolbar(null);
    }
  };

  const handleDownloadWordPressXml = () => {
    const xml = compileDraftToWordPressWxr(activeDraft);
    triggerTextFileDownload(
      `${slugifyTitle(activeDraft.slug || activeDraft.title)}-wordpress.xml`,
      'application/xml;charset=utf-8',
      xml,
    );
    toast.success('Downloaded WordPress WXR XML import file.');
  };

  const handleDownloadBloggerXml = () => {
    const xml = compileDraftToBloggerAtom(activeDraft);
    triggerTextFileDownload(
      `${slugifyTitle(activeDraft.slug || activeDraft.title)}-blogger.xml`,
      'application/atom+xml;charset=utf-8',
      xml,
    );
    toast.success('Downloaded Blogger Atom XML import file.');
  };

  const handlePublishWordPress = async () => {
    setWpError(null);
    setWpPublishedLink(null);
    setWpBusy(true);
    saveWordPressSitePrefs({ siteUrl: wpSiteUrl, username: wpUsername });

    try {
      const result = await publishDraftToWordPress(activeDraft, {
        siteUrl: wpSiteUrl,
        username: wpUsername,
        applicationPassword: wpAppPassword,
        status: wpStatus,
      });
      setWpPublishedLink(result.link);
      toast.success(wpStatus === 'publish' ? 'Published post live on WordPress!' : 'Saved post draft on WordPress!');
    } catch (error) {
      setWpError(error instanceof Error ? error.message : 'WordPress publish failed.');
    } finally {
      setWpBusy(false);
    }
  };

  const handlePublishBlogger = async () => {
    setBloggerError(null);
    setBloggerPublishedUrl(null);

    const trimmedBlogId = bloggerBlogId.trim();

    if (!trimmedBlogId) {
      setBloggerError(
        'Enter your numeric Blogger Blog ID, look up your blog URL, or connect Google Blogger before publishing.',
      );
      return;
    }

    const hasManualToken = Boolean(bloggerToken.trim());
    const hasManualApiKey = Boolean(bloggerApiKey.trim());

    if (!bloggerOAuthConnected && !hasManualToken) {
      if (hasManualApiKey || bloggerHasServerApiKey) {
        setBloggerError(
          'Creating or updating Blogger posts requires connecting Google Blogger OAuth or pasting an OAuth Access Token (an API Key alone is read-only).',
        );
      } else {
        setBloggerError('Connect Google Blogger via OAuth or enter a Google OAuth Access Token before publishing.');
      }

      return;
    }

    let scheduledIso: string | undefined;

    if (bloggerPublishMode === 'schedule') {
      if (!bloggerScheduledAt.trim()) {
        setBloggerError('Choose a future date and time to schedule your Blogger post.');
        return;
      }

      const parsedSchedule = new Date(bloggerScheduledAt);

      if (Number.isNaN(parsedSchedule.getTime())) {
        setBloggerError('Enter a valid date and time to schedule your Blogger post.');
        return;
      }

      scheduledIso = parsedSchedule.toISOString();
    }

    setBloggerBusy(true);
    saveBloggerSitePrefs({
      blogId: trimmedBlogId,
      blogName: bloggerBlogName,
      blogUrl: bloggerLookupUrl.trim() || undefined,
    });

    const manualLabels = bloggerLabelsInput
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);

    const parsedLabels = Array.from(
      new Set(
        (manualLabels.length > 0 ? manualLabels : [activeDraft.category, ...activeDraft.keywords])
          .map((item) => item.trim())
          .filter(Boolean),
      ),
    );

    const existingPostId =
      bloggerPostAction === 'update' && activeDraft.publishedToBlogger?.blogId === bloggerBlogId.trim()
        ? activeDraft.publishedToBlogger.postId
        : undefined;

    try {
      const result = await publishDraftToBlogger(activeDraft, {
        blogId: bloggerBlogId,
        postId: existingPostId,
        accessToken: bloggerToken.trim() || undefined,
        apiKey: bloggerApiKey.trim() || undefined,
        isDraft: bloggerPublishMode === 'draft',
        scheduledAt: scheduledIso,
        labels: parsedLabels,
        includeCoverImage: bloggerIncludeCover,
      });

      updateActiveDraft({
        publishedToBlogger: {
          blogId: bloggerBlogId.trim(),
          postId: result.id,
          url: result.url,
          status: result.status,
          publishedAt: new Date().toISOString(),
        },
      });
      setBloggerPublishedUrl(result.url);

      const normalizedStatus = (result.status || '').toUpperCase();
      toast.success(
        result.updatedExisting
          ? `Updated post on Blogger (${normalizedStatus === 'DRAFT' ? 'Draft' : normalizedStatus === 'SCHEDULED' ? 'Scheduled' : 'Live'})!`
          : normalizedStatus === 'DRAFT'
            ? 'Saved post draft on Blogger!'
            : normalizedStatus === 'SCHEDULED'
              ? 'Scheduled post on Blogger!'
              : 'Published post live on Blogger!',
      );
    } catch (error) {
      setBloggerError(error instanceof Error ? error.message : 'Blogger publish failed.');
    } finally {
      setBloggerBusy(false);
    }
  };

  const handleInsertIntoCurrentBlog = async () => {
    setIsPublishing(true);

    try {
      const result = await insertDraftIntoActiveBlogProject(activeDraft);
      updateActiveDraft({
        publishedToProject: {
          slug: result.slug,
          targetPath: result.targetPath,
          publishedAt: new Date().toISOString(),
          mode: 'active-project',
        },
      });
      setShowNonBlogPrompt(false);
      toast.success(
        result.updatedExisting
          ? `Updated existing post "/${result.slug}" in ${result.targetPath}.`
          : `Inserted post "/${result.slug}" into ${result.targetPath}.`,
      );
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to insert article into project.');
    } finally {
      setIsPublishing(false);
    }
  };

  const handleScaffoldBlogRoute = async () => {
    setIsPublishing(true);

    try {
      const result = await scaffoldBlogRouteInActiveProject(activeDraft);
      updateActiveDraft({
        publishedToProject: {
          slug: result.slug,
          targetPath: result.targetPath,
          publishedAt: new Date().toISOString(),
          mode: 'scaffolded-blog-route',
        },
      });
      setShowNonBlogPrompt(false);
      toast.success(`Scaffolded /blog.html and src/data/blogPosts.ts with "/${result.slug}".`);
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to scaffold blog route.');
    } finally {
      setIsPublishing(false);
    }
  };

  const handleLaunchNewBlogSite = async () => {
    setIsPublishing(true);

    try {
      const result = await launchNewBlogSiteWithDraft(activeDraft, (to) => navigate(to));
      updateActiveDraft({
        publishedToProject: {
          chatId: result.chatId,
          slug: result.slug,
          targetPath: result.targetPath,
          publishedAt: new Date().toISOString(),
          mode: 'new-blog-site',
        },
      });
      setShowNonBlogPrompt(false);
      toast.success(`Launched Editorial Blog site with "${activeDraft.title}".`);
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to create blog site project.');
    } finally {
      setIsPublishing(false);
    }
  };

  const handlePrimaryInsertClick = () => {
    if (!activeDraft.title.trim()) {
      toast.info('Add an article title before publishing.');
      return;
    }

    if (workspaceStatus === 'empty') {
      void handleLaunchNewBlogSite();
      return;
    }

    if (workspaceStatus === 'blog-project') {
      void handleInsertIntoCurrentBlog();
      return;
    }

    setShowNonBlogPrompt(true);
  };

  const handleNewDraft = () => {
    const next = createEmptyDraft();
    upsertBlogDraft(next);
    setViewTab('editor');
    setAiError(null);
  };

  const handleDeleteCurrentDraft = () => {
    deleteBlogDraft(activeDraft.id);
    toast.info('Draft removed.');
  };

  const handleCoverFileSelect = async (file: File | null | undefined) => {
    if (!file) {
      return;
    }

    setCoverUploadError(null);
    setCoverImageError(false);
    setCoverUploadBusy(true);

    try {
      const dataUrl = await readCustomCoverImageFile(file);
      updateActiveDraft({ coverImage: dataUrl });
      toast.success('Custom cover image added.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not load custom image.';
      setCoverUploadError(message);
    } finally {
      setCoverUploadBusy(false);

      if (coverFileInputRef.current) {
        coverFileInputRef.current.value = '';
      }
    }
  };

  const handleAutoCoverImage = async () => {
    const query = activeDraft.title.trim() || activeDraft.topic.trim() || 'Modern Editorial Guide';
    const articleSlug = activeDraft.slug || slugifyTitle(activeDraft.title || activeDraft.topic || 'article');
    setAutoCoverBusy(true);
    setCoverUploadError(null);
    setCoverImageError(false);
    setCoverImageLoading(true);

    try {
      const result = await generateBlogImage({
        prompt: query,
        slug: articleSlug,
        style: 'editorial-photo',
        mode: 'cover',
        engineMode: imageEngineMode,
        category: activeDraft.category,
        saveToProject: true,
      });

      if (result.source === 'local-engine') {
        setImageEngineStatus('ready');
      }

      updateActiveDraft({ coverImage: result.dataUrl });
      setCoverImageLoading(false);
      toast.success(result.savedPath ? `Cover saved to ${result.savedPath}` : 'Cover image generated instantly.');
    } catch (error) {
      setCoverImageLoading(false);
      setCoverImageError(true);
      toast.error(error instanceof Error ? error.message : 'Failed to generate cover image.');
    } finally {
      setAutoCoverBusy(false);
    }
  };

  const handleAutoSectionImage = async (section: BlogSection) => {
    const query = section.heading.trim() || activeDraft.title.trim() || activeDraft.topic.trim() || 'Section Visual';
    const articleSlug = activeDraft.slug || slugifyTitle(activeDraft.title || activeDraft.topic || 'article');
    const secIdx = Math.max(1, activeDraft.sections.findIndex((item) => item.id === section.id) + 1);

    setSectionImageBusyId(section.id);
    setSectionImageLoadState((prev) => ({ ...prev, [section.id]: 'loading' }));

    try {
      const result = await generateBlogImage({
        prompt: query,
        slug: articleSlug,
        style: 'editorial-photo',
        mode: 'section',
        engineMode: imageEngineMode,
        sectionIndex: secIdx,
        category: activeDraft.category,
        saveToProject: true,
      });

      if (result.source === 'local-engine') {
        setImageEngineStatus('ready');
      }

      handleUpdateSection(section.id, {
        imageUrl: result.dataUrl,
        imageCaption: section.imageCaption?.trim() || result.caption,
      });
      setSectionImageLoadState((prev) => ({ ...prev, [section.id]: 'loaded' }));
      toast.success(result.savedPath ? `Section image saved to ${result.savedPath}` : 'Section image generated.');
    } catch (error) {
      setSectionImageLoadState((prev) => ({ ...prev, [section.id]: 'error' }));
      toast.error(error instanceof Error ? error.message : 'Failed to generate section image.');
    } finally {
      setSectionImageBusyId(null);
    }
  };

  const handleAutoFillArticleImages = async () => {
    if (autoFillImagesBusy) {
      return;
    }

    const articleSlug = activeDraft.slug || slugifyTitle(activeDraft.title || activeDraft.topic || 'article');
    setAutoFillImagesBusy(true);
    setCoverUploadError(null);

    try {
      let nextCover = activeDraft.coverImage;
      let addedCount = 0;
      let savedCount = 0;

      if (!nextCover.trim() || isDeterministicSeedCover(nextCover)) {
        const coverQuery = activeDraft.title.trim() || activeDraft.topic.trim() || 'Modern Editorial Guide';
        setCoverImageError(false);
        setCoverImageLoading(true);

        const coverResult = await generateBlogImage({
          prompt: coverQuery,
          slug: articleSlug,
          style: 'editorial-photo',
          mode: 'cover',
          engineMode: imageEngineMode,
          category: activeDraft.category,
          saveToProject: true,
        });
        nextCover = coverResult.dataUrl;
        setCoverImageLoading(false);
        addedCount += 1;

        if (coverResult.savedPath) {
          savedCount += 1;
        }
      }

      const updatedSections = [...activeDraft.sections];
      const nextLoadMap: Record<string, 'loading' | 'loaded' | 'error'> = {};

      let filledSections = 0;

      for (let i = 0; i < updatedSections.length && filledSections < 4; i += 1) {
        const sec = updatedSections[i];

        if (sec.kind === 'faq' || sec.kind === 'takeaways' || sec.imageUrl?.trim()) {
          continue;
        }

        const sectionQuery = sec.heading.trim() || activeDraft.title.trim() || activeDraft.topic.trim();

        const sectionResult = await generateBlogImage({
          prompt: sectionQuery,
          slug: articleSlug,
          style: 'editorial-photo',
          mode: 'section',
          engineMode: imageEngineMode,
          sectionIndex: i + 1,
          category: activeDraft.category,
          saveToProject: true,
        });
        updatedSections[i] = {
          ...sec,
          imageUrl: sectionResult.dataUrl,
          imageCaption: sec.imageCaption?.trim() || sectionResult.caption,
        };
        nextLoadMap[sec.id] = 'loaded';
        filledSections += 1;
        addedCount += 1;

        if (sectionResult.savedPath) {
          savedCount += 1;
        }
      }

      if (Object.keys(nextLoadMap).length > 0) {
        setSectionImageLoadState((prev) => ({ ...prev, ...nextLoadMap }));
      }

      updateActiveDraft({ coverImage: nextCover, sections: updatedSections });

      if (addedCount > 0) {
        toast.success(
          savedCount > 0
            ? `Generated ${addedCount} image${addedCount === 1 ? '' : 's'} and saved to public/images/blog/.`
            : `Generated ${addedCount} image${addedCount === 1 ? '' : 's'} for your article.`,
        );
      } else {
        toast.info('Your cover and main sections already have images.');
      }
    } catch (error) {
      setCoverImageLoading(false);
      toast.error(error instanceof Error ? error.message : 'Failed to generate article images.');
    } finally {
      setAutoFillImagesBusy(false);
    }
  };

  const handleImagePickerSelect = (result: { url: string; caption?: string; savedPath?: string }) => {
    if (!imagePickerTarget) {
      return;
    }

    if (imagePickerTarget.mode === 'cover') {
      setCoverUploadError(null);
      setCoverImageError(false);
      setCoverImageLoading(false);
      updateActiveDraft({ coverImage: result.url });
      toast.success(result.savedPath ? `Cover saved to ${result.savedPath}` : 'Cover image applied.');

      return;
    }

    const existingSection = activeDraft.sections.find((sec) => sec.id === imagePickerTarget.sectionId);
    setSectionImageLoadState((prev) => ({ ...prev, [imagePickerTarget.sectionId]: 'loaded' }));
    handleUpdateSection(imagePickerTarget.sectionId, {
      imageUrl: result.url,
      imageCaption: result.caption?.trim() || existingSection?.imageCaption || imagePickerTarget.heading,
    });
    toast.success(result.savedPath ? `Section image saved to ${result.savedPath}` : 'Section image inserted.');
  };

  const isUploadedCover = isUploadedCoverImage(activeDraft.coverImage);
  const sanitizedCover = sanitizeCoverImageUrl(activeDraft.coverImage);
  const hasInvalidNonEmptyCover = Boolean(activeDraft.coverImage.trim()) && !sanitizedCover;

  const resolvedCoverUrl =
    sanitizedCover ||
    (activeDraft.coverImage.trim() ? '' : getDefaultCoverImage(activeDraft.slug || activeDraft.title));

  return (
    <RadixDialog.Root open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-[210] bg-black/75 backdrop-blur-sm" />
        <div className="fixed inset-0 z-[211] flex items-center justify-center p-2 sm:p-4">
          <RadixDialog.Content
            aria-describedby={undefined}
            className="relative flex h-[92vh] w-full max-w-[1280px] flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#0B0918] text-gray-100 shadow-[0_28px_90px_rgba(0,0,0,0.85)] focus:outline-none"
          >
            {/* Header Bar */}
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#130F28] px-4 py-3 sm:px-5">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-purple-400/30 bg-[#1E1740] text-purple-300">
                  <BookOpenText size={18} />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <RadixDialog.Title className="text-sm sm:text-base font-semibold text-white truncate">
                      Blog &amp; Article Studio
                    </RadixDialog.Title>
                    <button
                      type="button"
                      onClick={() => void handleVerifyImageEngine()}
                      disabled={imageEngineChecking}
                      aria-label="Local image engine status"
                      title={
                        imageEngineStatus === 'ready'
                          ? `Local AI image engine connected at ${imageEngineEndpoint}${imageEngineCheckedPath ? ` (${imageEngineCheckedPath})` : ''}. Click to re-verify.`
                          : imageEngineStatus === 'optimizing'
                            ? `Preparing local AI image engine (${imageEngineProgress ?? 0}%) at ${imageEngineEndpoint}. Click to refresh.`
                            : `Local AI engine at ${imageEngineEndpoint} is unreachable; using instant offline Canvas mode. Click to verify endpoint.`
                      }
                      style={{ backgroundColor: '#1B1536' }}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium transition shrink-0 cursor-pointer disabled:opacity-70 ${
                        imageEngineStatus === 'ready'
                          ? 'border-emerald-500/40 text-emerald-300 hover:border-emerald-400/60'
                          : imageEngineStatus === 'optimizing'
                            ? 'border-amber-500/40 text-amber-300 hover:border-amber-400/60'
                            : 'border-white/[0.12] text-gray-300 hover:border-purple-400/50 hover:text-white'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          imageEngineStatus === 'ready'
                            ? 'bg-emerald-400'
                            : imageEngineStatus === 'optimizing'
                              ? 'bg-amber-400 animate-pulse'
                              : 'bg-slate-400'
                        }`}
                      />
                      <span>
                        {imageEngineChecking
                          ? 'Checking Engine...'
                          : imageEngineStatus === 'ready'
                            ? 'Image Engine: Local AI Ready'
                            : imageEngineStatus === 'optimizing'
                              ? `Image Engine: Setup ${imageEngineProgress ?? 0}%`
                              : 'Image Engine: Offline Canvas'}
                      </span>
                      <RefreshCw
                        size={10}
                        className={imageEngineChecking ? 'animate-spin text-purple-300' : 'text-gray-400'}
                      />
                    </button>
                    <select
                      aria-label="Image generation mode"
                      value={imageEngineMode}
                      onChange={(e) => handleImageEngineModeChange(e.target.value as ImageEngineMode)}
                      title="Choose whether blog images use Auto, Local AI Engine only, or HTML5 Canvas only"
                      className="rounded-md border border-white/[0.12] bg-[#1B1536] px-2 py-0.5 text-[11px] font-medium text-gray-200 focus:border-purple-400/60 focus:outline-none cursor-pointer"
                    >
                      <option value="auto">Mode: Auto</option>
                      <option value="local-engine">Mode: Local AI</option>
                      <option value="canvas">Mode: HTML5 Canvas</option>
                    </select>
                  </div>
                  <p className="text-[11px] text-gray-400 truncate">
                    Write SEO articles in {activeDraft.language} · Active Model:{' '}
                    <span className="text-purple-300 font-medium">
                      {activeLlm.providerName} / {activeLlm.modelName}
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Draft switcher */}
                <select
                  aria-label="Select saved article draft"
                  value={activeDraft.id}
                  onChange={(e) => selectBlogDraft(e.target.value)}
                  className="max-w-[180px] rounded-lg border border-white/[0.1] bg-[#0B0918] px-2.5 py-1.5 text-xs text-gray-200 focus:border-purple-500/60 focus:outline-none"
                >
                  {drafts.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title || 'Untitled Draft'}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={handleNewDraft}
                  style={{ backgroundColor: '#1A1630' }}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] px-2.5 py-1.5 text-xs font-medium text-gray-200 hover:border-purple-400/40 hover:text-white transition whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus size={13} />
                  <span>New Draft</span>
                </button>

                <button
                  type="button"
                  onClick={handleDeleteCurrentDraft}
                  title="Delete current draft"
                  aria-label="Delete current draft"
                  style={{ backgroundColor: '#1A1630' }}
                  className="inline-flex items-center justify-center rounded-lg border border-white/[0.1] p-1.5 text-gray-400 hover:border-rose-500/40 hover:text-rose-300 transition shrink-0 cursor-pointer"
                >
                  <Trash2 size={14} />
                </button>

                {/* View Mode Tabs */}
                <div className="inline-flex items-center rounded-lg border border-white/[0.1] bg-[#0B0918] p-0.5">
                  <button
                    type="button"
                    onClick={() => setViewTab('editor')}
                    style={{
                      backgroundColor: viewTab === 'editor' ? '#6D28D9' : 'transparent',
                      color: viewTab === 'editor' ? '#FFFFFF' : '#9CA3AF',
                    }}
                    className="rounded-md px-2.5 py-1 text-xs font-medium transition whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Article Editor
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewTab('templates')}
                    style={{
                      backgroundColor: viewTab === 'templates' ? '#6D28D9' : 'transparent',
                      color: viewTab === 'templates' ? '#FFFFFF' : '#9CA3AF',
                    }}
                    className="rounded-md px-2.5 py-1 text-xs font-medium transition whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Templates &amp; Layouts
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewTab('seo-preview')}
                    style={{
                      backgroundColor: viewTab === 'seo-preview' ? '#6D28D9' : 'transparent',
                      color: viewTab === 'seo-preview' ? '#FFFFFF' : '#9CA3AF',
                    }}
                    className="rounded-md px-2.5 py-1 text-xs font-medium transition whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    SERP &amp; Social Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewTab('seo-analyzer')}
                    style={{
                      backgroundColor: viewTab === 'seo-analyzer' ? '#6D28D9' : 'transparent',
                      color: viewTab === 'seo-analyzer' ? '#FFFFFF' : '#9CA3AF',
                    }}
                    className="rounded-md px-2.5 py-1 text-xs font-medium transition whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    SEO Score &amp; Density
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewTab('dashboard')}
                    style={{
                      backgroundColor: viewTab === 'dashboard' ? '#6D28D9' : 'transparent',
                      color: viewTab === 'dashboard' ? '#FFFFFF' : '#9CA3AF',
                    }}
                    className="rounded-md px-2.5 py-1 text-xs font-medium transition whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Dashboard
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewTab('external-publish')}
                    style={{
                      backgroundColor: viewTab === 'external-publish' ? '#6D28D9' : 'transparent',
                      color: viewTab === 'external-publish' ? '#FFFFFF' : '#9CA3AF',
                    }}
                    className="rounded-md px-2.5 py-1 text-xs font-medium transition whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    WordPress &amp; Blogger
                  </button>
                </div>

                {/* Primary Insert CTA */}
                <button
                  type="button"
                  disabled={isPublishing}
                  onClick={handlePrimaryInsertClick}
                  title={
                    workspaceStatus === 'empty'
                      ? 'Optional: Creates a standalone React blog website inside NovaBuilder. Not needed for WordPress or Blogger.'
                      : 'Insert or update this post inside the active NovaBuilder blog project.'
                  }
                  style={{ background: 'linear-gradient(90deg, #6D28D9 0%, #7C3AED 100%)' }}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white shadow-md hover:opacity-95 disabled:opacity-60 transition whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isPublishing ? <Loader2 size={14} className="animate-spin" /> : <Rocket size={14} />}
                  <span>
                    {workspaceStatus === 'empty'
                      ? 'Launch Blog Site'
                      : activeDraft.publishedToProject
                        ? 'Update Post in Blog Site'
                        : 'Insert into Blog Site'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close Blog Studio"
                  style={{ backgroundColor: 'transparent' }}
                  className="rounded-lg p-1.5 text-gray-400 hover:bg-white/[0.08] hover:text-white transition shrink-0 cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>
            </header>

            {/* Non-blog active project prompt */}
            {showNonBlogPrompt && (
              <div
                role="alertdialog"
                aria-label="Choose how to publish article"
                className="border-b border-purple-500/35 bg-[#191335] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-semibold text-white">
                    Your active workspace is not a Blog starter yet.
                  </p>
                  <p className="text-xs text-gray-300">
                    Scaffold a standalone <span className="font-mono text-purple-300">/blog.html</span> +{' '}
                    <span className="font-mono text-purple-300">src/data/blogPosts.ts</span> route inside this project,
                    or launch a dedicated Editorial Blog site.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isPublishing}
                    onClick={handleScaffoldBlogRoute}
                    style={{ backgroundColor: '#6D28D9' }}
                    className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Scaffold /blog Route in Current Project
                  </button>
                  <button
                    type="button"
                    disabled={isPublishing}
                    onClick={handleLaunchNewBlogSite}
                    style={{ backgroundColor: '#1A1630' }}
                    className="rounded-lg border border-purple-400/35 px-3 py-1.5 text-xs font-semibold text-purple-200 hover:bg-purple-500/20 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Launch New Editorial Blog Site
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowNonBlogPrompt(false)}
                    style={{ backgroundColor: 'transparent' }}
                    className="rounded-lg px-2.5 py-1.5 text-xs text-gray-400 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* Main Split Body */}
            <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[340px_1fr] overflow-hidden">
              {/* Left Rail: Brief & SEO Configuration */}
              <aside className="border-b lg:border-b-0 lg:border-r border-white/[0.08] bg-[#100D22] overflow-y-auto modern-scrollbar p-4 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-purple-300">Article Brief</h2>
                  <button
                    type="button"
                    onClick={() => {
                      document.dispatchEvent(new CustomEvent('open-models', { detail: { section: 'cloud' } }));
                    }}
                    style={{ backgroundColor: 'transparent' }}
                    className="text-[11px] text-purple-300 hover:text-purple-200 underline-offset-2 hover:underline whitespace-nowrap cursor-pointer"
                  >
                    Configure Keys
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="blog-provider-select" className="block text-xs font-medium text-gray-300 mb-1">
                      AI Provider
                    </label>
                    <select
                      id="blog-provider-select"
                      value={selectedProviderName}
                      onChange={(e) => {
                        const nextProvider = e.target.value;
                        const meta = providerList.find((p) => p.name === nextProvider);
                        const nextConfig = allProviderSettings[nextProvider];

                        const customFirst = parseConfiguredCustomModels(
                          nextConfig?.settings?.customModels || nextConfig?.settings?.OPENAI_LIKE_API_MODELS,
                        )[0];
                        const firstKnown =
                          discoveredModels[nextProvider]?.[0] ||
                          customFirst ||
                          meta?.staticModels?.[0]?.name ||
                          nextConfig?.staticModels?.[0]?.name ||
                          '';

                        setSelectedProviderName(nextProvider);

                        if (firstKnown) {
                          setSelectedModelName(firstKnown);
                          persistBlogLlmSelection(nextProvider, firstKnown);
                        } else {
                          setSelectedModelName('');
                        }

                        setAiError(null);
                        setModelProbeStatus(null);
                        void probeProviderModels(nextProvider);
                      }}
                      className="w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-2 py-1.5 text-xs text-gray-100 focus:border-purple-500/60 focus:outline-none"
                    >
                      {providerList.map((prov) => (
                        <option key={prov.name} value={prov.name}>
                          {prov.displayName || prov.name} {prov.isCustom ? '(Custom)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="blog-model-select" className="text-xs font-medium text-gray-300">
                        Model
                      </label>
                      <button
                        type="button"
                        onClick={() => void probeProviderModels(selectedProviderName, { force: true })}
                        disabled={isProbingModels}
                        title="Refresh models for selected provider"
                        style={{ backgroundColor: 'transparent' }}
                        className="inline-flex items-center gap-1 text-[11px] text-purple-300 hover:text-purple-200 disabled:opacity-50 cursor-pointer"
                      >
                        <RefreshCw size={10} className={isProbingModels ? 'animate-spin' : ''} />
                        <span>{isProbingModels ? 'Probing...' : 'Refresh'}</span>
                      </button>
                    </div>
                    <select
                      id="blog-model-select"
                      value={selectedModelName}
                      onChange={(e) => {
                        const nextModel = e.target.value;
                        setSelectedModelName(nextModel);
                        persistBlogLlmSelection(selectedProviderName, nextModel);
                        setAiError(null);
                      }}
                      className="w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-2 py-1.5 text-xs text-gray-100 focus:border-purple-500/60 focus:outline-none"
                    >
                      {availableModelsForProvider.length === 0 ? (
                        <option value="">(No models detected)</option>
                      ) : (
                        availableModelsForProvider.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                </div>

                {modelProbeStatus && (
                  <p
                    className={`text-[11px] leading-tight ${
                      modelProbeStatus.includes('No models') ||
                      modelProbeStatus.includes('error') ||
                      modelProbeStatus.includes('failed')
                        ? 'text-amber-400'
                        : 'text-emerald-400'
                    }`}
                  >
                    {modelProbeStatus}
                  </p>
                )}

                <div>
                  <label htmlFor="blog-topic-input" className="block text-xs font-medium text-gray-300 mb-1.5">
                    Topic or Working Prompt
                  </label>
                  <textarea
                    id="blog-topic-input"
                    rows={3}
                    dir={isRtl ? 'rtl' : 'ltr'}
                    value={activeDraft.topic}
                    onChange={(e) => updateActiveDraft({ topic: e.target.value })}
                    placeholder="e.g., How small product teams ship fast with local-first AI workflows..."
                    className={`w-full rounded-xl border border-white/[0.1] bg-[#0B0918] px-3 py-2 text-xs text-gray-100 placeholder-gray-500 focus:border-purple-500/60 focus:outline-none resize-none ${
                      isRtl ? 'text-right' : ''
                    }`}
                  />
                </div>

                {/* Output Language + Tone */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="blog-language-select" className="block text-xs font-medium text-gray-300 mb-1.5">
                      Output Language
                    </label>
                    <select
                      id="blog-language-select"
                      value={activeDraft.language}
                      onChange={(e) => updateActiveDraft({ language: e.target.value as BlogLanguage })}
                      className="w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-2.5 py-2 text-xs text-gray-100 focus:border-purple-500/60 focus:outline-none"
                    >
                      {BLOG_LANGUAGES.map((lang) => (
                        <option key={lang} value={lang}>
                          {lang}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="blog-tone-select" className="block text-xs font-medium text-gray-300 mb-1.5">
                      Tone
                    </label>
                    <select
                      id="blog-tone-select"
                      value={activeDraft.tone}
                      onChange={(e) => updateActiveDraft({ tone: e.target.value as BlogTone })}
                      className="w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-2.5 py-2 text-xs text-gray-100 focus:border-purple-500/60 focus:outline-none"
                    >
                      {BLOG_TONES.map((tone) => (
                        <option key={tone} value={tone}>
                          {tone}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Word Count / Length Control */}
                <div>
                  <span className="block text-xs font-medium text-gray-300 mb-1.5">Target Length</span>
                  <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-white/[0.08] bg-[#0B0918] p-1">
                    {BLOG_LENGTH_OPTIONS.map((opt) => {
                      const active = activeDraft.targetLength === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateActiveDraft({ targetLength: opt.id as BlogLength })}
                          style={{
                            backgroundColor: active ? '#6D28D9' : 'transparent',
                            color: active ? '#FFFFFF' : '#9CA3AF',
                          }}
                          className="rounded-lg px-2 py-1.5 text-center transition cursor-pointer"
                        >
                          <div className="text-[11px] font-semibold whitespace-nowrap">{opt.label}</div>
                          <div className="text-[10px] opacity-80 whitespace-nowrap">{opt.targetWords}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label htmlFor="blog-audience-input" className="block text-xs font-medium text-gray-300 mb-1.5">
                    Target Audience
                  </label>
                  <input
                    id="blog-audience-input"
                    type="text"
                    value={activeDraft.audience}
                    onChange={(e) => updateActiveDraft({ audience: e.target.value })}
                    placeholder="e.g., SaaS founders & product engineers"
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-3 py-2 text-xs text-gray-100 placeholder-gray-500 focus:border-purple-500/60 focus:outline-none"
                  />
                </div>

                {/* Category & Author */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="blog-category-input" className="block text-xs font-medium text-gray-300 mb-1.5">
                      Category
                    </label>
                    <input
                      id="blog-category-input"
                      type="text"
                      value={activeDraft.category}
                      onChange={(e) => updateActiveDraft({ category: e.target.value })}
                      placeholder="Guides"
                      className="w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-2.5 py-2 text-xs text-gray-100 placeholder-gray-500 focus:border-purple-500/60 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="blog-author-input" className="block text-xs font-medium text-gray-300 mb-1.5">
                      Author
                    </label>
                    <input
                      id="blog-author-input"
                      type="text"
                      value={activeDraft.author}
                      onChange={(e) => updateActiveDraft({ author: e.target.value })}
                      placeholder="NovaBuilder Editorial"
                      className="w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-2.5 py-2 text-xs text-gray-100 placeholder-gray-500 focus:border-purple-500/60 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Cover Image: Custom Upload + Editable URL + Presets */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor="blog-cover-input" className="text-xs font-medium text-gray-300">
                      Cover Image URL
                    </label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setImagePickerTarget({ mode: 'cover' })}
                        style={{ backgroundColor: 'rgba(124, 58, 237, 0.25)' }}
                        className="inline-flex items-center gap-1 rounded-md border border-purple-400/50 px-2 py-0.5 text-[11px] font-medium text-purple-100 hover:border-purple-300 hover:text-white cursor-pointer"
                      >
                        <Wand2 size={11} />
                        <span>AI Image Generator</span>
                      </button>
                      <button
                        type="button"
                        disabled={autoCoverBusy}
                        onClick={handleAutoCoverImage}
                        title="Generate a fresh AI cover image from your article title"
                        style={{ backgroundColor: '#1A1630' }}
                        className="inline-flex items-center gap-1 rounded-md border border-purple-400/30 px-2 py-0.5 text-[11px] font-medium text-purple-200 hover:border-purple-400/60 hover:text-white disabled:opacity-60 cursor-pointer"
                      >
                        {autoCoverBusy ? <Loader2 size={11} className="animate-spin" /> : <Sparkles size={11} />}
                        <span>Quick AI Cover</span>
                      </button>
                      <button
                        type="button"
                        disabled={coverUploadBusy}
                        onClick={() => coverFileInputRef.current?.click()}
                        style={{ backgroundColor: '#1A1630' }}
                        className="inline-flex items-center gap-1 rounded-md border border-purple-400/30 px-2 py-0.5 text-[11px] font-medium text-purple-200 hover:border-purple-400/60 hover:text-white disabled:opacity-60 cursor-pointer"
                      >
                        {coverUploadBusy ? <Loader2 size={11} className="animate-spin" /> : <Upload size={11} />}
                        <span>Upload Image</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCoverUploadError(null);
                          updateActiveDraft({
                            coverImage: getDefaultCoverImage(
                              `${activeDraft.slug}-${Date.now().toString(36).slice(-3)}`,
                            ),
                          });
                        }}
                        style={{ backgroundColor: 'transparent' }}
                        className="inline-flex items-center gap-1 text-[11px] text-purple-300 hover:text-purple-200 cursor-pointer"
                      >
                        <RefreshCw size={11} />
                        <span>New Seed</span>
                      </button>
                    </div>
                  </div>

                  <input
                    ref={coverFileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                    aria-label="Upload custom cover image"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      void handleCoverFileSelect(file);
                    }}
                  />

                  {isUploadedCover && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-400/30 bg-emerald-950/25 px-2.5 py-1.5 text-[11px] text-emerald-200">
                      <span className="truncate">Custom image uploaded</span>
                      <button
                        type="button"
                        onClick={() => {
                          setCoverUploadError(null);
                          updateActiveDraft({ coverImage: '' });
                        }}
                        style={{ backgroundColor: 'transparent' }}
                        className="text-[11px] font-medium text-emerald-100 underline-offset-2 hover:underline shrink-0 cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  )}

                  <div className="flex items-center gap-1.5">
                    <input
                      id="blog-cover-input"
                      type="text"
                      inputMode="url"
                      spellCheck={false}
                      value={isUploadedCover ? '' : activeDraft.coverImage}
                      onChange={(e) => {
                        setCoverUploadError(null);
                        updateActiveDraft({ coverImage: e.target.value });
                      }}
                      placeholder={
                        isUploadedCover
                          ? 'Custom image active — paste or type any URL to switch...'
                          : 'https://example.com/your-cover.jpg'
                      }
                      className="flex-1 min-w-0 rounded-lg border border-white/[0.1] bg-[#0B0918] px-2.5 py-2 text-xs text-gray-100 placeholder-gray-500 focus:border-purple-500/60 focus:outline-none"
                    />
                    {!isUploadedCover && activeDraft.coverImage.trim() && (
                      <button
                        type="button"
                        aria-label="Clear cover image URL"
                        title="Clear URL"
                        onClick={() => {
                          setCoverUploadError(null);
                          updateActiveDraft({ coverImage: '' });
                        }}
                        style={{ backgroundColor: '#1A1630' }}
                        className="inline-flex items-center justify-center rounded-lg border border-white/[0.1] px-2 py-2 text-gray-400 hover:border-purple-400/45 hover:text-white shrink-0 cursor-pointer"
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>

                  {coverUploadError && (
                    <p role="alert" className="text-[11px] text-rose-300">
                      {coverUploadError}
                    </p>
                  )}

                  <div className="flex flex-wrap gap-1.5">
                    {CURATED_COVER_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setCoverUploadError(null);
                          updateActiveDraft({ coverImage: preset.url });
                        }}
                        style={{
                          backgroundColor:
                            activeDraft.coverImage === preset.url ? 'rgba(124, 58, 237, 0.25)' : '#0B0918',
                        }}
                        className="rounded-md border border-white/[0.1] px-2 py-1 text-[10px] text-gray-300 hover:border-purple-400/40 whitespace-nowrap cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <div
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();

                      const droppedFile = e.dataTransfer.files?.[0];
                      void handleCoverFileSelect(droppedFile);
                    }}
                    className="relative h-24 w-full overflow-hidden rounded-xl border border-white/[0.08] bg-[#17132D]"
                  >
                    {!coverImageError && !hasInvalidNonEmptyCover && resolvedCoverUrl ? (
                      <>
                        <img
                          key={resolvedCoverUrl}
                          src={resolvedCoverUrl}
                          alt={activeDraft.title || 'Article cover preview'}
                          referrerPolicy="no-referrer"
                          onLoad={() => setCoverImageLoading(false)}
                          onError={() => {
                            setCoverImageLoading(false);
                            setCoverImageError(true);
                          }}
                          className="h-full w-full object-cover"
                        />
                        {coverImageLoading && (
                          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-[#0B0918]/75 px-3 text-center">
                            <Loader2 size={15} className="animate-spin text-purple-300" />
                            <span className="text-[11px] font-medium text-purple-100">Creating cover image…</span>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-gradient-to-br from-[#23194B] to-[#120E28] px-3 text-center">
                        <ImageIcon size={16} className="text-purple-300" />
                        <span className="text-[11px] text-gray-300 truncate max-w-full">
                          {hasInvalidNonEmptyCover || coverImageError
                            ? 'Image failed — click Quick AI Cover or Upload Image'
                            : `${activeDraft.category} · ${activeDraft.title || 'Cover Fallback'}`}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Focus Keywords */}
                <div className="space-y-2">
                  <label htmlFor="blog-keyword-input" className="block text-xs font-medium text-gray-300">
                    Focus SEO Keywords
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      id="blog-keyword-input"
                      type="text"
                      value={keywordInput}
                      onChange={(e) => setKeywordInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddKeyword();
                        }
                      }}
                      placeholder="Add keyword & press Enter"
                      className="flex-1 rounded-lg border border-white/[0.1] bg-[#0B0918] px-2.5 py-1.5 text-xs text-gray-100 placeholder-gray-500 focus:border-purple-500/60 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddKeyword}
                      style={{ backgroundColor: '#1A1630' }}
                      className="rounded-lg border border-white/[0.1] px-2.5 py-1.5 text-xs text-gray-200 hover:border-purple-400/40 whitespace-nowrap cursor-pointer"
                    >
                      Add
                    </button>
                  </div>
                  {activeDraft.keywords.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {activeDraft.keywords.map((kw) => (
                        <button
                          key={kw}
                          type="button"
                          onClick={() => handleRemoveKeyword(kw)}
                          title={`Remove "${kw}"`}
                          style={{ backgroundColor: '#191433' }}
                          className="inline-flex items-center gap-1 rounded-md border border-purple-400/25 px-2 py-0.5 text-[11px] text-purple-200 hover:border-rose-400/40 hover:text-rose-200 cursor-pointer"
                        >
                          <span>{kw}</span>
                          <X size={10} />
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* AI Generation Actions */}
                <div className="pt-2 space-y-2 border-t border-white/[0.08]">
                  <button
                    type="button"
                    disabled={isGenerating !== null}
                    onClick={handleGenerateFullArticle}
                    style={{ background: 'linear-gradient(90deg, #6D28D9 0%, #7C3AED 100%)' }}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold text-white shadow-lg hover:opacity-95 disabled:opacity-60 transition cursor-pointer"
                  >
                    {isGenerating === 'full' ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
                    <span>
                      {isGenerating === 'full'
                        ? generationProgress || 'Writing Full Article...'
                        : 'Generate Full Article'}
                    </span>
                  </button>

                  {isGenerating === 'full' && (
                    <button
                      type="button"
                      onClick={handleCancelGeneration}
                      style={{ backgroundColor: '#2A1826' }}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/35 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-950/50 cursor-pointer"
                    >
                      <Square size={11} />
                      <span>Cancel Generation</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isGenerating !== null}
                    onClick={handleGenerateOutline}
                    style={{ backgroundColor: '#1A1630' }}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-white/[0.1] px-4 py-2 text-xs font-medium text-gray-200 hover:border-purple-400/45 hover:text-white disabled:opacity-60 transition cursor-pointer"
                  >
                    {isGenerating === 'outline' ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Wand2 size={14} className="text-purple-300" />
                    )}
                    <span>{isGenerating === 'outline' ? 'Generating Outline...' : 'Generate Outline & SEO'}</span>
                  </button>

                  {aiError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-amber-500/35 bg-amber-950/30 p-3 text-xs text-amber-200 space-y-2"
                    >
                      <p className="leading-relaxed">{aiError}</p>
                      <div className="grid grid-cols-1 gap-1.5">
                        <button
                          type="button"
                          onClick={handleUseOfflineStarter}
                          style={{ backgroundColor: '#2A214A' }}
                          className="w-full rounded-lg border border-purple-400/35 px-2.5 py-1.5 text-[11px] font-semibold text-purple-100 hover:bg-purple-600/30 cursor-pointer"
                        >
                          Create Structured Starter Offline
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            document.dispatchEvent(new CustomEvent('open-models', { detail: { section: 'cloud' } }))
                          }
                          style={{ backgroundColor: '#1A1630' }}
                          className="w-full rounded-lg border border-white/[0.12] px-2.5 py-1.5 text-[11px] font-medium text-gray-200 hover:border-purple-400/40 cursor-pointer"
                        >
                          Add API Key in Models &amp; Providers
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </aside>

              {/* Right Workspace: Editor or SERP/Social Preview */}
              <main className="flex flex-col min-h-0 overflow-hidden bg-[#0B0918]">
                {quotaWarning && (
                  <div
                    role="alert"
                    className="flex items-center justify-between gap-2 border-b border-amber-500/40 bg-amber-950/50 px-5 py-2 text-xs text-amber-200"
                  >
                    <div className="flex items-center gap-2">
                      <AlertTriangle size={14} className="text-amber-400 shrink-0" />
                      <span>{quotaWarning}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setQuotaWarning(null)}
                      className="text-amber-300 hover:text-white text-xs underline cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                )}

                {/* Unboxed Tabular Metrics Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] bg-[#0F0C20] px-5 py-2.5 text-xs text-gray-300 font-mono tabular-nums">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span>{metrics.wordCount} words</span>
                    <span className="text-gray-600">·</span>
                    <span>{metrics.readingMinutes} min read</span>
                    <span className="text-gray-600">·</span>
                    <span>{metrics.headingCount} sections</span>
                    <span className="text-gray-600">·</span>
                    <span className={metrics.metaTitleLength > 60 ? 'text-amber-300' : 'text-gray-300'}>
                      Meta Title {metrics.metaTitleLength}/60
                    </span>
                    <span className="text-gray-600">·</span>
                    <span className={metrics.metaDescriptionLength > 160 ? 'text-amber-300' : 'text-gray-300'}>
                      Meta Desc {metrics.metaDescriptionLength}/160
                    </span>
                    {activeDraft.keywords.length > 0 && (
                      <>
                        <span className="text-gray-600">·</span>
                        <span>
                          Keywords {metrics.keywordMatches}/{activeDraft.keywords.length}
                        </span>
                      </>
                    )}
                    <span className="text-gray-600">·</span>
                    <button
                      type="button"
                      onClick={() => setViewTab('seo-analyzer')}
                      style={{ backgroundColor: 'transparent' }}
                      className={`font-mono tabular-nums hover:underline underline-offset-2 cursor-pointer ${
                        seoAnalysis.grade === 'Strong'
                          ? 'text-emerald-300'
                          : seoAnalysis.grade === 'Fair'
                            ? 'text-amber-300'
                            : 'text-rose-300'
                      }`}
                    >
                      SEO {seoAnalysis.score}/100 ({seoAnalysis.grade})
                    </button>
                  </div>

                  {activeDraft.publishedToProject && (
                    <span className="text-[11px] text-emerald-300 font-sans">
                      Published to /{activeDraft.publishedToProject.slug}
                    </span>
                  )}
                </div>

                {viewTab === 'editor' && (
                  <div className="flex-1 overflow-y-auto modern-scrollbar p-5 space-y-5">
                    {/* Title + Slug + SEO Meta Section */}
                    <section className="rounded-2xl border border-white/[0.08] bg-[#130F28] p-4 space-y-3.5">
                      <div>
                        <label
                          htmlFor="blog-title-input"
                          className="block text-[11px] uppercase tracking-wider text-gray-400 mb-1"
                        >
                          Article Title (H1)
                        </label>
                        <input
                          id="blog-title-input"
                          type="text"
                          dir={isRtl ? 'rtl' : 'ltr'}
                          value={activeDraft.title}
                          onChange={(e) => {
                            const nextTitle = e.target.value;
                            updateActiveDraft({
                              title: nextTitle,
                              slug: slugifyTitle(nextTitle),
                            });
                          }}
                          placeholder="Enter compelling article headline..."
                          className={`w-full rounded-xl border border-white/[0.1] bg-[#0B0918] px-3.5 py-2.5 text-base font-semibold text-white placeholder-gray-500 focus:border-purple-500/60 focus:outline-none ${
                            isRtl ? 'text-right' : ''
                          }`}
                        />
                      </div>

                      {activeDraft.titleSuggestions.length > 0 && (
                        <div className="space-y-1.5">
                          <span className="text-[11px] text-purple-300">AI Title Alternatives (click to apply):</span>
                          <div className="flex flex-wrap gap-1.5">
                            {activeDraft.titleSuggestions.map((alt) => (
                              <button
                                key={alt}
                                type="button"
                                onClick={() =>
                                  updateActiveDraft({
                                    title: alt,
                                    slug: slugifyTitle(alt),
                                    metaTitle: alt.slice(0, 60),
                                  })
                                }
                                style={{ backgroundColor: '#1A1630' }}
                                className="rounded-lg border border-white/[0.1] px-2.5 py-1 text-left text-xs text-gray-200 hover:border-purple-400/50 hover:text-white transition cursor-pointer"
                              >
                                {alt}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                          <label htmlFor="blog-slug-input" className="block text-xs text-gray-300 mb-1">
                            URL Slug
                          </label>
                          <input
                            id="blog-slug-input"
                            type="text"
                            value={activeDraft.slug}
                            onChange={(e) => updateActiveDraft({ slug: slugifyTitle(e.target.value) })}
                            className="w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-3 py-1.5 font-mono text-xs text-purple-200 focus:border-purple-500/60 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label htmlFor="blog-meta-title-input" className="block text-xs text-gray-300 mb-1">
                            SEO Meta Title
                          </label>
                          <input
                            id="blog-meta-title-input"
                            type="text"
                            dir={isRtl ? 'rtl' : 'ltr'}
                            value={activeDraft.metaTitle}
                            onChange={(e) => updateActiveDraft({ metaTitle: e.target.value })}
                            placeholder="<= 60 characters for Google SERP"
                            className={`w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-3 py-1.5 text-xs text-gray-100 placeholder-gray-500 focus:border-purple-500/60 focus:outline-none ${
                              isRtl ? 'text-right' : ''
                            }`}
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                          <label htmlFor="blog-excerpt-input" className="block text-xs text-gray-300 mb-1">
                            Article Excerpt / Lead Summary
                          </label>
                          <textarea
                            id="blog-excerpt-input"
                            rows={2}
                            dir={isRtl ? 'rtl' : 'ltr'}
                            value={activeDraft.excerpt}
                            onChange={(e) => updateActiveDraft({ excerpt: e.target.value })}
                            placeholder="Concise 1-2 sentence hook for blog cards and readers..."
                            className={`w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-3 py-1.5 text-xs text-gray-100 placeholder-gray-500 focus:border-purple-500/60 focus:outline-none resize-none ${
                              isRtl ? 'text-right' : ''
                            }`}
                          />
                        </div>
                        <div>
                          <label htmlFor="blog-meta-desc-input" className="block text-xs text-gray-300 mb-1">
                            SEO Meta Description
                          </label>
                          <textarea
                            id="blog-meta-desc-input"
                            rows={2}
                            dir={isRtl ? 'rtl' : 'ltr'}
                            value={activeDraft.metaDescription}
                            onChange={(e) => updateActiveDraft({ metaDescription: e.target.value })}
                            placeholder="135-160 character search snippet..."
                            className={`w-full rounded-lg border border-white/[0.1] bg-[#0B0918] px-3 py-1.5 text-xs text-gray-100 placeholder-gray-500 focus:border-purple-500/60 focus:outline-none resize-none ${
                              isRtl ? 'text-right' : ''
                            }`}
                          />
                        </div>
                      </div>
                    </section>

                    {/* Toolbar: Sections, Takeaways, FAQ, Undo/Redo, Exports */}
                    <div className="space-y-2">
                      <div className="text-[11px] font-medium text-gray-400">
                        Article Body Sections — add headings &amp; paragraphs manually, or click Generate Full Article
                        on the left
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={handleAddBlankSection}
                            style={{ backgroundColor: '#1A1630' }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs font-medium text-gray-200 hover:border-purple-400/45 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Plus size={13} />
                            <span>Add Paragraph Section</span>
                          </button>
                          <button
                            type="button"
                            disabled={isGenerating !== null}
                            onClick={() => void handleAppendStructuredBlock('takeaways')}
                            style={{ backgroundColor: '#1A1630' }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs font-medium text-purple-200 hover:border-purple-400/45 hover:text-white disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {isGenerating === 'takeaways' ? (
                              <Loader2 size={13} className="animate-spin" />
                            ) : (
                              <ListChecks size={13} />
                            )}
                            <span>+ Key Takeaways</span>
                          </button>
                          <button
                            type="button"
                            disabled={isGenerating !== null}
                            onClick={() => void handleAppendStructuredBlock('faq')}
                            style={{ backgroundColor: '#1A1630' }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs font-medium text-purple-200 hover:border-purple-400/45 hover:text-white disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {isGenerating === 'faq' ? (
                              <Loader2 size={13} className="animate-spin" />
                            ) : (
                              <HelpCircle size={13} />
                            )}
                            <span>+ FAQ Section</span>
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <div className="flex items-center gap-1 border-r border-white/[0.1] pr-2 mr-0.5">
                            <button
                              type="button"
                              disabled={historyIndex <= 0}
                              onClick={handleUndo}
                              title="Undo last change"
                              style={{ backgroundColor: '#1A1630' }}
                              className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] px-2 py-1.5 text-xs text-gray-200 hover:border-purple-400/45 disabled:opacity-30 cursor-pointer"
                            >
                              <Undo2 size={13} />
                              <span>Undo</span>
                            </button>
                            <button
                              type="button"
                              disabled={historyIndex >= history.length - 1}
                              onClick={handleRedo}
                              title="Redo change"
                              style={{ backgroundColor: '#1A1630' }}
                              className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] px-2 py-1.5 text-xs text-gray-200 hover:border-purple-400/45 disabled:opacity-30 cursor-pointer"
                            >
                              <Redo2 size={13} />
                              <span>Redo</span>
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleCopy('md')}
                            style={{ backgroundColor: '#1A1630' }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-2.5 py-1.5 text-xs text-gray-200 hover:border-purple-400/45 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {copiedFormat === 'md' ? (
                              <Check size={13} className="text-emerald-400" />
                            ) : (
                              <Copy size={13} />
                            )}
                            <span>Copy Markdown</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCopy('html')}
                            style={{ backgroundColor: '#1A1630' }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-2.5 py-1.5 text-xs text-gray-200 hover:border-purple-400/45 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {copiedFormat === 'html' ? (
                              <Check size={13} className="text-emerald-400" />
                            ) : (
                              <FileCode2 size={13} />
                            )}
                            <span>Copy HTML</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleDownloadMarkdown}
                            style={{ backgroundColor: '#1A1630' }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-2.5 py-1.5 text-xs text-gray-200 hover:border-purple-400/45 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Download size={13} />
                            <span>Download .md</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleDownloadHtml}
                            style={{ backgroundColor: '#1A1630' }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-2.5 py-1.5 text-xs text-gray-200 hover:border-purple-400/45 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <FileCode2 size={13} />
                            <span>Download .html</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleDownloadJson}
                            style={{ backgroundColor: '#1A1630' }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] px-2.5 py-1.5 text-xs text-gray-200 hover:border-purple-400/45 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Download size={13} />
                            <span>Export .json</span>
                          </button>
                          <button
                            type="button"
                            disabled={autoFillImagesBusy}
                            onClick={handleAutoFillArticleImages}
                            title="Generates an AI cover image and AI images for your main article sections"
                            style={{ backgroundColor: 'rgba(124, 58, 237, 0.25)' }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-purple-400/50 px-2.5 py-1.5 text-xs font-medium text-purple-100 hover:border-purple-300 hover:text-white disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {autoFillImagesBusy ? <Loader2 size={13} className="animate-spin" /> : <Wand2 size={13} />}
                            <span>{autoFillImagesBusy ? 'Generating…' : 'Generate All Images'}</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Structured Sections List */}
                    {activeDraft.sections.length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-white/[0.15] bg-[#110E24] p-8 text-center space-y-3">
                        <p className="text-sm font-medium text-gray-200">
                          No article paragraph sections yet. Enter a topic on the left and click Generate Full Article.
                        </p>
                        <p className="text-xs text-gray-400">
                          Or write manually right now by adding a paragraph section, Key Takeaways, or FAQ block.
                        </p>
                        <div className="pt-1 flex flex-wrap items-center justify-center gap-2.5">
                          <button
                            type="button"
                            onClick={handleAddBlankSection}
                            style={{ backgroundColor: '#1A1630' }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-purple-400/35 px-3.5 py-2 text-xs font-semibold text-purple-100 hover:bg-purple-600/30 cursor-pointer"
                          >
                            <Plus size={13} />
                            <span>Write First Paragraph Section</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setViewTab('templates')}
                            style={{ backgroundColor: '#6D28D9' }}
                            className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95 cursor-pointer"
                          >
                            <LayoutTemplate size={13} />
                            <span>Browse Post Templates</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-4 pb-4">
                        {activeDraft.sections.map((section, index) => {
                          const isRewriting = rewritingSectionId === section.id;
                          const isCustomOpen = customInstructionTarget === section.id;

                          return (
                            <article
                              key={section.id}
                              className="rounded-2xl border border-white/[0.08] bg-[#130F28] p-4 space-y-3"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-1 items-center gap-2 min-w-[200px]">
                                  <select
                                    aria-label={`Section ${index + 1} heading level`}
                                    value={section.level || 'h2'}
                                    onChange={(e) =>
                                      handleUpdateSection(section.id, {
                                        level: e.target.value as 'h1' | 'h2' | 'h3' | 'h4',
                                      })
                                    }
                                    style={{ backgroundColor: '#1A1630' }}
                                    className="font-mono text-xs font-semibold text-purple-300 rounded border border-white/[0.1] px-1.5 py-1 focus:outline-none cursor-pointer shrink-0"
                                  >
                                    <option value="h1">H1</option>
                                    <option value="h2">H2</option>
                                    <option value="h3">H3</option>
                                    <option value="h4">H4</option>
                                  </select>
                                  <span className="font-mono text-xs text-gray-400 tabular-nums shrink-0">
                                    · {index + 1}
                                  </span>
                                  {section.kind && section.kind !== 'standard' && (
                                    <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300 shrink-0">
                                      {section.kind === 'takeaways' ? 'Key Takeaways' : 'FAQ'}
                                    </span>
                                  )}
                                  <input
                                    type="text"
                                    aria-label={`Section ${index + 1} heading`}
                                    dir={isRtl ? 'rtl' : 'ltr'}
                                    value={section.heading}
                                    onChange={(e) => handleUpdateSection(section.id, { heading: e.target.value })}
                                    className={`flex-1 rounded-lg border border-white/[0.08] bg-[#0B0918] px-3 py-1.5 text-sm font-semibold text-white focus:border-purple-500/60 focus:outline-none ${
                                      isRtl ? 'text-right' : ''
                                    }`}
                                  />
                                </div>

                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const hasImage = section.imageUrl !== undefined;
                                      handleUpdateSection(section.id, {
                                        imageUrl: hasImage ? undefined : '',
                                        imageCaption: hasImage ? undefined : '',
                                      });
                                    }}
                                    title={
                                      section.imageUrl !== undefined ? 'Remove section image' : 'Add section image'
                                    }
                                    style={{ backgroundColor: 'transparent' }}
                                    className={`rounded-lg p-1.5 cursor-pointer ${
                                      section.imageUrl !== undefined
                                        ? 'text-purple-300 bg-purple-500/20'
                                        : 'text-gray-400 hover:bg-white/[0.08] hover:text-white'
                                    }`}
                                  >
                                    <ImageIcon size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={index === 0}
                                    onClick={() => handleMoveSection(index, -1)}
                                    title="Move section up"
                                    style={{ backgroundColor: 'transparent' }}
                                    className="rounded-lg p-1.5 text-gray-400 hover:bg-white/[0.08] hover:text-white disabled:opacity-30 cursor-pointer"
                                  >
                                    <ArrowUp size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={index === activeDraft.sections.length - 1}
                                    onClick={() => handleMoveSection(index, 1)}
                                    title="Move section down"
                                    style={{ backgroundColor: 'transparent' }}
                                    className="rounded-lg p-1.5 text-gray-400 hover:bg-white/[0.08] hover:text-white disabled:opacity-30 cursor-pointer"
                                  >
                                    <ArrowDown size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteSection(section.id)}
                                    title="Remove section"
                                    style={{ backgroundColor: 'transparent' }}
                                    className="rounded-lg p-1.5 text-gray-400 hover:bg-rose-500/15 hover:text-rose-300 cursor-pointer"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </div>
                              </div>

                              {section.imageUrl !== undefined && (
                                <div className="space-y-2.5 rounded-xl border border-white/[0.08] bg-[#0F0C22] p-3">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-[11px] font-medium text-purple-200">
                                      Article Section Image
                                    </span>
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setImagePickerTarget({
                                            mode: 'section',
                                            sectionId: section.id,
                                            heading: section.heading,
                                          })
                                        }
                                        style={{ backgroundColor: 'rgba(124, 58, 237, 0.25)' }}
                                        className="inline-flex items-center gap-1 rounded-md border border-purple-400/50 px-2 py-1 text-[11px] font-medium text-purple-100 hover:border-purple-300 hover:text-white cursor-pointer"
                                      >
                                        <Wand2 size={11} />
                                        <span>AI Image Generator</span>
                                      </button>
                                      <button
                                        type="button"
                                        disabled={sectionImageBusyId === section.id}
                                        onClick={() => handleAutoSectionImage(section)}
                                        title="Create a fresh AI image for this section right away"
                                        style={{ backgroundColor: '#1A1630' }}
                                        className="inline-flex items-center gap-1 rounded-md border border-purple-400/30 px-2 py-1 text-[11px] font-medium text-purple-200 hover:border-purple-400/60 hover:text-white disabled:opacity-60 cursor-pointer"
                                      >
                                        {sectionImageBusyId === section.id ? (
                                          <Loader2 size={11} className="animate-spin" />
                                        ) : (
                                          <Sparkles size={11} />
                                        )}
                                        <span>Generate AI</span>
                                      </button>
                                    </div>
                                  </div>

                                  {sanitizeCoverImageUrl(section.imageUrl || '') && (
                                    <div className="relative overflow-hidden rounded-lg border border-white/[0.08] bg-[#0B0918] min-h-[120px]">
                                      {sectionImageLoadState[section.id] === 'error' ? (
                                        <div className="flex flex-col items-center justify-center gap-2 py-8 px-4 text-center">
                                          <ImageIcon size={18} className="text-purple-300" />
                                          <p className="text-xs text-gray-300">
                                            AI image took too long or failed to load.
                                          </p>
                                          <button
                                            type="button"
                                            onClick={() => handleAutoSectionImage(section)}
                                            style={{ backgroundColor: '#6D28D9' }}
                                            className="inline-flex items-center gap-1 rounded-lg px-3 py-1 text-[11px] font-semibold text-white hover:opacity-95 cursor-pointer"
                                          >
                                            <RefreshCw size={11} />
                                            <span>Retry AI Image</span>
                                          </button>
                                        </div>
                                      ) : (
                                        <>
                                          <img
                                            key={section.imageUrl}
                                            src={sanitizeCoverImageUrl(section.imageUrl || '')}
                                            alt={section.imageCaption || section.heading || 'Section visual'}
                                            referrerPolicy="no-referrer"
                                            onLoad={() =>
                                              setSectionImageLoadState((prev) => ({
                                                ...prev,
                                                [section.id]: 'loaded',
                                              }))
                                            }
                                            onError={() =>
                                              setSectionImageLoadState((prev) => ({
                                                ...prev,
                                                [section.id]: 'error',
                                              }))
                                            }
                                            className="max-h-52 w-full object-cover"
                                          />
                                          {sectionImageLoadState[section.id] === 'loading' && (
                                            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-[#0B0918]/75 px-4 text-center">
                                              <Loader2 size={16} className="animate-spin text-purple-300" />
                                              <span className="text-xs font-medium text-purple-100">
                                                Creating section image…
                                              </span>
                                            </div>
                                          )}
                                        </>
                                      )}
                                    </div>
                                  )}

                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    <div>
                                      <label className="block text-[10px] uppercase tracking-wider text-gray-400 mb-1">
                                        Section Image URL
                                      </label>
                                      <input
                                        type="text"
                                        placeholder="https://example.com/section-chart.png"
                                        value={section.imageUrl || ''}
                                        onChange={(e) => handleUpdateSection(section.id, { imageUrl: e.target.value })}
                                        className="w-full rounded-lg border border-white/[0.08] bg-[#0B0918] px-2.5 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none"
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-[10px] uppercase tracking-wider text-gray-400 mb-1">
                                        Image Caption / Alt Text
                                      </label>
                                      <input
                                        type="text"
                                        placeholder="e.g., Workflow architecture diagram..."
                                        value={section.imageCaption || ''}
                                        onChange={(e) =>
                                          handleUpdateSection(section.id, { imageCaption: e.target.value })
                                        }
                                        className="w-full rounded-lg border border-white/[0.08] bg-[#0B0918] px-2.5 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none"
                                      />
                                    </div>
                                  </div>
                                </div>
                              )}

                              {selectionToolbar && selectionToolbar.sectionId === section.id && (
                                <div className="flex flex-wrap items-center gap-1 rounded-lg border border-purple-500/40 bg-[#1D173A] p-1.5 shadow-xl text-[11px] animate-in fade-in duration-150">
                                  <span className="text-purple-300 font-semibold px-1">Selected Text AI Polish:</span>
                                  {(['Rewrite', 'Simplify', 'Fix Grammar', 'Humanize'] as const).map((act) => (
                                    <button
                                      key={act}
                                      type="button"
                                      disabled={rewritingSectionId === section.id}
                                      onClick={() => void handleSelectionAction(act)}
                                      style={{ backgroundColor: '#2A214A' }}
                                      className="rounded px-2 py-0.5 text-white hover:bg-purple-600/40 disabled:opacity-50 cursor-pointer"
                                    >
                                      {act}
                                    </button>
                                  ))}
                                  <button
                                    type="button"
                                    onClick={() => setSelectionToolbar(null)}
                                    className="p-0.5 text-gray-400 hover:text-white cursor-pointer ml-1"
                                    title="Close selection toolbar"
                                  >
                                    <X size={11} />
                                  </button>
                                </div>
                              )}

                              <textarea
                                rows={5}
                                aria-label={`Section ${index + 1} body`}
                                dir={isRtl ? 'rtl' : 'ltr'}
                                value={section.body}
                                onChange={(e) => handleUpdateSection(section.id, { body: e.target.value })}
                                onSelect={(e) => {
                                  const target = e.currentTarget;
                                  const start = target.selectionStart;
                                  const end = target.selectionEnd;
                                  const text = target.value.substring(start, end).trim();

                                  if (text.length >= 3) {
                                    setSelectionToolbar({
                                      sectionId: section.id,
                                      text,
                                      start,
                                      end,
                                    });
                                  } else {
                                    setSelectionToolbar((prev) => (prev?.sectionId === section.id ? null : prev));
                                  }
                                }}
                                placeholder="Write or generate section markdown..."
                                className={`w-full rounded-xl border border-white/[0.08] bg-[#0B0918] px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed text-gray-100 placeholder-gray-500 focus:border-purple-500/60 focus:outline-none ${
                                  isRtl ? 'text-right' : ''
                                }`}
                              />

                              {section.generationError && (
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-950/30 px-3 py-2 text-xs text-amber-200">
                                  <span className="inline-flex items-center gap-1.5">
                                    <AlertTriangle size={13} className="shrink-0 text-amber-300" />
                                    <span>Section generation issue: {section.generationError}</span>
                                  </span>
                                  <button
                                    type="button"
                                    disabled={retryingSectionId === section.id}
                                    onClick={() => void handleRetryFailedSection(section, index)}
                                    style={{ backgroundColor: '#2A214A' }}
                                    className="inline-flex items-center gap-1 rounded-lg border border-purple-400/35 px-2.5 py-1 text-[11px] font-semibold text-purple-100 hover:bg-purple-600/30 disabled:opacity-50 cursor-pointer"
                                  >
                                    {retryingSectionId === section.id ? (
                                      <Loader2 size={11} className="animate-spin" />
                                    ) : (
                                      <RefreshCw size={11} />
                                    )}
                                    <span>Retry Section</span>
                                  </button>
                                </div>
                              )}

                              {/* Inline Section Rewrite Toolbar */}
                              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                <span className="text-[11px] text-gray-400 mr-1">AI Polish:</span>
                                {(
                                  [
                                    { id: 'expand', label: 'Expand' },
                                    { id: 'shorten', label: 'Shorten' },
                                    { id: 'clarify', label: 'Clarify' },
                                    { id: 'seo', label: 'Boost SEO' },
                                  ] as const
                                ).map((act) => (
                                  <button
                                    key={act.id}
                                    type="button"
                                    disabled={isRewriting}
                                    onClick={() => void handleRewriteSection(section, act.id)}
                                    style={{ backgroundColor: '#1A1630' }}
                                    className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] px-2.5 py-1 text-[11px] text-gray-200 hover:border-purple-400/45 hover:text-white disabled:opacity-50 whitespace-nowrap cursor-pointer"
                                  >
                                    {isRewriting ? <Loader2 size={10} className="animate-spin" /> : null}
                                    <span>{act.label}</span>
                                  </button>
                                ))}
                                <button
                                  type="button"
                                  disabled={isRewriting}
                                  onClick={() => setCustomInstructionTarget(isCustomOpen ? null : section.id)}
                                  style={{ backgroundColor: isCustomOpen ? '#6D28D9' : '#1A1630' }}
                                  className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] px-2.5 py-1 text-[11px] text-gray-200 hover:border-purple-400/45 whitespace-nowrap cursor-pointer"
                                >
                                  <span>Custom Instruction</span>
                                </button>
                              </div>

                              {isCustomOpen && (
                                <div className="flex flex-wrap gap-2 pt-1">
                                  <input
                                    type="text"
                                    value={customInstructionText}
                                    onChange={(e) => setCustomInstructionText(e.target.value)}
                                    placeholder="e.g., Add a concrete code example and 2 bullet tips..."
                                    className="flex-1 rounded-lg border border-white/[0.1] bg-[#0B0918] px-3 py-1.5 text-xs text-white placeholder-gray-500 focus:border-purple-500/60 focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    disabled={isRewriting || !customInstructionText.trim()}
                                    onClick={() => void handleRewriteSection(section, 'custom', customInstructionText)}
                                    style={{ backgroundColor: '#6D28D9' }}
                                    className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 whitespace-nowrap cursor-pointer"
                                  >
                                    Apply Rewrite
                                  </button>
                                </div>
                              )}
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {viewTab === 'templates' && (
                  <BlogTemplatesAndLayoutsTab
                    activeDraft={activeDraft}
                    copiedFormat={copiedFormat}
                    onApplyTemplate={handleApplyTemplate}
                    onSelectBloggerLayout={(layoutId: BloggerLayoutId) => {
                      updateActiveDraft({ bloggerLayout: layoutId });
                      toast.success('Updated Blogger post layout.');
                    }}
                    onCopyBloggerHtml={() => void handleCopy('blogger-html')}
                    onOpenExternalPublish={() => setViewTab('external-publish')}
                  />
                )}

                {viewTab === 'seo-preview' && (
                  <Suspense fallback={<StudioTabLoadingFallback label="Loading SEO preview…" />}>
                    <LazyBlogSeoPreviewTab
                      activeDraft={activeDraft}
                      isRtl={isRtl}
                      resolvedCoverUrl={resolvedCoverUrl}
                      coverImageError={coverImageError}
                      hasInvalidNonEmptyCover={hasInvalidNonEmptyCover}
                      onCoverImageError={() => setCoverImageError(true)}
                    />
                  </Suspense>
                )}

                {viewTab === 'seo-analyzer' && (
                  <Suspense fallback={<StudioTabLoadingFallback label="Loading SEO analyzer…" />}>
                    <LazySeoAnalyzerPanel
                      analysis={seoAnalysis}
                      onAddKeyword={(keyword) => {
                        const clean = keyword.trim();

                        if (clean && !activeDraft.keywords.some((k) => k.toLowerCase() === clean.toLowerCase())) {
                          updateActiveDraft({ keywords: [...activeDraft.keywords, clean] });
                        }
                      }}
                      onRemoveKeyword={handleRemoveKeyword}
                      onJumpToEditor={() => setViewTab('editor')}
                    />
                  </Suspense>
                )}

                {viewTab === 'dashboard' && (
                  <Suspense fallback={<StudioTabLoadingFallback label="Loading analytics dashboard…" />}>
                    <LazyBlogAnalyticsDashboard
                      drafts={drafts}
                      activeDraftId={activeDraft.id}
                      bloggerBlogId={bloggerBlogId}
                      bloggerAccessToken={bloggerToken}
                      bloggerApiKey={bloggerApiKey}
                      bloggerOAuthConnected={bloggerOAuthConnected}
                      onOpenPublishTab={() => setViewTab('external-publish')}
                      onSelectDraftAndEdit={(articleId) => {
                        selectBlogDraft(articleId);
                        setViewTab('editor');
                      }}
                      onAddKeywordToDraft={(articleId, keyword) => {
                        const target = drafts.find((d) => d.id === articleId);
                        const clean = keyword.trim();

                        if (target && clean && !target.keywords.some((k) => k.toLowerCase() === clean.toLowerCase())) {
                          upsertBlogDraft({
                            ...target,
                            keywords: [...target.keywords, clean],
                          });
                        }
                      }}
                      onRemoveKeywordFromDraft={(articleId, keyword) => {
                        const target = drafts.find((d) => d.id === articleId);
                        const lower = keyword.trim().toLowerCase();

                        if (target && target.keywords.some((k) => k.toLowerCase() === lower)) {
                          upsertBlogDraft({
                            ...target,
                            keywords: target.keywords.filter((k) => k.toLowerCase() !== lower),
                          });
                        }
                      }}
                    />
                  </Suspense>
                )}

                {viewTab === 'external-publish' && (
                  <Suspense fallback={<StudioTabLoadingFallback label="Loading publishing options…" />}>
                    <LazyBlogExternalPublishTab
                      activeDraft={activeDraft}
                      isUploadedCover={isUploadedCover}
                      copiedFormat={copiedFormat}
                      onCopy={(format) => void handleCopy(format)}
                      guidePlatform={guidePlatform}
                      setGuidePlatform={setGuidePlatform}
                      guideSectionRef={guideSectionRef}
                      wpSiteUrl={wpSiteUrl}
                      setWpSiteUrl={setWpSiteUrl}
                      wpUsername={wpUsername}
                      setWpUsername={setWpUsername}
                      wpAppPassword={wpAppPassword}
                      setWpAppPassword={setWpAppPassword}
                      wpStatus={wpStatus}
                      setWpStatus={setWpStatus}
                      wpBusy={wpBusy}
                      wpError={wpError}
                      wpPublishedLink={wpPublishedLink}
                      onDownloadWordPressXml={handleDownloadWordPressXml}
                      onPublishWordPress={() => void handlePublishWordPress()}
                      bloggerBlogId={bloggerBlogId}
                      setBloggerBlogId={setBloggerBlogId}
                      bloggerBlogName={bloggerBlogName}
                      setBloggerBlogName={setBloggerBlogName}
                      bloggerLookupUrl={bloggerLookupUrl}
                      setBloggerLookupUrl={setBloggerLookupUrl}
                      bloggerToken={bloggerToken}
                      setBloggerToken={setBloggerToken}
                      bloggerApiKey={bloggerApiKey}
                      setBloggerApiKey={setBloggerApiKey}
                      bloggerLabelsInput={bloggerLabelsInput}
                      setBloggerLabelsInput={setBloggerLabelsInput}
                      bloggerOAuthConfigured={bloggerOAuthConfigured}
                      bloggerOAuthUsingCustomCredentials={bloggerOAuthUsingCustomCredentials}
                      bloggerOAuthCallbackUrl={bloggerOAuthCallbackUrl}
                      bloggerOAuthSetupOpen={bloggerOAuthSetupOpen}
                      setBloggerOAuthSetupOpen={setBloggerOAuthSetupOpen}
                      bloggerClientIdInput={bloggerClientIdInput}
                      setBloggerClientIdInput={setBloggerClientIdInput}
                      bloggerClientSecretInput={bloggerClientSecretInput}
                      setBloggerClientSecretInput={setBloggerClientSecretInput}
                      bloggerOAuthConfigBusy={bloggerOAuthConfigBusy}
                      onSaveBloggerOAuthConfig={() => void handleSaveBloggerOAuthConfig()}
                      onSaveAndConnectBloggerOAuth={() => void handleSaveAndConnectBloggerOAuth()}
                      onClearBloggerOAuthConfig={() => void handleClearBloggerOAuthConfig()}
                      bloggerOAuthConnected={bloggerOAuthConnected}
                      bloggerHasRefreshToken={bloggerHasRefreshToken}
                      bloggerOAuthSessionExpired={bloggerOAuthSessionExpired}
                      bloggerHasServerApiKey={bloggerHasServerApiKey}
                      bloggerOAuthBlogs={bloggerOAuthBlogs}
                      bloggerOAuthBlogsError={bloggerOAuthBlogsError}
                      bloggerOAuthBusy={bloggerOAuthBusy}
                      bloggerLookupBusy={bloggerLookupBusy}
                      bloggerPublishMode={bloggerPublishMode}
                      setBloggerPublishMode={setBloggerPublishMode}
                      bloggerScheduledAt={bloggerScheduledAt}
                      setBloggerScheduledAt={setBloggerScheduledAt}
                      bloggerIncludeCover={bloggerIncludeCover}
                      setBloggerIncludeCover={setBloggerIncludeCover}
                      bloggerPostAction={bloggerPostAction}
                      setBloggerPostAction={setBloggerPostAction}
                      bloggerBusy={bloggerBusy}
                      bloggerError={bloggerError}
                      bloggerPublishedUrl={bloggerPublishedUrl}
                      onDownloadBloggerXml={handleDownloadBloggerXml}
                      onConnectBloggerOAuth={() => void handleConnectBloggerOAuth()}
                      onRefreshBloggerOAuthStatus={() => void handleRefreshBloggerOAuthStatus()}
                      onDisconnectBloggerOAuth={() => void handleDisconnectBloggerOAuth()}
                      onLookupBloggerByUrl={() => void handleLookupBloggerByUrl()}
                      onPublishBlogger={() => void handlePublishBlogger()}
                      onSelectBloggerLayout={(layoutId: BloggerLayoutId) => {
                        updateActiveDraft({ bloggerLayout: layoutId });
                      }}
                      onOpenTemplatesAndLayouts={() => setViewTab('templates')}
                    />
                  </Suspense>
                )}
              </main>
            </div>
            <footer className="flex items-center justify-between border-t border-white/[0.06] bg-[#0F0C20] px-4 py-1.5 text-[11px] text-gray-400">
              <span>Images are created locally inside NovaBuilder and auto-saved as .jpg in your project.</span>
              <span
                title={
                  imageEngineStatus === 'ready'
                    ? 'Built-in local image engine is ready.'
                    : imageEngineStatus === 'optimizing'
                      ? `Preparing built-in local image engine${imageEngineProgress !== undefined ? ` (${imageEngineProgress}%)` : ''}.`
                      : 'Instant offline graphic mode is active.'
                }
                className="inline-flex items-center gap-1.5 text-[11px] text-gray-300 shrink-0"
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    imageEngineStatus === 'ready'
                      ? 'bg-emerald-400'
                      : imageEngineStatus === 'optimizing'
                        ? 'bg-amber-400 animate-pulse'
                        : 'bg-emerald-400/80'
                  }`}
                />
                <span>
                  {imageEngineStatus === 'ready'
                    ? 'Local Engine Ready'
                    : imageEngineStatus === 'optimizing'
                      ? `Optimizing${imageEngineProgress !== undefined ? ` ${imageEngineProgress}%` : ''}`
                      : 'Offline Ready'}
                </span>
              </span>
            </footer>
            {imagePickerTarget && (
              <Suspense fallback={null}>
                <LazyBlogImagePickerModal
                  open={Boolean(imagePickerTarget)}
                  mode={imagePickerTarget.mode}
                  articleSlug={activeDraft.slug || slugifyTitle(activeDraft.title || activeDraft.topic || 'article')}
                  articleCategory={activeDraft.category}
                  sectionIndex={
                    imagePickerTarget.mode === 'section'
                      ? Math.max(
                          1,
                          activeDraft.sections.findIndex((item) => item.id === imagePickerTarget.sectionId) + 1,
                        )
                      : undefined
                  }
                  initialQuery={
                    imagePickerTarget.mode === 'cover'
                      ? activeDraft.title.trim() || activeDraft.topic.trim() || 'Modern Editorial Guide'
                      : imagePickerTarget.heading.trim() || activeDraft.title.trim() || activeDraft.topic.trim()
                  }
                  sectionLabel={imagePickerTarget.mode === 'section' ? imagePickerTarget.heading : undefined}
                  engineMode={imageEngineMode}
                  onEngineModeChange={handleImageEngineModeChange}
                  onClose={() => setImagePickerTarget(null)}
                  onSelect={handleImagePickerSelect}
                />
              </Suspense>
            )}
          </RadixDialog.Content>
        </div>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
