import { describe, expect, it } from 'vitest';
import {
  compactHistoricalArtifactText,
  computeOllamaTokenBudget,
  trimOllamaPromptContext,
} from './ollama-context-trimmer';

describe('ollama-context-trimmer', () => {
  it('computes num_ctx-safe input and output token budgets for small GPUs', () => {
    const smallBudget = computeOllamaTokenBudget(4096, 16384);
    expect(smallBudget.numCtx).toBe(4096);
    expect(smallBudget.reservedOutputTokens).toBeLessThanOrEqual(1600);
    expect(smallBudget.maxInputTokens + smallBudget.reservedOutputTokens).toBeLessThan(4096);

    const balancedBudget = computeOllamaTokenBudget(8192, 16384);
    expect(balancedBudget.maxInputTokens).toBeGreaterThan(smallBudget.maxInputTokens);
    expect(balancedBudget.maxInputTokens + balancedBudget.reservedOutputTokens).toBeLessThan(8192);
  });

  it('compacts older <boltAction> file payloads and starter snapshots while preserving latest turn', () => {
    const hugeFileBody = Array.from({ length: 120 }, (_, i) => `const line${i} = ${i};`).join('\n');
    const olderAssistant = `<boltArtifact id="imported-files" title="Starter">${hugeFileBody}</boltArtifact>\n<boltArtifact id="step-1" title="Step 1"><boltAction type="file" filePath="src/App.tsx">${hugeFileBody}</boltAction></boltArtifact>`;
    const latestAssistant = `<boltArtifact id="step-2" title="Step 2"><boltAction type="file" filePath="src/Widget.tsx">export function Widget() { return <div>ok</div>; }</boltAction></boltArtifact>`;

    const result = trimOllamaPromptContext({
      systemPrompt: 'You are NovaBuilder.',
      numCtx: 4096,
      configuredMaxOutput: 16384,
      messages: [
        { role: 'user', content: 'Create starter' },
        { role: 'assistant', content: olderAssistant },
        { role: 'user', content: 'Add widget' },
        { role: 'assistant', content: latestAssistant },
        { role: 'user', content: 'Change widget color to emerald' },
      ],
    });

    expect(result.stats.compactedMessages).toBeGreaterThanOrEqual(1);
    expect(result.stats.savedTokens).toBeGreaterThan(400);
    expect(result.messages[result.messages.length - 1].content).toBe('Change widget color to emerald');
    expect(result.maxOutputTokens).toBeLessThanOrEqual(4096 - result.stats.estimatedInputTokensAfter);
    expect(compactHistoricalArtifactText(olderAssistant).text).toContain('omitted');
  });

  it('drops oldest conversation turns if compacted history still exceeds small GPU num_ctx', () => {
    const denseText = 'word '.repeat(600);

    const messages = [
      { role: 'user', content: `old 1 ${denseText}` },
      { role: 'assistant', content: `reply 1 ${denseText}` },
      { role: 'user', content: `old 2 ${denseText}` },
      { role: 'assistant', content: `reply 2 ${denseText}` },
      { role: 'user', content: 'Fix the button alignment please' },
    ];

    const result = trimOllamaPromptContext({
      systemPrompt: 'Compact system prompt.',
      numCtx: 4096,
      configuredMaxOutput: 8192,
      messages,
    });

    expect(result.stats.droppedMessages).toBeGreaterThan(0);
    expect(result.messages[result.messages.length - 1].content).toBe('Fix the button alignment please');
    expect(result.stats.estimatedInputTokensAfter + result.maxOutputTokens).toBeLessThanOrEqual(4096);
  });

  it('preserves messages untouched when trimEnabled is false while still clamping maxOutputTokens', () => {
    const result = trimOllamaPromptContext({
      systemPrompt: 'System prompt.',
      numCtx: 4096,
      configuredMaxOutput: 32000,
      trimEnabled: false,
      messages: [
        {
          role: 'assistant',
          content: `<boltAction type="file" filePath="src/App.tsx">${'a'.repeat(800)}</boltAction>`,
        },
        { role: 'user', content: 'Update footer' },
      ],
    });

    expect(result.stats.compactedMessages).toBe(0);
    expect(result.stats.droppedMessages).toBe(0);
    expect(result.maxOutputTokens).toBeLessThan(4096);
  });
});
