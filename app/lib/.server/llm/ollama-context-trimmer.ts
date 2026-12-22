import { getMessageText } from '~/lib/persistence/messageMigration';

export interface OllamaTrimStats {
  numCtx: number;
  maxInputTokens: number;
  maxOutputTokens: number;
  estimatedInputTokensBefore: number;
  estimatedInputTokensAfter: number;
  savedTokens: number;
  compactedMessages: number;
  compactedArtifactsCount: number;
  droppedMessages: number;
}

export interface TrimmableMessage {
  role: string;
  content?: unknown;
  parts?: unknown[];
  [key: string]: unknown;
}

const CHARS_PER_TOKEN = 3.5;
const MESSAGE_OVERHEAD_TOKENS = 14;

export function estimateTokenCount(text: string): number {
  if (!text) {
    return 0;
  }

  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

export function computeOllamaTokenBudget(
  numCtx: number,
  configuredMaxOutput: number,
): {
  numCtx: number;
  reservedOutputTokens: number;
  maxInputTokens: number;
} {
  const safeCtx = Math.max(1024, Math.round(numCtx));

  const targetReserve =
    safeCtx <= 4096
      ? Math.min(1536, Math.floor(safeCtx * 0.38))
      : safeCtx <= 8192
        ? Math.min(2560, Math.floor(safeCtx * 0.32))
        : Math.min(6144, Math.floor(safeCtx * 0.28));

  const reservedOutputTokens = Math.min(Math.max(512, configuredMaxOutput), Math.max(512, targetReserve));
  const maxInputTokens = Math.max(768, safeCtx - reservedOutputTokens - 64);

  return {
    numCtx: safeCtx,
    reservedOutputTokens,
    maxInputTokens,
  };
}

function getTrimmedMessageText(message: TrimmableMessage): string {
  if (typeof message.content === 'string' && message.content.length > 0) {
    return message.content;
  }

  return getMessageText(message as { content?: unknown; parts?: unknown });
}

function setMessageText<T extends TrimmableMessage>(message: T, nextText: string): T {
  const next = { ...message, content: nextText };

  if (Array.isArray(message.parts)) {
    let replacedFirstText = false;

    const nextParts: unknown[] = [];

    for (const part of message.parts) {
      if (part && typeof part === 'object' && (part as { type?: unknown }).type === 'text') {
        if (!replacedFirstText) {
          nextParts.push({ ...(part as Record<string, unknown>), text: nextText });
          replacedFirstText = true;
        }
      } else {
        nextParts.push(part);
      }
    }

    if (!replacedFirstText) {
      nextParts.unshift({ type: 'text', text: nextText });
    }

    next.parts = nextParts;
  }

  return next;
}

export function compactHistoricalArtifactText(
  text: string,
  options: { minActionChars?: number; minCodeBlockChars?: number } = {},
): { text: string; compactedCount: number } {
  if (!text) {
    return { text, compactedCount: 0 };
  }

  const minActionChars = options.minActionChars ?? 160;
  const minCodeBlockChars = options.minCodeBlockChars ?? 280;

  let compactedCount = 0;

  // 1. Always collapse large imported-files template snapshots in conversation history
  let result = text.replace(
    /<boltArtifact\b[^>]*\bid=["'](?:imported-files|restored-project-setup)["'][^>]*>[\s\S]*?<\/boltArtifact\s*>/gi,
    () => {
      compactedCount++;
      return '[Initial project files snapshot omitted to fit local GPU context]';
    },
  );

  // 2. Collapse individual file action payloads into concise path + line count stubs
  result = result.replace(
    /<boltAction\b([^>]*\btype=["']file["'][^>]*)>([\s\S]*?)<\/boltAction\s*>/gi,
    (fullMatch, attrs: string, body: string) => {
      if (body.length <= minActionChars) {
        return fullMatch;
      }

      const filePathMatch = attrs.match(/\b(?:filePath|path)=["']([^"']+)["']/i);
      const filePath = filePathMatch?.[1] || 'file';
      const lineCount = body.split('\n').length;
      compactedCount++;

      return `<boltAction${attrs}>[Previous ${filePath} edit (${lineCount} lines) omitted to save GPU context]</boltAction>`;
    },
  );

  // 3. Collapse oversized fenced code blocks inside older turns
  result = result.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (fullMatch, lang: string, body: string) => {
    if (body.length <= minCodeBlockChars) {
      return fullMatch;
    }

    const lineCount = body.split('\n').length;
    compactedCount++;

    return `\`\`\`${lang}\n[Code snippet (${lineCount} lines) omitted to save GPU context]\n\`\`\``;
  });

  return { text: result, compactedCount };
}

function estimateMessagesTokens(messages: ReadonlyArray<TrimmableMessage>): number {
  let total = 0;

  for (const msg of messages) {
    total += MESSAGE_OVERHEAD_TOKENS + estimateTokenCount(getTrimmedMessageText(msg));
  }

  return total;
}

function trimOversizedSystemContextBuffer(systemPrompt: string, maxSystemTokens: number): string {
  if (estimateTokenCount(systemPrompt) <= maxSystemTokens) {
    return systemPrompt;
  }

  const contextBufferRe = /(CONTEXT BUFFER:\s*---\s*)([\s\S]*?)(\s*---)/;

  if (contextBufferRe.test(systemPrompt)) {
    const strippedBuffer = systemPrompt.replace(
      contextBufferRe,
      '$1[Additional context files omitted to fit local GPU context]$3',
    );

    if (estimateTokenCount(strippedBuffer) <= maxSystemTokens) {
      return strippedBuffer;
    }

    systemPrompt = strippedBuffer;
  }

  const maxChars = Math.max(400, Math.floor(maxSystemTokens * CHARS_PER_TOKEN));

  if (systemPrompt.length <= maxChars) {
    return systemPrompt;
  }

  return `${systemPrompt.slice(0, maxChars - 32).trimEnd()}\n[Prompt trimmed to fit num_ctx]`;
}

export function trimOllamaPromptContext<T extends TrimmableMessage>(params: {
  systemPrompt: string;
  messages: T[];
  numCtx: number;
  configuredMaxOutput: number;
  trimEnabled?: boolean;
}): {
  systemPrompt: string;
  messages: T[];
  maxOutputTokens: number;
  stats: OllamaTrimStats;
} {
  const { numCtx, configuredMaxOutput, trimEnabled = true } = params;
  const budget = computeOllamaTokenBudget(numCtx, configuredMaxOutput);

  let nextSystemPrompt = params.systemPrompt;
  let workingMessages = [...params.messages];

  const estimatedBefore = estimateTokenCount(nextSystemPrompt) + estimateMessagesTokens(workingMessages);

  if (!trimEnabled) {
    const effectiveMaxOutput = Math.min(
      configuredMaxOutput,
      Math.max(512, Math.min(budget.reservedOutputTokens, budget.numCtx - estimatedBefore - 64)),
    );

    return {
      systemPrompt: nextSystemPrompt,
      messages: workingMessages,
      maxOutputTokens: effectiveMaxOutput,
      stats: {
        numCtx: budget.numCtx,
        maxInputTokens: budget.maxInputTokens,
        maxOutputTokens: effectiveMaxOutput,
        estimatedInputTokensBefore: estimatedBefore,
        estimatedInputTokensAfter: estimatedBefore,
        savedTokens: 0,
        compactedMessages: 0,
        compactedArtifactsCount: 0,
        droppedMessages: 0,
      },
    };
  }

  let compactedMessages = 0;
  let compactedArtifactsCount = 0;
  let droppedMessages = 0;

  const lastUserIndex = workingMessages.findLastIndex((msg) => msg.role === 'user');

  const lastAssistantBeforeUserIndex = workingMessages.findLastIndex(
    (msg, idx) => msg.role === 'assistant' && (lastUserIndex === -1 || idx < lastUserIndex),
  );

  // Pass 1: Compact all assistant/system file dumps older than the immediately preceding assistant reply
  workingMessages = workingMessages.map((msg, idx) => {
    if (idx === lastUserIndex || idx === lastAssistantBeforeUserIndex || msg.role !== 'assistant') {
      return msg;
    }

    const rawText = getTrimmedMessageText(msg);
    const { text: compacted, compactedCount } = compactHistoricalArtifactText(rawText);

    if (compactedCount > 0 && compacted !== rawText) {
      compactedMessages++;
      compactedArtifactsCount += compactedCount;

      return setMessageText(msg, compacted);
    }

    return msg;
  });

  const currentTokens = () => estimateTokenCount(nextSystemPrompt) + estimateMessagesTokens(workingMessages);

  // Pass 2: If still over budget, compact the most recent assistant message's file bodies too
  if (currentTokens() > budget.maxInputTokens && lastAssistantBeforeUserIndex >= 0) {
    const targetMsg = workingMessages[lastAssistantBeforeUserIndex];
    const rawText = getTrimmedMessageText(targetMsg);

    const { text: compacted, compactedCount } = compactHistoricalArtifactText(rawText, {
      minActionChars: 360,
      minCodeBlockChars: 420,
    });

    if (compactedCount > 0 && compacted !== rawText) {
      compactedMessages++;
      compactedArtifactsCount += compactedCount;
      workingMessages[lastAssistantBeforeUserIndex] = setMessageText(targetMsg, compacted);
    }
  }

  // Pass 3: Trim oldest history messages while always keeping the active last message(s)
  while (currentTokens() > budget.maxInputTokens && workingMessages.length > 1) {
    // Never remove the final user prompt
    const dropIndex = workingMessages[0] === workingMessages[workingMessages.length - 1] ? -1 : 0;

    if (dropIndex === -1) {
      break;
    }

    workingMessages.shift();
    droppedMessages++;
  }

  // Pass 4: If even system + final user message exceeds budget, trim verbose CONTEXT BUFFER in system prompt
  if (currentTokens() > budget.maxInputTokens) {
    const msgTokens = estimateMessagesTokens(workingMessages);
    const maxSystemTokens = Math.max(256, budget.maxInputTokens - msgTokens);
    nextSystemPrompt = trimOversizedSystemContextBuffer(nextSystemPrompt, maxSystemTokens);
  }

  const estimatedAfter = currentTokens();
  const remainingRoom = Math.max(512, budget.numCtx - estimatedAfter - 64);

  const maxOutputTokens = Math.min(
    configuredMaxOutput,
    Math.max(512, Math.min(Math.max(budget.reservedOutputTokens, Math.floor(budget.numCtx * 0.55)), remainingRoom)),
  );

  return {
    systemPrompt: nextSystemPrompt,
    messages: workingMessages,
    maxOutputTokens,
    stats: {
      numCtx: budget.numCtx,
      maxInputTokens: budget.maxInputTokens,
      maxOutputTokens,
      estimatedInputTokensBefore: estimatedBefore,
      estimatedInputTokensAfter: estimatedAfter,
      savedTokens: Math.max(0, estimatedBefore - estimatedAfter),
      compactedMessages,
      compactedArtifactsCount,
      droppedMessages,
    },
  };
}
