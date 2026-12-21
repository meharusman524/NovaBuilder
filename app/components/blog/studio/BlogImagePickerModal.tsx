import * as RadixDialog from '@radix-ui/react-dialog';
import {
  AlertCircle,
  Check,
  Cpu,
  Download,
  FolderOpen,
  Image as ImageIcon,
  LayoutTemplate,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BLOG_IMAGE_STYLES,
  LOCAL_MODEL_CATALOG,
  checkImageEngineStatusDetail,
  downloadLocalImageModel,
  generateBlogImage,
  getElectronImageEngineBridge,
  getPreferredImageEngineMode,
  importLocalImageModel,
  listLocalImageModels,
  openLocalImageModelsFolder,
  renderBrandedCanvasImage,
  saveBlogImageToProject,
  selectLocalImageModel,
  setPreferredImageEngineMode,
  type BlogImageStyle,
  type ImageEngineMode,
  type ImageEngineStatus,
  type LocalImageModelInfo,
  type LocalModelCatalogEntry,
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

  const [engineMode, setEngineMode] = useState<ImageEngineMode>(
    () => controlledEngineMode ?? getPreferredImageEngineMode(),
  );

  const [previewUrl, setPreviewUrl] = useState('');
  const [previewSource, setPreviewSource] = useState<'local-engine' | 'canvas'>('canvas');
  const [generating, setGenerating] = useState(false);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [fallbackNote, setFallbackNote] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [lastGeneratedPrompt, setLastGeneratedPrompt] = useState('');
  const [lastGeneratedStyle, setLastGeneratedStyle] = useState<BlogImageStyle>('editorial-photo');

  const [engineStatus, setEngineStatus] = useState<ImageEngineStatus>('standard');
  const [engineProgress, setEngineProgress] = useState<number | undefined>(undefined);
  const [engineError, setEngineError] = useState<string | undefined>(undefined);
  const [electronSupported, setElectronSupported] = useState(false);
  const [installedModels, setInstalledModels] = useState<LocalImageModelInfo[]>([]);
  const [catalogModels, setCatalogModels] = useState<readonly LocalModelCatalogEntry[]>(LOCAL_MODEL_CATALOG);
  const [hardwareSpecs, setHardwareSpecs] = useState<SystemHardwareSpecs | undefined>(undefined);
  const [recommendedModelId, setRecommendedModelId] = useState<string | undefined>(undefined);
  const [downloadingModelId, setDownloadingModelId] = useState<string | undefined>(undefined);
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
      }
    });

    return () => {
      unsubscribe?.();
    };
  }, [open, refreshEngineAndModels]);

  const runGenerate = useCallback(
    async (nextPrompt: string, nextStyle: BlogImageStyle, targetMode?: ImageEngineMode) => {
      const activeMode = targetMode ?? engineMode;

      const clean =
        nextPrompt.trim() || initialQuery.trim() || (mode === 'cover' ? 'Modern Editorial Guide' : 'Section Highlight');

      const seed = Math.floor(Math.random() * 999999);
      setLastGeneratedPrompt(clean);
      setLastGeneratedStyle(nextStyle);
      setGenerationError(null);
      setFallbackNote(null);

      if (activeMode === 'canvas') {
        const canvasUrl = renderBrandedCanvasImage({
          prompt: clean,
          style: nextStyle,
          mode,
          seed,
          category: articleCategory,
        });
        setPreviewUrl(canvasUrl);
        setPreviewSource('canvas');
        setGenerating(false);

        return;
      }

      if (activeMode === 'auto') {
        // Show an instant offline branded Canvas graphic right away while trying Local AI.
        const instantCanvasUrl = renderBrandedCanvasImage({
          prompt: clean,
          style: nextStyle,
          mode,
          seed,
          category: articleCategory,
        });
        setPreviewUrl(instantCanvasUrl);
        setPreviewSource('canvas');
      }

      setGenerating(true);

      try {
        const result = await generateBlogImage({
          prompt: clean,
          slug: articleSlug,
          style: nextStyle,
          mode,
          engineMode: activeMode,
          ...(activeModel ? { modelFilename: activeModel } : {}),
          seed,
          sectionIndex,
          category: articleCategory,
          saveToProject: false,
        });
        setPreviewUrl(result.dataUrl);
        setPreviewSource(result.source);

        if (result.source === 'canvas' && result.fallbackReason) {
          setFallbackNote(result.fallbackReason);
        }
      } catch (error) {
        setGenerationError(error instanceof Error ? error.message : 'Local AI engine could not generate an image.');
      } finally {
        setGenerating(false);
      }
    },
    [activeModel, articleCategory, articleSlug, engineMode, initialQuery, mode, sectionIndex],
  );

  useEffect(() => {
    if (!open) {
      return;
    }

    const startQuery = initialQuery.trim() || (mode === 'cover' ? 'Modern Editorial Guide' : 'Section Visual');
    const initialMode = controlledEngineMode ?? getPreferredImageEngineMode();
    setAiPrompt(startQuery);
    setCaption(sectionLabel?.trim() || startQuery);
    setAiStyle('editorial-photo');
    setEngineMode(initialMode);
    void runGenerate(startQuery, 'editorial-photo', initialMode);
  }, [open, initialQuery, mode, sectionLabel, controlledEngineMode, runGenerate]);

  const handleModeSwitch = (nextMode: ImageEngineMode) => {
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

  const handleConfirmInsert = async () => {
    if (!previewUrl || saving) {
      return;
    }

    setSaving(true);

    try {
      const saved = await saveBlogImageToProject({
        dataUrl: previewUrl,
        slug: articleSlug,
        mode,
        sectionIndex,
      });

      onSelect({
        url: previewUrl,
        caption: caption.trim() || aiPrompt.trim() || sectionLabel || initialQuery,
        savedPath: saved.savedPath,
        source: previewSource,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const hasPendingChanges = aiPrompt.trim() !== lastGeneratedPrompt || aiStyle !== lastGeneratedStyle;
  const titleText = mode === 'cover' ? 'Article Cover Image Studio' : 'Section Image Studio';
  const sizeHint = mode === 'cover' ? 'Wide cover (1200 × 630 .jpg)' : 'Section graphic (1024 × 576 .jpg)';

  return (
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
                        <span className="mt-0.5 block text-[10px] text-gray-400 leading-tight">{option.subtitle}</span>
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
                              {catalogModels.find((m) => m.id === recommendedModelId)?.shortLabel || recommendedModelId}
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
                        <div className="flex items-center gap-1.5">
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
                      Silent background install automatically picks the best verified model for each PC&apos;s RAM, CPU
                      cores, and disk space in the Windows desktop app.
                    </p>
                  )}

                  {modelActionError && <p className="text-[11px] text-rose-300">{modelActionError}</p>}
                </div>
              )}
            </section>

            {/* Step 1: Description */}
            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="blog-ai-image-prompt" className="text-xs font-semibold text-white">
                  1. Headline or visual description
                </label>
                <span className="text-[11px] text-gray-400">
                  {engineMode === 'canvas' ? 'Shown on offline Canvas card' : 'Used as prompt for Local AI'}
                </span>
              </div>
              <textarea
                id="blog-ai-image-prompt"
                rows={2}
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                placeholder="Example: Building Fast Web Apps with Modern Tools"
                className="w-full rounded-xl border border-white/[0.12] bg-[#130F28] px-3 py-2.5 text-xs text-white placeholder-gray-500 focus:border-purple-500/70 focus:outline-none"
              />
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] uppercase tracking-wider text-gray-500 mr-1">Quick ideas:</span>
                {ideaChips.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => {
                      setAiPrompt(chip);
                      setCaption(chip);
                      void runGenerate(chip, aiStyle);
                    }}
                    style={{ backgroundColor: '#130F28' }}
                    className="rounded-md border border-white/[0.1] px-2 py-0.5 text-[11px] text-gray-300 hover:border-purple-400/45 hover:text-white cursor-pointer"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </section>

            {/* Step 2: Style */}
            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white">2. Choose a visual style</span>
                <button
                  type="button"
                  disabled={generating}
                  onClick={() => void runGenerate(aiPrompt, aiStyle)}
                  style={{ backgroundColor: '#6D28D9' }}
                  className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-95 cursor-pointer disabled:opacity-60"
                >
                  {generating ? <Loader2 size={13} className="animate-spin" /> : <Wand2 size={13} />}
                  <span>{generating ? 'Generating...' : hasPendingChanges ? 'Generate Image' : 'Regenerate'}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {BLOG_IMAGE_STYLES.map((style) => {
                  const active = aiStyle === style.id;
                  return (
                    <button
                      key={style.id}
                      type="button"
                      onClick={() => {
                        setAiStyle(style.id);
                        void runGenerate(aiPrompt, style.id);
                      }}
                      style={{ backgroundColor: active ? 'rgba(124, 58, 237, 0.24)' : '#130F28' }}
                      className={`rounded-xl border px-3 py-2 text-left transition cursor-pointer ${
                        active
                          ? 'border-purple-400/65 text-white'
                          : 'border-white/[0.1] text-gray-300 hover:border-purple-400/40'
                      }`}
                    >
                      <div className="text-xs font-semibold leading-tight">{style.label}</div>
                      <div className="mt-0.5 text-[10px] text-gray-400 leading-tight">{style.description}</div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Step 3: Live Preview */}
            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white">3. Preview &amp; save to project</span>
                {generating ? (
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-purple-200">
                    <Loader2 size={11} className="animate-spin" />
                    <span>
                      {engineMode === 'local-engine'
                        ? 'Generating via Local AI (CPU ~15–90s)…'
                        : 'Generating Local AI preview…'}
                    </span>
                  </span>
                ) : generationError ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-300">
                    <AlertCircle size={12} />
                    <span>Local AI Failed</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300">
                    <Check size={12} />
                    <span>{previewSource === 'local-engine' ? 'Ready · Local AI Engine' : 'Ready · HTML5 Canvas'}</span>
                  </span>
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

              <div className="relative aspect-[16/9] w-full overflow-hidden rounded-xl border border-white/[0.12] bg-[#130F28]">
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt={caption || aiPrompt || 'Generated blog image preview'}
                    className={`h-full w-full object-cover transition-opacity ${
                      generating && engineMode === 'local-engine' ? 'opacity-35' : 'opacity-100'
                    }`}
                  />
                ) : (
                  <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-gray-400">
                    <ImageIcon size={22} className="text-purple-300" />
                    <span>
                      {generating
                        ? 'Generating image via Local AI Engine…'
                        : 'Click Generate Image to create a graphic.'}
                    </span>
                  </div>
                )}

                {generating && engineMode === 'local-engine' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#0B0918]/65 px-4 text-center backdrop-blur-[2px]">
                    <Loader2 size={24} className="animate-spin text-purple-300" />
                    <p className="text-xs font-medium text-white">Running Local AI Image Engine (CPU)</p>
                    <p className="max-w-sm text-[11px] text-gray-300">
                      First generation on CPU can take 15–90 seconds. No Canvas fallback will overwrite this mode.
                    </p>
                  </div>
                )}
              </div>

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
                onClick={() => void runGenerate(aiPrompt, aiStyle)}
                style={{ backgroundColor: '#1A1630' }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-purple-400/35 px-3 py-1.5 text-xs font-medium text-purple-100 hover:border-purple-300 cursor-pointer disabled:opacity-50"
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
  );
}
