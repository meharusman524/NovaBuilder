const CONTROL_TOKENS_REGEX =
  /<channel\|>|<\|channel>|<\|(?:channel|endoftext|im_end|im_start|eot_id|end|assistant|system|user|tool_call|\/tool_call)\|>|<\|start_header_id\|>[\s\S]*?<\|end_header_id\|>|<\|[a-zA-Z0-9_:-]+\|>/gi;

const PARTIAL_PREFIXES = ['<channel|>', '<|channel>', '<|'];

function getTrailingPartialPrefixLength(buffer: string): number {
  const lastLtIndex = buffer.lastIndexOf('<');

  if (lastLtIndex === -1) {
    return 0;
  }

  const tail = buffer.slice(lastLtIndex);

  if (tail.length > 48) {
    return 0;
  }

  // If the trailing fragment looks like an incomplete `<|...|>` or `<channel|>` token, hold it until the next chunk.
  if (tail === '<' || tail.startsWith('<|') || PARTIAL_PREFIXES.some((prefix) => prefix.startsWith(tail))) {
    return tail.length;
  }

  return 0;
}

/**
 * Strips raw LLM control tokens (e.g., `<channel|>`, `<|channel>`, `<|endoftext|>`, `<|im_end|>`)
 * from streamed or completed assistant responses without touching regular HTML/JSX tags.
 */
export function cleanModelTokens(text: string): string {
  if (!text) {
    return text;
  }

  return text.replace(CONTROL_TOKENS_REGEX, '');
}

/**
 * Stateful streaming cleaner that handles control tokens split across chunk boundaries.
 */
export function createStreamingTokenCleaner() {
  let pending = '';

  return {
    push(chunk: string): string {
      if (!chunk) {
        return '';
      }

      const combined = cleanModelTokens(pending + chunk);
      const holdLength = getTrailingPartialPrefixLength(combined);

      if (holdLength > 0) {
        pending = combined.slice(combined.length - holdLength);
        return combined.slice(0, combined.length - holdLength);
      }

      pending = '';

      return combined;
    },

    flush(): string {
      if (!pending) {
        return '';
      }

      const flushed = cleanModelTokens(pending);
      pending = '';

      return flushed;
    },
  };
}
