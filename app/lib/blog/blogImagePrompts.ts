export type BlogImageStyle =
  | 'editorial-photo'
  | 'minimal-illustration'
  | 'tech-3d'
  | 'flat-diagram'
  | 'cinematic-moody'
  | 'minimal-product'
  | 'watercolor-art'
  | 'neon-cyber';

export type ImageEngineStatus = 'ready' | 'optimizing' | 'standard';

export type ImageEngineMode = 'auto' | 'local-engine' | 'canvas';

export type ImageQualityPreset = 'fast' | 'balanced' | 'detailed';

export type ImageAspectRatio = 'og-191-1' | 'wide-16-9' | 'square-1-1';

export const DEFAULT_NEGATIVE_PROMPT = 'text, watermark, signature, blurry, low quality, distorted';

export interface ImageQualityPresetMeta {
  id: ImageQualityPreset;
  label: string;
  description: string;
  stepDelta: number;
  cfgDelta: number;
}

export const IMAGE_QUALITY_PRESETS: readonly ImageQualityPresetMeta[] = [
  {
    id: 'fast',
    label: 'Fast',
    description: 'Quicker CPU render (default steps)',
    stepDelta: 0,
    cfgDelta: 0,
  },
  {
    id: 'balanced',
    label: 'Balanced',
    description: 'Extra refinement (+2 steps)',
    stepDelta: 2,
    cfgDelta: 0.3,
  },
  {
    id: 'detailed',
    label: 'Detailed',
    description: 'Sharper detail (+4 steps, slower)',
    stepDelta: 4,
    cfgDelta: 0.5,
  },
];

export interface ImageAspectRatioMeta {
  id: ImageAspectRatio;
  label: string;
  ratioLabel: string;
  previewClass: string;
  localWidth: number;
  localHeight: number;
  exportWidth: number;
  exportHeight: number;
}

export const IMAGE_ASPECT_RATIOS: readonly ImageAspectRatioMeta[] = [
  {
    id: 'og-191-1',
    label: 'OG Cover',
    ratioLabel: '1200 × 630',
    previewClass: 'aspect-[1200/630]',
    localWidth: 768,
    localHeight: 400,
    exportWidth: 1200,
    exportHeight: 630,
  },
  {
    id: 'wide-16-9',
    label: '16:9 Wide',
    ratioLabel: '1024 × 576',
    previewClass: 'aspect-[16/9]',
    localWidth: 768,
    localHeight: 432,
    exportWidth: 1024,
    exportHeight: 576,
  },
  {
    id: 'square-1-1',
    label: 'Square',
    ratioLabel: '1024 × 1024',
    previewClass: 'aspect-square max-w-[360px] mx-auto',
    localWidth: 512,
    localHeight: 512,
    exportWidth: 1024,
    exportHeight: 1024,
  },
];

export function getAspectRatioMeta(
  ratio?: ImageAspectRatio,
  mode: 'cover' | 'section' = 'cover',
): ImageAspectRatioMeta {
  if (ratio) {
    const exact = IMAGE_ASPECT_RATIOS.find((item) => item.id === ratio);

    if (exact) {
      return exact;
    }
  }

  return mode === 'cover' ? IMAGE_ASPECT_RATIOS[0] : IMAGE_ASPECT_RATIOS[1];
}

export interface BlogImageStyleMeta {
  id: BlogImageStyle;
  label: string;
  description: string;
  promptSuffix: string;
  swatchGradient: string;
  swatchOrb: string;
  palette: {
    bgStart: string;
    bgMid: string;
    bgEnd: string;
    accent: string;
    accentSoft: string;
    text: string;
    muted: string;
  };
}

export const BLOG_IMAGE_STYLES: BlogImageStyleMeta[] = [
  {
    id: 'editorial-photo',
    label: 'Editorial Photo',
    description: 'Clean studio look',
    promptSuffix: 'editorial magazine photography, natural studio lighting, sharp focus, clean composition, no text',
    swatchGradient: 'linear-gradient(135deg, #111827 0%, #312e81 55%, #0f172a 100%)',
    swatchOrb: 'radial-gradient(circle, rgba(167,139,250,0.85) 0%, rgba(167,139,250,0) 70%)',
    palette: {
      bgStart: '#111827',
      bgMid: '#1F2937',
      bgEnd: '#0F172A',
      accent: '#A78BFA',
      accentSoft: 'rgba(167, 139, 250, 0.22)',
      text: '#F8FAFC',
      muted: 'rgba(226, 232, 240, 0.72)',
    },
  },
  {
    id: 'minimal-illustration',
    label: 'Illustration',
    description: 'Modern flat artwork',
    promptSuffix:
      'modern minimalist flat editorial illustration, clean vector aesthetic, soft indigo and warm accents, no text',
    swatchGradient: 'linear-gradient(135deg, #1e1b4b 0%, #3730a3 55%, #0f172a 100%)',
    swatchOrb: 'radial-gradient(circle, rgba(56,189,248,0.88) 0%, rgba(56,189,248,0) 70%)',
    palette: {
      bgStart: '#1E1B4B',
      bgMid: '#312E81',
      bgEnd: '#0F172A',
      accent: '#38BDF8',
      accentSoft: 'rgba(56, 189, 248, 0.22)',
      text: '#F8FAFC',
      muted: 'rgba(224, 242, 254, 0.74)',
    },
  },
  {
    id: 'tech-3d',
    label: '3D Render',
    description: 'Sleek studio 3D',
    promptSuffix:
      'sleek 3D abstract technology render, soft volumetric lighting, high detail, dark ambient studio, no text',
    swatchGradient: 'linear-gradient(135deg, #0b0918 0%, #581c87 55%, #090d1f 100%)',
    swatchOrb: 'radial-gradient(circle, rgba(192,132,252,0.9) 0%, rgba(192,132,252,0) 70%)',
    palette: {
      bgStart: '#0B0918',
      bgMid: '#2E1065',
      bgEnd: '#090D1F',
      accent: '#C084FC',
      accentSoft: 'rgba(192, 132, 252, 0.24)',
      text: '#FFFFFF',
      muted: 'rgba(233, 213, 255, 0.72)',
    },
  },
  {
    id: 'flat-diagram',
    label: 'Visual Concept',
    description: 'Infographic vibe',
    promptSuffix: 'clean modern infographic-style visual concept, balanced geometric composition, no words or labels',
    swatchGradient: 'linear-gradient(135deg, #042f2e 0%, #0f172a 60%, #111827 100%)',
    swatchOrb: 'radial-gradient(circle, rgba(52,211,153,0.85) 0%, rgba(52,211,153,0) 70%)',
    palette: {
      bgStart: '#042F2E',
      bgMid: '#0F172A',
      bgEnd: '#111827',
      accent: '#34D399',
      accentSoft: 'rgba(52, 211, 153, 0.22)',
      text: '#F0FDF4',
      muted: 'rgba(209, 250, 229, 0.74)',
    },
  },
  {
    id: 'cinematic-moody',
    label: 'Cinematic',
    description: 'Warm film lighting',
    promptSuffix:
      'cinematic photography, dramatic amber and teal lighting, shallow depth of field, 35mm film look, high contrast, no text',
    swatchGradient: 'linear-gradient(135deg, #1c1917 0%, #431407 52%, #0c4a6e 100%)',
    swatchOrb: 'radial-gradient(circle, rgba(251,146,60,0.88) 0%, rgba(251,146,60,0) 70%)',
    palette: {
      bgStart: '#1C1917',
      bgMid: '#292524',
      bgEnd: '#0C4A6E',
      accent: '#FB923C',
      accentSoft: 'rgba(251, 146, 60, 0.24)',
      text: '#FFF7ED',
      muted: 'rgba(254, 215, 170, 0.76)',
    },
  },
  {
    id: 'minimal-product',
    label: 'Minimalist',
    description: 'Airy clean backdrop',
    promptSuffix:
      'ultra minimal studio composition, generous negative space, soft diffused daylight, subtle shadows, architectural simplicity, no text',
    swatchGradient: 'linear-gradient(135deg, #0f172a 0%, #334155 58%, #1e293b 100%)',
    swatchOrb: 'radial-gradient(circle, rgba(226,232,240,0.7) 0%, rgba(226,232,240,0) 70%)',
    palette: {
      bgStart: '#0F172A',
      bgMid: '#1E293B',
      bgEnd: '#020617',
      accent: '#E2E8F0',
      accentSoft: 'rgba(226, 232, 240, 0.18)',
      text: '#F8FAFC',
      muted: 'rgba(203, 213, 225, 0.76)',
    },
  },
  {
    id: 'watercolor-art',
    label: 'Watercolor',
    description: 'Soft painted texture',
    promptSuffix:
      'soft editorial watercolor painting, delicate pigment washes, subtle textured paper aesthetic, harmonious pastel hues, no text',
    swatchGradient: 'linear-gradient(135deg, #3b0764 0%, #831843 52%, #1e3a5f 100%)',
    swatchOrb: 'radial-gradient(circle, rgba(244,114,182,0.85) 0%, rgba(244,114,182,0) 70%)',
    palette: {
      bgStart: '#2E1065',
      bgMid: '#500724',
      bgEnd: '#1E3A5F',
      accent: '#F472B6',
      accentSoft: 'rgba(244, 114, 182, 0.24)',
      text: '#FDF2F8',
      muted: 'rgba(251, 207, 232, 0.78)',
    },
  },
  {
    id: 'neon-cyber',
    label: 'Neon Tech',
    description: 'Glowing dark cyber',
    promptSuffix:
      'futuristic dark neon technology visual, crisp cyan and violet rim lighting, subtle glass reflections, sleek editorial composition, no text',
    swatchGradient: 'linear-gradient(135deg, #020617 0%, #164e63 50%, #4c1d95 100%)',
    swatchOrb: 'radial-gradient(circle, rgba(34,211,238,0.92) 0%, rgba(34,211,238,0) 70%)',
    palette: {
      bgStart: '#020617',
      bgMid: '#083344',
      bgEnd: '#2E1065',
      accent: '#22D3EE',
      accentSoft: 'rgba(34, 211, 238, 0.24)',
      text: '#ECFEFF',
      muted: 'rgba(165, 243, 252, 0.76)',
    },
  },
];

export function sanitizeImageSearchQuery(raw: string): string {
  return raw
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

export function buildBlogImagePrompt(
  subject: string,
  style: BlogImageStyle = 'editorial-photo',
  mode: 'cover' | 'section' = 'cover',
): string {
  const cleanSubject = sanitizeImageSearchQuery(subject) || 'modern editorial workspace';
  const styleMeta = BLOG_IMAGE_STYLES.find((s) => s.id === style) || BLOG_IMAGE_STYLES[0];

  const framing =
    mode === 'cover' ? 'wide landscape hero banner composition' : 'clean horizontal article section visual';

  return `${cleanSubject}, ${framing}, ${styleMeta.promptSuffix}`;
}

export interface ImageAdjustments {
  brightness: number;
  contrast: number;
  saturation: number;
  showTitleOverlay: boolean;
  overlayText?: string;
}

export const DEFAULT_IMAGE_ADJUSTMENTS: ImageAdjustments = {
  brightness: 100,
  contrast: 100,
  saturation: 100,
  showTitleOverlay: false,
};

const ENHANCE_STYLE_BOOSTERS: Record<BlogImageStyle, string> = {
  'editorial-photo': 'soft window key light, subtle depth of field, 35mm lens, balanced magazine framing',
  'minimal-illustration': 'crisp vector edges, harmonious pastel palette, clean negative space, modern editorial vibe',
  'tech-3d': 'ray-traced reflections, volumetric rim light, frosted glass materials, high-detail studio render',
  'flat-diagram': 'symmetrical layout, clean geometric balance, subtle shadow depth, crisp minimalist composition',
  'cinematic-moody': 'dramatic golden rim lighting, deep atmospheric shadows, teal-orange grading, anamorphic depth',
  'minimal-product':
    'airy diffused daylight, clean architectural backdrop, soft contact shadows, generous breathing room',
  'watercolor-art': 'delicate wet-on-wet washes, organic cotton paper grain, luminous layered pigments, soft edges',
  'neon-cyber': 'crisp cyan-violet rim glow, wet glass reflections, moody obsidian shadows, futuristic depth',
};

/**
 * Enriches a short user prompt offline with style-specific lighting, lens, and composition cues
 * without duplicating phrases already present in the input.
 */
export function enhanceBlogImagePrompt(
  rawPrompt: string,
  style: BlogImageStyle = 'editorial-photo',
  mode: 'cover' | 'section' = 'cover',
): string {
  const base = rawPrompt.trim().replace(/\s+/g, ' ');

  if (!base) {
    return mode === 'cover'
      ? `modern editorial hero scene, ${ENHANCE_STYLE_BOOSTERS[style]}, crisp ultra-detailed composition`
      : `clean conceptual section visual, ${ENHANCE_STYLE_BOOSTERS[style]}, balanced sharp framing`;
  }

  const lower = base.toLowerCase();

  const boosterParts = ENHANCE_STYLE_BOOSTERS[style]
    .split(',')
    .map((part) => part.trim())
    .filter((part) => !lower.includes(part.toLowerCase()));

  const framingCue = mode === 'cover' ? 'wide hero composition' : 'clean horizontal framing';

  if (!lower.includes(framingCue) && !lower.includes('composition') && !lower.includes('framing')) {
    boosterParts.push(framingCue);
  }

  if (!lower.includes('no text') && !lower.includes('sharp') && !lower.includes('detailed')) {
    boosterParts.push('sharp focus, ultra-detailed');
  }

  return boosterParts.length > 0 ? `${base}, ${boosterParts.join(', ')}` : base;
}
