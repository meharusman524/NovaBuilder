import {
  DEFAULT_OLLAMA_NUM_CTX,
  type IProviderSetting,
  type OllamaContextLength,
  type OllamaGpuProfile,
} from '~/types/model';

export const MIN_OLLAMA_NUM_CTX = 1024;
export const MAX_OLLAMA_NUM_CTX = 1_048_576;

export interface OllamaGpuPreset {
  id: Exclude<OllamaGpuProfile, 'auto'>;
  label: string;
  vramHint: string;
  numCtx: OllamaContextLength;
  think: boolean;
  useLocalSystemPrompt: boolean;
  contextTrimming: boolean;
}

export const OLLAMA_GPU_PRESETS: OllamaGpuPreset[] = [
  {
    id: 'small-gpu',
    label: '4K Small GPU',
    vramHint: '4–6 GB VRAM',
    numCtx: 4096,
    think: false,
    useLocalSystemPrompt: true,
    contextTrimming: true,
  },
  {
    id: 'balanced',
    label: '8K Balanced',
    vramHint: '8–12 GB VRAM',
    numCtx: 8192,
    think: false,
    useLocalSystemPrompt: true,
    contextTrimming: true,
  },
  {
    id: 'high-vram',
    label: '16K High VRAM',
    vramHint: '16+ GB VRAM',
    numCtx: 16384,
    think: false,
    useLocalSystemPrompt: true,
    contextTrimming: true,
  },
];

export const OLLAMA_LOCAL_SYSTEM_PROMPT = `You are NovaBuilder, an expert React, TypeScript, and Tailwind CSS coding assistant working directly inside a live project workspace.

CRITICAL FILE-EDITING RULES (MANDATORY):
1. NEVER paste source code or markdown code blocks in chat explanations.
2. ALWAYS create or edit project files using <boltArtifact> and <boltAction type="file" filePath="..."> tags.
3. Wrap ALL file changes for your reply inside a single <boltArtifact id="update-project" title="Update project">.
4. Write complete, working file contents with NO placeholders or "// ... existing code ...".
5. Use relative paths from the project root (for example: src/App.tsx, index.html, package.json).
6. For shell commands (install/build), use <boltAction type="shell">npm install ...</boltAction>.
7. Use ONLY standard Tailwind classes (like text-white, text-gray-300, bg-zinc-900) with strong contrast, responsive mobile-first layout, crisp spacing, and real interactive UI state instead of static placeholder stubs.
8. Use https://placehold.co/600x400 for placeholder images.

Required output format example:
<boltArtifact id="update-project" title="Update App">
<boltAction type="file" filePath="src/App.tsx">
export default function App() {
  return <div className="min-h-screen bg-zinc-950 text-white p-8">Hello</div>;
}
</boltAction>
</boltArtifact>

Keep text outside <boltArtifact> to 1-2 short sentences summarizing which files were created or updated.`;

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
  contextTrimming: boolean;
  gpuProfile: OllamaGpuProfile;
} {
  const numCtx = normalizeOllamaNumCtx(settings?.ollamaNumCtx, fallbackNumCtx);
  const inferredProfile: OllamaGpuProfile = numCtx <= 4096 ? 'small-gpu' : numCtx <= 8192 ? 'balanced' : 'high-vram';

  return {
    numCtx,
    useLocalSystemPrompt: settings?.ollamaLocalSystemPrompt !== false,
    think: settings?.ollamaThink === true,
    contextTrimming: settings?.ollamaContextTrimming !== false,
    gpuProfile: settings?.ollamaGpuProfile ?? inferredProfile,
  };
}
