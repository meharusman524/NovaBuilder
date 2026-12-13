import Cookies from 'js-cookie';
import { getApiKeysFromCookies } from '~/components/chat/APIKeyManager';
import { setSecureCookie } from '~/lib/api/secure-cookies';
import { createEmptyDraft, createId, getDefaultCoverImage, slugifyTitle } from '~/lib/blog/blogDraftStore';
import { providersStore } from '~/lib/stores/settings';
import type { BlogArticleBrief, BlogArticleDraft, BlogRewriteAction, BlogSection } from '~/types/blog';
import type { IProviderSetting } from '~/types/model';
import { cleanModelTokens } from '~/utils/cleanModelTokens';
import { DEFAULT_MODEL, DEFAULT_PROVIDER, PROVIDER_LIST } from '~/utils/constants';

export interface ActiveLlmConfig {
  providerName: string;
  modelName: string;
  apiKeys: Record<string, string>;
  providerSettings: Record<string, IProviderSetting>;
}

export interface LlmOverrideOptions {
  providerName?: string;
  modelName?: string;
  signal?: AbortSignal;
}

const LOCAL_OR_KEYLESS_PROVIDERS = new Set(['Ollama', 'LMStudio']);
const envKeyCache = new Map<string, boolean>();

export function resolveActiveLlmConfig(override?: LlmOverrideOptions): ActiveLlmConfig {
  const allProviders = providersStore.get();
  const providerSettings: Record<string, IProviderSetting> = {};

  Object.entries(allProviders).forEach(([key, config]) => {
    if (config?.settings) {
      providerSettings[key] = config.settings;
    }
  });

  const cookieProvider = typeof document !== 'undefined' ? Cookies.get('selectedProvider') : undefined;
  const cookieModel = typeof document !== 'undefined' ? Cookies.get('selectedModel') : undefined;
  const apiKeys = typeof document !== 'undefined' ? getApiKeysFromCookies() : {};

  const configuredCloudProvider = PROVIDER_LIST.find((item) => Boolean(apiKeys[item.name]?.trim()))?.name;

  const enabledProvider =
    Object.values(allProviders).find((item) => item?.settings?.enabled)?.name ||
    configuredCloudProvider ||
    PROVIDER_LIST.find((item) => item.name === DEFAULT_PROVIDER.name)?.name ||
    DEFAULT_PROVIDER.name;

  const providerName = override?.providerName?.trim() || cookieProvider?.trim() || enabledProvider;

  const providerMeta = PROVIDER_LIST.find((item) => item.name === providerName);
  const firstStaticModel = providerMeta?.staticModels?.[0]?.name;

  const defaultModelForProvider =
    providerName === 'Ollama'
      ? 'qwen3.5:4b'
      : providerName === 'LMStudio'
        ? 'local-model'
        : firstStaticModel || DEFAULT_MODEL;

  const modelName = override?.modelName?.trim() || cookieModel?.trim() || defaultModelForProvider;

  return {
    providerName,
    modelName,
    apiKeys,
    providerSettings,
  };
}

export function persistBlogLlmSelection(providerName: string, modelName: string) {
  if (typeof document === 'undefined') {
    return;
  }

  setSecureCookie('selectedProvider', providerName, { expires: 30 });
  setSecureCookie('selectedModel', modelName, { expires: 30 });
}

export async function isProviderCredentialReady(
  providerName: string,
  config: ActiveLlmConfig,
  signal?: AbortSignal,
): Promise<boolean> {
  if (config.apiKeys[providerName]?.trim()) {
    return true;
  }

  const setting = config.providerSettings[providerName];

  if (LOCAL_OR_KEYLESS_PROVIDERS.has(providerName)) {
    return Boolean(setting?.enabled || setting?.baseUrl?.trim());
  }

  if (setting?.isCustom && setting?.baseUrl?.trim()) {
    return true;
  }

  if (envKeyCache.has(providerName)) {
    return envKeyCache.get(providerName) === true;
  }

  if (typeof fetch !== 'function') {
    return false;
  }

  try {
    const response = await fetch(`/api/check-env-key?provider=${encodeURIComponent(providerName)}`, {
      signal,
    });

    if (!response.ok) {
      return false;
    }

    const data = (await response.json().catch(() => ({}))) as { isSet?: boolean };
    const isSet = Boolean(data.isSet);
    envKeyCache.set(providerName, isSet);

    return isSet;
  } catch {
    return false;
  }
}

function extractBalancedJson(source: string): string | null {
  const objStart = source.indexOf('{');
  const arrStart = source.indexOf('[');

  let start = -1;

  if (objStart !== -1 && arrStart !== -1) {
    start = Math.min(objStart, arrStart);
  } else {
    start = objStart !== -1 ? objStart : arrStart;
  }

  if (start === -1) {
    return null;
  }

  const stack: string[] = [];

  let inString = false;
  let isEscaped = false;

  for (let i = start; i < source.length; i++) {
    const ch = source[i];

    if (isEscaped) {
      isEscaped = false;
      continue;
    }

    if (ch === '\\' && inString) {
      isEscaped = true;
      continue;
    }

    if (ch === '"') {
      inString = !inString;
      continue;
    }

    if (inString) {
      continue;
    }

    if (ch === '{') {
      stack.push('}');
    } else if (ch === '[') {
      stack.push(']');
    } else if (ch === '}' || ch === ']') {
      const expected = stack.pop();

      if (ch !== expected) {
        return null;
      }

      if (stack.length === 0) {
        return source.slice(start, i + 1);
      }
    }
  }

  return null;
}

/**
 * Strips local/reasoning model control tokens (`<channel|>`, `<|...|>`), `<think>` blocks,
 * and markdown code fences before extracting and parsing JSON safely.
 */
export function parseAiJsonResponse<T>(rawText: string): T {
  let cleaned = cleanModelTokens(rawText || '').trim();

  // Remove <think>...</think> blocks emitted by reasoning models (DeepSeek, Qwen, etc.)
  cleaned = cleaned.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

  if (cleaned.toLowerCase().startsWith('<think>')) {
    const afterThink = cleaned.replace(/^<think>[\s\S]*?(?=\{|\[)/i, '').trim();

    if (afterThink) {
      cleaned = afterThink;
    }
  }

  // Prefer fenced JSON blocks if present
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);

  if (fenceMatch && fenceMatch[1]) {
    const insideFence = fenceMatch[1].trim();
    const balancedInside = extractBalancedJson(insideFence) || insideFence;

    try {
      return JSON.parse(balancedInside) as T;
    } catch {
      const withoutTrailingCommas = balancedInside.replace(/,\s*([}\]])/g, '$1');

      try {
        return JSON.parse(withoutTrailingCommas) as T;
      } catch {
        // Fall through to full-text extraction
      }
    }
  }

  const candidate = extractBalancedJson(cleaned) || cleaned;

  try {
    return JSON.parse(candidate) as T;
  } catch {
    const normalized = candidate.replace(/,\s*([}\]])/g, '$1');
    return JSON.parse(normalized) as T;
  }
}

async function requestBlogLlmJson<T>(
  systemPrompt: string,
  userPrompt: string,
  options?: LlmOverrideOptions,
): Promise<T> {
  const config = resolveActiveLlmConfig(options);
  const ready = await isProviderCredentialReady(config.providerName, config, options?.signal);

  if (!ready) {
    throw new Error(
      `No API key or active local endpoint is configured for ${config.providerName}. Add a key in Models & Providers or create a structured starter offline.`,
    );
  }

  const response = await fetch('/api/llmcall', {
    method: 'POST',
    signal: options?.signal,
    headers: {
      'Content-Type': 'application/json',
      'X-Api-Keys': JSON.stringify(config.apiKeys),
      'X-Provider-Settings': JSON.stringify(config.providerSettings),
    },
    body: JSON.stringify({
      system: systemPrompt,
      message: userPrompt,
      model: config.modelName,
      provider: {
        name: config.providerName,
      },
      streamOutput: false,
    }),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    text?: string;
    message?: string;
    error?: { message?: string } | string | boolean;
  };

  if (!response.ok) {
    const errorDetail =
      payload.message ||
      (typeof payload.error === 'string'
        ? payload.error
        : typeof payload.error === 'object' && payload.error !== null
          ? payload.error.message
          : undefined);

    throw new Error(
      errorDetail || `AI request failed (${response.status}) for ${config.providerName} / ${config.modelName}`,
    );
  }

  if (!payload.text || typeof payload.text !== 'string') {
    throw new Error(`Model "${config.modelName}" returned an empty response.`);
  }

  try {
    return parseAiJsonResponse<T>(payload.text);
  } catch (error) {
    throw new Error(
      `Could not parse structured article JSON from ${config.modelName}: ${error instanceof Error ? error.message : 'Invalid JSON'}`,
    );
  }
}

function getWordTargetGuidance(length: BlogArticleBrief['targetLength']): {
  label: string;
  sectionCount: number;
  wordsPerSection: string;
} {
  if (length === 'short') {
    return { label: '~600 words', sectionCount: 4, wordsPerSection: '110-150 words' };
  }

  if (length === 'long') {
    return { label: '~2,000 words', sectionCount: 7, wordsPerSection: '230-310 words' };
  }

  return { label: '~1,200 words', sectionCount: 5, wordsPerSection: '180-240 words' };
}

interface GeneratedArticlePayload {
  title?: string;
  titleSuggestions?: string[];
  slug?: string;
  metaTitle?: string;
  metaDescription?: string;
  excerpt?: string;
  keywords?: string[];
  sections?: Array<{
    heading?: string;
    body?: string;
    kind?: 'standard' | 'takeaways' | 'faq';
  }>;
}

function normalizeSections(rawSections: GeneratedArticlePayload['sections'], fallbackTopic: string): BlogSection[] {
  if (!Array.isArray(rawSections) || rawSections.length === 0) {
    return [
      {
        id: createId('sec'),
        heading: `Understanding ${fallbackTopic}`,
        body: `Explore how ${fallbackTopic} creates practical value for readers and teams.`,
        kind: 'standard',
      },
    ];
  }

  return rawSections
    .filter((item) => item && (item.heading?.trim() || item.body?.trim()))
    .map((item, idx) => ({
      id: createId('sec'),
      heading: item.heading?.trim() || `Section ${idx + 1}`,
      body: item.body?.trim() || '',
      kind: item.kind || 'standard',
    }));
}

export async function generateBlogOutlineAndSeo(
  brief: BlogArticleBrief,
  options?: LlmOverrideOptions,
): Promise<Partial<BlogArticleDraft>> {
  const guidance = getWordTargetGuidance(brief.targetLength);

  const systemPrompt = `You are a senior SEO editor and content strategist.
Return ONLY valid JSON with no markdown commentary outside the JSON object.
Write every field (title, titleSuggestions, metaTitle, metaDescription, excerpt, section headings, section summaries) strictly in ${brief.language}.
Keep metaTitle <= 60 characters and metaDescription between 130 and 160 characters.`;

  const userPrompt = `Create a structured SEO blog outline and metadata for:
- Topic: ${brief.topic}
- Language: ${brief.language}
- Target Audience: ${brief.audience}
- Tone: ${brief.tone}
- Category: ${brief.category}
- Target Length: ${guidance.label} (${guidance.sectionCount} sections)
- Focus Keywords: ${brief.keywords.length > 0 ? brief.keywords.join(', ') : 'Infer 5-7 high-intent SEO keywords'}

JSON schema:
{
  "title": "Main compelling H1 title",
  "titleSuggestions": ["Alternative title 1", "Alternative title 2", "Alternative title 3"],
  "slug": "url-friendly-english-slug",
  "metaTitle": "SEO title <= 60 chars",
  "metaDescription": "Compelling 135-160 char meta description",
  "excerpt": "2-sentence editorial summary",
  "keywords": ["keyword 1", "keyword 2", "keyword 3", "keyword 4", "keyword 5"],
  "sections": [
    { "heading": "H2 heading", "body": "2-3 sentence outline summary of what this section will cover" }
  ]
}`;

  const data = await requestBlogLlmJson<GeneratedArticlePayload>(systemPrompt, userPrompt, options);
  const title = data.title?.trim() || brief.topic.trim() || 'Untitled Blog Article';
  const slug = slugifyTitle(data.slug || title);

  return {
    title,
    titleSuggestions: Array.isArray(data.titleSuggestions)
      ? data.titleSuggestions.map((t) => String(t).trim()).filter(Boolean)
      : [],
    slug,
    metaTitle: (data.metaTitle?.trim() || title).slice(0, 60),
    metaDescription: (data.metaDescription?.trim() || data.excerpt?.trim() || '').slice(0, 165),
    excerpt: data.excerpt?.trim() || '',
    coverImage: getDefaultCoverImage(slug),
    keywords:
      Array.isArray(data.keywords) && data.keywords.length > 0
        ? data.keywords.map((k) => String(k).trim()).filter(Boolean)
        : brief.keywords,
    sections: normalizeSections(data.sections, brief.topic),
  };
}

export async function generateFullBlogArticle(
  brief: BlogArticleBrief,
  existingSections?: BlogSection[],
  options?: LlmOverrideOptions,
): Promise<Partial<BlogArticleDraft>> {
  const guidance = getWordTargetGuidance(brief.targetLength);

  const outlineHint =
    existingSections && existingSections.length > 0
      ? `\nUse and expand these existing section headings in order:\n${existingSections
          .map((s, idx) => `${idx + 1}. ${s.heading}`)
          .join('\n')}`
      : `\nCreate ${guidance.sectionCount} well-paced H2 sections covering introduction, actionable depth, real examples, and conclusion.`;

  const systemPrompt = `You are an accomplished editorial writer and SEO strategist.
Return ONLY valid JSON with no extra prose before or after the JSON object.
Write the entire article (title, suggestions, metaTitle, metaDescription, excerpt, headings, and full section bodies) naturally and idiomatically in ${brief.language}.
Use clean Markdown inside section bodies (paragraphs separated by blank lines, bullet lists with "- ", optional "### " subheadings) — do NOT repeat the H2 heading inside the body.`;

  const userPrompt = `Write a complete publication-ready blog article with SEO metadata:
- Topic: ${brief.topic}
- Output Language: ${brief.language}
- Target Audience: ${brief.audience}
- Tone: ${brief.tone}
- Category: ${brief.category}
- Author: ${brief.author}
- Target Length: ${guidance.label} (each section roughly ${guidance.wordsPerSection})
- Focus Keywords: ${brief.keywords.length > 0 ? brief.keywords.join(', ') : 'Include 5-7 relevant SEO keywords'}${outlineHint}

Return exact JSON:
{
  "title": "Main article title",
  "titleSuggestions": ["Alt title 1", "Alt title 2", "Alt title 3"],
  "slug": "clean-url-slug",
  "metaTitle": "SEO title <= 60 chars",
  "metaDescription": "135-160 character SEO description",
  "excerpt": "2-sentence article excerpt",
  "keywords": ["kw1", "kw2", "kw3", "kw4", "kw5"],
  "sections": [
    { "heading": "Section H2 Title", "body": "Rich multi-paragraph markdown content..." }
  ]
}`;

  const data = await requestBlogLlmJson<GeneratedArticlePayload>(systemPrompt, userPrompt, options);
  const title = data.title?.trim() || brief.topic.trim() || 'Untitled Blog Article';
  const slug = slugifyTitle(data.slug || title);

  return {
    title,
    titleSuggestions: Array.isArray(data.titleSuggestions)
      ? data.titleSuggestions.map((t) => String(t).trim()).filter(Boolean)
      : [],
    slug,
    metaTitle: (data.metaTitle?.trim() || title).slice(0, 60),
    metaDescription: (data.metaDescription?.trim() || data.excerpt?.trim() || '').slice(0, 165),
    excerpt: data.excerpt?.trim() || '',
    coverImage: getDefaultCoverImage(slug),
    keywords:
      Array.isArray(data.keywords) && data.keywords.length > 0
        ? data.keywords.map((k) => String(k).trim()).filter(Boolean)
        : brief.keywords,
    sections: normalizeSections(data.sections, brief.topic),
  };
}

export async function rewriteBlogSection(
  draft: BlogArticleDraft,
  section: BlogSection,
  action: BlogRewriteAction,
  customInstruction?: string,
  options?: LlmOverrideOptions,
): Promise<{ heading: string; body: string }> {
  const actionInstructions: Record<BlogRewriteAction, string> = {
    expand:
      'Expand this section with deeper practical insight, concrete examples, and clear structure (aim for 2x detail).',
    shorten: 'Tighten and condense this section into crisp, high-signal prose removing fluff while keeping key facts.',
    clarify:
      'Rewrite this section for maximum readability, crisp transitions, and scannable bullet points where helpful.',
    seo: `Optimize this section naturally for these SEO keywords without stuffing: ${draft.keywords.join(', ') || draft.topic}.`,
    custom: customInstruction?.trim() || 'Polish and improve the clarity and editorial quality of this section.',
  };

  const systemPrompt = `You are a senior blog editor.
Return ONLY valid JSON: { "heading": "...", "body": "..." }.
Keep the language strictly ${draft.language} and tone ${draft.tone}.`;

  const userPrompt = `Article Title: ${draft.title}
Target Audience: ${draft.audience}
Instruction: ${actionInstructions[action]}

Current Section Heading: ${section.heading}
Current Section Body:
${section.body}`;

  const result = await requestBlogLlmJson<{ heading?: string; body?: string }>(systemPrompt, userPrompt, options);

  return {
    heading: result.heading?.trim() || section.heading,
    body: result.body?.trim() || section.body,
  };
}

export async function generateStructuredBlock(
  draft: BlogArticleDraft,
  blockType: 'takeaways' | 'faq',
  options?: LlmOverrideOptions,
): Promise<BlogSection> {
  const existingSummary = draft.sections
    .slice(0, 5)
    .map((s) => `## ${s.heading}\n${s.body.slice(0, 260)}`)
    .join('\n\n');

  const systemPrompt = `You are an SEO editorial specialist.
Return ONLY valid JSON: { "heading": "...", "body": "..." }.
Write strictly in ${draft.language} matching a ${draft.tone} tone.`;

  const userPrompt =
    blockType === 'takeaways'
      ? `Based on this article titled "${draft.title}" (topic: ${draft.topic}), create a concise "Key Takeaways" summary block with 5 punchy Markdown bullet points ("- **Point**: explanation").\n\nArticle context:\n${existingSummary}`
      : `Based on this article titled "${draft.title}" (topic: ${draft.topic}, keywords: ${draft.keywords.join(', ')}), create an SEO "Frequently Asked Questions" section containing 4 high-intent Q&A pairs formatted as:\n### Question here?\nClear, authoritative 2-3 sentence answer.\n\nArticle context:\n${existingSummary}`;

  const result = await requestBlogLlmJson<{ heading?: string; body?: string }>(systemPrompt, userPrompt, options);

  return {
    id: createId('sec'),
    heading: result.heading?.trim() || (blockType === 'takeaways' ? 'Key Takeaways' : 'Frequently Asked Questions'),
    body: result.body?.trim() || '',
    kind: blockType,
  };
}

export function buildOfflineStarterDraft(brief: BlogArticleBrief): BlogArticleDraft {
  const topic = brief.topic.trim() || 'Modern Digital Product Strategy';
  const title = `${topic}: Practical Guide for ${brief.audience || 'Modern Teams'}`;
  const slug = slugifyTitle(title);

  const keywords =
    brief.keywords.length > 0
      ? brief.keywords
      : [topic.toLowerCase(), brief.category.toLowerCase(), 'best practices', 'workflow guide'];

  return createEmptyDraft({
    topic,
    title,
    titleSuggestions: [
      `How to Master ${topic} Without Overcomplicating Your Workflow`,
      `${topic}: Complete Playbook & Actionable Checklist`,
      `Why ${topic} Matters Now — And How to Implement It Well`,
    ],
    slug,
    metaTitle: `${topic} — Complete Guide`.slice(0, 60),
    metaDescription:
      `Learn how to apply ${topic} with practical frameworks, real examples, and a repeatable checklist tailored for ${brief.audience || 'readers'}.`.slice(
        0,
        160,
      ),
    excerpt: `A practical breakdown of ${topic}, covering core principles, implementation steps, and common pitfalls to avoid.`,
    coverImage: getDefaultCoverImage(slug),
    category: brief.category || 'Guides',
    author: brief.author || 'NovaBuilder Editorial',
    language: brief.language,
    tone: brief.tone,
    targetLength: brief.targetLength,
    audience: brief.audience,
    keywords,
    sections: [
      {
        id: createId('sec'),
        heading: `Why ${topic} Matters Right Now`,
        body: `Teams adopting ${topic} gain measurable leverage when they replace ad-hoc habits with clear, repeatable systems.\n\nBefore selecting tools or tactics, align on the core outcome your ${brief.audience || 'audience'} values most: speed, clarity, and reliability.`,
        kind: 'standard',
      },
      {
        id: createId('sec'),
        heading: 'Core Framework & Step-by-Step Execution',
        body: `- **Start with clear intent**: Define the exact reader problem and desired outcome before drafting.\n- **Structure for scannability**: Break complex ideas into focused H2 sections with concrete examples.\n- **Measure real impact**: Track engagement, search intent alignment, and reader feedback over time.`,
        kind: 'standard',
      },
      {
        id: createId('sec'),
        heading: 'Common Mistakes to Avoid',
        body: `The most frequent failure mode with ${topic} is prioritizing volume over specificity. Ground every section in practical guidance that a reader can apply immediately.`,
        kind: 'standard',
      },
    ],
  });
}

export function buildOfflineStructuredBlock(draft: BlogArticleDraft, blockType: 'takeaways' | 'faq'): BlogSection {
  const topic = draft.title || draft.topic || 'this topic';

  if (blockType === 'takeaways') {
    return {
      id: createId('sec'),
      heading: 'Key Takeaways',
      kind: 'takeaways',
      body: `- **Focus on reader outcomes**: Anchor ${topic} around real problems your audience wants solved.\n- **Keep structure scannable**: Use concise H2 headings, short paragraphs, and clear bullet points.\n- **Optimize metadata intentionally**: Align your meta title, slug, and description with search intent.\n- **Iterate with data**: Refresh high-performing posts with updated examples and FAQs.`,
    };
  }

  return {
    id: createId('sec'),
    heading: 'Frequently Asked Questions',
    kind: 'faq',
    body: `### How do I get started with ${topic}?\nBegin with a focused outline covering your audience's main question, then build each section with concrete steps and examples.\n\n### How long should a strong article be?\nAim for depth that matches reader intent—typically 1,000 to 1,500 words for comprehensive guides, or 600 words for quick updates.\n\n### What makes an article rank better in search?\nClear topical structure, natural keyword placement in headings and metadata, and genuine utility that keeps readers engaged.`,
  };
}
