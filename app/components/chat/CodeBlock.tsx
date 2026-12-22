import { Check, Copy, FileCode2, RotateCcw, X } from 'lucide-react';
import { memo, useEffect, useState } from 'react';
import type { BundledLanguage } from 'shiki';
import styles from './CodeBlock.module.scss';
import { sanitizeCodeHtml } from '~/lib/security/sanitize';
import { workbenchStore } from '~/lib/stores/workbench';
import { classNames } from '~/utils/classNames';
import { WORK_DIR } from '~/utils/constants';
import { createScopedLogger } from '~/utils/logger';
import { highlightCode } from '~/utils/syntax-highlighter-client';

const logger = createScopedLogger('CodeBlock');

const SPECIAL_LANGUAGES = ['ansi', 'plaintext', 'plain', 'text', 'txt'];
type SpecialLanguage = (typeof SPECIAL_LANGUAGES)[number];

const isSpecialLanguage = (language: string): language is SpecialLanguage => SPECIAL_LANGUAGES.includes(language);

const DEFAULT_PATH_BY_LANGUAGE: Record<string, string> = {
  tsx: 'src/App.tsx',
  jsx: 'src/App.jsx',
  ts: 'src/index.ts',
  typescript: 'src/index.ts',
  js: 'src/index.js',
  javascript: 'src/index.js',
  css: 'src/index.css',
  scss: 'src/styles.scss',
  html: 'index.html',
  json: 'data.json',
  md: 'README.md',
  markdown: 'README.md',
  py: 'main.py',
  python: 'main.py',
};

const EXTENSIONS_BY_LANGUAGE: Record<string, string[]> = {
  tsx: ['.tsx'],
  jsx: ['.jsx'],
  ts: ['.ts', '.mts', '.cts'],
  typescript: ['.ts', '.mts', '.cts'],
  js: ['.js', '.mjs', '.cjs'],
  javascript: ['.js', '.mjs', '.cjs'],
  css: ['.css'],
  scss: ['.scss'],
  html: ['.html', '.htm'],
  json: ['.json'],
  md: ['.md', '.mdx'],
  markdown: ['.md', '.mdx'],
  py: ['.py'],
  python: ['.py'],
};

/**
 * Escapes HTML special characters to prevent XSS when rendering raw code
 * in the lightweight streaming fallback (no Shiki).
 */
function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function inferTargetFilePath(code: string, language: string, selectedFile?: string): string {
  const firstLines = code.split(/\r?\n/, 2);

  for (const line of firstLines) {
    const match = line
      .trim()
      .match(
        /^(?:\/\/|#|<!--|\/\*)\s*(?:file:?|filename:?|filepath:?)?\s*([./\w-]+\.[a-zA-Z0-9]+)(?:\s*-->|\s*\*\/)?$/i,
      );

    if (match?.[1]) {
      const candidate = match[1].replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');

      if (candidate.includes('/') || /^[a-z0-9_.-]+\.[a-z0-9]+$/i.test(candidate)) {
        return candidate;
      }
    }
  }

  const normalizedLang = language.toLowerCase();

  if (selectedFile) {
    const relativeSelected = selectedFile.startsWith(`${WORK_DIR}/`)
      ? selectedFile.slice(WORK_DIR.length + 1)
      : selectedFile.replace(/^\/+/, '');

    const allowedExtensions = EXTENSIONS_BY_LANGUAGE[normalizedLang];

    if (!allowedExtensions || allowedExtensions.some((ext) => relativeSelected.toLowerCase().endsWith(ext))) {
      return relativeSelected;
    }
  }

  return DEFAULT_PATH_BY_LANGUAGE[normalizedLang] ?? 'src/snippet.txt';
}

export function normalizeProjectTargetPath(rawPath: string): {
  fullPath?: string;
  relativePath?: string;
  error?: string;
} {
  const trimmed = rawPath.trim().replace(/\\/g, '/');

  if (!trimmed) {
    return { error: 'Enter a file path (for example: src/App.tsx).' };
  }

  const withoutWorkdir = trimmed.startsWith(`${WORK_DIR}/`) ? trimmed.slice(WORK_DIR.length + 1) : trimmed;
  const relativePath = withoutWorkdir.replace(/^\.\//, '').replace(/^\/+/, '');

  if (
    !relativePath ||
    relativePath.endsWith('/') ||
    relativePath.includes('\0') ||
    relativePath.includes(':') ||
    relativePath.split('/').some((part) => !part || part === '.' || part === '..')
  ) {
    return { error: 'Enter a valid relative project file path.' };
  }

  return {
    relativePath,
    fullPath: `${WORK_DIR}/${relativePath}`,
  };
}

interface CodeBlockProps {
  className?: string;
  code: string;
  language?: BundledLanguage | SpecialLanguage;
  theme?: 'light-plus' | 'dark-plus';
  disableCopy?: boolean;

  /**
   * When true, skip expensive Shiki tokenization and render a plain `<pre>`
   * with escaped HTML instead.  Full syntax highlighting runs once streaming
   * stops (i.e. `isStreaming` flips to false).
   */
  isStreaming?: boolean;
}

export const CodeBlock = memo(
  ({
    className,
    code,
    language = 'plaintext',
    theme = 'dark-plus',
    disableCopy = false,
    isStreaming = false,
  }: CodeBlockProps) => {
    const [html, setHTML] = useState<string | undefined>(undefined);
    const [copied, setCopied] = useState(false);
    const [showApply, setShowApply] = useState(false);
    const [targetPath, setTargetPath] = useState('');
    const [saving, setSaving] = useState(false);

    const [applyMessage, setApplyMessage] = useState<{
      type: 'success' | 'error';
      text: string;
      checkpointId?: string;
    } | null>(null);

    const [rollingBack, setRollingBack] = useState(false);

    const copyToClipboard = () => {
      if (copied) {
        return;
      }

      navigator.clipboard.writeText(code);

      setCopied(true);

      setTimeout(() => {
        setCopied(false);
      }, 2000);
    };

    const handleOpenApply = () => {
      setApplyMessage(null);
      setTargetPath(inferTargetFilePath(code, language, workbenchStore.selectedFile.get()));
      setShowApply(true);
    };

    const handleApplyToFile = async () => {
      const normalized = normalizeProjectTargetPath(targetPath);

      if (normalized.error || !normalized.fullPath || !normalized.relativePath) {
        setApplyMessage({ type: 'error', text: normalized.error ?? 'Invalid file path.' });
        return;
      }

      setSaving(true);
      setApplyMessage(null);

      try {
        let checkpointId: string | undefined;

        if (typeof workbenchStore.applyCodeBlockWithCheckpoint === 'function') {
          const result = await workbenchStore.applyCodeBlockWithCheckpoint(normalized.fullPath, code);
          checkpointId = result.checkpointId;
        } else {
          await workbenchStore.saveFileContent(normalized.fullPath, code);
        }

        workbenchStore.showWorkbench.set(true);
        workbenchStore.setSelectedFile(normalized.fullPath);
        setApplyMessage({ type: 'success', text: `Saved to ${normalized.relativePath}`, checkpointId });
        setShowApply(false);
      } catch (error) {
        setApplyMessage({
          type: 'error',
          text: error instanceof Error ? error.message : 'Failed to save file.',
        });
      } finally {
        setSaving(false);
      }
    };

    const handleUndoApply = async (checkpointId: string) => {
      setRollingBack(true);

      try {
        await workbenchStore.rollbackToCheckpoint(checkpointId);
        setApplyMessage({ type: 'success', text: 'Rolled back file change.' });
      } catch (error) {
        setApplyMessage({
          type: 'error',
          text: error instanceof Error ? error.message : 'Failed to roll back checkpoint.',
        });
      } finally {
        setRollingBack(false);
      }
    };

    useEffect(() => {
      /*
       * During active streaming the code string changes on every token.
       * Running Shiki's full tokenizer each time is O(code-length) per token —
       * the single biggest CPU bottleneck during streaming.  Instead we render
       * a lightweight escaped <pre> and defer highlighting until the stream
       * finishes.
       */
      if (isStreaming) {
        setHTML(
          `<pre class="shiki" style="background-color:var(--shiki-bg,#1e1e1e);color:var(--shiki-fg,#d4d4d4);padding:1em;border-radius:0.5em;overflow-x:auto"><code>${escapeHtml(code)}</code></pre>`,
        );
        return undefined;
      }

      if (isSpecialLanguage(language)) {
        setHTML(`<pre><code>${escapeHtml(code)}</code></pre>`);
        return undefined;
      }

      const effectiveLanguage: BundledLanguage = language;
      logger.trace(`Language = ${effectiveLanguage}`);

      let cancelled = false;

      highlightCode(code, effectiveLanguage, theme)
        .then((highlightedCode) => {
          if (!cancelled) {
            setHTML(highlightedCode);
          }
        })
        .catch((error: unknown) => {
          logger.error('Failed to highlight code', error);
        });

      return () => {
        cancelled = true;
      };
    }, [code, language, theme, isStreaming]);

    const canApply = !disableCopy && !isStreaming && code.trim().length > 0;

    return (
      <div className={classNames('text-left', className)}>
        {showApply && (
          <div className="mb-1.5 flex flex-wrap items-center gap-2 rounded-lg border border-purple-500/35 bg-[#120e24] px-2.5 py-2 text-xs text-gray-100 shadow-lg">
            <FileCode2 size={14} className="shrink-0 text-purple-300" />
            <input
              type="text"
              value={targetPath}
              onChange={(event) => {
                setTargetPath(event.target.value);
                setApplyMessage(null);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void handleApplyToFile();
                } else if (event.key === 'Escape') {
                  setShowApply(false);
                  setApplyMessage(null);
                }
              }}
              placeholder="src/App.tsx"
              aria-label="Target file path"
              className="min-w-[160px] flex-1 rounded-md border border-white/15 bg-black/40 px-2 py-1 text-xs text-white placeholder-gray-500 focus:border-purple-400 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void handleApplyToFile()}
              disabled={saving}
              className="inline-flex shrink-0 items-center gap-1 rounded-md bg-purple-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-purple-500 disabled:opacity-60 cursor-pointer"
            >
              <Check size={12} />
              <span>{saving ? 'Saving...' : 'Save to File'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowApply(false);
                setApplyMessage(null);
              }}
              aria-label="Cancel apply to file"
              className="inline-flex shrink-0 items-center justify-center rounded-md border border-white/10 bg-white/5 p-1 text-gray-300 hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <X size={12} />
            </button>
          </div>
        )}

        {applyMessage && (
          <div
            className={classNames(
              'mb-1.5 flex items-center justify-between gap-2 rounded-md border px-2.5 py-1 text-xs',
              applyMessage.type === 'success'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-red-500/30 bg-red-500/10 text-red-300',
            )}
          >
            <span>{applyMessage.text}</span>
            {applyMessage.checkpointId && (
              <button
                type="button"
                disabled={rollingBack}
                onClick={() => void handleUndoApply(applyMessage.checkpointId!)}
                className="inline-flex items-center gap-1 rounded border border-emerald-400/35 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-50 cursor-pointer"
              >
                <RotateCcw size={11} />
                <span>{rollingBack ? 'Undoing...' : 'Undo'}</span>
              </button>
            )}
          </div>
        )}

        <div className="relative group">
          <div
            className={classNames(
              styles.CopyButtonContainer,
              'bg-transparent absolute top-[10px] right-[10px] rounded-md z-10 text-xs transition-opacity',
              copied ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
            )}
          >
            {canApply && !showApply && (
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded-md border border-purple-400/35 bg-[#1b1536]/95 px-2 py-1 text-[11px] font-medium text-purple-100 hover:bg-purple-600 hover:text-white transition-colors cursor-pointer shadow-sm"
                title="Apply this code directly to a project file"
                onClick={handleOpenApply}
              >
                <FileCode2 size={13} />
                <span>Apply</span>
              </button>
            )}
            {!disableCopy && (
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded-md bg-accent-500 px-2 py-1 text-[11px] font-medium justify-center text-white transition-theme cursor-pointer shadow-sm"
                title={copied ? 'Copied' : 'Copy Code'}
                onClick={() => copyToClipboard()}
              >
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied && <span>Copied</span>}
              </button>
            )}
          </div>
          {html === undefined ? (
            <pre className="shiki">
              <code>{code}</code>
            </pre>
          ) : (
            <div dangerouslySetInnerHTML={{ __html: sanitizeCodeHtml(html) }} />
          )}
        </div>
      </div>
    );
  },

  // Optimization: Only re-render if props actually changed
  (prevProps, nextProps) => {
    return (
      prevProps.code === nextProps.code &&
      prevProps.language === nextProps.language &&
      prevProps.theme === nextProps.theme &&
      prevProps.className === nextProps.className &&
      prevProps.disableCopy === nextProps.disableCopy &&
      prevProps.isStreaming === nextProps.isStreaming
    );
  },
);
