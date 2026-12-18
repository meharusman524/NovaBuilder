const CONTROL_TOKENS_REGEX =
  /<channel\|>|<\|channel>|<\|(?:channel|endoftext|im_end|im_start|eot_id|end|assistant|system|user|tool_call|\/tool_call)\|>|<\|start_header_id\|>[\s\S]*?<\|end_header_id\|>|<\|[a-zA-Z0-9_:-]+\|>/gi;

const CHANNEL_THOUGHT_BLOCK_REGEX = /<\|channel>\s*thought\b[\s\S]*?(?:<channel\|>|$)/gi;
const LEADING_CHANNEL_THOUGHT_PREFIX_REGEX = /<channel\|>\s*thought\b/gi;
const THINK_BLOCK_REGEX = /<think>[\s\S]*?<\/think>/gi;
const UNCLOSED_THINK_REGEX = /<think>[\s\S]*$/gi;

const PARTIAL_PREFIXES = ['<channel|>', '<|channel>', '<|channel>thought', '<|', '<think>', '</think>'];

const LEFT_WORD_BOUNDARY_RE = /[\p{L}\p{N}_.!?,:;)"'`*]/u;
const RIGHT_WORD_BOUNDARY_RE = /[\p{L}\p{N}_#*`"(]/u;

function needsBoundarySpace(leftChar: string | undefined, rightChar: string | undefined): boolean {
  if (!leftChar || !rightChar) {
    return false;
  }

  return LEFT_WORD_BOUNDARY_RE.test(leftChar) && RIGHT_WORD_BOUNDARY_RE.test(rightChar);
}

function replaceWithBoundarySpace(text: string, regex: RegExp): string {
  return text.replace(regex, (...args) => {
    const match = args[0] as string;
    const offset = args[args.length - 2] as number;
    const full = args[args.length - 1] as string;
    const leftChar = offset > 0 ? full[offset - 1] : undefined;
    const rightChar = offset + match.length < full.length ? full[offset + match.length] : undefined;

    return needsBoundarySpace(leftChar, rightChar) ? ' ' : '';
  });
}

function stripCompleteBlocksAndTokens(text: string): string {
  if (!text) {
    return text;
  }

  let result = text;
  result = replaceWithBoundarySpace(result, /<\|channel>\s*thought\b[\s\S]*?<channel\|>/gi);
  result = replaceWithBoundarySpace(result, THINK_BLOCK_REGEX);
  result = replaceWithBoundarySpace(result, LEADING_CHANNEL_THOUGHT_PREFIX_REGEX);
  result = replaceWithBoundarySpace(result, CONTROL_TOKENS_REGEX);

  return result;
}

function getTrailingPartialPrefixLength(buffer: string): number {
  const lastLtIndex = buffer.lastIndexOf('<');

  if (lastLtIndex === -1) {
    return 0;
  }

  const tail = buffer.slice(lastLtIndex);

  if (tail.length > 48) {
    return 0;
  }

  const lowerTail = tail.toLowerCase();

  // If the trailing fragment looks like an incomplete control or <think> token, hold it until the next chunk.
  if (
    lowerTail === '<' ||
    lowerTail.startsWith('<|') ||
    PARTIAL_PREFIXES.some((prefix) => prefix.startsWith(lowerTail))
  ) {
    return tail.length;
  }

  return 0;
}

function findUnclosedReasoningStart(buffer: string): { index: number; tag: '<think>' | '<|channel>thought' } | null {
  const thinkMatch = /<think>/i.exec(buffer);
  const channelMatch = /<\|channel>\s*thought\b/i.exec(buffer);

  if (thinkMatch && (!channelMatch || thinkMatch.index <= channelMatch.index)) {
    return { index: thinkMatch.index, tag: '<think>' };
  }

  if (channelMatch) {
    return { index: channelMatch.index, tag: '<|channel>thought' };
  }

  return null;
}

/**
 * Strips raw LLM control tokens (e.g., `<channel|>`, `<|channel>`, `<|endoftext|>`, `<|im_end|>`)
 * as well as `<think>...</think>` blocks (including unclosed `<think>` spans) and
 * `<|channel>thought...<channel|>` reasoning blocks without merging adjacent words.
 */
export function cleanModelTokens(text: string): string {
  if (!text) {
    return text;
  }

  let result = text;
  result = replaceWithBoundarySpace(result, CHANNEL_THOUGHT_BLOCK_REGEX);
  result = replaceWithBoundarySpace(result, THINK_BLOCK_REGEX);
  result = replaceWithBoundarySpace(result, UNCLOSED_THINK_REGEX);
  result = replaceWithBoundarySpace(result, LEADING_CHANNEL_THOUGHT_PREFIX_REGEX);
  result = replaceWithBoundarySpace(result, CONTROL_TOKENS_REGEX);

  return result;
}

/**
 * Stateful streaming cleaner that handles control tokens and reasoning blocks split across chunk boundaries.
 */
export function createStreamingTokenCleaner() {
  let pending = '';
  let lastEmittedChar = '';
  let strippedSinceLastEmit = false;

  const finalizeEmission = (segment: string, wasStripped: boolean): string => {
    if (!segment) {
      if (wasStripped) {
        strippedSinceLastEmit = true;
      }

      return '';
    }

    let output = segment;

    if ((strippedSinceLastEmit || wasStripped) && needsBoundarySpace(lastEmittedChar, output[0])) {
      output = ` ${output}`;
    }

    lastEmittedChar = output[output.length - 1] || lastEmittedChar;
    strippedSinceLastEmit = false;

    return output;
  };

  return {
    push(chunk: string): string {
      if (!chunk) {
        return '';
      }

      const rawCombined = pending + chunk;
      const cleaned = stripCompleteBlocksAndTokens(rawCombined);

      const unclosed = findUnclosedReasoningStart(cleaned);

      if (unclosed) {
        const safeBefore = cleaned.slice(0, unclosed.index);
        const reasoningTail = cleaned.slice(unclosed.index);
        const safeTail = reasoningTail.slice(-16);

        pending = safeTail.startsWith(unclosed.tag) ? safeTail : `${unclosed.tag}${safeTail}`;
        strippedSinceLastEmit = true;

        return finalizeEmission(safeBefore, true);
      }

      const holdLength = getTrailingPartialPrefixLength(cleaned);
      const wasStripped = cleaned !== rawCombined;

      if (holdLength > 0) {
        pending = cleaned.slice(cleaned.length - holdLength);
        return finalizeEmission(cleaned.slice(0, cleaned.length - holdLength), wasStripped);
      }

      pending = '';

      return finalizeEmission(cleaned, wasStripped);
    },

    flush(): string {
      if (!pending) {
        strippedSinceLastEmit = false;
        return '';
      }

      const rawPending = pending;
      const flushed = cleanModelTokens(rawPending);
      pending = '';

      return finalizeEmission(flushed, flushed !== rawPending);
    },
  };
}
