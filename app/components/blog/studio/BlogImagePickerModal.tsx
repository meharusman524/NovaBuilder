import * as RadixDialog from '@radix-ui/react-dialog';
import { Check, Image as ImageIcon, Loader2, RefreshCw, Sparkles, Wand2, X } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BLOG_IMAGE_STYLES,
  generateBlogImage,
  renderBrandedCanvasImage,
  type BlogImageStyle,
} from '~/lib/blog/blogImageService';

export interface BlogImagePickerModalProps {
  open: boolean;
  mode: 'cover' | 'section';
  initialQuery: string;
  articleSlug: string;
  articleCategory?: string;
  sectionIndex?: number;
  sectionLabel?: string;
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

export default function BlogImagePickerModal({
  open,
  mode,
  initialQuery,
  articleSlug,
  articleCategory,
  sectionIndex,
  sectionLabel,
  onClose,
  onSelect,
}: BlogImagePickerModalProps) {
  const [aiPrompt, setAiPrompt] = useState(initialQuery);
  const [caption, setCaption] = useState(sectionLabel || initialQuery);
  const [aiStyle, setAiStyle] = useState<BlogImageStyle>('editorial-photo');
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewSource, setPreviewSource] = useState<'local-engine' | 'canvas'>('canvas');
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [currentSeed, setCurrentSeed] = useState(() => Math.floor(Math.random() * 999999));
  const [lastGeneratedPrompt, setLastGeneratedPrompt] = useState('');
  const [lastGeneratedStyle, setLastGeneratedStyle] = useState<BlogImageStyle>('editorial-photo');

  const ideaChips = useMemo(() => (mode === 'cover' ? COVER_IDEA_CHIPS : SECTION_IDEA_CHIPS), [mode]);

  const runGenerate = useCallback(
    async (nextPrompt: string, nextStyle: BlogImageStyle) => {
      const clean =
        nextPrompt.trim() || initialQuery.trim() || (mode === 'cover' ? 'Modern Editorial Guide' : 'Section Highlight');

      const seed = Math.floor(Math.random() * 999999);
      setCurrentSeed(seed);
      setLastGeneratedPrompt(clean);
      setLastGeneratedStyle(nextStyle);

      // Show an instant offline branded Canvas graphic right away so there is zero blank wait.
      const instantCanvasUrl = renderBrandedCanvasImage({
        prompt: clean,
        style: nextStyle,
        mode,
        seed,
        category: articleCategory,
      });
      setPreviewUrl(instantCanvasUrl);
      setPreviewSource('canvas');

      setGenerating(true);

      try {
        // Attempt the built-in local engine automatically without saving until the user confirms.
        const result = await generateBlogImage({
          prompt: clean,
          slug: articleSlug,
          style: nextStyle,
          mode,
          seed,
          sectionIndex,
          category: articleCategory,
          saveToProject: false,
        });
        setPreviewUrl(result.dataUrl);
        setPreviewSource(result.source);
      } finally {
        setGenerating(false);
      }
    },
    [articleCategory, articleSlug, initialQuery, mode, sectionIndex],
  );

  useEffect(() => {
    if (!open) {
      return;
    }

    const startQuery = initialQuery.trim() || (mode === 'cover' ? 'Modern Editorial Guide' : 'Section Visual');
    setAiPrompt(startQuery);
    setCaption(sectionLabel?.trim() || startQuery);
    setAiStyle('editorial-photo');
    void runGenerate(startQuery, 'editorial-photo');
  }, [open, initialQuery, mode, sectionLabel, runGenerate]);

  const handleConfirmInsert = async () => {
    if (!previewUrl || saving) {
      return;
    }

    setSaving(true);

    try {
      const saved = await generateBlogImage({
        prompt: caption.trim() || aiPrompt.trim() || initialQuery,
        slug: articleSlug,
        style: aiStyle,
        mode,
        seed: currentSeed,
        sectionIndex,
        category: articleCategory,
        saveToProject: true,
      });

      const finalUrl = previewSource === 'local-engine' ? previewUrl : saved.dataUrl || previewUrl;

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

  const hasPendingChanges = aiPrompt.trim() !== lastGeneratedPrompt || aiStyle !== lastGeneratedStyle;
  const titleText = mode === 'cover' ? 'Article Cover Image Studio' : 'Section Image Studio';
  const sizeHint = mode === 'cover' ? 'Wide cover (1200 × 630 .jpg)' : 'Section graphic (1024 × 576 .jpg)';

  return (
    <RadixDialog.Root open={open} onOpenChange={(nextOpen) => (!nextOpen ? onClose() : undefined)}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-[230] bg-black/75 backdrop-blur-sm" />
        <RadixDialog.Content
          aria-describedby="blog-ai-generator-desc"
          className="fixed left-1/2 top-1/2 z-[231] flex max-h-[90vh] w-[min(740px,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-white/[0.12] bg-[#0B0918] text-gray-100 shadow-[0_28px_90px_rgba(0,0,0,0.85)] focus:outline-none"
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
                  : `Create a high-resolution image right inside NovaBuilder — zero external APIs needed. ${sizeHint}.`}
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
            {/* Step 1: Description */}
            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="blog-ai-image-prompt" className="text-xs font-semibold text-white">
                  1. Headline or visual description
                </label>
                <span className="text-[11px] text-gray-400">Shown cleanly on offline covers</span>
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
                  onClick={() => void runGenerate(aiPrompt, aiStyle)}
                  style={{ backgroundColor: '#6D28D9' }}
                  className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-95 cursor-pointer"
                >
                  <Wand2 size={13} />
                  <span>{hasPendingChanges ? 'Generate Image' : 'Regenerate'}</span>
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
                <span className="text-xs font-semibold text-white">3. Preview & save to project</span>
                {generating ? (
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-purple-200">
                    <Loader2 size={11} className="animate-spin" />
                    <span>Refining visual…</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300">
                    <Check size={12} />
                    <span>{previewSource === 'local-engine' ? 'Ready · Local Engine' : 'Ready · Instant Offline'}</span>
                  </span>
                )}
              </div>

              <div className="relative aspect-[16/9] w-full overflow-hidden rounded-xl border border-white/[0.12] bg-[#130F28]">
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt={caption || aiPrompt || 'Generated blog image preview'}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-gray-400">
                    <ImageIcon size={22} className="text-purple-300" />
                    <span>Click Generate Image to create a graphic.</span>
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
                onClick={() => void runGenerate(aiPrompt, aiStyle)}
                style={{ backgroundColor: '#1A1630' }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-purple-400/35 px-3 py-1.5 text-xs font-medium text-purple-100 hover:border-purple-300 cursor-pointer"
              >
                <RefreshCw size={12} />
                <span>New Variation</span>
              </button>
              <button
                type="button"
                disabled={!previewUrl || saving}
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
