import { slugifyTitle } from '~/lib/blog/blogDraftStore';
import {
  BLOG_IMAGE_STYLES,
  DEFAULT_IMAGE_ADJUSTMENTS,
  DEFAULT_NEGATIVE_PROMPT,
  IMAGE_ASPECT_RATIOS,
  IMAGE_QUALITY_PRESETS,
  buildBlogImagePrompt,
  enhanceBlogImagePrompt,
  getAspectRatioMeta,
  sanitizeImageSearchQuery,
  type BlogImageStyle,
  type BlogImageStyleMeta,
  type ImageAdjustments,
  type ImageAspectRatio,
  type ImageAspectRatioMeta,
  type ImageEngineMode,
  type ImageEngineStatus,
  type ImageQualityPreset,
  type ImageQualityPresetMeta,
} from '~/lib/blog/blogImagePrompts';
import {
  LOCAL_MODEL_CATALOG,
  type LocalModelCatalogEntry,
  type LocalModelTier,
  type SystemHardwareSpecs,
} from '~/lib/blog/localModelCatalog';
import { workbenchStore } from '~/lib/stores/workbench';
import { WORK_DIR } from '~/utils/constants';

export {
  BLOG_IMAGE_STYLES,
  DEFAULT_IMAGE_ADJUSTMENTS,
  DEFAULT_NEGATIVE_PROMPT,
  IMAGE_ASPECT_RATIOS,
  IMAGE_QUALITY_PRESETS,
  LOCAL_MODEL_CATALOG,
  buildBlogImagePrompt,
  enhanceBlogImagePrompt,
  getAspectRatioMeta,
  sanitizeImageSearchQuery,
  type BlogImageStyle,
  type BlogImageStyleMeta,
  type ImageAdjustments,
  type ImageAspectRatio,
  type ImageAspectRatioMeta,
  type ImageEngineMode,
  type ImageEngineStatus,
  type ImageQualityPreset,
  type ImageQualityPresetMeta,
  type LocalModelCatalogEntry,
  type LocalModelTier,
  type SystemHardwareSpecs,
};

export type ImageComputeBackend = 'cpu' | 'vulkan' | 'cuda';
export type PreferredComputeBackend = 'auto' | ImageComputeBackend;

export const IMAGE_ENGINE_MODE_STORAGE_KEY = 'novabuilder.blog.imageEngineMode';

export interface LocalImageModelInfo {
  filename: string;
  name: string;
  path: string;
  sizeBytes: number;
  isDefault: boolean;
  active: boolean;
  catalogId?: string;
  tier?: LocalModelTier;
  recommended?: boolean;
}

export interface BlogImageResult {
  dataUrl: string;
  source: 'local-engine' | 'canvas';
  caption: string;
  savedPath?: string;
  publicUrl?: string;
  fallbackReason?: string;
}

export function getPreferredImageEngineMode(): ImageEngineMode {
  if (typeof window === 'undefined') {
    return 'auto';
  }

  try {
    const raw = window.localStorage.getItem(IMAGE_ENGINE_MODE_STORAGE_KEY);

    if (raw === 'auto' || raw === 'local-engine' || raw === 'canvas') {
      return raw;
    }
  } catch {
    // Ignore storage access restrictions.
  }

  return 'auto';
}

export function setPreferredImageEngineMode(mode: ImageEngineMode): ImageEngineMode {
  const safeMode: ImageEngineMode = mode === 'local-engine' || mode === 'canvas' ? mode : 'auto';

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(IMAGE_ENGINE_MODE_STORAGE_KEY, safeMode);
    } catch {
      // Ignore storage write errors.
    }
  }

  return safeMode;
}

function hashSeed(input: string): number {
  let h = 2166136261;

  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }

  return Math.abs(h);
}

function createSeededRandom(seed: number): () => number {
  let state = seed % 2147483647 || 1;

  return () => {
    state = (state * 48271) % 2147483647;
    return (state - 1) / 2147483646;
  };
}

function wrapCanvasText(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);

  if (words.length === 0) {
    return ['Editorial Visual'];
  }

  const lines: string[] = [];

  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;

    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
      }

      current = word.length > maxCharsPerLine ? `${word.slice(0, maxCharsPerLine - 1)}…` : word;

      if (lines.length === maxLines - 1) {
        break;
      }
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }

  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
    const last = lines[maxLines - 1];
    lines[maxLines - 1] = last.endsWith('…') ? last : `${last.slice(0, Math.max(0, maxCharsPerLine - 1))}…`;
  }

  return lines;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function renderSvgFallbackDataUrl(options: {
  title: string;
  label: string;
  style: BlogImageStyleMeta;
  width: number;
  height: number;
  seed: number;
}): string {
  const { title, label, style, width, height, seed } = options;
  const rand = createSeededRandom(seed);
  const cx1 = Math.round(width * (0.2 + rand() * 0.25));
  const cy1 = Math.round(height * (0.25 + rand() * 0.25));
  const cx2 = Math.round(width * (0.65 + rand() * 0.25));
  const cy2 = Math.round(height * (0.55 + rand() * 0.3));
  const lines = wrapCanvasText(title, width >= 1100 ? 30 : 28, 3);
  const fontSize = width >= 1100 ? 54 : 44;
  const lineHeight = Math.round(fontSize * 1.18);
  const textStartY = Math.round(height * 0.44);

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<defs>`,
    `<linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">`,
    `<stop offset="0%" stop-color="${style.palette.bgStart}" />`,
    `<stop offset="50%" stop-color="${style.palette.bgMid}" />`,
    `<stop offset="100%" stop-color="${style.palette.bgEnd}" />`,
    `</linearGradient>`,
    `<radialGradient id="g1" cx="50%" cy="50%" r="50%">`,
    `<stop offset="0%" stop-color="${style.palette.accent}" stop-opacity="0.34" />`,
    `<stop offset="100%" stop-color="${style.palette.accent}" stop-opacity="0" />`,
    `</radialGradient>`,
    `</defs>`,
    `<rect width="${width}" height="${height}" fill="url(#bg)" />`,
    `<circle cx="${cx1}" cy="${cy1}" r="${Math.round(height * 0.55)}" fill="url(#g1)" />`,
    `<circle cx="${cx2}" cy="${cy2}" r="${Math.round(height * 0.48)}" fill="url(#g1)" />`,
    `<rect x="72" y="${textStartY - 82}" width="72" height="6" rx="3" fill="${style.palette.accent}" />`,
    `<text x="72" y="${textStartY - 102}" font-family="Inter,Segoe UI,system-ui,sans-serif" font-size="18" font-weight="600" letter-spacing="2" fill="${style.palette.muted}">${escapeXml(label.toUpperCase())}</text>`,
    ...lines.map(
      (line, idx) =>
        `<text x="72" y="${textStartY + idx * lineHeight}" font-family="Inter,Segoe UI,system-ui,sans-serif" font-size="${fontSize}" font-weight="700" fill="${style.palette.text}">${escapeXml(line)}</text>`,
    ),
    `</svg>`,
  ].join('');

  if (typeof btoa === 'function') {
    const bytes = new TextEncoder().encode(svg);

    let binary = '';

    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }

    return `data:image/svg+xml;base64,${btoa(binary)}`;
  }

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Generates a high-resolution, 100% offline branded JPEG cover or section graphic
 * using HTML5 Canvas. Never makes any external network request.
 */
export function renderBrandedCanvasImage(options: {
  prompt: string;
  style?: BlogImageStyle;
  mode?: 'cover' | 'section';
  aspectRatio?: ImageAspectRatio;
  seed?: number;
  category?: string;
}): string {
  const mode = options.mode ?? 'cover';
  const ratioMeta = getAspectRatioMeta(options.aspectRatio, mode);
  const width = ratioMeta.exportWidth;
  const height = ratioMeta.exportHeight;

  const styleMeta =
    BLOG_IMAGE_STYLES.find((s) => s.id === (options.style ?? 'editorial-photo')) || BLOG_IMAGE_STYLES[0];
  const rawSeed = Number.isFinite(options.seed)
    ? Math.abs(Math.floor(options.seed!))
    : hashSeed(`${options.prompt}:${styleMeta.id}:${mode}`);

  const title = options.prompt.trim() || (mode === 'cover' ? 'Editorial Article' : 'Section Highlight');
  const label = options.category?.trim() || (mode === 'cover' ? styleMeta.label : 'Article Visual');

  if (typeof document === 'undefined') {
    return renderSvgFallbackDataUrl({ title, label, style: styleMeta, width, height, seed: rawSeed });
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');

  if (!ctx) {
    return renderSvgFallbackDataUrl({ title, label, style: styleMeta, width, height, seed: rawSeed });
  }

  const rand = createSeededRandom(rawSeed);

  // 1. Multi-stop ambient background gradient
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, styleMeta.palette.bgStart);
  bg.addColorStop(0.55, styleMeta.palette.bgMid);
  bg.addColorStop(1, styleMeta.palette.bgEnd);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // 2. Soft volumetric glow blobs
  for (let i = 0; i < 3; i += 1) {
    const gx = width * (0.15 + rand() * 0.78);
    const gy = height * (0.12 + rand() * 0.78);
    const radius = height * (0.36 + rand() * 0.32);
    const radial = ctx.createRadialGradient(gx, gy, 0, gx, gy, radius);
    radial.addColorStop(0, styleMeta.palette.accentSoft);
    radial.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, width, height);
  }

  // 3. Subtle architectural grid lines
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
  ctx.lineWidth = 1;

  const step = mode === 'cover' ? 60 : 56;

  for (let x = step; x < width; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }

  for (let y = step; y < height; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // 4. Style-specific decorative artwork on the right side
  ctx.save();

  if (styleMeta.id === 'flat-diagram') {
    const nodes = Array.from({ length: 5 }, (_, idx) => ({
      x: width * (0.64 + (idx % 2) * 0.16 + rand() * 0.05),
      y: height * (0.2 + idx * 0.14 + rand() * 0.04),
    }));
    ctx.strokeStyle = styleMeta.palette.accent;
    ctx.globalAlpha = 0.38;
    ctx.lineWidth = 2.5;

    for (let i = 0; i < nodes.length - 1; i += 1) {
      ctx.beginPath();
      ctx.moveTo(nodes[i].x, nodes[i].y);
      ctx.lineTo(nodes[i + 1].x, nodes[i + 1].y);
      ctx.stroke();
    }

    for (const node of nodes) {
      ctx.globalAlpha = 0.2;
      ctx.fillStyle = styleMeta.palette.accent;
      ctx.beginPath();
      ctx.arc(node.x, node.y, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.arc(node.x, node.y, 8, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (styleMeta.id === 'tech-3d') {
    for (let i = 0; i < 4; i += 1) {
      const size = 110 + i * 54;
      const rx = width * 0.78 + (rand() - 0.5) * 40;
      const ry = height * 0.5 + (rand() - 0.5) * 40;
      ctx.save();
      ctx.translate(rx, ry);
      ctx.rotate(rand() * 0.8 - 0.4 + i * 0.25);
      ctx.strokeStyle = styleMeta.palette.accent;
      ctx.globalAlpha = 0.28 - i * 0.05;
      ctx.lineWidth = 2.5;
      ctx.strokeRect(-size / 2, -size / 2, size, size);
      ctx.restore();
    }
  } else if (styleMeta.id === 'cinematic-moody') {
    // Diagonal warm film beam & horizon flare
    const beam = ctx.createLinearGradient(width * 0.45, 0, width, height);
    beam.addColorStop(0, 'rgba(251, 146, 60, 0)');
    beam.addColorStop(0.5, 'rgba(251, 146, 60, 0.26)');
    beam.addColorStop(1, 'rgba(14, 165, 233, 0.16)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(width * 0.48, 0);
    ctx.lineTo(width, 0);
    ctx.lineTo(width, height);
    ctx.lineTo(width * 0.34, height);
    ctx.closePath();
    ctx.fill();

    ctx.globalAlpha = 0.45;
    ctx.fillStyle = styleMeta.palette.accent;
    ctx.fillRect(width * 0.58, height * 0.48, width * 0.34, 3);
  } else if (styleMeta.id === 'neon-cyber') {
    // Crisp glowing neon scan bars & concentric arcs
    for (let i = 0; i < 6; i += 1) {
      const y = height * (0.2 + i * 0.12);
      ctx.strokeStyle = i % 2 === 0 ? styleMeta.palette.accent : '#A855F7';
      ctx.globalAlpha = 0.25 + (i % 3) * 0.1;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(width * (0.58 + rand() * 0.12), y);
      ctx.lineTo(width * 0.96, y);
      ctx.stroke();
    }

    ctx.globalAlpha = 0.32;
    ctx.strokeStyle = styleMeta.palette.accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(width * 0.78, height * 0.5, height * 0.28, -Math.PI * 0.35, Math.PI * 0.65);
    ctx.stroke();
  } else if (styleMeta.id === 'watercolor-art') {
    // Overlapping soft pigment washes
    const hues = ['#F472B6', '#C084FC', '#38BDF8', '#FDA4AF'];

    for (let i = 0; i < 5; i += 1) {
      const cx = width * (0.62 + rand() * 0.3);
      const cy = height * (0.22 + rand() * 0.58);
      const r = 90 + rand() * 140;
      const wash = ctx.createRadialGradient(cx, cy, r * 0.15, cx, cy, r);
      wash.addColorStop(0, hues[i % hues.length]);
      wash.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = wash;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (styleMeta.id === 'minimal-product') {
    // Clean architectural rounded frame & subtle hairline dot
    ctx.globalAlpha = 0.2;
    ctx.strokeStyle = styleMeta.palette.accent;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(width * 0.68, height * 0.22, width * 0.22, height * 0.56);
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.arc(width * 0.79, height * 0.5, 42, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    // Editorial / Illustration layered abstract composition
    for (let i = 0; i < 3; i += 1) {
      const cx = width * (0.72 + rand() * 0.2);
      const cy = height * (0.28 + rand() * 0.46);
      const r = 70 + rand() * 110;
      ctx.globalAlpha = 0.16 + i * 0.05;
      ctx.fillStyle = styleMeta.palette.accent;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalAlpha = 0.22;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(width * 0.82, height * 0.5, height * 0.34, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();

  // 5. Left scrim for high-contrast editorial typography
  const scrim = ctx.createLinearGradient(0, 0, width * 0.8, 0);
  scrim.addColorStop(0, 'rgba(6, 8, 18, 0.78)');
  scrim.addColorStop(0.6, 'rgba(6, 8, 18, 0.42)');
  scrim.addColorStop(1, 'rgba(6, 8, 18, 0)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, 0, width, height);

  // 6. Subtle outer frame border
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, width - 48, height - 48);

  // 7. Accent bar & eyebrow label
  const padX = mode === 'cover' ? 76 : 64;
  const maxLines = 3;
  const fontSize = mode === 'cover' ? 54 : 44;
  const lines = wrapCanvasText(title, mode === 'cover' ? 28 : 26, maxLines);
  const lineHeight = Math.round(fontSize * 1.18);
  const blockHeight = lines.length * lineHeight;
  const startY = Math.round((height - blockHeight) / 2) + 26;

  ctx.fillStyle = styleMeta.palette.accent;
  ctx.fillRect(padX, startY - fontSize - 26, 68, 5);

  ctx.font = '600 18px Inter, "Segoe UI", system-ui, -apple-system, sans-serif';
  ctx.fillStyle = styleMeta.palette.muted;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(label.toUpperCase(), padX, startY - fontSize - 42);

  // 8. Wrapped headline text
  ctx.font = `700 ${fontSize}px Inter, "Segoe UI", system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = styleMeta.palette.text;

  for (let i = 0; i < lines.length; i += 1) {
    ctx.fillText(lines[i], padX, startY + i * lineHeight);
  }

  // 9. Clean footer mark
  ctx.font = '500 15px Inter, "Segoe UI", system-ui, -apple-system, sans-serif';
  ctx.fillStyle = 'rgba(226, 232, 240, 0.48)';
  ctx.fillText(mode === 'cover' ? 'Featured Cover' : 'Section Graphic', padX, height - 48);

  try {
    return canvas.toDataURL('image/jpeg', 0.9);
  } catch {
    return renderSvgFallbackDataUrl({ title, label, style: styleMeta, width, height, seed: rawSeed });
  }
}

export function buildBlogImageFileName(slug: string, mode: 'cover' | 'section', sectionIndex?: number): string {
  const safeSlug = slugifyTitle(slug || 'article') || 'article';

  if (mode === 'cover') {
    return `${safeSlug}-cover.jpg`;
  }

  const idx = Math.max(1, Number.isFinite(sectionIndex) ? Math.floor(sectionIndex!) : 1);

  return `${safeSlug}-sec-${idx}.jpg`;
}

export function dataUrlToBytes(dataUrl: string): Uint8Array | null {
  const match = dataUrl.trim().match(/^data:image\/(?:jpeg|jpg|png|webp|svg\+xml);base64,([A-Za-z0-9+/=\s]+)$/i);

  if (!match || typeof atob !== 'function') {
    return null;
  }

  try {
    const binary = atob(match[1].replace(/\s+/g, ''));
    const bytes = new Uint8Array(binary.length);

    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }

    return bytes;
  } catch {
    return null;
  }
}

/**
 * Persists a generated image into the active project's `public/images/blog/` directory
 * when a workspace project is available. Fails silently if no workspace is booted.
 */
export async function saveBlogImageToProject(options: {
  dataUrl: string;
  slug: string;
  mode: 'cover' | 'section';
  sectionIndex?: number;
}): Promise<{ savedPath?: string; publicUrl?: string }> {
  const bytes = dataUrlToBytes(options.dataUrl);

  if (!bytes) {
    return {};
  }

  const fileName = buildBlogImageFileName(options.slug, options.mode, options.sectionIndex);
  const relativePath = `public/images/blog/${fileName}`;

  try {
    await workbenchStore.createFile(`${WORK_DIR}/${relativePath}`, bytes);
    return {
      savedPath: relativePath,
      publicUrl: `/images/blog/${fileName}`,
    };
  } catch {
    return {};
  }
}

export interface ImageEngineStatusDetail {
  status: ImageEngineStatus;
  progress?: number;
  endpoint: string;
  checkedPath?: string | null;
  checkedAt?: string;
  activeModel?: string;
  lastError?: string;
  hardwareSpecs?: SystemHardwareSpecs;
  recommendedModelId?: string;
  recommendedModelFilename?: string;
  downloadingModelId?: string;
  computeBackend?: ImageComputeBackend;
  preferredBackend?: PreferredComputeBackend;
  availableBackends?: ImageComputeBackend[];
  via: 'electron-ipc' | 'http-probe' | 'fallback';
}

export interface ElectronImageEngineBridge {
  getStatus?: () => Promise<{
    status?: ImageEngineStatus;
    progress?: number;
    port?: number;
    activeModel?: string;
    lastError?: string;
    hardwareSpecs?: SystemHardwareSpecs;
    recommendedModelId?: string;
    recommendedModelFilename?: string;
    downloadingModelId?: string;
    computeBackend?: ImageComputeBackend;
    preferredBackend?: PreferredComputeBackend;
    availableBackends?: ImageComputeBackend[];
  }>;
  listModels?: () => Promise<{
    models: LocalImageModelInfo[];
    activeModel: string;
    engineDir: string;
    modelsDir?: string;
    hardwareSpecs?: SystemHardwareSpecs;
    recommendedModelId?: string;
    recommendedModelFilename?: string;
    catalog?: readonly LocalModelCatalogEntry[];
  }>;
  selectModel?: (filename: string) => Promise<{
    status?: ImageEngineStatus;
    progress?: number;
    port?: number;
    activeModel?: string;
    lastError?: string;
  }>;
  downloadModel?: (modelId: string) => Promise<{
    ok: boolean;
    error?: string;
  }>;
  importModel?: () => Promise<{
    canceled: boolean;
    model?: LocalImageModelInfo;
    error?: string;
  }>;
  setBackend?: (backend: PreferredComputeBackend) => Promise<{
    status?: ImageEngineStatus;
    computeBackend?: ImageComputeBackend;
    preferredBackend?: PreferredComputeBackend;
    availableBackends?: ImageComputeBackend[];
  }>;
  openModelsFolder?: () => Promise<{ ok: boolean; path?: string; error?: string }>;
  restartEngine?: () => Promise<{ status?: ImageEngineStatus; progress?: number; port?: number }>;
  onStatusChange?: (
    cb: (info: {
      status: ImageEngineStatus;
      progress?: number;
      port?: number;
      activeModel?: string;
      lastError?: string;
      hardwareSpecs?: SystemHardwareSpecs;
      recommendedModelId?: string;
      recommendedModelFilename?: string;
      downloadingModelId?: string;
      computeBackend?: ImageComputeBackend;
      preferredBackend?: PreferredComputeBackend;
      availableBackends?: ImageComputeBackend[];
    }) => void,
  ) => () => void;
}

export function getElectronImageEngineBridge(): ElectronImageEngineBridge | undefined {
  if (typeof window === 'undefined') {
    return undefined;
  }

  return (window as Window & { imageEngine?: ElectronImageEngineBridge }).imageEngine;
}

export async function listLocalImageModels(): Promise<{
  supported: boolean;
  models: LocalImageModelInfo[];
  activeModel?: string;
  modelsDir?: string;
  hardwareSpecs?: SystemHardwareSpecs;
  recommendedModelId?: string;
  recommendedModelFilename?: string;
  catalog: readonly LocalModelCatalogEntry[];
}> {
  const bridge = getElectronImageEngineBridge();

  if (!bridge?.listModels) {
    return { supported: false, models: [], catalog: LOCAL_MODEL_CATALOG };
  }

  try {
    const res = await bridge.listModels();

    return {
      supported: true,
      models: Array.isArray(res?.models) ? res.models : [],
      activeModel: res?.activeModel,
      modelsDir: res?.modelsDir,
      hardwareSpecs: res?.hardwareSpecs,
      recommendedModelId: res?.recommendedModelId,
      recommendedModelFilename: res?.recommendedModelFilename,
      catalog: Array.isArray(res?.catalog) && res.catalog.length > 0 ? res.catalog : LOCAL_MODEL_CATALOG,
    };
  } catch {
    return { supported: true, models: [], catalog: LOCAL_MODEL_CATALOG };
  }
}

export async function downloadLocalImageModel(modelId: string): Promise<{
  supported: boolean;
  ok: boolean;
  error?: string;
}> {
  const bridge = getElectronImageEngineBridge();

  if (!bridge?.downloadModel) {
    return {
      supported: false,
      ok: false,
      error: 'One-click verified model downloads are available in the NovaBuilder desktop app.',
    };
  }

  const res = await bridge.downloadModel(modelId);

  return {
    supported: true,
    ok: Boolean(res?.ok),
    error: res?.error,
  };
}

export async function selectLocalImageModel(filename: string): Promise<boolean> {
  const bridge = getElectronImageEngineBridge();

  if (!bridge?.selectModel) {
    return false;
  }

  await bridge.selectModel(filename);

  return true;
}

export async function importLocalImageModel(): Promise<{
  supported: boolean;
  canceled?: boolean;
  model?: LocalImageModelInfo;
  error?: string;
}> {
  const bridge = getElectronImageEngineBridge();

  if (!bridge?.importModel) {
    return {
      supported: false,
      error: 'Custom local model import is available in the NovaBuilder desktop app.',
    };
  }

  const res = await bridge.importModel();

  return {
    supported: true,
    canceled: Boolean(res?.canceled),
    model: res?.model,
    error: res?.error,
  };
}

export async function openLocalImageModelsFolder(): Promise<boolean> {
  const bridge = getElectronImageEngineBridge();

  if (!bridge?.openModelsFolder) {
    return false;
  }

  const res = await bridge.openModelsFolder();

  return Boolean(res?.ok);
}

/**
 * Queries detailed status of the local built-in image engine (`127.0.0.1:7865`),
 * preferring Electron preload IPC when present or optionally probing `/api/blog/images`.
 */
export async function checkImageEngineStatusDetail(options?: {
  allowHttpProbe?: boolean;
}): Promise<ImageEngineStatusDetail> {
  const defaultEndpoint = 'http://127.0.0.1:7865';

  const electronBridge = getElectronImageEngineBridge();

  if (electronBridge?.getStatus) {
    try {
      const result = await electronBridge.getStatus();

      if (result?.status === 'ready' || result?.status === 'optimizing' || result?.status === 'standard') {
        return {
          status: result.status,
          ...(typeof result.progress === 'number' ? { progress: result.progress } : {}),
          ...(result.activeModel ? { activeModel: result.activeModel } : {}),
          ...(result.lastError ? { lastError: result.lastError } : {}),
          ...(result.hardwareSpecs ? { hardwareSpecs: result.hardwareSpecs } : {}),
          ...(result.recommendedModelId ? { recommendedModelId: result.recommendedModelId } : {}),
          ...(result.recommendedModelFilename ? { recommendedModelFilename: result.recommendedModelFilename } : {}),
          ...(result.downloadingModelId ? { downloadingModelId: result.downloadingModelId } : {}),
          ...(result.computeBackend ? { computeBackend: result.computeBackend } : {}),
          ...(result.preferredBackend ? { preferredBackend: result.preferredBackend } : {}),
          ...(result.availableBackends ? { availableBackends: result.availableBackends } : {}),
          endpoint: `http://127.0.0.1:${result.port || 7865}`,
          via: 'electron-ipc',
          checkedAt: new Date().toISOString(),
        };
      }
    } catch {
      // Fall through to HTTP status check if permitted.
    }
  }

  if (options?.allowHttpProbe === false) {
    return {
      status: 'standard',
      endpoint: defaultEndpoint,
      via: 'fallback',
    };
  }

  try {
    const response = await fetch('/api/blog/images', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'status' }),
    });

    if (response.ok) {
      const data = (await response.json()) as {
        status?: ImageEngineStatus;
        endpoint?: string;
        checkedPath?: string | null;
        checkedAt?: string;
      };

      if (data.status === 'ready' || data.status === 'optimizing' || data.status === 'standard') {
        return {
          status: data.status,
          endpoint: data.endpoint || defaultEndpoint,
          checkedPath: data.checkedPath ?? null,
          checkedAt: data.checkedAt || new Date().toISOString(),
          via: 'http-probe',
        };
      }
    }
  } catch {
    // Offline or standalone environment.
  }

  return {
    status: 'standard',
    endpoint: defaultEndpoint,
    checkedPath: null,
    via: 'fallback',
  };
}

/**
 * Queries the local built-in image engine status (via Electron preload IPC when available,
 * otherwise optionally via the loopback-only server route).
 */
export async function checkImageEngineStatus(options?: { allowHttpProbe?: boolean }): Promise<ImageEngineStatus> {
  const detail = await checkImageEngineStatusDetail(options);
  return detail.status;
}

/**
 * Re-encodes any browser-supported image data URL (e.g., PNG from sd-server)
 * into a genuine JPEG (`image/jpeg`) data URL so `.jpg` files always contain JPEG bytes.
 */
export async function convertDataUrlToJpegDataUrl(
  dataUrl: string,
  quality = 0.9,
  dimensions?: { targetWidth: number; targetHeight: number },
): Promise<string> {
  const needsResize = Boolean(dimensions && dimensions.targetWidth > 0 && dimensions.targetHeight > 0);

  if (
    (!needsResize && /^data:image\/jpe?g;/i.test(dataUrl)) ||
    typeof document === 'undefined' ||
    typeof Image === 'undefined'
  ) {
    return dataUrl;
  }

  return new Promise((resolve) => {
    const img = new Image();

    img.onload = () => {
      try {
        const srcW = img.naturalWidth || img.width;
        const srcH = img.naturalHeight || img.height;

        if (srcW === 0 || srcH === 0) {
          resolve(dataUrl);
          return;
        }

        const outW = needsResize ? dimensions!.targetWidth : srcW;
        const outH = needsResize ? dimensions!.targetHeight : srcH;

        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;

        const ctx = canvas.getContext('2d');

        if (!ctx) {
          resolve(dataUrl);
          return;
        }

        // Cover center-crop so output always fills exact target aspect ratio cleanly
        const srcRatio = srcW / srcH;
        const dstRatio = outW / outH;

        let sx = 0;
        let sy = 0;
        let sw = srcW;
        let sh = srcH;

        if (needsResize && Math.abs(srcRatio - dstRatio) > 0.01) {
          if (srcRatio > dstRatio) {
            sw = Math.round(srcH * dstRatio);
            sx = Math.round((srcW - sw) / 2);
          } else {
            sh = Math.round(srcW / dstRatio);
            sy = Math.round((srcH - sh) / 2);
          }
        }

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
        resolve(canvas.toDataURL('image/jpeg', quality));
      } catch {
        resolve(dataUrl);
      }
    };

    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

/**
 * Self-contained image generator supporting three explicit modes:
 *  - `auto`: tries local built-in AI engine (127.0.0.1:7865) first, falls back to offline Canvas.
 *  - `local-engine`: strictly uses the local AI engine and surfaces errors instead of silently swapping to Canvas.
 *  - `canvas`: immediately renders offline branded HTML5 Canvas JPEG graphics.
 */
export async function generateBlogImage(options: {
  prompt: string;
  slug: string;
  style?: BlogImageStyle;
  mode?: 'cover' | 'section';
  engineMode?: ImageEngineMode;
  modelFilename?: string;
  negativePrompt?: string;
  qualityPreset?: ImageQualityPreset;
  aspectRatio?: ImageAspectRatio;
  seed?: number;
  sectionIndex?: number;
  category?: string;
  saveToProject?: boolean;
  signal?: AbortSignal;
}): Promise<BlogImageResult> {
  const mode = options.mode ?? 'cover';
  const style = options.style ?? 'editorial-photo';
  const engineMode: ImageEngineMode = options.engineMode ?? getPreferredImageEngineMode();
  const ratioMeta = getAspectRatioMeta(options.aspectRatio, mode);
  const caption = options.prompt.trim() || (mode === 'cover' ? 'Article cover' : 'Section visual');

  let dataUrl: string | null = null;
  let source: 'local-engine' | 'canvas' = 'canvas';
  let fallbackReason: string | undefined;

  if (engineMode !== 'canvas') {
    if (options.signal?.aborted) {
      const abortErr = new Error('Image generation cancelled.');
      abortErr.name = 'AbortError';
      throw abortErr;
    }

    try {
      const response = await fetch('/api/blog/images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        ...(options.signal ? { signal: options.signal } : {}),
        body: JSON.stringify({
          action: 'generate',
          query: caption,
          style,
          mode,
          seed: options.seed,
          engineMode,
          ...(options.modelFilename ? { modelFilename: options.modelFilename } : {}),
          ...(options.negativePrompt?.trim() ? { negativePrompt: options.negativePrompt.trim() } : {}),
          ...(options.qualityPreset ? { qualityPreset: options.qualityPreset } : {}),
          ...(options.aspectRatio ? { aspectRatio: options.aspectRatio } : {}),
        }),
      });

      if (response.ok) {
        const payload = (await response.json()) as {
          available?: boolean;
          dataUrl?: string;
          error?: string;
          aborted?: boolean;
        };

        if (payload.aborted || options.signal?.aborted) {
          const abortErr = new Error('Image generation cancelled.');
          abortErr.name = 'AbortError';
          throw abortErr;
        }

        if (payload.available && typeof payload.dataUrl === 'string' && payload.dataUrl.startsWith('data:image/')) {
          dataUrl = await convertDataUrlToJpegDataUrl(payload.dataUrl, 0.9, {
            targetWidth: ratioMeta.exportWidth,
            targetHeight: ratioMeta.exportHeight,
          });
          source = 'local-engine';
        } else if (payload.error) {
          fallbackReason = payload.error;
        }
      } else {
        fallbackReason = `Image API returned HTTP ${response.status}.`;
      }
    } catch (error) {
      if ((error instanceof Error && error.name === 'AbortError') || options.signal?.aborted) {
        const abortErr = new Error('Image generation cancelled.');
        abortErr.name = 'AbortError';
        throw abortErr;
      }

      fallbackReason = error instanceof Error ? error.message : 'Unable to reach local image API.';
    }

    if (!dataUrl && engineMode === 'local-engine') {
      throw new Error(
        fallbackReason ||
          'Local AI image engine is not ready yet. Wait for background setup to finish or switch to HTML5 Canvas.',
      );
    }
  }

  // Instant 100% offline branded Canvas JPEG graphic (when Canvas selected or Auto falls back)
  if (!dataUrl) {
    dataUrl = renderBrandedCanvasImage({
      prompt: caption,
      style,
      mode,
      aspectRatio: options.aspectRatio,
      seed: options.seed,
      category: options.category,
    });
    source = 'canvas';
  }

  let savedPath: string | undefined;
  let publicUrl: string | undefined;

  if (options.saveToProject !== false) {
    const saved = await saveBlogImageToProject({
      dataUrl,
      slug: options.slug,
      mode,
      sectionIndex: options.sectionIndex,
    });
    savedPath = saved.savedPath;
    publicUrl = saved.publicUrl;
  }

  return {
    dataUrl,
    source,
    caption,
    savedPath,
    publicUrl,
    ...(fallbackReason && source === 'canvas' ? { fallbackReason } : {}),
  };
}

export async function setLocalImageComputeBackend(backend: PreferredComputeBackend): Promise<{
  supported: boolean;
  computeBackend?: ImageComputeBackend;
  preferredBackend?: PreferredComputeBackend;
  availableBackends?: ImageComputeBackend[];
}> {
  const bridge = getElectronImageEngineBridge();

  if (!bridge?.setBackend) {
    return { supported: false };
  }

  const res = await bridge.setBackend(backend);

  return {
    supported: true,
    computeBackend: res?.computeBackend,
    preferredBackend: res?.preferredBackend,
    availableBackends: res?.availableBackends,
  };
}

function wrapOverlayText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];

  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;

    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
      }

      current = word;

      if (lines.length >= maxLines - 1) {
        break;
      }
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }

  return lines;
}

/**
 * Applies brightness/contrast/saturation adjustments and optional bottom headline overlay,
 * returning a baked JPEG data URL ready for saving or downloading.
 */
export async function applyImageAdjustmentsAndExportJpeg(
  dataUrl: string,
  adjustments: ImageAdjustments,
  options?: { targetWidth?: number; targetHeight?: number; quality?: number },
): Promise<string> {
  const isNeutral =
    adjustments.brightness === 100 &&
    adjustments.contrast === 100 &&
    adjustments.saturation === 100 &&
    (!adjustments.showTitleOverlay || !adjustments.overlayText?.trim());

  if (isNeutral) {
    return convertDataUrlToJpegDataUrl(
      dataUrl,
      options?.quality ?? 0.9,
      options?.targetWidth && options?.targetHeight
        ? { targetWidth: options.targetWidth, targetHeight: options.targetHeight }
        : undefined,
    );
  }

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return dataUrl;
  }

  return new Promise((resolve) => {
    const img = new Image();

    img.onload = () => {
      try {
        const srcW = img.naturalWidth || img.width;
        const srcH = img.naturalHeight || img.height;

        if (!srcW || !srcH) {
          resolve(dataUrl);

          return;
        }

        const outW = options?.targetWidth || srcW;
        const outH = options?.targetHeight || srcH;
        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;

        const ctx = canvas.getContext('2d');

        if (!ctx) {
          resolve(dataUrl);

          return;
        }

        const srcRatio = srcW / srcH;
        const dstRatio = outW / outH;

        let sx = 0;
        let sy = 0;
        let sw = srcW;
        let sh = srcH;

        if (Math.abs(srcRatio - dstRatio) > 0.01) {
          if (srcRatio > dstRatio) {
            sw = Math.round(srcH * dstRatio);
            sx = Math.round((srcW - sw) / 2);
          } else {
            sh = Math.round(srcW / dstRatio);
            sy = Math.round((srcH - sh) / 2);
          }
        }

        ctx.save();
        ctx.filter = `brightness(${adjustments.brightness}%) contrast(${adjustments.contrast}%) saturate(${adjustments.saturation}%)`;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
        ctx.restore();

        if (adjustments.showTitleOverlay && adjustments.overlayText?.trim()) {
          const scrim = ctx.createLinearGradient(0, outH * 0.42, 0, outH);
          scrim.addColorStop(0, 'rgba(9, 7, 20, 0)');
          scrim.addColorStop(0.55, 'rgba(9, 7, 20, 0.58)');
          scrim.addColorStop(1, 'rgba(9, 7, 20, 0.88)');
          ctx.fillStyle = scrim;
          ctx.fillRect(0, outH * 0.42, outW, outH * 0.58);

          const fontSize = Math.max(20, Math.round(Math.min(outW, outH) * 0.072));
          const padX = Math.round(outW * 0.06);
          const padBottom = Math.round(outH * 0.08);
          ctx.font = `700 ${fontSize}px system-ui, -apple-system, Segoe UI, sans-serif`;
          ctx.fillStyle = '#FFFFFF';
          ctx.textBaseline = 'bottom';

          const lines = wrapOverlayText(ctx, adjustments.overlayText.trim(), outW - padX * 2, 2);
          const lineHeight = Math.round(fontSize * 1.18);

          lines.forEach((line, index) => {
            const y = outH - padBottom - (lines.length - 1 - index) * lineHeight;
            ctx.fillText(line, padX, y);
          });
        }

        resolve(canvas.toDataURL('image/jpeg', options?.quality ?? 0.9));
      } catch {
        resolve(dataUrl);
      }
    };

    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export function downloadImageDataUrl(dataUrl: string, filename: string): void {
  if (typeof document === 'undefined' || !dataUrl) {
    return;
  }

  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '-') || 'blog-image.jpg';
  const anchor = document.createElement('a');
  anchor.href = dataUrl;
  anchor.download = safeName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}
