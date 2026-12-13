import { DEFAULT_OLLAMA_NUM_CTX, type IProviderSetting, type OllamaContextLength } from '~/types/model';

export const MIN_OLLAMA_NUM_CTX = 1024;
export const MAX_OLLAMA_NUM_CTX = 1_048_576;

export const OLLAMA_LOCAL_SYSTEM_PROMPT =
  'You are an expert React, TypeScript, and Tailwind CSS developer. Write complete, working code without placeholders. For each file, put the relative file path (like src/App.tsx) right before a fenced code block. Use ONLY standard Tailwind classes (like text-white, text-gray-400, bg-zinc-900) for high contrast on dark themes. Use https://placehold.co/600x400 for images.';

export const OLLAMA_LOCAL_CHAT_PROMPT = 'You are a helpful, concise AI assistant. Answer clearly and directly.';

export function normalizeOllamaNumCtx(
  value: unknown,
  fallback: OllamaContextLength = DEFAULT_OLLAMA_NUM_CTX,
): OllamaContextLength {
  const numeric = typeof value === 'string' ? Number(value.trim()) : value;

  if (typeof numeric === 'number' && Number.isFinite(numeric)) {
    const rounded = Math.round(numeric);

    if (rounded >= MIN_OLLAMA_NUM_CTX && rounded <= MAX_OLLAMA_NUM_CTX) {
      return rounded;
    }
  }

  return fallback;
}

export function resolveOllamaSettings(
  settings?: IProviderSetting,
  fallbackNumCtx: OllamaContextLength = DEFAULT_OLLAMA_NUM_CTX,
): {
  numCtx: OllamaContextLength;
  useLocalSystemPrompt: boolean;
  think: boolean;
} {
  return {
    numCtx: normalizeOllamaNumCtx(settings?.ollamaNumCtx, fallbackNumCtx),
    useLocalSystemPrompt: settings?.ollamaLocalSystemPrompt !== false,
    think: settings?.ollamaThink === true,
  };
}
