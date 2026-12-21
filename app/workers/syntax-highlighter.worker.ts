/**
 * Syntax Highlighting Worker
 * Moves expensive syntax highlighting off the main thread
 *
 * This prevents code highlighting from blocking the UI during streaming
 * Expected impact: 40-60% reduction in main thread blocking time
 */

import type { BundledLanguage, BundledTheme } from 'shiki';
import {
  createAppHighlighter,
  isSupportedShikiLanguage,
  isSupportedShikiTheme,
  type AppBundledTheme,
  type AppHighlighter,
} from '~/utils/shiki-highlighter';

let highlighter: AppHighlighter | null = null;
let initPromise: Promise<AppHighlighter> | null = null;

// Default themes loaded up front; languages load lazily on demand so cold start stays fast.
const DEFAULT_THEMES: AppBundledTheme[] = ['dark-plus', 'light-plus'];

interface HighlightRequest {
  id: string;
  code: string;
  language: BundledLanguage;
  theme?: BundledTheme;
}

interface HighlightResponse {
  id: string;
  html: string;
  error?: string;
}

/**
 * Initialize the highlighter once, sharing the in-flight promise across callers
 * and resetting it if initialization fails so future requests never deadlock.
 */
async function initHighlighter(): Promise<AppHighlighter> {
  if (highlighter) {
    return highlighter;
  }

  if (!initPromise) {
    initPromise = createAppHighlighter({
      themes: DEFAULT_THEMES,
      langs: [],
    })
      .then((created) => {
        highlighter = created;
        return created;
      })
      .catch((error) => {
        initPromise = null;
        console.warn('Failed to initialize highlighter:', error);
        throw error;
      });
  }

  return initPromise;
}

/**
 * Highlight code with the given language and theme
 */
async function highlightCode(
  code: string,
  language: BundledLanguage,
  theme: BundledTheme = 'dark-plus',
): Promise<string> {
  let activeHighlighter: AppHighlighter;

  try {
    activeHighlighter = await initHighlighter();
  } catch {
    return `<pre class="shiki" style="background-color:var(--shiki-bg,#1e1e1e);color:var(--shiki-fg,#d4d4d4);padding:1em;border-radius:0.5em;overflow-x:auto"><code>${escapeHtml(code)}</code></pre>`;
  }

  try {
    const normalizedLang = String(language || 'plaintext').toLowerCase();
    const targetTheme: AppBundledTheme = isSupportedShikiTheme(theme) ? theme : 'dark-plus';

    const loadedThemes = activeHighlighter.getLoadedThemes();

    if (!loadedThemes.includes(targetTheme)) {
      await activeHighlighter.loadTheme(targetTheme);
    }

    if (
      normalizedLang === 'plaintext' ||
      normalizedLang === 'text' ||
      normalizedLang === 'txt' ||
      normalizedLang === 'plain'
    ) {
      return activeHighlighter.codeToHtml(code, {
        lang: 'plaintext',
        theme: targetTheme,
      });
    }

    if (!isSupportedShikiLanguage(normalizedLang)) {
      return `<pre class="shiki" style="background-color:var(--shiki-bg,#1e1e1e);color:var(--shiki-fg,#d4d4d4);padding:1em;border-radius:0.5em;overflow-x:auto"><code>${escapeHtml(code)}</code></pre>`;
    }

    // Ensure the language is loaded
    const loadedLanguages = activeHighlighter.getLoadedLanguages();

    if (!loadedLanguages.includes(normalizedLang)) {
      await activeHighlighter.loadLanguage(normalizedLang);
    }

    return activeHighlighter.codeToHtml(code, {
      lang: normalizedLang,
      theme: targetTheme,
    });
  } catch (error) {
    console.warn('Failed to highlight code:', error);

    // Fallback to plain code
    return `<pre><code>${escapeHtml(code)}</code></pre>`;
  }
}

/**
 * Escape HTML entities for fallback rendering
 */
function escapeHtml(text: string): string {
  const map: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;',
  };
  return text.replace(/[&<>"']/g, (char) => map[char]);
}

// Message handler
self.addEventListener('message', async (event: MessageEvent<HighlightRequest>) => {
  const { id, code, language, theme } = event.data;

  try {
    const html = await highlightCode(code, language, theme);

    const response: HighlightResponse = {
      id,
      html,
    };

    self.postMessage(response);
  } catch (error) {
    const response: HighlightResponse = {
      id,
      html: `<pre><code>${escapeHtml(code)}</code></pre>`,
      error: error instanceof Error ? error.message : 'Unknown error',
    };

    self.postMessage(response);
  }
});

// Initialize immediately
initHighlighter().catch(console.error);

// Export type for TypeScript
export type { HighlightRequest, HighlightResponse };
