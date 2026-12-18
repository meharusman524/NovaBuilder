import { InvalidToolInputError, NoOutputGeneratedError, NoSuchToolError, ToolChoiceViolationError } from 'ai';
import {
  getProjectPatchInputHint,
  getProjectReplaceLinesInputHint,
  getProjectWriteInputHint,
} from '~/lib/.server/llm/project-tool-input';
import { createScopedLogger } from '~/utils/logger';

const logger = createScopedLogger('api.errors');

/**
 * Error shape returned by the chat/llmcall routes.
 *
 * This is a wire contract, not an internal detail: Chat.client.tsx parses the
 * failure body and reads `statusCode`, `isRetryable`, `provider` and `message`
 * to pick the alert type (authentication / rate_limit / quota / network). Adding
 * a field is safe; renaming or removing one silently degrades every error alert
 * in the UI to "Request Failed".
 */
export interface ApiErrorBody {
  error: true;
  message: string;
  statusCode: number;
  isRetryable: boolean;
  provider: string;
}

/**
 * A failure with a deliberate HTTP status, so the wrapper does not have to guess.
 *
 * Anything thrown that is *not* an ApiError becomes a 500. That is why a plain
 * `throw new Error('bad input')` in a route used to surface as an opaque server
 * error: there was no way to say "this one is the client's fault".
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly isRetryable: boolean;
  readonly provider?: string;

  constructor(
    message: string,
    options: { status?: number; code?: string; isRetryable?: boolean; provider?: string; cause?: unknown } = {},
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });

    this.name = 'ApiError';
    this.status = options.status ?? 500;
    this.code = options.code ?? 'internal_error';
    this.isRetryable = options.isRetryable ?? this.status >= 500;
    this.provider = options.provider;
  }

  /**
   * The wire body for this failure.
   *
   * A getter rather than a plain field because subclasses (PayloadTooLargeError,
   * ValidationError, …) override `name`, so anything identifying this error by
   * its `name` must not be matching on it. See `isTypedApiError` in security.ts.
   */
  get body(): ApiErrorBody {
    return {
      error: true,
      message: this.message,
      statusCode: this.status,
      isRetryable: this.isRetryable,
      provider: this.provider ?? 'unknown',
    };
  }
}

/** The request body could not be parsed, or failed schema validation. */
export class ValidationError extends ApiError {
  readonly issues: string[];

  constructor(message: string, issues: string[] = []) {
    super(message, { status: 400, code: 'invalid_request', isRetryable: false });
    this.name = 'ValidationError';
    this.issues = issues;
  }
}

/** The body exceeded the route's byte budget. */
export class PayloadTooLargeError extends ApiError {
  constructor(limitBytes: number) {
    super(`Request body is too large. The limit is ${formatBytes(limitBytes)}.`, {
      status: 413,
      code: 'payload_too_large',
      isRetryable: false,
    });
    this.name = 'PayloadTooLargeError';
  }
}

/** The client stopped sending before the body was complete. */
export class RequestTimeoutError extends ApiError {
  constructor(timeoutMs: number) {
    super(`Request body timed out after ${Math.round(timeoutMs / 1000)}s.`, {
      status: 408,
      code: 'request_timeout',
      isRetryable: true,
    });
    this.name = 'RequestTimeoutError';
  }
}

/** The client disconnected mid-body. Not an error worth a stack trace. */
export class RequestAbortedError extends ApiError {
  constructor() {
    super('Request cancelled.', { status: 499, code: 'client_closed_request', isRetryable: false });
    this.name = 'RequestAbortedError';
  }
}

/**
 * Credentials problems, normalised across providers.
 *
 * Every provider phrases this differently ("Incorrect API key", "invalid x-api-key",
 * 401, 403), so the routes matched on substrings of the provider's message. Keep
 * provider diagnostics out of the client response because they can contain
 * request URLs or credential data.
 */
export function toMissingCredentialError(provider: string, providerMessage?: string): ApiError {
  if (providerMessage) {
    logger.debug('Provider credential error');
  }

  return new ApiError('Invalid or missing API key', {
    status: 401,
    code: 'missing_api_key',
    isRetryable: false,
    provider,
  });
}

const streamErrorReasons: Array<[RegExp, string]> = [
  [/unsupported|unrecognized|unknown (?:tool|model)|not supported/, 'unsupported'],
  [/parameter|schema|validation|invalid request/, 'invalid-parameters'],
  [/tool.call|tool choice|tool input|tool execution|required tool/, 'tool-call'],
  [/timeout|timed out|abort/, 'timeout-or-abort'],
  [/unauthorized|forbidden|api key|authentication/, 'authentication'],
  [/rate.limit|too many requests/, 'rate-limit'],
  [
    /payment required|insufficient_quota|insufficient credits|more credits|credit balance|quota exceeded|billing/,
    'billing-or-quota',
  ],
  [/model_not_found|no endpoints found|not found|does not exist/, 'not-found'],
  [/certificate|tls|ssl/, 'tls'],
  [/fetch failed|network|connection|socket/, 'network'],
];

function getStreamErrorReason(message: string) {
  return streamErrorReasons.find(([pattern]) => pattern.test(message))?.[1];
}

function getStreamErrorReasonFromStatus(statusCode: number | undefined): string | undefined {
  if (statusCode === undefined) {
    return undefined;
  }

  if (statusCode === 402) {
    return 'billing-or-quota';
  }

  if (statusCode === 404) {
    return 'not-found';
  }

  if (statusCode === 401 || statusCode === 403) {
    return 'authentication';
  }

  if (statusCode === 429) {
    return 'rate-limit';
  }

  if (statusCode === 400) {
    return 'invalid-parameters';
  }

  if (statusCode >= 500) {
    return 'server-error';
  }

  return undefined;
}

function readDirectErrorStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') {
    return undefined;
  }

  if ('statusCode' in error) {
    const { statusCode } = error;

    if (typeof statusCode === 'number' && Number.isInteger(statusCode)) {
      return statusCode;
    }
  }

  if ('status' in error) {
    const { status } = error;

    if (typeof status === 'number' && Number.isInteger(status) && status >= 100 && status <= 599) {
      return status;
    }
  }

  return undefined;
}

function getStreamErrorStatus(error: unknown): number | undefined {
  const visited = new Set<unknown>();
  const queue: unknown[] = [error];

  while (queue.length > 0) {
    const current = queue.shift();

    if (!current || typeof current !== 'object' || visited.has(current)) {
      continue;
    }

    visited.add(current);

    const directStatus = readDirectErrorStatus(current);

    if (directStatus !== undefined) {
      return directStatus;
    }

    const record = current as { lastError?: unknown; cause?: unknown; errors?: unknown[] };

    if (record.lastError) {
      queue.push(record.lastError);
    }

    if (record.cause) {
      queue.push(record.cause);
    }

    if (Array.isArray(record.errors)) {
      queue.push(...[...record.errors].reverse());
    }
  }

  return undefined;
}

function getStreamErrorCause(error: unknown): unknown {
  if (!error || typeof error !== 'object') {
    return undefined;
  }

  const record = error as { cause?: unknown; lastError?: unknown; errors?: unknown[] };

  if (record.cause !== undefined) {
    return record.cause;
  }

  if (record.lastError !== undefined) {
    return record.lastError;
  }

  if (Array.isArray(record.errors) && record.errors.length > 0) {
    return record.errors[record.errors.length - 1];
  }

  return undefined;
}

function getStreamErrorType(error: unknown, fallback: string) {
  if (!(error instanceof Error)) {
    return fallback;
  }

  const className = error.constructor?.name;

  return className && /^[a-zA-Z][a-zA-Z0-9_]{0,60}$/.test(className) ? className : fallback;
}

function getErrorCode(error: unknown): string {
  const visited = new Set<unknown>();
  const queue: unknown[] = [error];

  while (queue.length > 0) {
    const current = queue.shift();

    if (!current || typeof current !== 'object' || visited.has(current)) {
      continue;
    }

    visited.add(current);

    if ('code' in current && typeof (current as { code?: unknown }).code === 'string') {
      const code = (current as { code: string }).code;

      if (code) {
        return code;
      }
    }

    const record = current as { cause?: unknown; lastError?: unknown; errors?: unknown[] };

    if (record.lastError) {
      queue.push(record.lastError);
    }

    if (record.cause) {
      queue.push(record.cause);
    }

    if (Array.isArray(record.errors)) {
      queue.push(...record.errors);
    }
  }

  return '';
}

function getCombinedNormalizedMessage(error: unknown): string {
  const parts: string[] = [];
  const visited = new Set<unknown>();
  const queue: unknown[] = [error];

  while (queue.length > 0) {
    const current = queue.shift();

    if (current === undefined || current === null || visited.has(current)) {
      continue;
    }

    visited.add(current);

    if (current instanceof Error) {
      if (current.message) {
        parts.push(current.message);
      }

      const record = current as Error & { lastError?: unknown; errors?: unknown[] };

      if (record.lastError) {
        queue.push(record.lastError);
      }

      if (current.cause) {
        queue.push(current.cause);
      }

      if (Array.isArray(record.errors)) {
        queue.push(...record.errors);
      }
    } else if (typeof current === 'object') {
      const record = current as { message?: unknown; cause?: unknown; lastError?: unknown; errors?: unknown[] };

      if (typeof record.message === 'string' && record.message) {
        parts.push(record.message);
      }

      if (record.lastError) {
        queue.push(record.lastError);
      }

      if (record.cause) {
        queue.push(record.cause);
      }

      if (Array.isArray(record.errors)) {
        queue.push(...record.errors);
      }
    } else {
      parts.push(String(current));
    }
  }

  return parts.join(' ').toLowerCase();
}

function getResponseErrorMessageForClassification(error: unknown): string {
  const visited = new Set<unknown>();
  const queue: unknown[] = [error];

  while (queue.length > 0) {
    const current = queue.shift();

    if (!current || typeof current !== 'object' || visited.has(current)) {
      continue;
    }

    visited.add(current);

    if ('responseBody' in current && typeof (current as { responseBody?: unknown }).responseBody === 'string') {
      const raw = (current as { responseBody: string }).responseBody;

      try {
        const parsed = JSON.parse(raw) as { error?: { message?: unknown }; message?: unknown; detail?: unknown };
        const text = parsed?.error?.message ?? parsed?.message ?? parsed?.detail;

        if (typeof text === 'string' && text) {
          return text.toLowerCase();
        }
      } catch {
        return raw.toLowerCase();
      }
    }

    const record = current as { cause?: unknown; lastError?: unknown; errors?: unknown[] };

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

  return '';
}

const loggedStreamErrors = new WeakSet<object>();

/** Converts a streaming provider error to a client-safe hint without forwarding diagnostics. */
export function toSafeStreamErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.startsWith('Custom error:')) {
    return error.message;
  }

  if (InvalidToolInputError.isInstance(error) && error.toolName === 'agent_plan') {
    logger.warn('Invalid build plan arguments');

    return 'Invalid build plan arguments. Include a goal, steps, requiresPreview, and criteria with a unique id and a description for each criterion.';
  }

  if (InvalidToolInputError.isInstance(error) && error.toolName === 'project_write_file') {
    const hint = getProjectWriteInputHint(error.toolInput);
    logger.warn(`Invalid project file write arguments. ${hint}`);

    return `Invalid file write arguments. ${hint}`;
  }

  if (InvalidToolInputError.isInstance(error) && error.toolName === 'project_patch_file') {
    const hint = getProjectPatchInputHint(error.toolInput);
    logger.warn(`Invalid project patch arguments. ${hint}`);

    return `Invalid patch arguments. ${hint}`;
  }

  if (InvalidToolInputError.isInstance(error) && error.toolName === 'project_replace_lines') {
    const hint = getProjectReplaceLinesInputHint(error.toolInput);
    logger.warn(`Invalid numbered edit arguments. ${hint}`);

    return `Invalid numbered edit arguments. ${hint}`;
  }

  const providerMessage = error instanceof Error ? error.message : String(error);
  const normalizedMessage = providerMessage.toLowerCase();
  const combinedMessage = getCombinedNormalizedMessage(error);
  const responseDiagMessage = getResponseErrorMessageForClassification(error);
  const classificationText = [combinedMessage, responseDiagMessage].filter(Boolean).join(' ');

  const statusCode = getStreamErrorStatus(error);
  const errorCode = getErrorCode(error).toUpperCase();

  const retryable =
    error && typeof error === 'object' && 'isRetryable' in error && typeof error.isRetryable === 'boolean'
      ? error.isRetryable
      : 'unknown';

  const cause = getStreamErrorCause(error);

  const reason =
    getStreamErrorReason(normalizedMessage) ??
    (cause instanceof Error ? getStreamErrorReason(cause.message.toLowerCase()) : undefined) ??
    getStreamErrorReason(combinedMessage) ??
    getStreamErrorReasonFromStatus(statusCode) ??
    (NoOutputGeneratedError.isInstance(error) ? 'no-output' : undefined) ??
    'unclassified';

  const shouldLog = !(error && typeof error === 'object' && loggedStreamErrors.has(error));

  if (error && typeof error === 'object') {
    loggedStreamErrors.add(error);
  }

  if (shouldLog) {
    // Keep provider messages, tool arguments and request/response details out of logs.
    logger.error(
      `Streaming provider error (type=${getStreamErrorType(error, 'UnknownError')}, status=${statusCode ?? 'unknown'}, retryable=${retryable}, reason=${reason}, causeType=${getStreamErrorType(cause, 'none')}, causeStatus=${getStreamErrorStatus(cause) ?? 'unknown'})`,
    );
  }

  if ((error instanceof Error && error.name === 'TimeoutError') || /timeout|timed\s*out/.test(normalizedMessage)) {
    return 'Custom error: The AI provider stopped responding before the next step completed. Completed file changes and tool results are preserved. Retry to continue, or select a different model.';
  }

  if (ToolChoiceViolationError.isInstance(error)) {
    if (error.finishReason === 'length') {
      return 'Custom error: The model reached its output limit before completing a required tool call. Retry with a smaller edit or select a model with a larger output budget.';
    }

    return 'Custom error: The selected model returned text instead of the required tool call, so the build could not continue. Retry or select a model that reliably supports tool calling.';
  }

  if (InvalidToolInputError.isInstance(error) || normalizedMessage.startsWith('invalid input for tool ')) {
    return 'Custom error: The model supplied invalid tool arguments. Retry the tool call using its declared input schema.';
  }

  if (NoSuchToolError.isInstance(error) || normalizedMessage.startsWith('model tried to call unavailable tool ')) {
    return 'Custom error: The model requested an unavailable tool. Use one of the supplied tools instead.';
  }

  if (normalizedMessage.includes('no models found for provider')) {
    return 'Custom error: No models were found for the selected provider. Ensure the provider server (such as Ollama or LM Studio) is running, reachable from the app server, and has at least one model available.';
  }

  if (
    errorCode === 'ERR_INVALID_URL' ||
    combinedMessage.includes('err_invalid_url') ||
    normalizedMessage.includes('missing api base url') ||
    normalizedMessage.includes('missing provider base url') ||
    normalizedMessage.includes('invalid provider base url')
  ) {
    return 'Custom error: Provider Base URL is invalid or incomplete. Open Settings and enter a valid http:// or https:// Base URL.';
  }

  if (
    normalizedMessage.includes('invalid aws bedrock configuration') ||
    normalizedMessage.includes('aws bedrock credentials') ||
    normalizedMessage.includes('missing required aws credentials')
  ) {
    return 'Custom error: Invalid AWS Bedrock credentials format (expected JSON with region, accessKeyId, and secretAccessKey in Settings).';
  }

  if (
    normalizedMessage.includes('expected: id.secret') ||
    normalizedMessage.includes('expected id.secret') ||
    normalizedMessage.includes('invalid z.ai api key') ||
    normalizedMessage.includes('jwt token')
  ) {
    return 'Custom error: Invalid Z.ai API key format. Expected "id.secret".';
  }

  if (
    statusCode === 402 ||
    combinedMessage.includes('insufficient_quota') ||
    combinedMessage.includes('insufficient credits') ||
    combinedMessage.includes('more credits') ||
    combinedMessage.includes('payment required') ||
    combinedMessage.includes('credit balance is too low') ||
    combinedMessage.includes('quota exceeded')
  ) {
    return 'Custom error: Provider billing or insufficient quota error. Check your provider account balance and plan limits.';
  }

  if (providerMessage.includes('model') && providerMessage.includes('not found')) {
    return 'Custom error: Invalid model selected. Please check that the model name is correct and available.';
  }

  if (normalizedMessage.includes('prompt not found') || normalizedMessage.includes('prompt now found')) {
    return 'Custom error: The selected prompt template could not be loaded. Check Settings → Features → Prompt Library, then retry.';
  }

  if (providerMessage.includes('Invalid JSON response')) {
    return 'Custom error: The AI service returned an invalid response. This may be due to an invalid model name, API rate limiting, or server issues. Try selecting a different model or check your API key.';
  }

  if (statusCode === 403 || normalizedMessage.includes('403 forbidden')) {
    return 'Custom error: The AI provider denied access (403 Forbidden). Please check your API key, Base URL, and provider permissions.';
  }

  if (
    statusCode === 401 ||
    providerMessage.includes('API key') ||
    normalizedMessage.includes('missing configuration for') ||
    normalizedMessage.includes('unauthorized') ||
    normalizedMessage.includes('authentication')
  ) {
    return 'Custom error: Invalid or missing API key. Please check your API key configuration.';
  }

  if (
    statusCode === 404 ||
    combinedMessage.includes('model_not_found') ||
    combinedMessage.includes('no endpoints found')
  ) {
    return 'Custom error: The requested model or API endpoint was not found (404). Verify your model ID and Base URL.';
  }

  if (isTokenLimitText(classificationText)) {
    return 'Custom error: Token limit exceeded. The request exceeds the selected model token or context limit. Start a new chat or switch to a model with a larger context window.';
  }

  if (
    statusCode === 400 &&
    /does not support (?:tool|function)|tools? (?:is|are) not supported|function[_ ]?calling.*not supported|tool[_ ]?choice/i.test(
      classificationText,
    )
  ) {
    return 'Custom error: The selected model or provider rejected tool-calling parameters (400). Try switching to Discuss mode or selecting a tool-capable model.';
  }

  if (statusCode === 400 || combinedMessage.includes('invalid_request_error')) {
    return 'Custom error: The AI provider rejected the request (400 Bad Request). Verify the selected model and provider settings.';
  }

  if (NoOutputGeneratedError.isInstance(error) && statusCode === undefined) {
    return 'Custom error: The model did not generate any output. Retry or select a different model.';
  }

  if (providerMessage.includes('token') && providerMessage.includes('limit')) {
    return 'Custom error: Token limit exceeded. The conversation is too long for the selected model. Try using a model with larger context window or start a new conversation.';
  }

  if (statusCode === 429 || normalizedMessage.includes('rate limit') || providerMessage.includes('429')) {
    if (isUpstreamSharedPoolRateLimit(error)) {
      return 'Custom error: The selected free model is rate-limited by its upstream provider pool. Retry shortly, add your own OpenRouter provider key to use your own limits, or choose another model.';
    }

    return 'Custom error: API rate limit exceeded, or the provider rejected the request for account reasons. Check your provider account and try again.';
  }

  if (
    errorCode === 'ECONNREFUSED' ||
    combinedMessage.includes('econnrefused') ||
    combinedMessage.includes('connection refused')
  ) {
    return 'Custom error: Could not connect to the AI provider server (connection refused). If using a local provider like Ollama or LM Studio, ensure it is running and reachable from the app server (remote servers cannot access localhost on your computer without a tunnel or local app).';
  }

  if (
    errorCode === 'ENOTFOUND' ||
    errorCode === 'EAI_AGAIN' ||
    combinedMessage.includes('enotfound') ||
    combinedMessage.includes('getaddrinfo')
  ) {
    return 'Custom error: Could not resolve the AI provider hostname. Check your provider Base URL and network connection.';
  }

  if (
    errorCode === 'ECONNRESET' ||
    errorCode === 'ETIMEDOUT' ||
    providerMessage.includes('network') ||
    providerMessage.includes('timeout') ||
    combinedMessage.includes('fetch failed')
  ) {
    return 'Custom error: Network error connecting to the AI provider. Please check your Base URL and internet connection and try again.';
  }

  return 'Custom error: The AI provider request failed. Check your provider settings and try again.';
}

/** Wraps a plain-text provider stream so late failures become a safe text chunk. */
export function toSafeTextStream(stream: ReadableStream<string>): ReadableStream<Uint8Array> {
  const reader = stream.getReader();
  const encoder = new TextEncoder();

  let failed = false;

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (failed) {
        controller.close();
        return;
      }

      try {
        const { done, value } = await reader.read();

        if (done) {
          reader.releaseLock();
          controller.close();

          return;
        }

        controller.enqueue(encoder.encode(value));
      } catch {
        failed = true;
        logger.error('Streaming provider error');
        reader.releaseLock();
        controller.enqueue(
          encoder.encode('Custom error: The AI provider request failed. Check your provider settings and try again.'),
        );
        controller.close();
      }
    },
    async cancel(reason) {
      await reader.cancel(reason);
    },
  });
}

/** Returns a fixed client-safe token-limit response. */
export function toTokenLimitError(provider: string): ApiError {
  return new ApiError(
    'Token limit exceeded. Try reducing your request size or using a model with higher token limits.',
    {
      status: 400,
      code: 'token_limit_exceeded',
      isRetryable: false,
      provider,
    },
  );
}

function isTokenLimitText(text: string): boolean {
  return (
    /\bmax[_ -]?(?:output[_ -]?|completion[_ -]?)?tokens?\b/.test(text) ||
    /\btoken\s+limit\s+(?:exceeded|exceeds|reached)\b/.test(text) ||
    /\b(?:maximum|max)\s+context\s+length\b/.test(text) ||
    /\bcontext\s+length\b.{0,40}\b(?:exceed(?:ed|s)?|maximum|limit)\b/.test(text) ||
    /\btoo\s+many\s+tokens\b/.test(text) ||
    /\brequested\s+tokens\b.{0,40}\b(?:exceed(?:ed|s)?|maximum|limit)\b/.test(text)
  );
}

/** Identifies provider token-limit diagnostics without forwarding their text. */
export function isTokenLimitFailure(error: unknown): error is Error {
  if (!(error instanceof Error) || isTypedFailure(error)) {
    return false;
  }

  const message = error.message.toLowerCase();
  const responseDiag = getResponseErrorMessageForClassification(error);

  return isTokenLimitText(message) || (responseDiag.length > 0 && isTokenLimitText(responseDiag));
}

function isTypedFailure(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && 'status' in error;
}

/**
 * True when OpenRouter reports a 429 caused by a free model's shared upstream
 * pool rather than by the user's own quota. The payload is inspected only to
 * choose a better hint; none of it is forwarded to the client.
 */
function isUpstreamSharedPoolRateLimit(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('responseBody' in error)) {
    return false;
  }

  const { responseBody } = error as { responseBody?: unknown };

  if (typeof responseBody !== 'string') {
    return false;
  }

  try {
    const parsed = JSON.parse(responseBody);
    return parsed?.error?.metadata?.limit_source === 'upstream_provider_shared_pool';
  } catch {
    return false;
  }
}

/**
 * Builds the failure response for a caught error.
 *
 * Deliberately does not echo the raw error message for unexpected errors: a
 * thrown Error from deep inside the provider SDK can contain the request URL,
 * which for several providers embeds the key in a query string. Known ApiErrors
 * carry their own vetted message; anything else becomes a sanitized safe message.
 */
export function toApiErrorResponse(error: unknown, fallbackProvider = 'unknown'): Response {
  if (error instanceof ApiError) {
    return Response.json(
      {
        error: true,
        message: error.message,
        statusCode: error.status,
        isRetryable: error.isRetryable,
        provider: error.provider ?? fallbackProvider,
      } satisfies ApiErrorBody,
      { status: error.status, headers: { 'Content-Type': 'application/json' } },
    );
  }

  /*
   * Aborts surface as a generic 500 everywhere else, which makes a user pressing
   * "stop" look like a server fault. 499 is the conventional client-closed code
   * and is not retryable.
   */
  if (isAbortError(error)) {
    return Response.json(
      {
        error: true,
        message: 'Request cancelled.',
        statusCode: 499,
        isRetryable: false,
        provider: fallbackProvider,
      } satisfies ApiErrorBody,
      { status: 499, headers: { 'Content-Type': 'application/json' } },
    );
  }

  const normalized = getCombinedNormalizedMessage(error);
  const statusCode = getStreamErrorStatus(error);
  const errorCode = getErrorCode(error).toUpperCase();

  if (
    statusCode === 401 ||
    normalized.includes('missing api key') ||
    normalized.includes('missing configuration for') ||
    normalized.includes('unauthorized')
  ) {
    return Response.json(
      {
        error: true,
        message: 'Invalid or missing API key',
        statusCode: 401,
        isRetryable: false,
        provider: fallbackProvider,
      } satisfies ApiErrorBody,
      { status: 401, headers: { 'Content-Type': 'application/json' } },
    );
  }

  if (
    normalized.includes('missing api base url') ||
    normalized.includes('missing provider base url') ||
    normalized.includes('invalid provider base url') ||
    errorCode === 'ERR_INVALID_URL'
  ) {
    return Response.json(
      {
        error: true,
        message:
          'Missing or invalid provider Base URL. Please configure a valid http:// or https:// Base URL in Settings.',
        statusCode: 400,
        isRetryable: false,
        provider: fallbackProvider,
      } satisfies ApiErrorBody,
      { status: 400, headers: { 'Content-Type': 'application/json' } },
    );
  }

  if (
    normalized.includes('invalid aws bedrock configuration') ||
    normalized.includes('missing required aws credentials')
  ) {
    return Response.json(
      {
        error: true,
        message: 'Invalid AWS Bedrock credentials JSON. Provide region, accessKeyId, and secretAccessKey.',
        statusCode: 400,
        isRetryable: false,
        provider: fallbackProvider,
      } satisfies ApiErrorBody,
      { status: 400, headers: { 'Content-Type': 'application/json' } },
    );
  }

  if (normalized.includes('expected: id.secret') || normalized.includes('jwt token')) {
    return Response.json(
      {
        error: true,
        message: 'Invalid Z.ai API key format. Expected "id.secret".',
        statusCode: 400,
        isRetryable: false,
        provider: fallbackProvider,
      } satisfies ApiErrorBody,
      { status: 400, headers: { 'Content-Type': 'application/json' } },
    );
  }

  if (isTokenLimitFailure(error)) {
    const tokenErr = toTokenLimitError(fallbackProvider);
    return Response.json(
      {
        error: true,
        message: tokenErr.message,
        statusCode: tokenErr.status,
        isRetryable: tokenErr.isRetryable,
        provider: fallbackProvider,
      } satisfies ApiErrorBody,
      { status: tokenErr.status, headers: { 'Content-Type': 'application/json' } },
    );
  }

  if (NoOutputGeneratedError.isInstance(error)) {
    return Response.json(
      {
        error: true,
        message: 'The AI provider did not generate any output. Please retry or select a different model.',
        statusCode: 502,
        isRetryable: true,
        provider: fallbackProvider,
      } satisfies ApiErrorBody,
      { status: 502, headers: { 'Content-Type': 'application/json' } },
    );
  }

  if (
    ToolChoiceViolationError.isInstance(error) ||
    InvalidToolInputError.isInstance(error) ||
    NoSuchToolError.isInstance(error)
  ) {
    return Response.json(
      {
        error: true,
        message: 'The selected model returned an invalid tool response. Retry or select a different model.',
        statusCode: 502,
        isRetryable: true,
        provider: fallbackProvider,
      } satisfies ApiErrorBody,
      { status: 502, headers: { 'Content-Type': 'application/json' } },
    );
  }

  if (normalized.includes('no models found for provider')) {
    return Response.json(
      {
        error: true,
        message: 'No models were found for this provider. Ensure the server is running and reachable.',
        statusCode: 400,
        isRetryable: true,
        provider: fallbackProvider,
      } satisfies ApiErrorBody,
      { status: 400, headers: { 'Content-Type': 'application/json' } },
    );
  }

  if (
    (normalized.includes('provider ') && normalized.includes(' not found')) ||
    normalized.includes('no providers registered')
  ) {
    return Response.json(
      {
        error: true,
        message: 'The selected AI provider is unavailable or not configured.',
        statusCode: 400,
        isRetryable: false,
        provider: fallbackProvider,
      } satisfies ApiErrorBody,
      { status: 400, headers: { 'Content-Type': 'application/json' } },
    );
  }

  if (
    statusCode === 402 ||
    normalized.includes('insufficient_quota') ||
    normalized.includes('insufficient credits') ||
    normalized.includes('more credits') ||
    normalized.includes('payment required')
  ) {
    return Response.json(
      {
        error: true,
        message: 'Provider billing or credit quota exceeded. Check your provider account balance.',
        statusCode: 402,
        isRetryable: false,
        provider: fallbackProvider,
      } satisfies ApiErrorBody,
      { status: 402, headers: { 'Content-Type': 'application/json' } },
    );
  }

  if (statusCode === 403) {
    return Response.json(
      {
        error: true,
        message: 'The AI provider denied access (403 Forbidden). Check your API key and Base URL permissions.',
        statusCode: 403,
        isRetryable: false,
        provider: fallbackProvider,
      } satisfies ApiErrorBody,
      { status: 403, headers: { 'Content-Type': 'application/json' } },
    );
  }

  if (statusCode === 404 || normalized.includes('model_not_found') || normalized.includes('no endpoints found')) {
    return Response.json(
      {
        error: true,
        message: 'The selected model or provider endpoint was not found (404). Check the model ID and Base URL.',
        statusCode: 404,
        isRetryable: false,
        provider: fallbackProvider,
      } satisfies ApiErrorBody,
      { status: 404, headers: { 'Content-Type': 'application/json' } },
    );
  }

  if (statusCode === 429 || normalized.includes('rate limit')) {
    return Response.json(
      {
        error: true,
        message: 'API rate limit exceeded. Please wait and try again.',
        statusCode: 429,
        isRetryable: true,
        provider: fallbackProvider,
      } satisfies ApiErrorBody,
      { status: 429, headers: { 'Content-Type': 'application/json' } },
    );
  }

  if (
    (typeof error === 'object' &&
      error !== null &&
      'name' in error &&
      (error as { name?: unknown }).name === 'TimeoutError') ||
    errorCode === 'ETIMEDOUT' ||
    errorCode === 'ECONNABORTED' ||
    errorCode === 'UND_ERR_CONNECT_TIMEOUT' ||
    statusCode === 408 ||
    statusCode === 504 ||
    /timeout|timed\s*out/i.test(normalized)
  ) {
    return Response.json(
      {
        error: true,
        message: 'The AI provider timed out before responding. Please try again.',
        statusCode: 504,
        isRetryable: true,
        provider: fallbackProvider,
      } satisfies ApiErrorBody,
      { status: 504, headers: { 'Content-Type': 'application/json' } },
    );
  }

  if (
    errorCode === 'ECONNREFUSED' ||
    errorCode === 'ENOTFOUND' ||
    errorCode === 'EAI_AGAIN' ||
    errorCode === 'ECONNRESET' ||
    errorCode === 'ENOTCONN' ||
    errorCode === 'EPIPE' ||
    errorCode === 'EHOSTUNREACH' ||
    errorCode === 'ENETUNREACH' ||
    errorCode === 'UND_ERR_SOCKET' ||
    /econnrefused|econnreset|enotconn|fetch failed|failed to fetch|cannot connect to api|connection refused|unable to connect|network connection lost|socket hang up|network error/i.test(
      normalized,
    )
  ) {
    return Response.json(
      {
        error: true,
        message:
          'Could not connect to the AI provider server. Verify the Base URL and ensure the provider server is running and reachable.',
        statusCode: 502,
        isRetryable: true,
        provider: fallbackProvider,
      } satisfies ApiErrorBody,
      { status: 502, headers: { 'Content-Type': 'application/json' } },
    );
  }

  if (statusCode === 400) {
    return Response.json(
      {
        error: true,
        message: 'The AI provider rejected the request parameters (400). Check the selected model and settings.',
        statusCode: 400,
        isRetryable: false,
        provider: fallbackProvider,
      } satisfies ApiErrorBody,
      { status: 400, headers: { 'Content-Type': 'application/json' } },
    );
  }

  if (statusCode !== undefined && statusCode >= 500) {
    const mappedStatus = statusCode === 503 ? 503 : 502;

    return Response.json(
      {
        error: true,
        message: 'The AI provider encountered a temporary server error. Please try again or switch models.',
        statusCode: mappedStatus,
        isRetryable: true,
        provider: fallbackProvider,
      } satisfies ApiErrorBody,
      { status: mappedStatus, headers: { 'Content-Type': 'application/json' } },
    );
  }

  logger.error(
    `Unhandled route error (type=${getStreamErrorType(error, 'UnknownError')}, status=${statusCode ?? 'unknown'}, code=${errorCode || 'none'}, provider=${fallbackProvider})`,
  );

  return Response.json(
    {
      error: true,
      message: 'An unexpected error occurred',
      statusCode: 500,
      isRetryable: true,
      provider: fallbackProvider,
    } satisfies ApiErrorBody,
    { status: 500, headers: { 'Content-Type': 'application/json' } },
  );
}

export function isAbortError(error: unknown): boolean {
  if (error instanceof ApiError) {
    return error.code === 'client_closed_request';
  }

  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === 'AbortError'
  );
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${Math.round(bytes / (1024 * 1024))} MB`;
  }

  return `${Math.round(bytes / 1024)} KB`;
}
