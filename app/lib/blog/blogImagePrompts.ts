export type BlogImageStyle = 'editorial-photo' | 'minimal-illustration' | 'tech-3d' | 'flat-diagram';

export type ImageEngineStatus = 'ready' | 'optimizing' | 'standard';

export type ImageEngineMode = 'auto' | 'local-engine' | 'canvas';

export interface BlogImageStyleMeta {
  id: BlogImageStyle;
  label: string;
  description: string;
  promptSuffix: string;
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
    description: 'Clean studio editorial look',
    promptSuffix: 'editorial magazine photography, natural studio lighting, sharp focus, clean composition, no text',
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
    description: 'Sleek studio 3D style',
    promptSuffix:
      'sleek 3D abstract technology render, soft volumetric lighting, high detail, dark ambient studio, no text',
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
    description: 'Clean infographic vibe',
    promptSuffix: 'clean modern infographic-style visual concept, balanced geometric composition, no words or labels',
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
