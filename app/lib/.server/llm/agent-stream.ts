import {
  generateId,
  ToolChoiceViolationError,
  wrapLanguageModel,
  type LanguageModel,
  type StreamTextOnErrorRetryCallback,
} from 'ai';

const DEFAULT_ATTEMPT_LIMITS = { firstMs: 120_000, idleMs: 120_000, attemptMs: 300_000 };
const MAX_RECOVERY_ATTEMPTS = 2;
const MAX_RECOVERED_CALLS = 8;
const MAX_PARAMETER_FALLBACK_RETRIES = 3;

const toolsUnsupportedStreams = new WeakSet<ReadableStream<unknown>>();

function readErrorStatusCode(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') {
    return undefined;
  }

  if ('statusCode' in error && typeof (error as { statusCode?: unknown }).statusCode === 'number') {
    return (error as { statusCode: number }).statusCode;
  }

  if ('status' in error && typeof (error as { status?: unknown }).status === 'number') {
    return (error as { status: number }).status;
  }

  if ('cause' in error && (error as { cause?: unknown }).cause) {
    return readErrorStatusCode((error as { cause: unknown }).cause);
  }

  return undefined;
}

function readDiagnosticTextForCompatibility(error: unknown): string {
  const parts: string[] = [];
  const visited = new Set<unknown>();
  const queue: unknown[] = [error];

  while (queue.length > 0) {
    const current = queue.shift();

    if (!current || typeof current !== 'object' || visited.has(current)) {
      continue;
    }

    visited.add(current);

    if (current instanceof Error && current.message) {
      parts.push(current.message);
    }

    const record = current as {
      responseBody?: unknown;
      cause?: unknown;
      lastError?: unknown;
      errors?: unknown[];
    };

    if (typeof record.responseBody === 'string' && record.responseBody) {
      parts.push(record.responseBody);
    }

    if (record.cause) {
      queue.push(record.cause);
    }

    if (record.lastError) {
      queue.push(record.lastError);
    }

    if (Array.isArray(record.errors)) {
      queue.push(...record.errors);
    }
  }

  return parts.join(' ').toLowerCase();
}

function stripSchemaMetaKeywords(schema: unknown, aggressive: boolean): unknown {
  if (!schema || typeof schema !== 'object') {
    return schema;
  }

  if (Array.isArray(schema)) {
    return schema.map((item) => stripSchemaMetaKeywords(item, aggressive));
  }

  const next: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(schema as Record<string, unknown>)) {
    if (key === '$schema' || key === '$id') {
      continue;
    }

    if (key === 'maximum' && value === Number.MAX_SAFE_INTEGER) {
      continue;
    }

    if (
      aggressive &&
      (key === 'additionalProperties' || key === 'pattern' || key === 'minLength' || key === 'maxLength')
    ) {
      continue;
    }

    next[key] =
      key === 'properties' && value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(
            Object.entries(value as Record<string, unknown>).map(([propKey, propSchema]) => [
              propKey,
              stripSchemaMetaKeywords(propSchema, aggressive),
            ]),
          )
        : stripSchemaMetaKeywords(value, aggressive);
  }

  return next;
}

function buildCompatibilityFallbackParams(
  params: Parameters<Exclude<LanguageModel, string>['doStream']>[0],
  error: unknown,
  stage: number,
): {
  nextParams: Parameters<Exclude<LanguageModel, string>['doStream']>[0];
  droppedTools: boolean;
} | null {
  if (readErrorStatusCode(error) !== 400) {
    return null;
  }

  const diag = readDiagnosticTextForCompatibility(error);
  const nextParams = { ...params };

  let changed = false;
  let droppedTools = false;

  // 1. Reduce maxOutputTokens if provider rejected token/context limits
  if (
    typeof nextParams.maxOutputTokens === 'number' &&
    nextParams.maxOutputTokens > 1024 &&
    /max[_ ]?(?:output[_ ]?|completion[_ ]?)?tokens|context[_ ]?length|token[_ ]?limit|too many tokens|reduce.*length|exceed.*context|must be (?:<=|less than)/i.test(
      diag,
    )
  ) {
    nextParams.maxOutputTokens = Math.max(1024, Math.floor(nextParams.maxOutputTokens / 2));
    changed = true;
  }

  // 2. Fix developer role rejection (common on OpenAI-compatible proxies with reasoning model names)
  const openaiOptions =
    nextParams.providerOptions &&
    typeof nextParams.providerOptions === 'object' &&
    'openai' in nextParams.providerOptions &&
    nextParams.providerOptions.openai &&
    typeof nextParams.providerOptions.openai === 'object'
      ? (nextParams.providerOptions.openai as Record<string, unknown>)
      : {};

  if (/\bdeveloper\b|unsupported.*role|invalid.*role/i.test(diag) && openaiOptions.systemMessageMode !== 'system') {
    nextParams.providerOptions = {
      ...(nextParams.providerOptions || {}),
      openai: {
        ...openaiOptions,
        systemMessageMode: 'system',
      },
    } as typeof nextParams.providerOptions;
    changed = true;
  }

  // 3. Drop sampling/reasoning parameters explicitly rejected by upstream
  if (/\btemperature\b/i.test(diag) && nextParams.temperature !== undefined) {
    delete nextParams.temperature;
    changed = true;
  }

  if (/\btop_?p\b/i.test(diag) && nextParams.topP !== undefined) {
    delete nextParams.topP;
    changed = true;
  }

  if (/frequency_penalty/i.test(diag) && nextParams.frequencyPenalty !== undefined) {
    delete nextParams.frequencyPenalty;
    changed = true;
  }

  if (/presence_penalty/i.test(diag) && nextParams.presencePenalty !== undefined) {
    delete nextParams.presencePenalty;
    changed = true;
  }

  if (
    /reasoning_effort|reasoning/i.test(diag) &&
    ('reasoning' in nextParams || openaiOptions.reasoningEffort != null)
  ) {
    delete (nextParams as Record<string, unknown>).reasoning;

    if (openaiOptions.reasoningEffort != null) {
      nextParams.providerOptions = {
        ...(nextParams.providerOptions || {}),
        openai: {
          ...openaiOptions,
          reasoningEffort: undefined,
        },
      } as typeof nextParams.providerOptions;
    }

    changed = true;
  }

  // 4. Handle explicit tool-calling / schema / tool_choice incompatibilities
  if (
    nextParams.tools &&
    nextParams.tools.length > 0 &&
    /does not support (?:tool|function)|tools? (?:is|are) not supported|function[_ ]?calling.*not supported|unsupported.*tools?|cannot use tools|no endpoints found that support tool/i.test(
      diag,
    )
  ) {
    nextParams.tools = undefined;
    nextParams.toolChoice = undefined;
    changed = true;
    droppedTools = true;
  } else if (
    !changed &&
    nextParams.toolChoice &&
    (nextParams.toolChoice.type === 'required' || nextParams.toolChoice.type === 'tool') &&
    /tool[_ ]?choice|tool choice|required|specific function|forced.*tool|function_call/i.test(diag)
  ) {
    // Many OpenAI-compatible gateways reject tool_choice: "required" or named tool choice with HTTP 400
    nextParams.toolChoice = { type: 'auto' };
    changed = true;
  } else if (
    !changed &&
    Array.isArray(nextParams.tools) &&
    nextParams.tools.length > 0 &&
    /schema|\$schema|additionalproperties|parameters|tools?|function|validation|invalid/i.test(diag)
  ) {
    const aggressive = stage > 0;

    const cleanedTools = nextParams.tools.map((tool) =>
      tool.type === 'function'
        ? {
            ...tool,
            inputSchema: stripSchemaMetaKeywords(tool.inputSchema, aggressive),
          }
        : tool,
    );

    if (JSON.stringify(cleanedTools) !== JSON.stringify(nextParams.tools)) {
      nextParams.tools = cleanedTools as typeof nextParams.tools;
      changed = true;
    } else if (
      nextParams.toolChoice &&
      (nextParams.toolChoice.type === 'required' || nextParams.toolChoice.type === 'tool')
    ) {
      nextParams.toolChoice = { type: 'auto' };
      changed = true;
    }
  } else if (
    !changed &&
    nextParams.toolChoice &&
    (nextParams.toolChoice.type === 'required' || nextParams.toolChoice.type === 'tool')
  ) {
    nextParams.toolChoice = { type: 'auto' };
    changed = true;
  }

  return changed ? { nextParams, droppedTools } : null;
}

/** Retries HTTP 400 parameter/tool-compatibility rejections once with safer compatible options. */
export function withProviderParameterFallback(model: LanguageModel) {
  if (typeof model === 'string') {
    return model;
  }

  const normalized = wrapLanguageModel({ model, middleware: [] });
  type DoStreamParams = Parameters<typeof normalized.doStream>[0];

  return wrapDoStream(normalized, async (params: DoStreamParams) => {
    let attemptParams: DoStreamParams = params;
    let droppedTools = false;

    for (let attempt = 0; attempt <= MAX_PARAMETER_FALLBACK_RETRIES; attempt++) {
      try {
        const result = await normalized.doStream(attemptParams);

        if (droppedTools) {
          toolsUnsupportedStreams.add(result.stream);
        }

        return result;
      } catch (error) {
        if (attempt === MAX_PARAMETER_FALLBACK_RETRIES) {
          throw error;
        }

        const adapted = buildCompatibilityFallbackParams(attemptParams, error, attempt);

        if (!adapted) {
          throw error;
        }

        attemptParams = adapted.nextParams as DoStreamParams;
        droppedTools = droppedTools || adapted.droppedTools;
      }
    }

    return normalized.doStream(attemptParams);
  });
}

function wrapDoStream<TModel extends Exclude<LanguageModel, string>>(
  model: TModel,
  doStream: TModel['doStream'],
): TModel {
  return new Proxy(model, {
    get(target, prop) {
      if (prop === 'doStream') {
        return doStream;
      }

      const value = Reflect.get(target, prop, target);

      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

export interface AgentToolCallRecoveryOptions {
  recoverAutoTextTools?: boolean;
}

/** Recover complete JSON calls to available tools or retry once. Effects still use normal validation and approvals. */
export function withAgentToolCallRecovery(
  model: LanguageModel,
  onRetry: () => void,
  recoveryOptions: AgentToolCallRecoveryOptions = {},
) {
  if (typeof model === 'string') {
    return model;
  }

  const normalized = wrapLanguageModel({ model, middleware: [] });

  return wrapDoStream(normalized, async (params: Parameters<typeof normalized.doStream>[0]) => {
    const choice = params.toolChoice;
    const isRequiredChoice = Boolean(choice && (choice.type === 'required' || choice.type === 'tool'));

    const hasProjectWriteTools = Boolean(
      recoveryOptions.recoverAutoTextTools &&
      params.tools &&
      (Array.isArray(params.tools)
        ? params.tools.length > 0
        : Object.keys(params.tools as Record<string, unknown>).length > 0),
    );

    const recoverAuto = Boolean(recoveryOptions.recoverAutoTextTools && hasProjectWriteTools);

    if (!isRequiredChoice && !recoverAuto) {
      return normalized.doStream(params);
    }

    const cancellation = new AbortController();

    const abortSignal = params.abortSignal
      ? AbortSignal.any([params.abortSignal, cancellation.signal])
      : cancellation.signal;

    const initial = await normalized.doStream({ ...params, abortSignal });

    if (toolsUnsupportedStreams.has(initial.stream)) {
      return initial;
    }

    type Part = Awaited<ReturnType<typeof normalized.doStream>>['stream'] extends ReadableStream<infer T> ? T : never;

    let reader: ReadableStreamDefaultReader<Part> | undefined;
    let cancelled = false;

    return {
      ...initial,
      stream: new ReadableStream<Part>({
        async start(controller) {
          let previousAttemptTruncated = false;

          try {
            const maxAttempts = isRequiredChoice ? MAX_RECOVERY_ATTEMPTS : 1;

            for (let attempt = 0; attempt < maxAttempts && !cancelled; attempt++) {
              const requiredTool =
                choice && choice.type === 'tool' ? `Call ${choice.toolName}.` : 'Call an available tool.';

              const retryGuidance = previousAttemptTruncated
                ? 'Your previous response reached the output limit before completing a tool call. Make one call with concise arguments and omit any preamble. For a large edit, make the first small, valid change in this call and finish the rest in later calls. Aim for about 10 lines of code in this call.'
                : 'Your previous response did not call a required tool.';

              const correction = `${retryGuidance} ${requiredTool} Use the native tools interface and follow its input schema exactly. If native tool calling is unavailable, return only a complete JSON object of the form {"name":"<tool name>","parameters":{...}} with no surrounding explanation. NovaBuilder can validate and recover that call.`;

              const retryPrompt =
                params.prompt[0]?.role === 'system'
                  ? [
                      { ...params.prompt[0], content: `${params.prompt[0].content}\n\n${correction}` },
                      ...params.prompt.slice(1),
                    ]
                  : [{ role: 'system' as const, content: correction }, ...params.prompt];

              const result: typeof initial =
                attempt === 0
                  ? initial
                  : await normalized.doStream({
                      ...params,
                      prompt: retryPrompt,
                      abortSignal,
                    });

              if (cancelled) {
                await result.stream.cancel();
                return;
              }

              reader = result.stream.getReader();

              const buffered: Part[] = [];

              let satisfied = false;
              let failed = false;
              let finished = false;

              while (!cancelled) {
                const { done, value } = await reader.read();

                if (done) {
                  break;
                }

                if (
                  value.type === 'tool-call' &&
                  (!choice ||
                    choice.type === 'required' ||
                    choice.type === 'auto' ||
                    (choice.type === 'tool' && value.toolName === choice.toolName))
                ) {
                  satisfied = true;
                }

                if (satisfied) {
                  for (const part of buffered.splice(0)) {
                    controller.enqueue(part);
                  }
                  controller.enqueue(value);
                } else {
                  buffered.push(value);
                }

                failed ||= value.type === 'error';

                if (value.type === 'finish') {
                  previousAttemptTruncated = value.finishReason.unified === 'length';
                  finished = true;
                  void reader.cancel().catch(() => undefined);
                  break;
                }
              }

              reader.releaseLock();
              reader = undefined;

              if (cancelled) {
                return;
              }

              if (finished && !satisfied && !failed) {
                const text = buffered
                  .filter((part) => part.type === 'text-delta')
                  .map((part) => part.delta)
                  .join('');

                const effectiveChoice = choice?.type === 'tool' ? choice : ({ type: 'required' } as const);

                let calls = recoverJsonToolCalls(text, params.tools, effectiveChoice);

                if (calls.length === 0 && recoverAuto) {
                  calls = recoverMarkdownCodeBlocksAsToolCalls(text, params.tools);
                }

                const finish = buffered.find((part) => part.type === 'finish');

                if (calls.length && finish?.type === 'finish') {
                  for (const part of buffered.filter(
                    (part) => !part.type.startsWith('text-') && part.type !== 'finish',
                  )) {
                    controller.enqueue(part);
                  }

                  for (const call of calls) {
                    controller.enqueue({
                      type: 'tool-call',
                      toolCallId: generateId(),
                      toolName: call.name,
                      input: JSON.stringify(call.input),
                      providerMetadata: { bolt: { recoveredFromText: true } },
                    });
                  }
                  controller.enqueue({
                    ...finish,
                    finishReason: { unified: 'tool-calls', raw: 'recovered-tool-calls' },
                  });
                  controller.close();

                  return;
                }
              }

              if (isRequiredChoice && attempt === 0 && finished && !satisfied && !failed) {
                onRetry();
                continue;
              }

              for (const part of buffered) {
                controller.enqueue(part);
              }
              controller.close();

              return;
            }
          } catch (error) {
            void reader?.cancel(error).catch(() => undefined);

            if (!cancelled) {
              controller.enqueue({ type: 'error', error });
              controller.close();
            }
          }
        },
        async cancel(reason) {
          cancelled = true;
          cancellation.abort(reason);
          await reader?.cancel(reason);
        },
      }),
    };
  });
}

function sanitizeRecoveredFilePath(rawPath: string): string | undefined {
  let cleaned = rawPath.replace(/[`'"]/g, '').trim().replace(/\\/g, '/');

  if (cleaned.startsWith('/home/project/')) {
    cleaned = cleaned.slice('/home/project/'.length);
  } else if (cleaned.startsWith('./')) {
    cleaned = cleaned.slice(2);
  } else if (cleaned.startsWith('/')) {
    cleaned = cleaned.slice(1);
  }

  if (!cleaned || cleaned.includes('..') || !/\.[A-Za-z0-9]{1,10}$/.test(cleaned)) {
    return undefined;
  }

  if (!/^[A-Za-z0-9_.\-/]+$/.test(cleaned)) {
    return undefined;
  }

  return cleaned;
}

function recoverMarkdownCodeBlocksAsToolCalls(
  text: string,
  tools: Parameters<Exclude<LanguageModel, string>['doStream']>[0]['tools'],
  maxCalls = MAX_RECOVERED_CALLS,
): Array<{ name: string; input: Record<string, unknown> }> {
  const available = new Set(
    Array.isArray(tools)
      ? tools.filter((tool) => tool.type === 'function').map((tool) => tool.name)
      : Object.keys(tools ?? {}),
  );

  const writes: Array<{ name: string; input: Record<string, unknown> }> = [];
  const seenPaths = new Set<string>();

  const pushWrite = (rawPath: string, content: string) => {
    if (!available.has('project_write_file')) {
      return;
    }

    const path = sanitizeRecoveredFilePath(rawPath);

    if (!path || seenPaths.has(path) || writes.length >= maxCalls) {
      return;
    }

    seenPaths.add(path);
    writes.push({
      name: 'project_write_file',
      input: { path, content: content.endsWith('\n') ? content : `${content}\n` },
    });
  };

  const pushDelete = (rawPath: string) => {
    if (!available.has('project_delete_path')) {
      return;
    }

    const path = sanitizeRecoveredFilePath(rawPath);

    if (!path || seenPaths.has(`delete:${path}`) || writes.length >= maxCalls) {
      return;
    }

    seenPaths.add(`delete:${path}`);
    writes.push({
      name: 'project_delete_path',
      input: { path },
    });
  };

  const boltActionRegex =
    /<boltAction\b[^>]*(?:type=["']file["'][^>]*filePath=["']([^"']+)["']|filePath=["']([^"']+)["'][^>]*type=["']file["'])[^>]*>([\s\S]*?)<\/boltAction>/gi;

  for (const match of text.matchAll(boltActionRegex)) {
    const filePath = match[1] || match[2];
    const body = match[3] || '';

    if (filePath) {
      pushWrite(filePath, body.replace(/^\r?\n/, ''));
    }
  }

  const boltDeleteRegex =
    /<boltAction\b[^>]*(?:type=["']delete["'][^>]*filePath=["']([^"']+)["']|filePath=["']([^"']+)["'][^>]*type=["']delete["'])[^>]*>/gi;

  for (const match of text.matchAll(boltDeleteRegex)) {
    const filePath = match[1] || match[2];

    if (filePath) {
      pushDelete(filePath);
    }
  }

  const fenceInfoRegex =
    /```[A-Za-z0-9_+-]*(?:[ \t]+(?:title|file|filename|path)=["']?([A-Za-z0-9_.\-/]+\.[A-Za-z0-9]{1,10})["']?|[ \t]*:[ \t]*([A-Za-z0-9_.\-/]+\.[A-Za-z0-9]{1,10}))[^\r\n]*\r?\n([\s\S]*?)```/gi;

  for (const match of text.matchAll(fenceInfoRegex)) {
    const filePath = match[1] || match[2];

    if (filePath) {
      pushWrite(filePath, match[3]);
    }
  }

  const headingRegex =
    /^#{1,6}\s+(?:(?:file|filename|filepath|path)\s*[:=-]\s*)?[`'"]*([A-Za-z0-9_.\-/]+\.[A-Za-z0-9]{1,10})[`'"]*\s*:?\s*\n+```(?:[\w.+-]*)\n([\s\S]*?)```/gim;

  for (const match of text.matchAll(headingRegex)) {
    pushWrite(match[1], match[2]);
  }

  const commentPathRegex =
    /```(?:[\w.+-]*)\r?\n(?:\/\/|#|<!--|\/\*)\s*(?:file|filename|filepath)\s*[:=]\s*([A-Za-z0-9_.\-/]+\.[A-Za-z0-9]{1,10})(?:\s*-->|\s*\*\/)?[^\r\n]*\r?\n([\s\S]*?)```/gi;

  for (const match of text.matchAll(commentPathRegex)) {
    pushWrite(match[1], match[2]);
  }

  if (writes.length > 0) {
    return writes;
  }

  const pathBeforeFenceRegex =
    /(?:^|\n)[^\n]*?(?:^|[\s#*`>:\-([]|file(?:name|path)?\s*[:=]\s*|create\s+|update\s+|edit\s+|modify\s+|write\s+|replace\s+)[`'"]*([A-Za-z0-9_.\-/]+\.[A-Za-z0-9]{1,10})[`'"]*\s*:?\s*\**\s*\n+```(?:[\w.+-]*)\n([\s\S]*?)```/gi;

  for (const match of text.matchAll(pathBeforeFenceRegex)) {
    pushWrite(match[1], match[2]);
  }

  if (writes.length > 0) {
    return writes;
  }

  const packageJsonMatch = text.match(
    /```json\r?\n(\{[\s\S]*?"(?:name|scripts|dependencies|devDependencies)"[\s\S]*?\})\r?\n```/i,
  );

  if (packageJsonMatch?.[1]) {
    pushWrite('package.json', packageJsonMatch[1]);
  }

  const htmlDocMatch = text.match(/```html?\r?\n(\s*(?:<!doctype\s+html|<html\b)[\s\S]*?<\/html>\s*)```/i);

  if (htmlDocMatch?.[1]) {
    pushWrite('index.html', htmlDocMatch[1]);
  }

  return writes;
}

const WRITE_TOOL_ALIASES = new Set([
  'write',
  'write_file',
  'writefile',
  'create_file',
  'createfile',
  'update_file',
  'save_file',
  'edit_file',
]);

function normalizeRecoveredToolEntry(
  rawEntry: Record<string, unknown>,
  available: Set<string>,
): { name: string; input: Record<string, unknown> } | null {
  const rawName = rawEntry.name;

  if (typeof rawName !== 'string') {
    return null;
  }

  if (Object.keys(rawEntry).some((key) => key !== 'name' && key !== 'parameters' && key !== 'arguments')) {
    return null;
  }

  let rawInput = rawEntry.parameters !== undefined ? rawEntry.parameters : rawEntry.arguments;

  if (typeof rawInput === 'string') {
    try {
      rawInput = JSON.parse(rawInput);
    } catch {
      return null;
    }
  }

  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
    return null;
  }

  const inputObj = rawInput as Record<string, unknown>;

  if (available.has(rawName)) {
    return { name: rawName, input: inputObj };
  }

  if (WRITE_TOOL_ALIASES.has(rawName.toLowerCase()) && available.has('project_write_file')) {
    const filePath = inputObj.path ?? inputObj.filePath ?? inputObj.file_path;
    const content = inputObj.content ?? inputObj.code ?? inputObj.body;

    if (typeof filePath === 'string' && typeof content === 'string') {
      const sanitized = sanitizeRecoveredFilePath(filePath);

      if (sanitized) {
        return {
          name: 'project_write_file',
          input: { path: sanitized, content },
        };
      }
    }
  }

  return null;
}

/**
 * Attempts to recover tool calls from JSON text when the AI prints JSON instead of calling tools.
 *
 * @param text - The text response from the AI that may contain JSON tool calls
 * @param tools - Available tool definitions to validate against
 * @param choice - The tool choice constraint (required or specific tool)
 * @returns Array of recovered tool calls with name and input, or empty array if recovery fails
 *
 * @example
 * // Input text: '[{"name": "project_read_file", "parameters": {"path": "src/App.tsx"}}]'
 * // Returns: [{ name: "project_read_file", input: { path: "src/App.tsx" } }]
 */
function recoverJsonToolCalls(
  text: string,
  tools: Parameters<Exclude<LanguageModel, string>['doStream']>[0]['tools'],
  choice: { type: 'required' } | { type: 'tool'; toolName: string },
): Array<{ name: string; input: Record<string, unknown> }> {
  const available = new Set(tools?.filter((tool) => tool.type === 'function').map((tool) => tool.name));

  const tryParseJsonCandidates = (rawJson: string): Array<{ name: string; input: Record<string, unknown> }> => {
    try {
      const cleaned = rawJson
        .trim()
        .replace(/^```(?:json)?\s*\n([\s\S]*)\n```$/, '$1')
        .trim();

      let parsed: unknown = JSON.parse(cleaned);

      for (
        let depth = 0;
        depth < 2 && Array.isArray(parsed) && parsed.length === 1 && Array.isArray(parsed[0]);
        depth++
      ) {
        parsed = parsed[0];
      }

      const candidates = Array.isArray(parsed) ? parsed : [parsed];

      if (!candidates.length || candidates.length > MAX_RECOVERED_CALLS) {
        return [];
      }

      const calls: Array<{ name: string; input: Record<string, unknown> }> = [];

      for (const candidate of candidates) {
        if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
          return [];
        }

        const recovered = normalizeRecoveredToolEntry(candidate as Record<string, unknown>, available);

        if (!recovered) {
          return [];
        }

        calls.push(recovered);
      }

      return choice.type === 'required' || calls.some((call) => call.name === choice.toolName) ? calls : [];
    } catch {
      return [];
    }
  };

  const directCalls = tryParseJsonCandidates(text);

  if (directCalls.length > 0) {
    return directCalls;
  }

  const taggedCalls: Array<{ name: string; input: Record<string, unknown> }> = [];

  const wrapperRegex =
    /<tool_call>\s*([\s\S]*?)\s*<\/tool_call>|<\|tool_call_start\|>\s*([\s\S]*?)\s*<\|tool_call_end\|>/gi;

  for (const match of text.matchAll(wrapperRegex)) {
    const inner = match[1] ?? match[2] ?? '';

    for (const call of tryParseJsonCandidates(inner)) {
      if (taggedCalls.length < MAX_RECOVERED_CALLS) {
        taggedCalls.push(call);
      }
    }
  }

  return taggedCalls;
}

/** Each model attempt has its own deadline, so a timeout can be retried with a fresh signal. */
export function withAgentStreamDeadlines(model: LanguageModel, limits = DEFAULT_ATTEMPT_LIMITS) {
  if (typeof model === 'string') {
    return model;
  }

  const normalized = wrapLanguageModel({ model, middleware: [] });

  return wrapDoStream(normalized, async (params: Parameters<typeof normalized.doStream>[0]) => {
    const attempt = new AbortController();
    const signal = params.abortSignal ? AbortSignal.any([params.abortSignal, attempt.signal]) : attempt.signal;
    const timeout = () => attempt.abort(new DOMException('Agent model response timed out.', 'TimeoutError'));

    let idleTimer = setTimeout(timeout, limits.firstMs);

    const attemptTimer = setTimeout(timeout, limits.attemptMs);

    const cleanup = () => {
      clearTimeout(idleTimer);
      clearTimeout(attemptTimer);
    };

    let abortHandler: () => void = () => undefined;

    const aborted = new Promise<never>((_, reject) => {
      abortHandler = () => reject(signal.reason);

      if (signal.aborted) {
        abortHandler();
      } else {
        signal.addEventListener('abort', abortHandler, { once: true });
      }
    });
    const release = () => {
      cleanup();
      signal.removeEventListener('abort', abortHandler);
    };

    try {
      const result = await Promise.race([normalized.doStream({ ...params, abortSignal: signal }), aborted]);
      const reader = result.stream.getReader();

      let finished = false;

      return {
        ...result,
        stream: new ReadableStream<
          Awaited<ReturnType<typeof normalized.doStream>>['stream'] extends ReadableStream<infer T> ? T : never
        >({
          async pull(controller) {
            if (finished) {
              return;
            }

            try {
              const { done, value } = await Promise.race([reader.read(), aborted]);

              if (done) {
                finished = true;
                release();
                reader.releaseLock();
                controller.close();

                return;
              }

              // A completed attempt must not be replayed because its transport fails afterward.
              if (value.type === 'finish') {
                finished = true;
                release();
                controller.enqueue(value);
                controller.close();
                void reader.cancel().catch(() => undefined);

                return;
              }

              if (
                ['text-delta', 'reasoning-delta', 'tool-input-start', 'tool-input-delta', 'tool-call'].includes(
                  value.type,
                )
              ) {
                clearTimeout(idleTimer);
                idleTimer = setTimeout(timeout, limits.idleMs);
              }

              controller.enqueue(value);
            } catch (error) {
              finished = true;
              release();
              void reader.cancel(error).catch(() => undefined);
              controller.enqueue({ type: 'error', error });
              controller.close();
            }
          },
          async cancel(reason) {
            finished = true;
            attempt.abort(reason);
            release();
            await reader.cancel(reason);
          },
        }),
      };
    } catch (error) {
      release();
      return {
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: 'error' as const, error });
            controller.close();
          },
        }),
      };
    }
  });
}

/** The SDK buffers tool inputs until an attempt succeeds, preserving earlier steps on retry. */
export function createAgentStreamRecovery(onRetry: (reason: 'tool-call' | 'provider') => void) {
  let retried = false;
  let firstError: unknown;

  const onError: StreamTextOnErrorRetryCallback = ({ error }) => {
    firstError ??= error;

    if (retried || ToolChoiceViolationError.isInstance(error)) {
      return undefined;
    }

    const message = error instanceof Error ? error.message.toLowerCase() : '';
    const status = error && typeof error === 'object' && 'statusCode' in error ? error.statusCode : undefined;

    if (
      (error instanceof Error && error.name === 'AbortError') ||
      (typeof status === 'number' && status >= 400 && status < 500)
    ) {
      return undefined;
    }

    const retryable =
      (error instanceof Error && error.name === 'TimeoutError') ||
      /network|fetch failed|connection|timed?\s*out|timeout/.test(message) ||
      (typeof status === 'number' && status >= 500);

    if (!retryable) {
      return undefined;
    }

    retried = true;
    onRetry('provider');

    return { retry: true };
  };

  return {
    onError,
    getError: (error: unknown) => firstError ?? error,
    stepSucceeded: () => {
      firstError = undefined;
    },
  };
}
