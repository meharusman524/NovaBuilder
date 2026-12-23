import * as RadixDialog from '@radix-ui/react-dialog';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  FolderOpen,
  Image as ImageIcon,
  LayoutTemplate,
  Loader2,
  Lock,
  Maximize2,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Square,
  Sun,
  Unlock,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BLOG_IMAGE_STYLES,
  DEFAULT_IMAGE_ADJUSTMENTS,
  DEFAULT_NEGATIVE_PROMPT,
  IMAGE_ASPECT_RATIOS,
  IMAGE_QUALITY_PRESETS,
  LOCAL_MODEL_CATALOG,
  applyImageAdjustmentsAndExportJpeg,
  buildBlogImageFileName,
  checkImageEngineStatusDetail,
  downloadImageDataUrl,
  downloadLocalImageModel,
  enhanceBlogImagePrompt,
  generateBlogImage,
  getAspectRatioMeta,
  getElectronImageEngineBridge,
  getPreferredImageEngineMode,
  importLocalImageModel,
  listLocalImageModels,
  openLocalImageModelsFolder,
  renderBrandedCanvasImage,
  saveBlogImageToProject,
  selectLocalImageModel,
  setLocalImageComputeBackend,
  setPreferredImageEngineMode,
  type BlogImageStyle,
  type ImageAdjustments,
  type ImageAspectRatio,
  type ImageComputeBackend,
  type ImageEngineMode,
  type ImageEngineStatus,
  type ImageQualityPreset,
  type LocalImageModelInfo,
  type LocalModelCatalogEntry,
  type PreferredComputeBackend,
  type SystemHardwareSpecs,
} from '~/lib/blog/blogImageService';

export interface BlogImagePickerModalProps {
  open: boolean;
  mode: 'cover' | 'section';
  initialQuery: string;
  articleSlug: string;
  articleCategory?: string;
  sectionIndex?: number;
  sectionLabel?: string;
  engineMode?: ImageEngineMode;
  onEngineModeChange?: (mode: ImageEngineMode) => void;
  onClose: () => void;
  onSelect: (result: { url: string; caption?: string; savedPath?: string; source?: 'local-engine' | 'canvas' }) => void;
}

const COVER_IDEA_CHIPS = [
  'Minimal laptop workspace',
  'Modern editorial studio',
  'Abstract glowing technology',
  'Clean desk coffee notebook',
];

const SECTION_IDEA_CHIPS = [
  'Simple step-by-step workflow',
  'Key insights overview',
  'Clean analytics highlights',
  'Practical implementation guide',
];

const ENGINE_MODES: Array<{
  id: ImageEngineMode;
  label: string;
  subtitle: string;
}> = [
  {
    id: 'auto',
    label: 'Auto (Smart)',
    subtitle: 'Local AI when ready, else Canvas',
  },
  {
    id: 'local-engine',
    label: 'Local AI Engine',
    subtitle: 'Built-in SD model (no fallback)',
  },
  {
    id: 'canvas',
    label: 'HTML5 Canvas',
    subtitle: 'Instant offline text + backdrop',
  },
];

interface ImageHistoryEntry {
  id: string;
  dataUrl: string;
  prompt: string;
  style: BlogImageStyle;
  source: 'local-engine' | 'canvas';
  seed: number;
  aspectRatio: ImageAspectRatio;
}

const MAX_HISTORY_ITEMS = 6;

function formatElapsed(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;

  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '';
  }

  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

export default function BlogImagePickerModal({
  open,
  mode,
  initialQuery,
  articleSlug,
  articleCategory,
  sectionIndex,
  sectionLabel,
  engineMode: controlledEngineMode,
  onEngineModeChange,
  onClose,
  onSelect,
}: BlogImagePickerModalProps) {
  const [aiPrompt, setAiPrompt] = useState(initialQuery);
  const [caption, setCaption] = useState(sectionLabel || initialQuery);
  const [aiStyle, setAiStyle] = useState<BlogImageStyle>('editorial-photo');
  const defaultAspectRatio: ImageAspectRatio = mode === 'cover' ? 'og-191-1' : 'wide-16-9';
  const [aspectRatio, setAspectRatio] = useState<ImageAspectRatio>(defaultAspectRatio);
  const [qualityPreset, setQualityPreset] = useState<ImageQualityPreset>('fast');
  const [negativePrompt, setNegativePrompt] = useState<string>(DEFAULT_NEGATIVE_PROMPT);
  const [seedLocked, setSeedLocked] = useState(false);
  const [lockedSeed, setLockedSeed] = useState('12345');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [previousPrompt, setPreviousPrompt] = useState<string | null>(null);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [adjustments, setAdjustments] = useState<ImageAdjustments>(DEFAULT_IMAGE_ADJUSTMENTS);
  const [showAdjustments, setShowAdjustments] = useState(false);

  const [engineMode, setEngineMode] = useState<ImageEngineMode>(
    () => controlledEngineMode ?? getPreferredImageEngineMode(),
  );

  const [previewUrl, setPreviewUrl] = useState('');
  const [previewSource, setPreviewSource] = useState<'local-engine' | 'canvas'>('canvas');
  const [activeSeed, setActiveSeed] = useState<number>(12345);
  const [history, setHistory] = useState<ImageHistoryEntry[]>([]);
  const [generating, setGenerating] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [fallbackNote, setFallbackNote] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [lastGeneratedPrompt, setLastGeneratedPrompt] = useState('');
  const [lastGeneratedStyle, setLastGeneratedStyle] = useState<BlogImageStyle>('editorial-photo');
  const [lastGeneratedRatio, setLastGeneratedRatio] = useState<ImageAspectRatio>(defaultAspectRatio);
  const [lastGeneratedQuality, setLastGeneratedQuality] = useState<ImageQualityPreset>('fast');
  const [lastGeneratedNegative, setLastGeneratedNegative] = useState<string>(DEFAULT_NEGATIVE_PROMPT);

  const abortControllerRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const wasOpenRef = useRef(false);

  const [engineStatus, setEngineStatus] = useState<ImageEngineStatus>('standard');
  const [engineProgress, setEngineProgress] = useState<number | undefined>(undefined);
  const [engineError, setEngineError] = useState<string | undefined>(undefined);
  const [electronSupported, setElectronSupported] = useState(false);
  const [installedModels, setInstalledModels] = useState<LocalImageModelInfo[]>([]);
  const [catalogModels, setCatalogModels] = useState<readonly LocalModelCatalogEntry[]>(LOCAL_MODEL_CATALOG);
  const [hardwareSpecs, setHardwareSpecs] = useState<SystemHardwareSpecs | undefined>(undefined);
  const [recommendedModelId, setRecommendedModelId] = useState<string | undefined>(undefined);
  const [downloadingModelId, setDownloadingModelId] = useState<string | undefined>(undefined);
  const [computeBackend, setComputeBackend] = useState<ImageComputeBackend>('cpu');
  const [preferredBackend, setPreferredBackend] = useState<PreferredComputeBackend>('auto');
  const [availableBackends, setAvailableBackends] = useState<ImageComputeBackend[]>(['cpu']);
  const [activeModel, setActiveModel] = useState<string>('');
  const [modelActionBusy, setModelActionBusy] = useState(false);
  const [modelActionError, setModelActionError] = useState<string | null>(null);

  const ideaChips = useMemo(() => (mode === 'cover' ? COVER_IDEA_CHIPS : SECTION_IDEA_CHIPS), [mode]);

  useEffect(() => {
    if (controlledEngineMode) {
      setEngineMode(controlledEngineMode);
    }
  }, [controlledEngineMode]);

  const refreshEngineAndModels = useCallback(async () => {
    const detail = await checkImageEngineStatusDetail({ allowHttpProbe: true });
    setEngineStatus(detail.status);
    setEngineProgress(detail.progress);
    setEngineError(detail.lastError);
    setDownloadingModelId(detail.downloadingModelId);

    if (detail.hardwareSpecs) {
      setHardwareSpecs(detail.hardwareSpecs);
    }

    if (detail.recommendedModelId) {
      setRecommendedModelId(detail.recommendedModelId);
    }

    if (detail.activeModel) {
      setActiveModel(detail.activeModel);
    }

    if (detail.computeBackend) {
      setComputeBackend(detail.computeBackend);
    }

    if (detail.preferredBackend) {
      setPreferredBackend(detail.preferredBackend);
    }

    if (detail.availableBackends?.length) {
      setAvailableBackends(detail.availableBackends);
    }

    const modelList = await listLocalImageModels();
    setElectronSupported(modelList.supported);
    setCatalogModels(modelList.catalog);

    if (modelList.hardwareSpecs) {
      setHardwareSpecs(modelList.hardwareSpecs);
    }

    if (modelList.recommendedModelId) {
      setRecommendedModelId(modelList.recommendedModelId);
    }

    if (modelList.supported) {
      setInstalledModels(modelList.models);

      if (modelList.activeModel) {
        setActiveModel(modelList.activeModel);
      }
    }
  }, []);

  useEffect(() => {
    if (!open) {
      return undefined;
    }

    void refreshEngineAndModels();

    const bridge = getElectronImageEngineBridge();

    const unsubscribe = bridge?.onStatusChange?.((info) => {
      if (info?.status) {
        setEngineStatus(info.status);
        setEngineProgress(typeof info.progress === 'number' ? info.progress : undefined);
        setEngineError(info.lastError);
        setDownloadingModelId(info.downloadingModelId);

        if (info.hardwareSpecs) {
          setHardwareSpecs(info.hardwareSpecs);
        }

        if (info.recommendedModelId) {
          setRecommendedModelId(info.recommendedModelId);
        }

        if (info.activeModel) {
          setActiveModel(info.activeModel);
        }

        if (info.computeBackend) {
          setComputeBackend(info.computeBackend);
        }

        if (info.preferredBackend) {
          setPreferredBackend(info.preferredBackend);
        }

        if (info.availableBackends?.length) {
          setAvailableBackends(info.availableBackends);
        }
      }
    });

    return () => {
      unsubscribe?.();
    };
  }, [open, refreshEngineAndModels]);

  const cancelGeneration = useCallback(() => {
    requestIdRef.current += 1;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }

    setGenerating(false);
    setElapsedSeconds(0);
  }, []);

  useEffect(() => {
    if (!generating) {
      setElapsedSeconds(0);

      return undefined;
    }

    setElapsedSeconds(0);

    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);

    return () => {
      window.clearInterval(timer);
    };
  }, [generating]);

  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
    };
  }, []);

  const pushHistoryEntry = useCallback((entry: ImageHistoryEntry) => {
    setHistory((prev) => {
      const deduped = prev.filter((item) => item.dataUrl !== entry.dataUrl);

      return [entry, ...deduped].slice(0, MAX_HISTORY_ITEMS);
    });
  }, []);

  const runGenerate = useCallback(
    async (
      nextPrompt: string,
      nextStyle: BlogImageStyle,
      targetMode?: ImageEngineMode,
      overrides?: {
        aspectRatio?: ImageAspectRatio;
        qualityPreset?: ImageQualityPreset;
        negativePrompt?: string;
        forceNewSeed?: boolean;
      },
    ) => {
      const activeMode = targetMode ?? engineMode;
      const activeRatio = overrides?.aspectRatio ?? aspectRatio;
      const activeQuality = overrides?.qualityPreset ?? qualityPreset;
      const activeNegative = overrides?.negativePrompt ?? negativePrompt;

      const clean =
        nextPrompt.trim() || initialQuery.trim() || (mode === 'cover' ? 'Modern Editorial Guide' : 'Section Highlight');

      const parsedLockedSeed = Number.parseInt(lockedSeed, 10);

      const useLockedSeed =
        seedLocked && !overrides?.forceNewSeed && Number.isFinite(parsedLockedSeed) && parsedLockedSeed >= 0;

      const seed = useLockedSeed ? parsedLockedSeed : Math.floor(Math.random() * 999999);

      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }

      const requestId = ++requestIdRef.current;

      setActiveSeed(seed);

      if (!seedLocked) {
        setLockedSeed(String(seed));
      }

      setLastGeneratedPrompt(clean);
      setLastGeneratedStyle(nextStyle);
      setLastGeneratedRatio(activeRatio);
      setLastGeneratedQuality(activeQuality);
      setLastGeneratedNegative(activeNegative);
      setGenerationError(null);
      setFallbackNote(null);

      if (activeMode === 'canvas') {
        const canvasUrl = renderBrandedCanvasImage({
          prompt: clean,
          style: nextStyle,
          mode,
          aspectRatio: activeRatio,
          seed,
          category: articleCategory,
        });
        setPreviewUrl(canvasUrl);
        setPreviewSource('canvas');
        setGenerating(false);
        pushHistoryEntry({
          id: `canvas-${Date.now()}-${requestId}`,
          dataUrl: canvasUrl,
          prompt: clean,
          style: nextStyle,
          source: 'canvas',
          seed,
          aspectRatio: activeRatio,
        });

        return;
      }

      if (activeMode === 'auto') {
        // Show an instant offline branded Canvas graphic right away while trying Local AI.
        const instantCanvasUrl = renderBrandedCanvasImage({
          prompt: clean,
          style: nextStyle,
          mode,
          aspectRatio: activeRatio,
          seed,
          category: articleCategory,
        });
        setPreviewUrl(instantCanvasUrl);
        setPreviewSource('canvas');
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;
      setGenerating(true);

      try {
        const result = await generateBlogImage({
          prompt: clean,
          slug: articleSlug,
          style: nextStyle,
          mode,
          engineMode: activeMode,
          ...(activeModel ? { modelFilename: activeModel } : {}),
          negativePrompt: activeNegative,
          qualityPreset: activeQuality,
          aspectRatio: activeRatio,
          seed,
          sectionIndex,
          category: articleCategory,
          saveToProject: false,
          signal: controller.signal,
        });

        if (requestId !== requestIdRef.current) {
          return;
        }

        setPreviewUrl(result.dataUrl);
        setPreviewSource(result.source);
        pushHistoryEntry({
          id: `${result.source}-${Date.now()}-${requestId}`,
          dataUrl: result.dataUrl,
          prompt: clean,
          style: nextStyle,
          source: result.source,
          seed,
          aspectRatio: activeRatio,
        });

        if (result.source === 'canvas' && result.fallbackReason) {
          setFallbackNote(result.fallbackReason);
        }
      } catch (error) {
        if (requestId !== requestIdRef.current) {
          return;
        }

        if ((error instanceof Error && error.name === 'AbortError') || controller.signal.aborted) {
          return;
        }

        setGenerationError(error instanceof Error ? error.message : 'Local AI engine could not generate an image.');
      } finally {
        if (requestId === requestIdRef.current) {
          abortControllerRef.current = null;
          setGenerating(false);
        }
      }
    },
    [
      activeModel,
      articleCategory,
      articleSlug,
      aspectRatio,
      engineMode,
      initialQuery,
      lockedSeed,
      mode,
      negativePrompt,
      pushHistoryEntry,
      qualityPreset,
      sectionIndex,
      seedLocked,
    ],
  );

  useEffect(() => {
    if (!open) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        cancelGeneration();
      }

      return;
    }

    if (wasOpenRef.current) {
      return;
    }

    wasOpenRef.current = true;

    const startQuery = initialQuery.trim() || (mode === 'cover' ? 'Modern Editorial Guide' : 'Section Visual');
    const initialMode = controlledEngineMode ?? getPreferredImageEngineMode();
    const initialRatio: ImageAspectRatio = mode === 'cover' ? 'og-191-1' : 'wide-16-9';

    setAiPrompt(startQuery);
    setCaption(sectionLabel?.trim() || startQuery);
    setAiStyle('editorial-photo');
    setAspectRatio(initialRatio);
    setQualityPreset('fast');
    setNegativePrompt(DEFAULT_NEGATIVE_PROMPT);
    setSeedLocked(false);
    setShowAdvanced(false);
    setPreviousPrompt(null);
    setZoomOpen(false);
    setAdjustments(DEFAULT_IMAGE_ADJUSTMENTS);
    setShowAdjustments(false);
    setEngineMode(initialMode);
    setHistory([]);
    setGenerationError(null);
    setFallbackNote(null);

    if (initialMode === 'local-engine') {
      // Avoid burning CPU automatically on modal open — wait for explicit Generate click.
      setPreviewUrl('');
      setPreviewSource('local-engine');
      setLastGeneratedPrompt('');
      setLastGeneratedStyle('editorial-photo');
      setLastGeneratedRatio(initialRatio);
      setLastGeneratedQuality('fast');
      setLastGeneratedNegative(DEFAULT_NEGATIVE_PROMPT);
      setGenerating(false);

      return;
    }

    void runGenerate(startQuery, 'editorial-photo', initialMode, {
      aspectRatio: initialRatio,
      qualityPreset: 'fast',
      negativePrompt: DEFAULT_NEGATIVE_PROMPT,
    });
  }, [open, initialQuery, mode, sectionLabel, controlledEngineMode, cancelGeneration, runGenerate]);

  const handleModeSwitch = (nextMode: ImageEngineMode) => {
    cancelGeneration();

    const persisted = setPreferredImageEngineMode(nextMode);
    setEngineMode(persisted);
    onEngineModeChange?.(persisted);
    void runGenerate(aiPrompt, aiStyle, persisted);
  };

  const handleSelectModel = async (filename: string) => {
    if (!filename || modelActionBusy) {
      return;
    }

    setModelActionBusy(true);
    setModelActionError(null);

    try {
      await selectLocalImageModel(filename);
      setActiveModel(filename);
      await refreshEngineAndModels();
    } catch (error) {
      setModelActionError(error instanceof Error ? error.message : 'Failed to switch model.');
    } finally {
      setModelActionBusy(false);
    }
  };

  const handleImportModel = async () => {
    if (modelActionBusy) {
      return;
    }

    setModelActionBusy(true);
    setModelActionError(null);

    try {
      const res = await importLocalImageModel();

      if (res.error) {
        setModelActionError(res.error);
      } else if (!res.canceled && res.model) {
        setActiveModel(res.model.filename);
        await refreshEngineAndModels();
      }
    } catch (error) {
      setModelActionError(error instanceof Error ? error.message : 'Failed to add model.');
    } finally {
      setModelActionBusy(false);
    }
  };

  const handleDownloadCatalogModel = async (modelId: string) => {
    if (modelActionBusy || Boolean(downloadingModelId)) {
      return;
    }

    setModelActionBusy(true);
    setModelActionError(null);
    setDownloadingModelId(modelId);

    try {
      const res = await downloadLocalImageModel(modelId);

      if (!res.ok) {
        setModelActionError(res.error || 'Could not download selected model.');
      } else {
        await refreshEngineAndModels();
      }
    } catch (error) {
      setModelActionError(error instanceof Error ? error.message : 'Failed to download model.');
    } finally {
      setModelActionBusy(false);
      setDownloadingModelId(undefined);
    }
  };

  const handleSelectBackend = async (nextBackend: PreferredComputeBackend) => {
    if (modelActionBusy) {
      return;
    }

    setModelActionBusy(true);
    setModelActionError(null);
    setPreferredBackend(nextBackend);

    try {
      const res = await setLocalImageComputeBackend(nextBackend);

      if (res.computeBackend) {
        setComputeBackend(res.computeBackend);
      }

      if (res.availableBackends?.length) {
        setAvailableBackends(res.availableBackends);
      }

      await refreshEngineAndModels();
    } catch (error) {
      setModelActionError(error instanceof Error ? error.message : 'Failed to switch compute backend.');
    } finally {
      setModelActionBusy(false);
    }
  };

  const handleEnhancePrompt = () => {
    const enhanced = enhanceBlogImagePrompt(aiPrompt, aiStyle, mode);

    if (enhanced !== aiPrompt) {
      setPreviousPrompt(aiPrompt);
      setAiPrompt(enhanced);
    }
  };

  const getProcessedExportUrl = async (): Promise<string> => {
    const meta = getAspectRatioMeta(aspectRatio, mode);
    const overlayText = adjustments.overlayText?.trim() || caption.trim() || aiPrompt.trim();

    return applyImageAdjustmentsAndExportJpeg(
      previewUrl,
      { ...adjustments, overlayText },
      {
        targetWidth: meta.exportWidth,
        targetHeight: meta.exportHeight,
        quality: 0.9,
      },
    );
  };

  const handleDownloadJpg = async () => {
    if (!previewUrl) {
      return;
    }

    const exportUrl = await getProcessedExportUrl();
    const filename = buildBlogImageFileName(articleSlug || aiPrompt || 'blog-image', mode, sectionIndex);
    downloadImageDataUrl(exportUrl, filename);
  };

  const handleConfirmInsert = async () => {
    if (!previewUrl || saving) {
      return;
    }

    setSaving(true);

    try {
      const finalUrl = await getProcessedExportUrl();

      const saved = await saveBlogImageToProject({
        dataUrl: finalUrl,
        slug: articleSlug,
        mode,
        sectionIndex,
      });

      onSelect({
        url: finalUrl,
        caption: caption.trim() || aiPrompt.trim() || sectionLabel || initialQuery,
        savedPath: saved.savedPath,
        source: previewSource,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const ratioMeta = getAspectRatioMeta(aspectRatio, mode);
  const qualityMeta = IMAGE_QUALITY_PRESETS.find((item) => item.id === qualityPreset) || IMAGE_QUALITY_PRESETS[0];

  const backendLabel = computeBackend === 'vulkan' ? 'Vulkan GPU' : computeBackend === 'cuda' ? 'CUDA GPU' : 'CPU';

  const hasAdjustedFilters =
    adjustments.brightness !== 100 ||
    adjustments.contrast !== 100 ||
    adjustments.saturation !== 100 ||
    adjustments.showTitleOverlay;
  const previewFilterStyle = {
    filter: `brightness(${adjustments.brightness}%) contrast(${adjustments.contrast}%) saturate(${adjustments.saturation}%)`,
  };

  const overlayHeadline = adjustments.overlayText?.trim() || caption.trim() || aiPrompt.trim();

  const hasPendingChanges =
    aiPrompt.trim() !== lastGeneratedPrompt ||
    aiStyle !== lastGeneratedStyle ||
    aspectRatio !== lastGeneratedRatio ||
    qualityPreset !== lastGeneratedQuality ||
    negativePrompt.trim() !== lastGeneratedNegative.trim();

  const titleText = mode === 'cover' ? 'Article Cover Image Studio' : 'Section Image Studio';
  const sizeHint = `${ratioMeta.label} (${ratioMeta.ratioLabel} .jpg)`;

  return (
    <>
      <RadixDialog.Root open={open} onOpenChange={(nextOpen) => (!nextOpen ? onClose() : undefined)}>
        <RadixDialog.Portal>
          <RadixDialog.Overlay className="fixed inset-0 z-[230] bg-black/75 backdrop-blur-sm" />
          <RadixDialog.Content
            aria-describedby="blog-ai-generator-desc"
            className="fixed left-1/2 top-1/2 z-[231] flex max-h-[90vh] w-[min(780px,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-white/[0.12] bg-[#0B0918] text-gray-100 shadow-[0_28px_90px_rgba(0,0,0,0.85)] focus:outline-none"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] bg-[#130F28] px-5 py-4">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-purple-400/35 bg-[#1F1742] text-purple-300">
                    <Sparkles size={14} />
                  </div>
                  <RadixDialog.Title className="text-sm font-semibold text-white">{titleText}</RadixDialog.Title>
                </div>
                <p id="blog-ai-generator-desc" className="text-[11px] text-gray-400">
                  {sectionLabel
                    ? `Section: "${sectionLabel}" · ${sizeHint} · Works 100% offline inside NovaBuilder.`
                    : `Choose between Local AI image generation or instant HTML5 Canvas graphics. ${sizeHint}.`}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close image studio"
                onClick={onClose}
                style={{ backgroundColor: 'transparent' }}
                className="rounded-lg p-1.5 text-gray-400 hover:bg-white/[0.08] hover:text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Engine Mode & Local Model Controls */}
              <section className="rounded-xl border border-white/[0.1] bg-[#130F28]/80 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white">Image Generation Mode</span>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                      engineStatus === 'ready'
                        ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                        : engineStatus === 'optimizing'
                          ? 'border-amber-500/35 bg-amber-500/10 text-amber-300'
                          : 'border-white/[0.12] bg-white/[0.04] text-gray-300'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        engineStatus === 'ready'
                          ? 'bg-emerald-400'
                          : engineStatus === 'optimizing'
                            ? 'bg-amber-400 animate-pulse'
                            : 'bg-slate-400'
                      }`}
                    />
                    <span>
                      {engineStatus === 'ready'
                        ? 'Local AI Ready'
                        : engineStatus === 'optimizing'
                          ? `Background Setup ${engineProgress ?? 0}%`
                          : 'Local AI Offline'}
                    </span>
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {ENGINE_MODES.map((option) => {
                    const active = engineMode === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => handleModeSwitch(option.id)}
                        style={{
                          backgroundColor: active ? 'rgba(124, 58, 237, 0.24)' : '#0B0918',
                        }}
                        className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-left transition cursor-pointer ${
                          active
                            ? 'border-purple-400/70 text-white'
                            : 'border-white/[0.1] text-gray-300 hover:border-purple-400/40'
                        }`}
                      >
                        <span className="mt-0.5 shrink-0 text-purple-300">
                          {option.id === 'canvas' ? (
                            <LayoutTemplate size={14} />
                          ) : option.id === 'local-engine' ? (
                            <Cpu size={14} />
                          ) : (
                            <Sparkles size={14} />
                          )}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-xs font-semibold leading-tight">{option.label}</span>
                          <span className="mt-0.5 block text-[10px] text-gray-400 leading-tight">
                            {option.subtitle}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>

                {engineError && engineMode !== 'canvas' && (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
                    <AlertCircle size={13} className="mt-0.5 shrink-0" />
                    <span className="break-words">{engineError}</span>
                  </div>
                )}

                {/* Custom Local AI Model Selector & Importer */}
                {engineMode !== 'canvas' && (
                  <div className="border-t border-white/[0.08] pt-2.5 space-y-2">
                    {electronSupported ? (
                      <div className="space-y-2">
                        {hardwareSpecs && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-purple-400/20 bg-[#0B0918]/70 px-2.5 py-1.5 text-[10px] text-gray-300">
                            <span>
                              PC Specs: <strong className="text-white">{hardwareSpecs.totalRamGb} GB RAM</strong> ·{' '}
                              <strong className="text-white">{hardwareSpecs.cpuCores} Cores</strong> ·{' '}
                              <strong className="text-white">{hardwareSpecs.freeDiskGb} GB Free</strong>
                            </span>
                            {recommendedModelId && (
                              <span className="text-emerald-300 font-medium">
                                Auto-selected:{' '}
                                {catalogModels.find((m) => m.id === recommendedModelId)?.shortLabel ||
                                  recommendedModelId}
                              </span>
                            )}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
                            <label
                              htmlFor="blog-local-model-select"
                              className="text-[11px] font-medium text-gray-300 shrink-0"
                            >
                              Local AI Model:
                            </label>
                            <select
                              id="blog-local-model-select"
                              disabled={modelActionBusy || installedModels.length === 0}
                              value={activeModel}
                              onChange={(e) => void handleSelectModel(e.target.value)}
                              className="max-w-[290px] flex-1 rounded-lg border border-white/[0.12] bg-[#0B0918] px-2.5 py-1 text-[11px] text-gray-100 focus:border-purple-500/60 focus:outline-none disabled:opacity-60"
                            >
                              {installedModels.length === 0 ? (
                                <option value="">
                                  Auto-downloading{' '}
                                  {catalogModels.find((m) => m.id === recommendedModelId)?.shortLabel || 'best model'}…
                                </option>
                              ) : (
                                installedModels.map((item) => (
                                  <option key={item.filename} value={item.filename}>
                                    {item.name}
                                    {item.recommended ? ' ★ Best for PC' : ''} ({formatBytes(item.sizeBytes)})
                                  </option>
                                ))
                              )}
                            </select>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <label
                              htmlFor="blog-compute-backend-select"
                              className="inline-flex items-center gap-1 text-[10px] text-gray-400"
                            >
                              <Zap
                                size={10}
                                className={computeBackend !== 'cpu' ? 'text-emerald-300' : 'text-gray-400'}
                              />
                              <span>Acceleration:</span>
                            </label>
                            <select
                              id="blog-compute-backend-select"
                              disabled={modelActionBusy}
                              value={preferredBackend}
                              onChange={(e) => void handleSelectBackend(e.target.value as PreferredComputeBackend)}
                              className="rounded-lg border border-white/[0.12] bg-[#0B0918] px-2 py-1 text-[10px] text-gray-100 focus:border-purple-500/60 focus:outline-none disabled:opacity-60"
                            >
                              <option value="auto">Auto ({backendLabel})</option>
                              {availableBackends.includes('vulkan') && (
                                <option value="vulkan">Vulkan GPU (Fast)</option>
                              )}
                              {availableBackends.includes('cuda') && <option value="cuda">CUDA GPU (NVIDIA)</option>}
                              <option value="cpu">CPU (Compatible)</option>
                            </select>
                            <button
                              type="button"
                              disabled={modelActionBusy}
                              onClick={() => void handleImportModel()}
                              style={{ backgroundColor: '#1E1740' }}
                              title="Import a local .gguf, .safetensors, or .ckpt Stable Diffusion model"
                              className="inline-flex items-center gap-1 rounded-lg border border-purple-400/35 px-2.5 py-1 text-[11px] font-medium text-purple-200 hover:border-purple-300 hover:text-white cursor-pointer disabled:opacity-50"
                            >
                              {modelActionBusy ? <Loader2 size={11} className="animate-spin" /> : <Plus size={11} />}
                              <span>Add Model</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void openLocalImageModelsFolder()}
                              style={{ backgroundColor: '#0B0918' }}
                              title="Open local models folder (.gguf / .safetensors / .ckpt)"
                              className="inline-flex items-center gap-1 rounded-lg border border-white/[0.12] px-2 py-1 text-[11px] text-gray-300 hover:border-purple-400/40 hover:text-white cursor-pointer"
                            >
                              <FolderOpen size={11} />
                              <span>Folder</span>
                            </button>
                          </div>
                        </div>

                        {/* Quick one-click install for other verified PC-compatible models */}
                        {catalogModels.some(
                          (entry) => !installedModels.some((inst) => inst.filename === entry.filename),
                        ) && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            <span className="text-[10px] text-gray-500 mr-0.5">More verified models:</span>
                            {catalogModels
                              .filter((entry) => !installedModels.some((inst) => inst.filename === entry.filename))
                              .map((entry) => {
                                const isDownloading = downloadingModelId === entry.id;
                                const isRec = entry.id === recommendedModelId;

                                return (
                                  <button
                                    key={entry.id}
                                    type="button"
                                    disabled={modelActionBusy || Boolean(downloadingModelId)}
                                    onClick={() => void handleDownloadCatalogModel(entry.id)}
                                    title={`${entry.description} (${formatBytes(entry.expectedSize)} · Needs ${entry.minRamGb || 4} GB+ RAM)`}
                                    style={{ backgroundColor: '#0B0918' }}
                                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] transition cursor-pointer disabled:opacity-50 ${
                                      isRec
                                        ? 'border-emerald-500/45 text-emerald-300 hover:border-emerald-400'
                                        : 'border-white/[0.1] text-gray-300 hover:border-purple-400/45 hover:text-white'
                                    }`}
                                  >
                                    {isDownloading ? (
                                      <Loader2 size={10} className="animate-spin" />
                                    ) : (
                                      <Download size={10} />
                                    )}
                                    <span>
                                      {entry.shortLabel}
                                      {isRec ? ' ★' : ''} · {formatBytes(entry.expectedSize)}
                                    </span>
                                  </button>
                                );
                              })}
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-[11px] text-gray-400">
                        Silent background install automatically picks the best verified model for each PC&apos;s RAM,
                        CPU cores, and disk space in the Windows desktop app.
                      </p>
                    )}

                    {modelActionError && <p className="text-[11px] text-rose-300">{modelActionError}</p>}
                  </div>
                )}
              </section>

              {/* Step 1: Description */}
              <section className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="blog-ai-image-prompt" className="text-xs font-semibold text-white">
                    1. Headline or visual description
                  </label>
                  <div className="flex items-center gap-2">
                    {previousPrompt !== null && (
                      <button
                        type="button"
                        onClick={() => {
                          setAiPrompt(previousPrompt);
                          setPreviousPrompt(null);
                        }}
                        style={{ backgroundColor: 'transparent' }}
                        className="inline-flex items-center gap-1 rounded-md border border-white/[0.12] px-2 py-0.5 text-[10px] text-gray-300 hover:text-white cursor-pointer"
                      >
                        <RotateCcw size={10} />
                        <span>Undo Enhance</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={generating}
                      onClick={handleEnhancePrompt}
                      style={{ backgroundColor: 'rgba(124, 58, 237, 0.18)' }}
                      className="inline-flex items-center gap-1 rounded-md border border-purple-400/45 px-2.5 py-0.5 text-[11px] font-medium text-purple-200 hover:border-purple-300 hover:text-white cursor-pointer disabled:opacity-50"
                    >
                      <Sparkles size={11} />
                      <span>Enhance Prompt</span>
                    </button>
                    <span className="hidden sm:inline text-[11px] text-gray-400">
                      {engineMode === 'canvas' ? 'Shown on Canvas' : 'Prompt for Local AI'}
                    </span>
                  </div>
                </div>
                <textarea
                  id="blog-ai-image-prompt"
                  rows={2}
                  value={aiPrompt}
                  onChange={(e) => {
                    setAiPrompt(e.target.value);
                    setPreviousPrompt(null);
                  }}
                  placeholder="Example: Building Fast Web Apps with Modern Tools"
                  className="w-full rounded-xl border border-white/[0.12] bg-[#130F28] px-3 py-2.5 text-xs text-white placeholder-gray-500 focus:border-purple-500/70 focus:outline-none"
                />
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] uppercase tracking-wider text-gray-500 mr-1">Quick ideas:</span>
                  {ideaChips.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      disabled={generating}
                      onClick={() => {
                        setAiPrompt(chip);
                        setCaption(chip);
                        void runGenerate(chip, aiStyle);
                      }}
                      style={{ backgroundColor: '#130F28' }}
                      className="rounded-md border border-white/[0.1] px-2 py-0.5 text-[11px] text-gray-300 hover:border-purple-400/45 hover:text-white cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </section>

              {/* Step 2: Style & Advanced Options */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-white">2. Choose a visual style</span>
                    <span className="rounded-md border border-white/[0.08] bg-white/[0.04] px-1.5 py-0.5 text-[10px] text-gray-400">
                      {BLOG_IMAGE_STYLES.length} styles
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {generating && (
                      <button
                        type="button"
                        onClick={cancelGeneration}
                        style={{ backgroundColor: 'rgba(225, 29, 72, 0.16)' }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:border-rose-400 hover:text-white cursor-pointer"
                      >
                        <Square size={11} className="fill-current" />
                        <span>Stop</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={generating}
                      onClick={() => void runGenerate(aiPrompt, aiStyle)}
                      style={{ backgroundColor: '#6D28D9' }}
                      className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-95 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {generating ? <Loader2 size={13} className="animate-spin" /> : <Wand2 size={13} />}
                      <span>
                        {generating
                          ? `Generating (${formatElapsed(elapsedSeconds)})`
                          : hasPendingChanges || !previewUrl
                            ? 'Generate Image'
                            : 'Regenerate'}
                      </span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {BLOG_IMAGE_STYLES.map((style) => {
                    const active = aiStyle === style.id;
                    return (
                      <button
                        key={style.id}
                        type="button"
                        disabled={generating}
                        aria-pressed={active}
                        onClick={() => {
                          setAiStyle(style.id);
                          void runGenerate(aiPrompt, style.id);
                        }}
                        style={{ backgroundColor: active ? 'rgba(124, 58, 237, 0.24)' : '#130F28' }}
                        className={`group overflow-hidden rounded-xl border p-1.5 text-left transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                          active
                            ? 'border-purple-400/80 text-white shadow-[0_0_0_1px_rgba(192,132,252,0.3)]'
                            : 'border-white/[0.1] text-gray-300 hover:border-purple-400/45'
                        }`}
                      >
                        <div
                          className="relative mb-1.5 h-10 w-full overflow-hidden rounded-lg border border-white/[0.08]"
                          style={{ background: style.swatchGradient }}
                        >
                          <div
                            className="absolute -right-2 -top-2 h-12 w-12 rounded-full opacity-90 blur-[1px]"
                            style={{ background: style.swatchOrb }}
                          />
                          <div
                            className="absolute bottom-1.5 left-2 h-1 w-6 rounded-full opacity-70"
                            style={{ backgroundColor: style.palette.accent }}
                          />
                          {active && (
                            <span className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-purple-500 text-white shadow">
                              <Check size={10} />
                            </span>
                          )}
                        </div>
                        <div className="px-1 pb-0.5">
                          <div className="text-xs font-semibold leading-tight">{style.label}</div>
                          <div className="mt-0.5 text-[10px] text-gray-400 leading-tight">{style.description}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Collapsible Advanced Options */}
                <div className="rounded-xl border border-white/[0.08] bg-[#130F28]/60">
                  <button
                    type="button"
                    aria-expanded={showAdvanced}
                    onClick={() => setShowAdvanced((prev) => !prev)}
                    style={{ backgroundColor: 'transparent' }}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[11px] text-gray-300 hover:text-white cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <SlidersHorizontal size={12} className="text-purple-300" />
                      <span>Advanced Options</span>
                    </span>
                    <span className="inline-flex items-center gap-2 text-[10px] text-gray-400">
                      <span>
                        {qualityMeta.label} · {ratioMeta.ratioLabel}
                        {seedLocked ? ` · Seed ${lockedSeed}` : ''}
                      </span>
                      {showAdvanced ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                    </span>
                  </button>

                  {showAdvanced && (
                    <div className="space-y-3 border-t border-white/[0.08] px-3 py-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <span className="block text-[11px] font-medium text-gray-300">Aspect Ratio</span>
                          <div className="grid grid-cols-3 gap-1.5">
                            {IMAGE_ASPECT_RATIOS.map((ratio) => {
                              const selected = aspectRatio === ratio.id;
                              return (
                                <button
                                  key={ratio.id}
                                  type="button"
                                  disabled={generating}
                                  onClick={() => {
                                    setAspectRatio(ratio.id);

                                    if (engineMode === 'canvas') {
                                      void runGenerate(aiPrompt, aiStyle, 'canvas', { aspectRatio: ratio.id });
                                    }
                                  }}
                                  style={{
                                    backgroundColor: selected ? 'rgba(124, 58, 237, 0.24)' : '#0B0918',
                                  }}
                                  className={`rounded-lg border px-2 py-1.5 text-center transition cursor-pointer disabled:opacity-50 ${
                                    selected
                                      ? 'border-purple-400/75 text-white'
                                      : 'border-white/[0.1] text-gray-400 hover:border-purple-400/40 hover:text-gray-200'
                                  }`}
                                >
                                  <span className="block text-[11px] font-semibold leading-tight">{ratio.label}</span>
                                  <span className="mt-0.5 block text-[9px] text-gray-400 leading-tight">
                                    {ratio.ratioLabel}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <span className="block text-[11px] font-medium text-gray-300">Quality / Speed</span>
                          <div className="grid grid-cols-3 gap-1.5">
                            {IMAGE_QUALITY_PRESETS.map((preset) => {
                              const selected = qualityPreset === preset.id;
                              return (
                                <button
                                  key={preset.id}
                                  type="button"
                                  disabled={generating}
                                  title={preset.description}
                                  onClick={() => setQualityPreset(preset.id)}
                                  style={{
                                    backgroundColor: selected ? 'rgba(124, 58, 237, 0.24)' : '#0B0918',
                                  }}
                                  className={`rounded-lg border px-2 py-1.5 text-center transition cursor-pointer disabled:opacity-50 ${
                                    selected
                                      ? 'border-purple-400/75 text-white'
                                      : 'border-white/[0.1] text-gray-400 hover:border-purple-400/40 hover:text-gray-200'
                                  }`}
                                >
                                  <span className="block text-[11px] font-semibold leading-tight">{preset.label}</span>
                                  <span className="mt-0.5 block text-[9px] text-gray-400 leading-tight">
                                    {preset.stepDelta === 0 ? 'Fastest' : `+${preset.stepDelta} steps`}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-[190px_1fr] gap-3">
                        <div className="space-y-1">
                          <label htmlFor="blog-ai-seed-input" className="block text-[11px] font-medium text-gray-300">
                            Seed Control
                          </label>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-pressed={seedLocked}
                              onClick={() => {
                                setSeedLocked((prev) => {
                                  const next = !prev;

                                  if (next) {
                                    setLockedSeed(String(activeSeed));
                                  }

                                  return next;
                                });
                              }}
                              style={{
                                backgroundColor: seedLocked ? 'rgba(16, 185, 129, 0.16)' : '#0B0918',
                              }}
                              title={seedLocked ? 'Unlock seed for random variations' : 'Lock current seed'}
                              className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium cursor-pointer ${
                                seedLocked
                                  ? 'border-emerald-500/45 text-emerald-300'
                                  : 'border-white/[0.12] text-gray-300 hover:border-purple-400/40'
                              }`}
                            >
                              {seedLocked ? <Lock size={11} /> : <Unlock size={11} />}
                              <span>{seedLocked ? 'Locked' : 'Lock'}</span>
                            </button>
                            <input
                              id="blog-ai-seed-input"
                              type="number"
                              min={0}
                              max={2147483647}
                              value={lockedSeed}
                              onChange={(e) => {
                                setLockedSeed(e.target.value);
                                setSeedLocked(true);
                              }}
                              className="h-8 w-full rounded-lg border border-white/[0.12] bg-[#0B0918] px-2 text-[11px] text-gray-100 focus:border-purple-500/60 focus:outline-none"
                            />
                          </div>
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <label htmlFor="blog-ai-negative-prompt" className="text-[11px] font-medium text-gray-300">
                              Negative Prompt (what to avoid)
                            </label>
                            {negativePrompt !== DEFAULT_NEGATIVE_PROMPT && (
                              <button
                                type="button"
                                onClick={() => setNegativePrompt(DEFAULT_NEGATIVE_PROMPT)}
                                style={{ backgroundColor: 'transparent' }}
                                className="inline-flex items-center gap-1 text-[10px] text-purple-300 hover:text-purple-200 cursor-pointer"
                              >
                                <RotateCcw size={10} />
                                <span>Reset</span>
                              </button>
                            )}
                          </div>
                          <input
                            id="blog-ai-negative-prompt"
                            type="text"
                            value={negativePrompt}
                            onChange={(e) => setNegativePrompt(e.target.value)}
                            placeholder="text, watermark, blurry, distorted"
                            className="h-8 w-full rounded-lg border border-white/[0.12] bg-[#0B0918] px-2.5 text-[11px] text-gray-100 placeholder-gray-500 focus:border-purple-500/60 focus:outline-none"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </section>

              {/* Step 3: Live Preview */}
              <section className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white">
                    3. Preview &amp; save to project{' '}
                    <span className="font-normal text-gray-400">({ratioMeta.ratioLabel})</span>
                  </span>
                  {generating ? (
                    <span className="inline-flex items-center gap-1.5 text-[11px] text-purple-200">
                      <Loader2 size={11} className="animate-spin" />
                      <span>
                        {engineMode === 'local-engine' ? 'Local AI (CPU)' : 'Local AI preview'} · Elapsed:{' '}
                        {formatElapsed(elapsedSeconds)}
                      </span>
                    </span>
                  ) : generationError ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-300">
                      <AlertCircle size={12} />
                      <span>Local AI Failed</span>
                    </span>
                  ) : previewUrl ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300">
                      <Check size={12} />
                      <span>
                        {previewSource === 'local-engine' ? 'Ready · Local AI Engine' : 'Ready · HTML5 Canvas'}
                      </span>
                    </span>
                  ) : (
                    <span className="text-[11px] text-gray-400">Ready to generate</span>
                  )}
                </div>

                {generationError && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      <AlertCircle size={14} className="mt-0.5 shrink-0 text-rose-300" />
                      <span className="break-words">{generationError}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void runGenerate(aiPrompt, aiStyle, 'local-engine')}
                        style={{ backgroundColor: '#1E1740' }}
                        className="rounded-lg border border-purple-400/40 px-2.5 py-1 text-[11px] font-medium text-white hover:border-purple-300 cursor-pointer"
                      >
                        Retry Local AI
                      </button>
                      <button
                        type="button"
                        onClick={() => handleModeSwitch('canvas')}
                        style={{ backgroundColor: '#0B0918' }}
                        className="rounded-lg border border-white/[0.15] px-2.5 py-1 text-[11px] font-medium text-gray-200 hover:border-white/30 cursor-pointer"
                      >
                        Switch to HTML5 Canvas
                      </button>
                    </div>
                  </div>
                )}

                {fallbackNote && !generationError && previewSource === 'canvas' && engineMode === 'auto' && (
                  <p className="text-[11px] text-amber-200/90">
                    Note: Local AI unavailable ({fallbackNote}) — showing HTML5 Canvas graphic instead.
                  </p>
                )}

                <div
                  className={`group relative w-full overflow-hidden rounded-xl border border-white/[0.12] bg-[#130F28] ${ratioMeta.previewClass}`}
                >
                  {previewUrl ? (
                    <>
                      <img
                        src={previewUrl}
                        alt={caption || aiPrompt || 'Generated blog image preview'}
                        style={previewFilterStyle}
                        className={`h-full w-full object-cover transition-opacity ${
                          generating && engineMode === 'local-engine' ? 'opacity-35' : 'opacity-100'
                        }`}
                      />
                      {adjustments.showTitleOverlay && overlayHeadline && (
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#090714]/90 via-[#090714]/55 to-transparent px-5 pb-4 pt-12">
                          <p className="line-clamp-2 text-base font-bold leading-snug text-white drop-shadow">
                            {overlayHeadline}
                          </p>
                        </div>
                      )}
                      {!generating && (
                        <div className="absolute right-2.5 top-2.5 flex items-center gap-1.5">
                          <button
                            type="button"
                            aria-label="Zoom preview"
                            onClick={() => setZoomOpen(true)}
                            style={{ backgroundColor: 'rgba(11, 9, 24, 0.78)' }}
                            className="inline-flex items-center gap-1 rounded-lg border border-white/20 px-2 py-1 text-[10px] font-medium text-white backdrop-blur-sm hover:border-purple-400/70 cursor-pointer"
                          >
                            <Maximize2 size={11} />
                            <span>Zoom</span>
                          </button>
                          <button
                            type="button"
                            aria-label="Download image as JPG"
                            onClick={() => void handleDownloadJpg()}
                            style={{ backgroundColor: 'rgba(11, 9, 24, 0.78)' }}
                            className="inline-flex items-center gap-1 rounded-lg border border-white/20 px-2 py-1 text-[10px] font-medium text-white backdrop-blur-sm hover:border-emerald-400/70 cursor-pointer"
                          >
                            <Download size={11} />
                            <span>Download .jpg</span>
                          </button>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center text-xs text-gray-400">
                      <ImageIcon size={22} className="text-purple-300" />
                      <span>
                        {generating
                          ? 'Generating image via Local AI Engine…'
                          : 'Edit your prompt & style above, then click Generate Image.'}
                      </span>
                    </div>
                  )}

                  {generating && engineMode === 'local-engine' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-[#0B0918]/70 px-4 text-center backdrop-blur-[2px]">
                      <Loader2 size={24} className="animate-spin text-purple-300" />
                      <div className="space-y-1">
                        <p className="text-xs font-medium text-white">Running Local AI Image Engine ({backendLabel})</p>
                        <p className="text-[11px] font-mono text-purple-200">
                          Elapsed: {formatElapsed(elapsedSeconds)}
                        </p>
                        <p className="max-w-sm text-[11px] text-gray-300">
                          {computeBackend === 'cpu'
                            ? 'First generation on CPU can take 15–90 seconds. No Canvas fallback will overwrite this mode.'
                            : `Accelerated with ${backendLabel}. No Canvas fallback will overwrite this mode.`}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={cancelGeneration}
                        style={{ backgroundColor: 'rgba(225, 29, 72, 0.22)' }}
                        className="mt-1 inline-flex items-center gap-1.5 rounded-lg border border-rose-500/50 px-3 py-1.5 text-[11px] font-semibold text-rose-100 hover:border-rose-400 hover:text-white cursor-pointer"
                      >
                        <Square size={10} className="fill-current" />
                        <span>Stop Generation</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Pre-export Image Adjustments & Title Overlay */}
                <div className="rounded-xl border border-white/[0.08] bg-[#130F28]/60">
                  <button
                    type="button"
                    aria-expanded={showAdjustments}
                    onClick={() => setShowAdjustments((prev) => !prev)}
                    style={{ backgroundColor: 'transparent' }}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[11px] text-gray-300 hover:text-white cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <Sun size={12} className="text-purple-300" />
                      <span>Adjust &amp; Title Overlay</span>
                      {hasAdjustedFilters && (
                        <span className="rounded bg-purple-500/20 px-1.5 py-0.5 text-[9px] text-purple-200">
                          Active
                        </span>
                      )}
                    </span>
                    <span className="inline-flex items-center gap-2 text-[10px] text-gray-400">
                      <span>
                        B:{adjustments.brightness}% · C:{adjustments.contrast}% · S:{adjustments.saturation}%
                      </span>
                      {showAdjustments ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                    </span>
                  </button>

                  {showAdjustments && (
                    <div className="space-y-3 border-t border-white/[0.08] px-3 py-3">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <label className="space-y-1 text-[11px] text-gray-300">
                          <span className="flex items-center justify-between">
                            <span>Brightness</span>
                            <span className="font-mono text-[10px] text-purple-200">{adjustments.brightness}%</span>
                          </span>
                          <input
                            type="range"
                            min={60}
                            max={140}
                            value={adjustments.brightness}
                            onChange={(e) =>
                              setAdjustments((prev) => ({ ...prev, brightness: Number(e.target.value) }))
                            }
                            className="w-full accent-purple-500"
                          />
                        </label>
                        <label className="space-y-1 text-[11px] text-gray-300">
                          <span className="flex items-center justify-between">
                            <span>Contrast</span>
                            <span className="font-mono text-[10px] text-purple-200">{adjustments.contrast}%</span>
                          </span>
                          <input
                            type="range"
                            min={60}
                            max={140}
                            value={adjustments.contrast}
                            onChange={(e) => setAdjustments((prev) => ({ ...prev, contrast: Number(e.target.value) }))}
                            className="w-full accent-purple-500"
                          />
                        </label>
                        <label className="space-y-1 text-[11px] text-gray-300">
                          <span className="flex items-center justify-between">
                            <span>Saturation</span>
                            <span className="font-mono text-[10px] text-purple-200">{adjustments.saturation}%</span>
                          </span>
                          <input
                            type="range"
                            min={0}
                            max={180}
                            value={adjustments.saturation}
                            onChange={(e) =>
                              setAdjustments((prev) => ({ ...prev, saturation: Number(e.target.value) }))
                            }
                            className="w-full accent-purple-500"
                          />
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <label className="inline-flex items-center gap-2 text-[11px] text-gray-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={adjustments.showTitleOverlay}
                            onChange={(e) =>
                              setAdjustments((prev) => ({ ...prev, showTitleOverlay: e.target.checked }))
                            }
                            className="rounded border-white/20 accent-purple-500"
                          />
                          <span>Bake headline title overlay onto exported .jpg</span>
                        </label>
                        {hasAdjustedFilters && (
                          <button
                            type="button"
                            onClick={() => setAdjustments(DEFAULT_IMAGE_ADJUSTMENTS)}
                            style={{ backgroundColor: 'transparent' }}
                            className="inline-flex items-center gap-1 text-[10px] text-purple-300 hover:text-purple-200 cursor-pointer"
                          >
                            <RotateCcw size={10} />
                            <span>Reset Adjustments</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Variation History Strip */}
                {history.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-gray-400">
                        Recent variations ({history.length}/{MAX_HISTORY_ITEMS})
                      </span>
                      <span className="text-[10px] text-gray-500">Click any thumbnail to compare or use</span>
                    </div>
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                      {history.map((item, idx) => {
                        const isSelected = item.dataUrl === previewUrl;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setPreviewUrl(item.dataUrl);
                              setPreviewSource(item.source);
                              setAspectRatio(item.aspectRatio);
                              setActiveSeed(item.seed);
                              setLockedSeed(String(item.seed));
                            }}
                            title={`${item.source === 'local-engine' ? 'Local AI' : 'HTML5 Canvas'} · Seed ${item.seed}`}
                            className={`group relative aspect-[16/10] overflow-hidden rounded-lg border transition cursor-pointer ${
                              isSelected
                                ? 'border-purple-400 ring-2 ring-purple-500/40'
                                : 'border-white/[0.12] opacity-80 hover:opacity-100 hover:border-purple-400/50'
                            }`}
                          >
                            <img
                              src={item.dataUrl}
                              alt={`Variation ${idx + 1}`}
                              className="h-full w-full object-cover"
                            />
                            <span
                              className={`absolute bottom-1 left-1 rounded px-1 py-0.5 text-[9px] font-semibold leading-none ${
                                item.source === 'local-engine'
                                  ? 'bg-purple-900/90 text-purple-100'
                                  : 'bg-slate-900/85 text-gray-200'
                              }`}
                            >
                              {item.source === 'local-engine' ? 'AI' : 'Canvas'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="space-y-1">
                  <label htmlFor="blog-ai-caption-input" className="block text-[11px] font-medium text-gray-400">
                    Image Caption / Alt Text (saved with your article for SEO)
                  </label>
                  <input
                    id="blog-ai-caption-input"
                    type="text"
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                    placeholder="Short description of this image..."
                    className="w-full rounded-lg border border-white/[0.1] bg-[#130F28] px-3 py-1.5 text-xs text-gray-100 placeholder-gray-500 focus:border-purple-500/60 focus:outline-none"
                  />
                </div>
              </section>
            </div>

            {/* Footer Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] bg-[#130F28] px-5 py-3">
              <button
                type="button"
                onClick={onClose}
                style={{ backgroundColor: 'transparent' }}
                className="rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs text-gray-300 hover:bg-white/[0.06] hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={generating}
                  onClick={() => void runGenerate(aiPrompt, aiStyle, undefined, { forceNewSeed: true })}
                  style={{ backgroundColor: '#1A1630' }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-purple-400/35 px-3 py-1.5 text-xs font-medium text-purple-100 hover:border-purple-300 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <RefreshCw size={12} />
                  <span>New Variation</span>
                </button>
                <button
                  type="button"
                  disabled={!previewUrl || saving || (generating && engineMode === 'local-engine')}
                  onClick={() => void handleConfirmInsert()}
                  style={{ backgroundColor: '#059669' }}
                  className="inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50 cursor-pointer"
                >
                  {saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                  <span>{mode === 'cover' ? 'Use as Cover Image' : 'Insert Into Section'}</span>
                </button>
              </div>
            </div>
          </RadixDialog.Content>
        </RadixDialog.Portal>
      </RadixDialog.Root>

      {/* Fullscreen Zoom Lightbox */}
      <RadixDialog.Root
        open={Boolean(open && zoomOpen && previewUrl)}
        onOpenChange={(next) => (!next ? setZoomOpen(false) : undefined)}
      >
        <RadixDialog.Portal>
          <RadixDialog.Overlay
            onClick={() => setZoomOpen(false)}
            className="fixed inset-0 z-[270] bg-black/90 backdrop-blur-sm"
          />
          <RadixDialog.Content
            aria-label="Zoomed image preview"
            aria-describedby={undefined}
            onClick={() => setZoomOpen(false)}
            className="fixed inset-0 z-[271] flex items-center justify-center p-6 focus:outline-none"
          >
            <RadixDialog.Title className="sr-only">Zoomed image preview</RadixDialog.Title>
            <button
              type="button"
              aria-label="Close zoom preview"
              onClick={(e) => {
                e.stopPropagation();
                setZoomOpen(false);
              }}
              style={{ backgroundColor: 'rgba(255,255,255,0.1)' }}
              className="absolute right-5 top-5 rounded-full p-2 text-white hover:bg-white/20 cursor-pointer"
            >
              <X size={20} />
            </button>
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative max-h-[88vh] max-w-[92vw] overflow-hidden rounded-2xl border border-white/15 shadow-2xl"
            >
              <img
                src={previewUrl}
                alt={caption || aiPrompt || 'Zoomed preview'}
                style={previewFilterStyle}
                className="max-h-[88vh] max-w-[92vw] object-contain"
              />
              {adjustments.showTitleOverlay && overlayHeadline && (
                <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#090714]/90 via-[#090714]/55 to-transparent px-8 pb-6 pt-16">
                  <p className="text-2xl font-bold leading-snug text-white drop-shadow">{overlayHeadline}</p>
                </div>
              )}
            </div>
          </RadixDialog.Content>
        </RadixDialog.Portal>
      </RadixDialog.Root>
    </>
  );
}
