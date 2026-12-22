import type { FileMap } from '~/lib/stores/files';
import type { ActionAlert } from '~/types/actions';
import { cleanStackTrace } from '~/utils/stacktrace';

export type PreviewErrorKind =
  | 'uncaught-exception'
  | 'unhandled-rejection'
  | 'console-error'
  | 'vite-overlay'
  | 'resource-error'
  | 'iframe-error'
  | 'server-build-error';

export interface PreviewErrorPayload {
  kind?: PreviewErrorKind;
  title?: string;
  message?: string;
  stack?: string;
  filename?: string;
  lineno?: number;
  colno?: number;
  pathname?: string;
  search?: string;
  hash?: string;
  port?: number;
  url?: string;
}

export interface NormalizedActionAlert extends ActionAlert {
  signature: string;
}

export interface ExtractedErrorFile {
  path: string;
  line?: number;
}

const MAX_ALERT_CONTENT_CHARS = 3500;
const MAX_DESCRIPTION_CHARS = 240;

const IGNORABLE_ERROR_PATTERNS = [
  /ResizeObserver loop limit exceeded/i,
  /ResizeObserver loop completed with undelivered notifications/i,
  /^\[vite\]\s*(?:connecting|connected)\.\.\.?$/i,
  /^\[HMR\]\s*Waiting for update signal/i,
  /(?:chrome|moz|safari|safari-web)-extension:\/\//i,
  /favicon\.ico.*(?:404|Failed to load)/i,
  /Download the React DevTools for a better development experience/i,
];

const DEV_SERVER_ERROR_MATCHERS: Array<{
  pattern: RegExp;
  title: string;
  source: 'preview' | 'terminal';
}> = [
  {
    pattern: /\[vite\]\s*(?:Internal server error|Pre-transform error|Error when evaluating SSR module):?\s*(.*)/i,
    title: 'Vite Build Error',
    source: 'preview',
  },
  {
    pattern: /Failed to resolve import\s+["']([^"']+)["']/i,
    title: 'Missing Import Error',
    source: 'preview',
  },
  {
    pattern: /(?:✘|X)\s*\[ERROR\]\s*(.+)/,
    title: 'Bundler Error',
    source: 'preview',
  },
  {
    pattern: /Transform failed with \d+ error/i,
    title: 'Transform Failed',
    source: 'preview',
  },
  {
    pattern: /Module not found:\s*(.*)/i,
    title: 'Module Not Found',
    source: 'preview',
  },
  {
    pattern: /Cannot find module\s+["']([^"']+)["']/i,
    title: 'Missing Module',
    source: 'terminal',
  },
  {
    pattern: /error TS\d{4,5}:\s*(.+)/,
    title: 'TypeScript Error',
    source: 'preview',
  },
  {
    pattern: /(?:SyntaxError|ReferenceError|TypeError|RangeError):\s*(.+)/,
    title: 'Runtime Error',
    source: 'preview',
  },
  {
    pattern: /(?:ERR_MODULE_NOT_FOUND|EADDRINUSE|ELIFECYCLE|ENOENT:\s*no such file)/i,
    title: 'Dev Server Error',
    source: 'terminal',
  },
];

export function stripAnsiAndOsc(input: string): string {
  return input
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    .replace(/\x1b\[[\?]?[0-9;]*[a-zA-Z]/g, '')
    .replace(/[\u001b\u009b][[()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u0000/g, '');
}

export function isIgnorablePreviewError(rawText: string): boolean {
  const trimmed = rawText.trim();

  if (!trimmed) {
    return true;
  }

  return IGNORABLE_ERROR_PATTERNS.some((pattern) => pattern.test(trimmed));
}

export function getActionAlertSignature(
  alert: Pick<ActionAlert, 'source' | 'title' | 'description' | 'content'>,
): string {
  return `${alert.source ?? 'terminal'}:${alert.title}:${alert.description}:${alert.content.slice(0, 240)}`;
}

function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) {
    return text;
  }

  return `${text.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

export function normalizePreviewErrorPayload(payload: PreviewErrorPayload): NormalizedActionAlert | null {
  const rawMessage = stripAnsiAndOsc(String(payload.message || '')).trim();
  const rawStack = cleanStackTrace(stripAnsiAndOsc(String(payload.stack || ''))).trim();
  const combinedCheck = `${rawMessage}\n${rawStack}`.trim();

  if (!combinedCheck || isIgnorablePreviewError(rawMessage) || isIgnorablePreviewError(combinedCheck)) {
    return null;
  }

  const defaultTitles: Record<PreviewErrorKind, string> = {
    'uncaught-exception': 'Uncaught Exception',
    'unhandled-rejection': 'Unhandled Promise Rejection',
    'console-error': 'Console Error',
    'vite-overlay': 'Vite Build Error',
    'resource-error': 'Asset Load Error',
    'iframe-error': 'Preview Load Error',
    'server-build-error': 'Dev Server Build Error',
  };

  const title = payload.title?.trim() || (payload.kind ? defaultTitles[payload.kind] : 'Preview Error');
  const firstLine = (rawMessage.split('\n')[0] || rawStack.split('\n')[0] || 'Unknown preview error').trim();
  const description = truncateText(firstLine, MAX_DESCRIPTION_CHARS);

  const locationParts: string[] = [];

  if (payload.pathname) {
    locationParts.push(`Location: ${payload.pathname}${payload.search || ''}${payload.hash || ''}`);
  } else if (payload.url) {
    locationParts.push(`URL: ${cleanStackTrace(payload.url)}`);
  }

  if (typeof payload.port === 'number') {
    locationParts.push(`Port: ${payload.port}`);
  }

  if (payload.filename) {
    const cleanedFile = cleanStackTrace(payload.filename);

    const lineCol =
      typeof payload.lineno === 'number' && payload.lineno > 0
        ? `:${payload.lineno}${typeof payload.colno === 'number' && payload.colno > 0 ? `:${payload.colno}` : ''}`
        : '';
    locationParts.push(`File: ${cleanedFile}${lineCol}`);
  }

  const detailSections: string[] = [];

  if (locationParts.length > 0) {
    detailSections.push(locationParts.join('\n'));
  }

  if (rawMessage && rawMessage !== firstLine) {
    detailSections.push(rawMessage);
  } else if (rawMessage) {
    detailSections.push(rawMessage);
  }

  if (rawStack && rawStack !== rawMessage) {
    detailSections.push(`Stack trace:\n${rawStack}`);
  }

  const content = truncateText(detailSections.join('\n\n').trim() || description, MAX_ALERT_CONTENT_CHARS);

  const alert: ActionAlert = {
    type: 'preview',
    title,
    description,
    content,
    source: 'preview',
  };

  return {
    ...alert,
    signature: getActionAlertSignature(alert),
  };
}

export function detectTerminalDevError(rawOutput: string): NormalizedActionAlert | null {
  const cleaned = cleanStackTrace(stripAnsiAndOsc(rawOutput)).trim();

  if (!cleaned) {
    return null;
  }

  const lines = cleaned.split('\n').map((line) => line.trimEnd());

  let matchIndex = -1;
  let matchedRule: (typeof DEV_SERVER_ERROR_MATCHERS)[number] | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();

    if (!line || isIgnorablePreviewError(line)) {
      continue;
    }

    for (const rule of DEV_SERVER_ERROR_MATCHERS) {
      if (rule.pattern.test(line)) {
        matchIndex = i;
        matchedRule = rule;
        break;
      }
    }

    if (matchedRule) {
      break;
    }
  }

  if (matchIndex === -1 || !matchedRule) {
    return null;
  }

  const errorWindow = lines
    .slice(matchIndex, Math.min(lines.length, matchIndex + 24))
    .join('\n')
    .trim();

  if (!errorWindow || isIgnorablePreviewError(errorWindow)) {
    return null;
  }

  const headline = lines[matchIndex].trim();
  const description = truncateText(headline, MAX_DESCRIPTION_CHARS);
  const content = truncateText(errorWindow, MAX_ALERT_CONTENT_CHARS);

  const alert: ActionAlert = {
    type: matchedRule.source === 'preview' ? 'preview' : 'error',
    title: matchedRule.title,
    description,
    content,
    source: matchedRule.source,
  };

  return {
    ...alert,
    signature: getActionAlertSignature(alert),
  };
}

function normalizeCandidatePath(rawPath: string): string {
  return rawPath
    .trim()
    .replace(/^file:\/\//i, '')
    .replace(/^https?:\/\/[^/]+\/(?:@fs\/)?/i, '')
    .replace(/^\/home\/project\//, '')
    .replace(/^\.\//, '')
    .replace(/[?#].*$/, '')
    .replace(/^\/+/, '');
}

export function extractFilePathsFromError(text: string, availablePaths: string[] = []): ExtractedErrorFile[] {
  const normalizedAvailable = new Map<string, string>();

  for (const fullPath of availablePaths) {
    const relative = normalizeCandidatePath(fullPath);

    if (relative) {
      normalizedAvailable.set(relative, fullPath);
    }
  }

  const candidateRegex =
    /(?:file:\/\/|https?:\/\/[^/\s]+\/|\/home\/project\/|\.\.?\/)?([A-Za-z0-9_@.-]+(?:\/[A-Za-z0-9_@.-]+)+\.(?:tsx|ts|jsx|js|mjs|cjs|css|scss|html|json|vue|svelte))(?:\?[^\s:)]*)?(?::(\d+))?(?::\d+)?/g;

  const found = new Map<string, ExtractedErrorFile>();

  let match: RegExpExecArray | null;

  while ((match = candidateRegex.exec(text)) !== null) {
    const rawCandidate = normalizeCandidatePath(match[1]);
    const parsedLine = match[2] ? Number(match[2]) : undefined;

    if (!rawCandidate || rawCandidate.startsWith('node_modules/') || rawCandidate.includes('/node_modules/')) {
      continue;
    }

    let resolvedPath = rawCandidate;

    if (normalizedAvailable.size > 0) {
      if (normalizedAvailable.has(rawCandidate)) {
        resolvedPath = normalizedAvailable.get(rawCandidate)!;
      } else {
        const suffixMatch = [...normalizedAvailable.entries()].find(
          ([rel]) => rel.endsWith(`/${rawCandidate}`) || rawCandidate.endsWith(`/${rel}`),
        );

        if (!suffixMatch) {
          continue;
        }

        resolvedPath = suffixMatch[1];
      }
    }

    if (!found.has(resolvedPath)) {
      found.set(resolvedPath, {
        path: resolvedPath,
        line: Number.isFinite(parsedLine) && parsedLine! > 0 ? parsedLine : undefined,
      });
    }

    if (found.size >= 4) {
      break;
    }
  }

  return [...found.values()];
}

function formatExcerpt(content: string, targetLine?: number): string {
  const lines = content.split('\n');

  if (lines.length <= 60 && content.length <= 2200) {
    return lines.map((line, index) => `${index + 1}: ${line}`).join('\n');
  }

  const center = targetLine ? Math.max(0, Math.min(lines.length - 1, targetLine - 1)) : 0;
  const start = targetLine ? Math.max(0, center - 20) : 0;
  const end = targetLine ? Math.min(lines.length, center + 21) : Math.min(lines.length, 55);

  return lines
    .slice(start, end)
    .map((line, offset) => `${start + offset + 1}: ${line}`)
    .join('\n');
}

export function buildAutoHealPrompt(alert: ActionAlert, filesMap?: FileMap): string {
  const isPreview = alert.source === 'preview';
  const fence = isPreview ? 'js' : 'sh';
  const cleanedContent = truncateText(cleanStackTrace(stripAnsiAndOsc(alert.content || '')), MAX_ALERT_CONTENT_CHARS);

  const sections: string[] = [
    `*Fix this ${isPreview ? 'preview' : 'terminal'} error*`,
    `Title: ${alert.title}`,
    `Error: ${alert.description}`,
    `\`\`\`${fence}\n${cleanedContent}\n\`\`\``,
  ];

  if (filesMap) {
    const textFilePaths = Object.entries(filesMap)
      .filter(([, entry]) => entry?.type === 'file' && !entry.isBinary)
      .map(([filePath]) => filePath);

    const affected = extractFilePathsFromError(`${alert.description}\n${cleanedContent}`, textFilePaths).slice(0, 3);

    if (affected.length > 0) {
      const snippets = affected
        .map((item) => {
          const entry = filesMap[item.path];

          if (entry?.type !== 'file') {
            return null;
          }

          const relPath = normalizeCandidatePath(item.path);
          const excerpt = formatExcerpt(entry.content, item.line);

          return `File: ${relPath}${item.line ? ` (around line ${item.line})` : ''}\n\`\`\`\n${excerpt}\n\`\`\``;
        })
        .filter((snippet): snippet is string => Boolean(snippet));

      if (snippets.length > 0) {
        sections.push(`Relevant project file context:\n${snippets.join('\n\n')}`);
      }
    }
  }

  sections.push(
    'Apply the fix directly to the project source files using <boltArtifact> and <boltAction type="file"> (do not only explain the fix in chat).',
  );

  return `${sections.join('\n')}\n`;
}
