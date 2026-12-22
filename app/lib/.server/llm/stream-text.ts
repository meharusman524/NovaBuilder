import {
  wrapLanguageModel,
  streamText as _streamText,
  type LanguageModel,
  type ModelMessage,
  type UIMessage,
} from 'ai';
import { withAgentStreamDeadlines, withAgentToolCallRecovery, withProviderParameterFallback } from './agent-stream';
import { MAX_TOKENS, PROVIDER_COMPLETION_LIMITS, isReasoningModel, type FileMap } from './constants';
import { prepareModelMessages } from './model-messages';
import { trimOllamaPromptContext } from './ollama-context-trimmer';
import { withDevelopmentCommentaryWorkstyle } from './prompt-workstyle';
import { createFilesContext, extractPropertiesFromMessage } from './utils';
import { toSafeStreamErrorMessage } from '~/lib/.server/api/errors';
import { PromptLibrary } from '~/lib/common/prompt-library';
import { discussPrompt } from '~/lib/common/prompts/discuss-prompt';
import {
  OLLAMA_LOCAL_CHAT_PROMPT,
  OLLAMA_LOCAL_SYSTEM_PROMPT,
  resolveOllamaSettings,
} from '~/lib/common/prompts/local-ollama-prompt';
import { getSystemPrompt } from '~/lib/common/prompts/prompts';
import { LLMManager } from '~/lib/modules/llm/manager';
import { DEFAULT_PROVIDER_NAME } from '~/lib/modules/llm/provider-metadata';
import OllamaProvider from '~/lib/modules/llm/providers/ollama';
import OpenAILikeProvider from '~/lib/modules/llm/providers/openai-like';
import { createMessage, getMessageText } from '~/lib/persistence/messageMigration';
import type { DesignScheme } from '~/types/design-scheme';
import type { IProviderSetting } from '~/types/model';
import { cleanModelTokens, createStreamingTokenCleaner } from '~/utils/cleanModelTokens';
import { DEFAULT_MODEL, MODIFICATIONS_TAG_NAME, WORK_DIR } from '~/utils/constants';
import { createScopedLogger } from '~/utils/logger';
import { allowedHTMLElements } from '~/utils/markdown';

export type Messages = UIMessage[];

/*
 * `prompt` and `messages` are mutually exclusive in v7's Prompt type, and
 * Omit<> is non-distributive over a union, so deriving the whole options type
 * from Parameters<> collapses that XOR and leaves `prompt` as
 * `string | ModelMessage[] | undefined`. Subtracting them keeps the long tail
 * tracking the installed SDK while letting this module own the prompt, which is
 * the only place that builds it.
 */
type DerivedStreamOptions = Omit<
  Parameters<typeof _streamText>[0],
  'model' | 'messages' | 'prompt' | 'instructions' | 'system'
>;

export interface StreamingOptions extends DerivedStreamOptions {
  messages: ModelMessage[];
  system?: string;
  onToolCallRetry?: () => void;
  supabaseConnection?: {
    isConnected: boolean;
    hasSelectedProject: boolean;
    credentials?: {
      anonKey?: string;
      supabaseUrl?: string;
    };
  };
}

const logger = createScopedLogger('stream-text');

function getCompletionTokenLimit(modelDetails: any, isOpenAILikeProvider = false): number {
  const contextWindow =
    modelDetails.maxTokenAllowed && modelDetails.maxTokenAllowed > 0 ? modelDetails.maxTokenAllowed : undefined;

  // 1. If model specifies completion tokens, use it (bounded within contextWindow when smaller)
  if (modelDetails.maxCompletionTokens && modelDetails.maxCompletionTokens > 0) {
    if (contextWindow && modelDetails.maxCompletionTokens >= contextWindow) {
      return Math.max(256, Math.floor(contextWindow / 2));
    }

    return modelDetails.maxCompletionTokens;
  }

  // 2. Use provider-specific default (treating custom OpenAI-compatible providers like OpenAILike)
  const providerDefault =
    PROVIDER_COMPLETION_LIMITS[modelDetails.provider] ??
    (isOpenAILikeProvider ? PROVIDER_COMPLETION_LIMITS.OpenAILike : undefined);

  if (providerDefault) {
    return contextWindow && providerDefault >= contextWindow
      ? Math.max(256, Math.floor(contextWindow / 2))
      : providerDefault;
  }

  // 3. Final fallback to MAX_TOKENS, capped safely within context window
  const fallbackCap = Math.min(MAX_TOKENS, 16384);

  if (contextWindow && fallbackCap >= contextWindow) {
    return Math.max(256, Math.floor(contextWindow / 2));
  }

  return fallbackCap;
}

function sanitizeText(text: string): string {
  let sanitized = text.replace(/<div class=\\"__boltThought__\\">.*?<\/div>/s, '');
  sanitized = cleanModelTokens(sanitized);
  sanitized = sanitized.replace(/<boltAction type="file" filePath="package-lock\.json">[\s\S]*?<\/boltAction>/g, '');

  return sanitized.trim();
}

function withControlTokenSanitizer(model: LanguageModel): LanguageModel {
  if (typeof model === 'string') {
    return model;
  }

  const normalized = wrapLanguageModel({ model, middleware: [] });

  return new Proxy(normalized, {
    get(target, prop) {
      if (prop === 'doStream') {
        return async (params: Parameters<typeof normalized.doStream>[0]) => {
          const result = await normalized.doStream(params);
          const textCleaners = new Map<string, ReturnType<typeof createStreamingTokenCleaner>>();
          const reasoningCleaners = new Map<string, ReturnType<typeof createStreamingTokenCleaner>>();

          type StreamChunk =
            Awaited<ReturnType<typeof normalized.doStream>>['stream'] extends ReadableStream<infer T> ? T : never;

          const cleanedStream = result.stream.pipeThrough(
            new TransformStream<StreamChunk, StreamChunk>({
              transform(chunk: any, controller) {
                if (chunk?.type === 'text-delta' && typeof chunk.delta === 'string') {
                  const id = String(chunk.id ?? 'default');

                  let cleaner = textCleaners.get(id);

                  if (!cleaner) {
                    cleaner = createStreamingTokenCleaner();
                    textCleaners.set(id, cleaner);
                  }

                  const cleaned = cleaner.push(chunk.delta);

                  if (cleaned.length > 0) {
                    controller.enqueue({ ...chunk, delta: cleaned });
                  }

                  return;
                }

                if (chunk?.type === 'text-end') {
                  const id = String(chunk.id ?? 'default');
                  const cleaner = textCleaners.get(id);
                  const remaining = cleaner?.flush() ?? '';

                  if (remaining.length > 0) {
                    controller.enqueue({ type: 'text-delta', id: chunk.id, delta: remaining } as StreamChunk);
                  }

                  textCleaners.delete(id);
                  controller.enqueue(chunk);

                  return;
                }

                if (chunk?.type === 'reasoning-delta' && typeof chunk.delta === 'string') {
                  const id = String(chunk.id ?? 'default');

                  let cleaner = reasoningCleaners.get(id);

                  if (!cleaner) {
                    cleaner = createStreamingTokenCleaner();
                    reasoningCleaners.set(id, cleaner);
                  }

                  const cleaned = cleaner.push(chunk.delta);

                  if (cleaned.length > 0) {
                    controller.enqueue({ ...chunk, delta: cleaned });
                  }

                  return;
                }

                if (chunk?.type === 'reasoning-end') {
                  const id = String(chunk.id ?? 'default');
                  const cleaner = reasoningCleaners.get(id);
                  const remaining = cleaner?.flush() ?? '';

                  if (remaining.length > 0) {
                    controller.enqueue({ type: 'reasoning-delta', id: chunk.id, delta: remaining } as StreamChunk);
                  }

                  reasoningCleaners.delete(id);
                  controller.enqueue(chunk);

                  return;
                }

                if (chunk?.type === 'finish') {
                  for (const [id, cleaner] of textCleaners.entries()) {
                    const remaining = cleaner.flush();

                    if (remaining.length > 0) {
                      controller.enqueue({ type: 'text-delta', id, delta: remaining } as StreamChunk);
                    }
                  }

                  textCleaners.clear();

                  for (const [id, cleaner] of reasoningCleaners.entries()) {
                    const remaining = cleaner.flush();

                    if (remaining.length > 0) {
                      controller.enqueue({ type: 'reasoning-delta', id, delta: remaining } as StreamChunk);
                    }
                  }

                  reasoningCleaners.clear();
                }

                controller.enqueue(chunk);
              },
              flush(controller) {
                for (const [id, cleaner] of textCleaners.entries()) {
                  const remaining = cleaner.flush();

                  if (remaining.length > 0) {
                    controller.enqueue({ type: 'text-delta', id, delta: remaining } as StreamChunk);
                  }
                }

                textCleaners.clear();
              },
            }),
          );

          return { ...result, stream: cleanedStream };
        };
      }

      const value = Reflect.get(target, prop, target);

      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

export async function streamText(props: {
  messages: Omit<UIMessage, 'id'>[];
  env?: Env;

  /*
   * `messages` is excluded because this module builds the prompt itself from
   * the top-level `messages` prop; callers only supply the remaining options.
   */
  options?: Omit<StreamingOptions, 'messages'>;
  apiKeys?: Record<string, string>;
  files?: FileMap;
  providerSettings?: Record<string, IProviderSetting>;
  model?: string;
  provider?: string;
  promptId?: string;
  contextOptimization?: boolean;
  contextFiles?: FileMap;
  summary?: string;
  messageSliceId?: number;
  chatMode?: 'discuss' | 'build';
  agentMode?: boolean;
  designScheme?: DesignScheme;
}) {
  const {
    messages,
    env: serverEnv,
    options,
    apiKeys,
    files,
    providerSettings,
    promptId,
    contextOptimization,
    contextFiles,
    summary,
    chatMode,
    agentMode,
    designScheme,
  } = props;

  let currentModel = props.model ?? DEFAULT_MODEL;
  let currentProvider = props.provider ?? DEFAULT_PROVIDER_NAME;

  let processedMessages = messages.map((message) => {
    const newMessage = { ...message } as Record<string, any>;

    if (message.role === 'user') {
      const { model, provider } = extractPropertiesFromMessage(message);

      if (!props.model) {
        currentModel = model;
      }

      if (!props.provider) {
        currentProvider = provider;
      }
    }

    /*
     * Text is rebuilt through createMessage so it lands in both `content` and
     * `parts`. convertToModelMessages reads only `parts` and dereferences
     * `message.parts.some(...)` on its first statement, so a message left
     * without parts is an immediate TypeError rather than a soft degradation.
     * `data-*` parts are preserved rather than flattened away, because bolt
     * reads annotations back off them.
     */
    const sanitizedParts = Array.isArray(message.parts)
      ? message.parts.map((part) =>
          part?.type === 'text' && typeof part.text === 'string' ? { ...part, text: sanitizeText(part.text) } : part,
        )
      : [];

    if (sanitizedParts.length > 0) {
      newMessage.parts = sanitizedParts;
      newMessage.content = sanitizedParts
        .filter((part: any) => part?.type === 'text' && typeof part.text === 'string')
        .map((part: any) => part.text)
        .join('');
    } else {
      const rebuilt = createMessage({
        role: message.role,
        text: sanitizeText(getMessageText(message)),
      });

      newMessage.parts = rebuilt.parts;
      newMessage.content = rebuilt.content;
    }

    return newMessage;
  });

  const llmManager = LLMManager.getInstance(serverEnv as any);
  const provider = llmManager.getProvider(currentProvider, providerSettings) ?? llmManager.getDefaultProvider();
  const staticModels = llmManager.getStaticModelListFromProvider(provider);

  let modelDetails = staticModels.find((m) => m.name === currentModel);

  if (
    !modelDetails &&
    provider.name === 'Ollama' &&
    currentModel &&
    currentModel.trim().length > 0 &&
    currentModel !== DEFAULT_MODEL
  ) {
    modelDetails = {
      name: currentModel.trim(),
      label: currentModel.trim(),
      provider: provider.name,
      maxTokenAllowed: 32000,
    };
  }

  if (!modelDetails) {
    const modelsList = [
      ...(provider.staticModels || []),
      ...(await llmManager.getModelListFromProvider(provider, {
        apiKeys,
        providerSettings,
        serverEnv: serverEnv as any,
      })),
    ];

    modelDetails = modelsList.find((m) => m.name === currentModel);

    if (!modelDetails) {
      if (currentModel === DEFAULT_MODEL && modelsList.length > 0) {
        logger.warn(
          `Default model [${currentModel}] is unavailable for provider [${provider.name}]. Falling back to ${modelsList[0].name}`,
        );
        modelDetails = modelsList[0];
      } else if (currentModel && currentModel.trim().length > 0) {
        logger.info(`Using user-selected model [${currentModel}] directly with provider [${provider.name}]`);
        modelDetails = {
          name: currentModel.trim(),
          label: currentModel.trim(),
          provider: provider.name,
          maxTokenAllowed: 32000,
        };
      } else if (modelsList.length > 0) {
        logger.warn(
          `MODEL [${currentModel}] not found in provider [${provider.name}]. Falling back to first model. ${modelsList[0].name}`,
        );
        modelDetails = modelsList[0];
      } else {
        throw new Error(`No models found for provider ${provider.name}`);
      }
    }
  }

  const isOpenAILikeProvider = provider instanceof OpenAILikeProvider;

  const dynamicMaxTokens = modelDetails
    ? getCompletionTokenLimit(modelDetails, isOpenAILikeProvider)
    : Math.min(MAX_TOKENS, 8192);

  // Use model-specific limits bounded safely within the context window
  const safeMaxTokens = dynamicMaxTokens;

  logger.info(
    `Token limits for model ${modelDetails.name}: maxTokens=${safeMaxTokens}, maxTokenAllowed=${modelDetails.maxTokenAllowed}, maxCompletionTokens=${modelDetails.maxCompletionTokens}`,
  );

  let systemPrompt =
    PromptLibrary.getPromptFromLibrary(promptId || 'default', {
      cwd: WORK_DIR,
      allowedHtmlElements: allowedHTMLElements,
      modificationTagName: MODIFICATIONS_TAG_NAME,
      designScheme,
      projectTools: chatMode === 'build' && Boolean(options?.tools?.project_read_file),
      supabase: {
        isConnected: options?.supabaseConnection?.isConnected || false,
        hasSelectedProject: options?.supabaseConnection?.hasSelectedProject || false,
        credentials: options?.supabaseConnection?.credentials || undefined,
      },
    }) ?? getSystemPrompt();

  // Inject workstyle commentary guidance for build mode
  if (chatMode === 'build') {
    systemPrompt = withDevelopmentCommentaryWorkstyle(systemPrompt);
  }

  if (chatMode === 'build' && agentMode && !options?.prepareStep) {
    systemPrompt = `${systemPrompt}

<agent_mode_workflow>
  The user enabled Agent Mode for this build request. Work autonomously through the available project tools, within the request's tool-step limit.
  - Follow Plan -> edit -> run -> test -> repair. Record a short plan and explicit observable completion criteria with agent_plan, and explain it briefly to the user.
  - Inspect the relevant project files before editing. For follow-ups, use targeted patches to relevant files, preserve unrelated code, and replace entire files only with a concrete reason.
  - Run the requested app/program, then the smallest relevant available checks. Inspect actual outputs and exit codes. If a check fails, patch its cause and rerun it; edits invalidate earlier passing checks.
  - Call agent_complete with successful tool evidence for every planned criterion. If blocked or the task limit is reached, clearly state unmet criteria and failed or missing checks.
  - Do not claim a task or check is complete without tool evidence. Keep the plan focused on the user's request and do not invent extra work.
</agent_mode_workflow>`;
  }

  if (chatMode === 'build' && contextFiles && contextOptimization) {
    const codeContext = createFilesContext(contextFiles, true);

    systemPrompt = `${systemPrompt}

    Below is the artifact containing the context loaded into context buffer for you to have knowledge of and might need changes to fullfill current user request.
    CONTEXT BUFFER:
    ---
    ${codeContext}
    ---
    `;

    if (summary) {
      systemPrompt = `${systemPrompt}
      below is the chat history till now
      CHAT SUMMARY:
      ---
      ${props.summary}
      ---
      `;

      processedMessages = processedMessages.slice(props.messageSliceId ?? 0);
    }
  }

  const effectiveLockedFilePaths = new Set<string>();

  if (files) {
    for (const [filePath, fileDetails] of Object.entries(files)) {
      if (fileDetails?.isLocked) {
        effectiveLockedFilePaths.add(filePath);
      }
    }
  }

  if (effectiveLockedFilePaths.size > 0) {
    const lockedFilesListString = Array.from(effectiveLockedFilePaths)
      .map((filePath) => `- ${filePath}`)
      .join('\n');
    systemPrompt = `${systemPrompt}

    IMPORTANT: The following files are locked and MUST NOT be modified in any way. Do not suggest or make any changes to these files. You can proceed with the request but DO NOT make any changes to these files specifically:
    ${lockedFilesListString}
    ---
    `;
  } else {
    console.log('No locked files found from any source for prompt.');
  }

  logger.info(`Sending llm call to ${provider.name} with model ${modelDetails.name}`);

  // Log reasoning model detection and token parameters
  const isReasoning = isReasoningModel(modelDetails.name);
  logger.info(
    `Model "${modelDetails.name}" is reasoning model: ${isReasoning}, using ${isReasoning ? 'maxCompletionTokens' : 'maxTokens'}: ${safeMaxTokens}`,
  );

  // Validate token limits before API call
  if (safeMaxTokens > (modelDetails.maxTokenAllowed || 128000)) {
    logger.warn(
      `Token limit warning: requesting ${safeMaxTokens} tokens but model supports max ${modelDetails.maxTokenAllowed || 128000}`,
    );
  }

  const tokenParams = { maxOutputTokens: safeMaxTokens };

  // Filter out unsupported parameters for reasoning models
  const filteredOptions =
    isReasoning && options
      ? Object.fromEntries(
          Object.entries(options).filter(
            ([key]) =>
              ![
                'temperature',
                'topP',
                'presencePenalty',
                'frequencyPenalty',
                'logprobs',
                'topLogprobs',
                'logitBias',
              ].includes(key),
          ),
        )
      : options || {};

  logger.info(
    `Streaming options: ${JSON.stringify({
      isReasoning,
      optionKeys: Object.keys(filteredOptions),
    })}`,
  );

  /*
   * supabaseConnection is Bolt's own option, not a v7 one. It is consumed above
   * to build the system prompt, and must not be forwarded, because v7 spreads
   * unknown keys all the way into the model call where they are silently
   * ignored. messages is excluded because this module builds the prompt itself.
   */
  const {
    supabaseConnection: _supabaseConnection,
    messages: _messages,
    system: additionalSystemInstructions,
    onToolCallRetry,
    ...forwardedOptions
  } = filteredOptions as StreamingOptions & Record<string, unknown>;

  // Honor explicit routing options. Forcing require_parameters can exclude usable OpenRouter providers.
  const selectedModel = provider.getModelInstance({
    model: modelDetails.name,
    serverEnv,
    apiKeys,
    providerSettings,
  });

  const sanitizedModel = withControlTokenSanitizer(selectedModel);
  const compatibleModel = withProviderParameterFallback(sanitizedModel);

  const boundedModel =
    forwardedOptions.streamRetries !== undefined ? withAgentStreamDeadlines(compatibleModel) : compatibleModel;

  const isOllamaProvider = provider.name === 'Ollama';

  const ollamaDefaultNumCtx =
    isOllamaProvider && provider instanceof OllamaProvider ? provider.getDefaultNumCtx(serverEnv) : undefined;
  const ollamaConfig = isOllamaProvider
    ? resolveOllamaSettings(providerSettings?.Ollama, ollamaDefaultNumCtx)
    : undefined;

  const useLocalOllamaSystemPrompt = Boolean(isOllamaProvider && ollamaConfig?.useLocalSystemPrompt);

  const isLocalBuildModel = isOllamaProvider || provider.name === 'LMStudio' || isOpenAILikeProvider;

  const baseSystemPrompt = useLocalOllamaSystemPrompt
    ? chatMode === 'discuss'
      ? OLLAMA_LOCAL_CHAT_PROMPT
      : [OLLAMA_LOCAL_SYSTEM_PROMPT, additionalSystemInstructions]
          .filter((instruction): instruction is string => typeof instruction === 'string' && instruction.length > 0)
          .join('\n\n')
    : [chatMode === 'build' ? systemPrompt : discussPrompt(), additionalSystemInstructions]
        .filter((instruction): instruction is string => typeof instruction === 'string' && instruction.length > 0)
        .join('\n\n');

  const resolvedSystemPrompt =
    chatMode === 'build' && isLocalBuildModel && !useLocalOllamaSystemPrompt
      ? `${baseSystemPrompt}\n\nLOCAL MODEL FILE-WRITING RULE (MANDATORY): NEVER paste source code blocks or explanations of code in chat. Write every file directly into the project using project_write_file (or <boltArtifact><boltAction type="file" filePath="...">).`
      : baseSystemPrompt;

  const ollamaTrimResult =
    isOllamaProvider && ollamaConfig
      ? trimOllamaPromptContext({
          systemPrompt: resolvedSystemPrompt,
          messages: processedMessages as Array<Record<string, any> & { role: string }>,
          numCtx: ollamaConfig.numCtx,
          configuredMaxOutput: safeMaxTokens,
          trimEnabled: ollamaConfig.contextTrimming,
        })
      : undefined;

  if (ollamaTrimResult && ollamaTrimResult.stats.savedTokens > 0) {
    logger.info(
      `Ollama GPU context trim applied: saved ~${ollamaTrimResult.stats.savedTokens} tokens (${ollamaTrimResult.stats.estimatedInputTokensBefore} -> ${ollamaTrimResult.stats.estimatedInputTokensAfter}, num_ctx=${ollamaTrimResult.stats.numCtx}, maxOutputTokens=${ollamaTrimResult.maxOutputTokens})`,
    );
  }

  const finalSystemPrompt = ollamaTrimResult ? ollamaTrimResult.systemPrompt : resolvedSystemPrompt;
  const finalProcessedMessages = ollamaTrimResult ? ollamaTrimResult.messages : processedMessages;

  const effectiveTokenParams = ollamaTrimResult ? { maxOutputTokens: ollamaTrimResult.maxOutputTokens } : tokenParams;

  const existingProviderOptions =
    forwardedOptions.providerOptions && typeof forwardedOptions.providerOptions === 'object'
      ? (forwardedOptions.providerOptions as Record<string, any>)
      : {};

  const openAILikeRequestOptions = isOpenAILikeProvider
    ? {
        providerOptions: {
          ...existingProviderOptions,
          openai: {
            systemMessageMode: 'system' as const,
            ...(existingProviderOptions.openai || {}),
          },
        },
      }
    : {};

  const ollamaRequestOptions = isOllamaProvider
    ? {
        providerOptions: {
          ...existingProviderOptions,
          ollama: {
            ...(existingProviderOptions.ollama || {}),
            think:
              existingProviderOptions.ollama?.think !== undefined
                ? existingProviderOptions.ollama.think
                : ollamaConfig!.think,
            options: {
              num_ctx: ollamaConfig!.numCtx,
              temperature: 0.2,
              ...(existingProviderOptions.ollama?.options || {}),
            },
          },
        },
        ...(!isReasoning ? { temperature: 0.2 } : {}),
      }
    : {};

  let modelRequestStartedAt: number | undefined;

  const hasToolDefinitions = Boolean(forwardedOptions.tools && Object.keys(forwardedOptions.tools).length > 0);
  const recoverAutoTextTools = chatMode === 'build' && hasToolDefinitions;

  const wrappedModel =
    onToolCallRetry || recoverAutoTextTools
      ? withAgentToolCallRecovery(boundedModel, onToolCallRetry ?? (() => undefined), { recoverAutoTextTools })
      : boundedModel;

  const streamParams = {
    model: wrappedModel,
    system: finalSystemPrompt,
    ...effectiveTokenParams,
    messages: await prepareModelMessages(finalProcessedMessages as UIMessage[]),
    ...forwardedOptions,
    ...openAILikeRequestOptions,
    ...ollamaRequestOptions,

    async onChunk(event) {
      const { type } = event.chunk;

      if (
        modelRequestStartedAt !== undefined &&
        (type === 'text-delta' || type === 'reasoning-delta' || type === 'tool-input-delta')
      ) {
        const duration = Math.round(performance.now() - modelRequestStartedAt);
        logger.info(`[PERF] Model first token: ${duration}ms (${provider.name}/${modelDetails.name})`);
        modelRequestStartedAt = undefined;
      }

      // Record the original SDK error before it is wrapped for the UI stream.
      if (type === 'error') {
        toSafeStreamErrorMessage(event.chunk.error);
      }

      await forwardedOptions.onChunk?.(event);
    },

    // The SDK's default callback logs the raw error. Diagnostics are handled in onChunk.
    onError: forwardedOptions.onError ?? (() => undefined),

    // Set temperature to 1 for reasoning models (required by OpenAI API)
    ...(isReasoning ? { temperature: 1 } : {}),
  } satisfies Parameters<typeof _streamText>[0];

  logger.info(
    `Sending model request: ${JSON.stringify({
      provider: provider.name,
      model: modelDetails.name,
      maxOutputTokens: streamParams.maxOutputTokens,
      toolCount: Object.keys(forwardedOptions.tools ?? {}).length,
    })}`,
  );

  if (import.meta.env.DEV) {
    modelRequestStartedAt = performance.now();
  }

  return await _streamText(streamParams);
}
