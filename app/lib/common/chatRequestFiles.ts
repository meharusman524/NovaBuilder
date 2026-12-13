import type { UIMessage } from 'ai';
import type { FileMap } from '~/lib/stores/files';

const IGNORED_PATH_SEGMENT_PATTERN =
  /(?:^|\/)(?:node_modules|\.git|dist|build|\.next|\.nuxt|\.svelte-kit|\.turbo|\.output|coverage|\.cache|\.parcel-cache|__pycache__|target|vendor|Pods|\.gradle)(?:\/|$)/i;

const LOCKFILE_PATTERN = /(?:^|\/)(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lock|bun\.lockb|Cargo\.lock)$/i;

const MAX_REQUEST_SINGLE_FILE_CHARS = 1_500_000;
const MAX_OLDER_TOOL_OUTPUT_CHARS = 24_000;

export function getChatRequestFiles(files: FileMap, nativeAgent: boolean): FileMap {
  if (!nativeAgent) {
    return files;
  }

  /*
   * The native agent reads project content through tools. The request still
   * supplies locked paths to the server prompt through the existing file map.
   */
  const lockedFiles: FileMap = {};

  for (const path of Object.keys(files)) {
    const entry = files[path];

    if (entry?.isLocked) {
      lockedFiles[path] = entry.type === 'file' ? { ...entry, content: '' } : entry;
    }
  }

  return lockedFiles;
}

export function compactChatRequestFiles(files: FileMap | undefined): FileMap | undefined {
  if (!files || typeof files !== 'object') {
    return undefined;
  }

  const compacted: FileMap = {};

  for (const [filePath, entry] of Object.entries(files)) {
    if (!entry) {
      continue;
    }

    if (IGNORED_PATH_SEGMENT_PATTERN.test(filePath) || LOCKFILE_PATTERN.test(filePath)) {
      continue;
    }

    if (entry.type === 'file') {
      if (entry.isBinary) {
        compacted[filePath] = { ...entry, content: '' };
        continue;
      }

      if (typeof entry.content === 'string' && entry.content.length > MAX_REQUEST_SINGLE_FILE_CHARS) {
        compacted[filePath] = {
          ...entry,
          content: `${entry.content.slice(0, 64_000)}\n/* [truncated large file for request budget] */`,
        };
        continue;
      }
    }

    compacted[filePath] = entry;
  }

  return compacted;
}

function stripLockfileActions(text: string): string {
  return text.replace(
    /<boltAction[^>]*filePath="(?:[^"]*\/)?(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lock|bun\.lockb|Cargo\.lock)"[^>]*>[\s\S]*?<\/boltAction>/gi,
    '',
  );
}

function summarizeImportedArtifactText(text: string): string {
  return text.replace(
    /<boltArtifact\b[^>]*\bid=["']imported-files["'][^>]*>([\s\S]*?)<\/boltArtifact>/gi,
    (_full, inner: string) => {
      const paths = [...inner.matchAll(/<boltAction\b[^>]*filePath=["']([^"']+)["'][^>]*>/gi)]
        .map((match) => match[1])
        .slice(0, 100);

      const summary = paths.length > 0 ? paths.join(', ') : 'workspace files';

      return `[Imported project files already loaded in workspace: ${summary}]`;
    },
  );
}

function trimToolPartOutput(part: unknown): unknown {
  if (!part || typeof part !== 'object') {
    return part;
  }

  const record = part as Record<string, unknown>;

  if (typeof record.type !== 'string' || (!record.type.startsWith('tool-') && record.type !== 'tool-invocation')) {
    return part;
  }

  const output = record.output;

  if (!output || typeof output !== 'object') {
    return part;
  }

  const outputObj = output as Record<string, unknown>;

  if (typeof outputObj.content === 'string' && outputObj.content.length > MAX_OLDER_TOOL_OUTPUT_CHARS) {
    return {
      ...record,
      output: {
        ...outputObj,
        content: `${outputObj.content.slice(0, MAX_OLDER_TOOL_OUTPUT_CHARS)}\n[earlier tool file output trimmed for payload size]`,
        truncated: true,
      },
    };
  }

  return part;
}

export function compactChatRequestMessages(messages: UIMessage[], hasProjectFiles: boolean): UIMessage[] {
  const total = messages.length;

  return messages.map((msg, index) => {
    const isHistorical = index < total - 2;
    const isOldToolTurn = index < total - 6;
    const hasParts = Array.isArray(msg.parts) && msg.parts.length > 0;

    const cleanText = (value: string) => {
      let cleaned = stripLockfileActions(value);

      if (isHistorical && hasProjectFiles) {
        cleaned = summarizeImportedArtifactText(cleaned);
      }

      return cleaned;
    };

    const nextParts = hasParts
      ? msg.parts.map((part) => {
          if (part?.type === 'text' && typeof part.text === 'string') {
            return { ...part, text: cleanText(part.text) };
          }

          if (isOldToolTurn) {
            return trimToolPartOutput(part);
          }

          return part;
        })
      : undefined;

    const nextMsg: Record<string, unknown> = {
      ...msg,
      ...(nextParts ? { parts: nextParts } : {}),
    };

    /*
     * Avoid sending full message text twice (once in `parts` and once in legacy `content`).
     * `prepareModelMessages` / `stream-text.ts` reconstructs text from `parts` when present.
     */
    if (hasParts) {
      delete nextMsg.content;
    } else if ('content' in msg && typeof (msg as { content?: unknown }).content === 'string') {
      nextMsg.content = cleanText((msg as { content: string }).content);
    }

    return nextMsg as unknown as UIMessage;
  });
}
