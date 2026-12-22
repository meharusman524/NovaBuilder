import { StreamingMessageParser, type StreamingMessageParserOptions } from './message-parser';
import { normalizeTextToolCalls, type TextFileWrite } from './text-tool-calls';
import { createScopedLogger } from '~/utils/logger';

const logger = createScopedLogger('EnhancedMessageParser');

/**
 * Enhanced message parser that detects code blocks and file patterns
 * even when AI models don't wrap them in proper artifact tags.
 * Fixes issue #1797 where code outputs to chat instead of files.
 */
export class EnhancedStreamingMessageParser extends StreamingMessageParser {
  private _processedCodeBlocks = new Map<string, Map<string, string>>();
  private _toolCallArtifacts = new Map<string, Map<string, string>>();
  private _lastWrappedInput = new Map<string, string>();
  private _lastEmittedOutput = new Map<string, string>();
  private _firedEvents = new Map<string, Set<string>>();
  private _artifactCounter = 0;

  // Optimized command pattern lookup
  private _commandPatternMap = new Map<string, RegExp>([
    ['npm', /^(npm|yarn|pnpm)\s+(install|run|start|build|dev|test|init|create|add|remove)/],
    ['git', /^(git)\s+(add|commit|push|pull|clone|status|checkout|branch|merge|rebase|init|remote|fetch|log)/],
    ['docker', /^(docker|docker-compose)\s+/],
    ['build', /^(make|cmake|gradle|mvn|cargo|go)\s+/],
    ['network', /^(curl|wget|ping|ssh|scp|rsync)\s+/],
    ['webcontainer', /^(cat|chmod|cp|echo|hostname|kill|ln|ls|mkdir|mv|ps|pwd|rm|rmdir|xxd)\s*/],
    ['webcontainer-extended', /^(alias|cd|clear|env|false|getconf|head|sort|tail|touch|true|uptime|which)\s*/],
    ['interpreters', /^(node|python|python3|java|go|rust|ruby|php|perl)\s+/],
    ['text-processing', /^(grep|sed|awk|cut|tr|sort|uniq|wc|diff)\s+/],
    ['archive', /^(tar|zip|unzip|gzip|gunzip)\s+/],
    ['process', /^(ps|top|htop|kill|killall|jobs|nohup)\s*/],
    ['system', /^(df|du|free|uname|whoami|id|groups|date|uptime)\s*/],
  ]);

  constructor(options: StreamingMessageParserOptions = {}) {
    const firedEvents = new Map<string, Set<string>>();
    const originalCallbacks = options.callbacks;

    const recordOnce = (messageId: string, eventKey: string): boolean => {
      let seen = firedEvents.get(messageId);

      if (!seen) {
        seen = new Set();
        firedEvents.set(messageId, seen);
      }

      if (seen.has(eventKey)) {
        return false;
      }

      seen.add(eventKey);

      return true;
    };

    const guardedCallbacks = originalCallbacks
      ? {
          onArtifactOpen: originalCallbacks.onArtifactOpen
            ? (data: Parameters<NonNullable<typeof originalCallbacks.onArtifactOpen>>[0]) => {
                if (recordOnce(data.messageId, `artifactOpen:${data.artifactId ?? data.id}`)) {
                  originalCallbacks.onArtifactOpen!(data);
                }
              }
            : undefined,
          onArtifactClose: originalCallbacks.onArtifactClose
            ? (data: Parameters<NonNullable<typeof originalCallbacks.onArtifactClose>>[0]) => {
                if (recordOnce(data.messageId, `artifactClose:${data.artifactId ?? data.id}`)) {
                  originalCallbacks.onArtifactClose!(data);
                }
              }
            : undefined,
          onActionOpen: originalCallbacks.onActionOpen
            ? (data: Parameters<NonNullable<typeof originalCallbacks.onActionOpen>>[0]) => {
                if (recordOnce(data.messageId, `actionOpen:${data.artifactId}:${data.actionId}`)) {
                  originalCallbacks.onActionOpen!(data);
                }
              }
            : undefined,
          onActionStream: originalCallbacks.onActionStream,
          onActionClose: originalCallbacks.onActionClose
            ? (data: Parameters<NonNullable<typeof originalCallbacks.onActionClose>>[0]) => {
                if (recordOnce(data.messageId, `actionClose:${data.artifactId}:${data.actionId}`)) {
                  originalCallbacks.onActionClose!(data);
                }
              }
            : undefined,
        }
      : undefined;

    super({ ...options, callbacks: guardedCallbacks });
    this._firedEvents = firedEvents;
  }

  parse(messageId: string, input: string, isFinal = false): string {
    let normalizedInput = this._normalizeToolCallText(messageId, input, isFinal);
    normalizedInput = this._wrapBareActionsAndFileTags(messageId, normalizedInput, isFinal);

    if (isFinal) {
      normalizedInput = this._closeTruncatedOutput(normalizedInput);
    }

    /*
     * Wrap stray fenced code blocks even if the message already contains a boltArtifact,
     * without touching anything inside existing <boltArtifact>...</boltArtifact> blocks.
     */
    let enhancedInput = this._hasDetectedArtifacts(normalizedInput)
      ? this._wrapCodeBlocksOutsideArtifacts(messageId, normalizedInput)
      : this._detectAndWrapCodeBlocks(messageId, normalizedInput);

    if (isFinal) {
      enhancedInput = this._closeTruncatedOutput(enhancedInput);
    }

    if (enhancedInput === normalizedInput && enhancedInput === input) {
      const output = super.parse(messageId, normalizedInput);
      this._lastEmittedOutput.set(messageId, (this._lastEmittedOutput.get(messageId) || '') + output);

      return output;
    }

    const previousWrapped = this._lastWrappedInput.get(messageId);

    if (previousWrapped !== undefined && enhancedInput.startsWith(previousWrapped)) {
      const output = super.parse(messageId, enhancedInput);
      this._lastWrappedInput.set(messageId, enhancedInput);
      this._lastEmittedOutput.set(messageId, (this._lastEmittedOutput.get(messageId) || '') + output);

      return output;
    }

    /*
     * Only reset THIS message when a streaming code fence closes into a wrapped
     * artifact, rather than calling this.reset() and wiping every other message
     * in the chat.
     */
    const prevOutput = this._lastEmittedOutput.get(messageId) || '';

    if (prevOutput.length > 0) {
      this.resetMessage(messageId);
    }

    const fullOutput = super.parse(messageId, enhancedInput);
    this._lastWrappedInput.set(messageId, enhancedInput);
    this._lastEmittedOutput.set(messageId, fullOutput);

    if (!prevOutput) {
      return fullOutput;
    }

    if (fullOutput.startsWith(prevOutput)) {
      return fullOutput.slice(prevOutput.length);
    }

    let commonPrefixLength = 0;

    const minLength = Math.min(prevOutput.length, fullOutput.length);

    while (commonPrefixLength < minLength && prevOutput[commonPrefixLength] === fullOutput[commonPrefixLength]) {
      commonPrefixLength++;
    }

    return fullOutput.slice(commonPrefixLength);
  }

  private _normalizeToolCallText(messageId: string, input: string, isFinal: boolean): string {
    return normalizeTextToolCalls(input, isFinal, (cacheKey, writes) => {
      let artifactsByCall = this._toolCallArtifacts.get(messageId);

      if (!artifactsByCall) {
        artifactsByCall = new Map();
        this._toolCallArtifacts.set(messageId, artifactsByCall);
      }

      let artifacts = artifactsByCall.get(cacheKey);

      if (!artifacts) {
        artifacts = writes.map((write) => this._writeCallAsArtifact(messageId, write)).join('');
        artifactsByCall.set(cacheKey, artifacts);
      }

      return artifacts;
    });
  }

  private _writeCallAsArtifact(messageId: string, write: TextFileWrite): string {
    const artifactId = `tool-write-${messageId}-${this._artifactCounter++}`;
    const title = write.filePath.split('/').pop() || 'File';
    const safeContent = write.content.replace(/<\/(boltAction|boltArtifact)\b/gi, '&lt;/$1');

    return `<boltArtifact id="${artifactId}" title="${title}" type="bundled"><boltAction type="file" filePath="${write.filePath}">${safeContent}</boltAction></boltArtifact>`;
  }

  private _wrapBareActionsAndFileTags(messageId: string, input: string, isFinal: boolean): string {
    if (!input.includes('<boltAction') && !input.includes('<file ') && !input.includes('<write_file')) {
      return input;
    }

    const transformOutside = (segment: string): string => {
      let updated = segment;

      // Wrap standalone <file path="...">...</file> or <write_file path="...">...</write_file>
      updated = updated.replace(
        /<(?:file|write_file)\b[^>]*(?:filePath|path)=["']([^"']+)["'][^>]*>([\s\S]*?)<\/(?:file|write_file)>/gi,
        (match, rawPath, body) => {
          const normalized = this._normalizeFilePath(rawPath);

          if (!this._isValidFilePath(normalized)) {
            return match;
          }

          const artifactId = `file-tag-${messageId}-${this._artifactCounter++}`;

          return this._wrapInArtifact(artifactId, normalized, String(body).replace(/^\r?\n/, ''));
        },
      );

      // Wrap bare <boltAction ...>...</boltAction> tags emitted without an outer <boltArtifact>
      const bareActionPattern = isFinal
        ? /(<boltAction\b[^>]*>[\s\S]*?(?:<\/boltAction>|$))/gi
        : /(<boltAction\b[^>]*>[\s\S]*?<\/boltAction>)/gi;

      updated = updated.replace(bareActionPattern, (actionMatch) => {
        const closedAction = actionMatch.endsWith('</boltAction>') ? actionMatch : `${actionMatch}\n</boltAction>`;
        const filePathMatch = closedAction.match(/\b(?:filePath|path)=["']([^"']+)["']/i);
        const title = filePathMatch?.[1]?.split('/').pop() || 'Project Update';
        const artifactId = `bare-action-${messageId}-${this._artifactCounter++}`;

        return `<boltArtifact id="${artifactId}" title="${title}" type="bundled">\n${closedAction}\n</boltArtifact>`;
      });

      return updated;
    };

    const parts: string[] = [];
    const artifactRegex = /<boltArtifact\b[\s\S]*?(?:<\/boltArtifact>|$)/gi;

    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = artifactRegex.exec(input)) !== null) {
      parts.push(transformOutside(input.slice(lastIndex, match.index)));
      parts.push(match[0]);
      lastIndex = match.index + match[0].length;
    }

    parts.push(transformOutside(input.slice(lastIndex)));

    return parts.join('');
  }

  private _closeTruncatedOutput(input: string): string {
    let closed = input;

    // Close an unclosed trailing code fence when preceded by text outside an open boltArtifact
    if (!this._hasUnclosedArtifact(closed)) {
      const fenceLines = closed.match(/^```/gm);

      if (fenceLines && fenceLines.length % 2 === 1) {
        closed = `${closed}\n\`\`\``;
      }

      return closed;
    }

    const lastArtifactOpen = closed.lastIndexOf('<boltArtifact');
    const lastArtifactClose = closed.lastIndexOf('</boltArtifact>');

    if (lastArtifactOpen > lastArtifactClose) {
      const openTagClose = closed.indexOf('>', lastArtifactOpen);

      if (openTagClose !== -1) {
        const tail = closed.slice(openTagClose + 1);
        const lastActionOpen = tail.lastIndexOf('<boltAction');
        const lastActionClose = tail.lastIndexOf('</boltAction>');

        if (lastActionOpen > lastActionClose && tail.indexOf('>', lastActionOpen) !== -1) {
          closed = `${closed}\n</boltAction>`;
        }

        closed = `${closed}\n</boltArtifact>`;
      }
    }

    return closed;
  }

  private _hasUnclosedArtifact(input: string): boolean {
    const lastOpen = input.lastIndexOf('<boltArtifact');

    if (lastOpen === -1) {
      return false;
    }

    return lastOpen > input.lastIndexOf('</boltArtifact>');
  }

  private _hasDetectedArtifacts(input: string): boolean {
    return input.includes('<boltArtifact') || input.includes('</boltArtifact>');
  }

  private _wrapCodeBlocksOutsideArtifacts(messageId: string, input: string): string {
    const parts: string[] = [];
    const artifactRegex = /<boltArtifact\b[\s\S]*?(?:<\/boltArtifact>|$)/gi;

    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = artifactRegex.exec(input)) !== null) {
      const before = input.slice(lastIndex, match.index);

      if (before.includes('```')) {
        parts.push(this._detectAndWrapCodeBlocks(messageId, before));
      } else {
        parts.push(before);
      }

      // Preserve existing artifact verbatim.
      parts.push(match[0]);
      lastIndex = match.index + match[0].length;
    }

    const trailing = input.slice(lastIndex);

    if (trailing.includes('```')) {
      parts.push(this._detectAndWrapCodeBlocks(messageId, trailing));
    } else {
      parts.push(trailing);
    }

    return parts.join('');
  }

  private _detectAndWrapCodeBlocks(messageId: string, input: string): string {
    // Initialize processed blocks map for this message if not exists
    if (!this._processedCodeBlocks.has(messageId)) {
      this._processedCodeBlocks.set(messageId, new Map());
    }

    const processed = this._processedCodeBlocks.get(messageId)!;

    let enhanced = input;

    // First, detect and handle shell commands separately
    enhanced = this._detectAndWrapShellCommands(messageId, enhanced, processed);

    // Optimized regex patterns with better performance
    const patterns = [
      // Pattern 0: Fence info string contains file path on the same line (e.g. ```tsx title="src/App.tsx", ```tsx:src/App.tsx, ```tsx src/App.tsx)
      {
        regex:
          /```([a-zA-Z0-9_+-]*)(?:[ \t]+(?:title|file|filename|path)=["']?([\/\w\-\.]+\.\w+)["']?|[ \t]*:[ \t]*([\/\w\-\.]+\.\w+)|[ \t]+([\/\w\-\.]+\.\w+))[^\r\n]*\r?\n([\s\S]*?)```/gi,
        type: 'fence_filename',
      },

      // Pattern 1: File path (optionally with File:/Path: label, heading, bold, backticks, or list bullet) followed by code block
      {
        regex:
          /(?:^|\r?\n)\s*(?:#{1,6}\s+|(?:[-*]|\d+\.)\s+|\*\*|\*)*(?:(?:file|filename|filepath|path)\s*[:=-](?:\*\*|\*)*\s*)?(?:\*\*|\*)*[`'"]*([\/\w\-\.]+\.\w+)[`'"]*(?:\*\*|\*)?:?\s*(?:\r?\n)+(?:[^\r\n`]{0,80}:\s*(?:\r?\n)+)?```(\w*)\r?\n([\s\S]*?)```/gim,
        type: 'file_path',
      },

      // Pattern 2: Explicit file creation mentions (including markdown heading/bold/numbered prefixes)
      {
        regex:
          /(?:^|\r?\n)\s*(?:#{1,6}\s+|(?:[-*]|\d+\.)\s+|\*\*|\*)*(?:create|update|modify|edit|write|add|generate|save\s+as|save\s+to|here'?s?|file:?)\s+(?:a\s+)?(?:new\s+)?(?:file\s+)?(?:called\s+)?[`'"]*([\/\w\-\.]+\.\w+)[`'"]*(?:\*\*|\*)?:?\s*\r?\n+```(\w*)\r?\n([\s\S]*?)```/gim,
        type: 'explicit_create',
      },

      // Pattern 3: Code blocks with filename comments (e.g. // file: src/App.tsx, // src/App.tsx, <!-- index.html -->)
      {
        regex:
          /```(\w*)\r?\n(?:\/\/|#|<!--|\/\*)\s*(?:file:?|filename:?|filepath:?)?\s*([\/\w\-\.]+\.\w+)(?:\s*-->|\s*\*\/)?[^\r\n]*\r?\n([\s\S]*?)```/gi,
        type: 'comment_filename',
      },

      // Pattern 4: Code block with "in <filename>" context
      {
        regex: /(?:in|for|update)\s+[`'"]*([\/\w\-\.]+\.\w+)[`'"]*:?\s*\r?\n+```(\w*)\r?\n([\s\S]*?)```/gi,
        type: 'in_filename',
      },

      // Pattern 5: Structured files (package.json, HTML documents, standalone components)
      {
        regex:
          /```(json|jsx?|tsx?|html?|vue|svelte)\r?\n(\{[\s\S]*?"(?:name|version|scripts|dependencies|devDependencies)"[\s\S]*?\}|(?:<!DOCTYPE\s+html[^>]*>\s*)?<\w+[^>]*>[\s\S]*?<\/\w+>[\s\S]*?)\s*```/gi,
        type: 'structured_file',
      },
    ];

    // Process each pattern in order of likelihood
    for (const pattern of patterns) {
      enhanced = enhanced.replace(pattern.regex, (match, ...args) => {
        // Reuse cached wrapped artifact if already processed so repeated passes stay stable
        const blockHash = this._hashBlock(match);
        const cachedWrap = processed.get(blockHash);

        if (cachedWrap !== undefined) {
          return cachedWrap;
        }

        let filePath: string;
        let language: string;
        let content: string;

        // Extract based on pattern type
        if (pattern.type === 'fence_filename') {
          language = args[0];
          filePath = args[1] || args[2] || args[3];
          content = args[4];
        } else if (pattern.type === 'comment_filename') {
          [language, filePath, content] = args;

          // Guard bare comment lines (without explicit file:/filename:) so random URLs/comments don't become files.
          const hasExplicitPrefix = /(?:file|filename|filepath)\s*[:=-]/i.test(match.split(/\r?\n/, 2)[1] || '');

          const isKnownProjectFile =
            filePath.includes('/') ||
            /^(?:index\.html|package\.json|tsconfig\.json|vite\.config\.\w+|tailwind\.config\.\w+|postcss\.config\.\w+|app\.(?:tsx|jsx|ts|js)|main\.(?:tsx|jsx|ts|js)|styles?\.(?:css|scss))$/i.test(
              filePath,
            );

          if (!hasExplicitPrefix && !isKnownProjectFile) {
            return match;
          }
        } else if (pattern.type === 'structured_file') {
          language = String(args[0] || '').toLowerCase();
          content = args[1];

          if (this._hasExampleOnlyContext(enhanced, match, content)) {
            return match;
          }

          filePath = this._inferFileNameFromContent(content, language);
        } else {
          // file_path, explicit_create, in_filename patterns
          [filePath, language, content] = args;
        }

        // Check if this should be treated as a shell command instead of a file
        if (this._isShellCommand(content, language)) {
          const shellWrapped = this._wrapInShellAction(content, messageId);
          processed.set(blockHash, shellWrapped);
          logger.debug(`Auto-wrapped code block as shell command instead of file`);

          return shellWrapped;
        }

        // Clean up the file path
        filePath = this._normalizeFilePath(filePath);

        // Validate file path
        if (!this._isValidFilePath(filePath)) {
          return match; // Return original if invalid
        }

        // Check if there's proper context for file creation
        if (!this._hasFileContext(enhanced, match)) {
          // If no clear file context, skip unless it's an explicit file pattern
          const isExplicitFilePattern =
            pattern.type === 'fence_filename' ||
            pattern.type === 'explicit_create' ||
            pattern.type === 'comment_filename' ||
            pattern.type === 'file_path' ||
            (pattern.type === 'structured_file' && (filePath === '/package.json' || filePath === '/index.html'));

          if (!isExplicitFilePattern) {
            return match; // Return original if no context
          }
        }

        // Generate artifact wrapper
        const artifactId = `artifact-${messageId}-${this._artifactCounter++}`;
        const wrapped = this._wrapInArtifact(artifactId, filePath, content);
        processed.set(blockHash, wrapped);

        logger.debug(`Auto-wrapped code block as file: ${filePath}`);

        return wrapped;
      });
    }

    // Also detect standalone file operations without code blocks
    const fileOperationPattern =
      /(?:create|write|save|generate)\s+(?:a\s+)?(?:new\s+)?file\s+(?:at\s+)?[`'"]*([\/\w\-\.]+\.\w+)[`'"]*\s+with\s+(?:the\s+)?(?:following\s+)?content:?\s*\n([\s\S]+?)(?=\n\n|\n(?:create|write|save|generate|now|next|then|finally)|$)/gi;

    enhanced = enhanced.replace(fileOperationPattern, (match, filePath, content) => {
      const blockHash = this._hashBlock(match);
      const cachedWrap = processed.get(blockHash);

      if (cachedWrap !== undefined) {
        return cachedWrap;
      }

      filePath = this._normalizeFilePath(filePath);

      if (!this._isValidFilePath(filePath)) {
        return match;
      }

      const artifactId = `artifact-${messageId}-${this._artifactCounter++}`;

      // Clean content - remove leading/trailing whitespace but preserve indentation
      content = content.trim();

      const wrapped = this._wrapInArtifact(artifactId, filePath, content);
      processed.set(blockHash, wrapped);
      logger.debug(`Auto-wrapped file operation: ${filePath}`);

      return wrapped;
    });

    return enhanced;
  }

  private _wrapInArtifact(artifactId: string, filePath: string, content: string): string {
    const title = filePath.split('/').pop() || 'File';

    return `<boltArtifact id="${artifactId}" title="${title}" type="bundled">
<boltAction type="file" filePath="${filePath}">
${content}
</boltAction>
</boltArtifact>`;
  }

  private _wrapInShellAction(content: string, messageId: string): string {
    const artifactId = `artifact-${messageId}-${this._artifactCounter++}`;

    return `<boltArtifact id="${artifactId}" title="Shell Command" type="shell">
<boltAction type="shell">
${content.trim()}
</boltAction>
</boltArtifact>`;
  }

  private _normalizeFilePath(filePath: string): string {
    // Remove quotes, backticks, and clean up
    filePath = filePath.replace(/[`'"]/g, '').trim();

    // Ensure forward slashes
    filePath = filePath.replace(/\\/g, '/');

    // Remove leading ./ if present
    if (filePath.startsWith('./')) {
      filePath = filePath.substring(2);
    }

    // Add leading slash if missing and not a relative path
    if (!filePath.startsWith('/') && !filePath.startsWith('.')) {
      filePath = '/' + filePath;
    }

    return filePath;
  }

  private _isValidFilePath(filePath: string): boolean {
    // Check for valid non-numeric file extension
    const extMatch = filePath.match(/\.([a-zA-Z][a-zA-Z0-9]{0,11})$/);

    if (!extMatch) {
      return false;
    }

    // Check for valid characters
    const isValid = /^[\/\w\-\.]+$/.test(filePath);

    if (!isValid) {
      return false;
    }

    // Exclude certain patterns that are likely not real files
    const excludePatterns = [
      /^\/?(tmp|temp|test|example)\//i,
      /\.(tmp|temp|bak|backup|old|orig)$/i,
      /^\/?(output|result|response)\//i, // Common AI response folders
      /^code_\d+\.(sh|bash|zsh)$/i, // Auto-generated shell files (our target issue)
      /^(untitled|new|demo|sample)\d*\./i, // Generic demo names
    ];

    for (const pattern of excludePatterns) {
      if (pattern.test(filePath)) {
        return false;
      }
    }

    return true;
  }

  private _hasExampleOnlyContext(input: string, match: string, content: string): boolean {
    const matchIndex = input.indexOf(match);
    const before = matchIndex === -1 ? '' : input.slice(Math.max(0, matchIndex - 160), matchIndex);
    const lastProseLine = before.split(/\r?\n/).slice(-2).join('\n');

    const commentLines = content
      .split(/\r?\n/, 3)
      .filter((line) => /^\s*(?:\/\/|#|\/\*|<!--)/.test(line))
      .join('\n');

    return /\b(?:example|usage|demo|sample|snippet|illustration)\b/i.test(`${lastProseLine}\n${commentLines}`);
  }

  private _hasFileContext(input: string, codeBlockMatch: string): boolean {
    // Check if there's explicit file context around the code block
    const matchIndex = input.indexOf(codeBlockMatch);

    if (matchIndex === -1) {
      return false;
    }

    // Look for context before the code block
    const beforeContext = input.substring(Math.max(0, matchIndex - 200), matchIndex);
    const afterContext = input.substring(matchIndex + codeBlockMatch.length, matchIndex + codeBlockMatch.length + 100);

    const fileContextPatterns = [
      /\b(create|write|save|add|update|modify|edit|generate)\s+(a\s+)?(new\s+)?file/i,
      /\b(file|filename|filepath)\s*[:=]/i,
      /\b(in|to|as)\s+[`'"]?[\w\-\.\/]+\.[a-z]{2,4}[`'"]?/i,
      /\b(component|module|class|function)\s+\w+/i,
      /^\s*(?:<!doctype\s+html|<html\b)/i,
      /"dependencies"\s*:/i,
    ];

    const contextText = beforeContext + afterContext + codeBlockMatch.slice(0, 120);

    return fileContextPatterns.some((pattern) => pattern.test(contextText));
  }

  private _inferFileNameFromContent(content: string, language: string): string {
    if (language === 'json' && /"(?:name|scripts|dependencies|devDependencies)"\s*:/.test(content)) {
      return '/package.json';
    }

    if (language === 'html' || language === 'htm' || /^\s*(?:<!doctype\s+html|<html\b)/i.test(content)) {
      return '/index.html';
    }

    // Try to infer component name from content
    const componentMatch = content.match(
      /(?:function|class|const|export\s+default\s+function|export\s+function)\s+(\w+)/,
    );

    if (componentMatch) {
      const name = componentMatch[1];
      const ext = language === 'jsx' ? '.jsx' : language === 'tsx' ? '.tsx' : '.js';

      return `/components/${name}${ext}`;
    }

    // Check for App component
    if (content.includes('function App') || content.includes('const App')) {
      return '/App.jsx';
    }

    // Default to a generic name
    return `/component-${Date.now()}.jsx`;
  }

  private _hashBlock(content: string): string {
    // Simple hash for identifying processed blocks
    let hash = 0;

    for (let i = 0; i < content.length; i++) {
      const char = content.charCodeAt(i);
      hash = (hash << 5) - hash + char;
      hash = hash & hash; // Convert to 32-bit integer
    }

    return hash.toString(36);
  }

  private _isShellCommand(content: string, language: string): boolean {
    // Check if language suggests shell execution
    const shellLanguages = ['bash', 'sh', 'shell', 'zsh', 'fish', 'powershell', 'ps1'];
    const isShellLang = shellLanguages.includes(language.toLowerCase());

    if (!isShellLang) {
      return false;
    }

    const trimmedContent = content.trim();

    const lines = trimmedContent
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    // Empty content is not a command
    if (lines.length === 0) {
      return false;
    }

    // First, check if it looks like script content (should NOT be treated as commands)
    if (this._looksLikeScriptContent(trimmedContent)) {
      return false; // This is a script file, not commands to execute
    }

    // Single line commands are likely to be executed
    if (lines.length === 1) {
      return this._isSingleLineCommand(lines[0]);
    }

    // Multi-line: check if it's a command sequence
    return this._isCommandSequence(lines);
  }

  private _isSingleLineCommand(line: string): boolean {
    // Check for command chains with &&, ||, |, ;
    const hasChaining = /[;&|]{1,2}/.test(line);

    if (hasChaining) {
      // Split by chaining operators and check if parts look like commands
      const parts = line.split(/[;&|]{1,2}/).map((p) => p.trim());
      return parts.every((part) => part.length > 0 && !this._looksLikeScriptContent(part));
    }

    // Check for common command prefix patterns
    const prefixPatterns = [
      /^sudo\s+/, // sudo commands
      /^time\s+/, // time profiling
      /^nohup\s+/, // background processes
      /^watch\s+/, // repeated execution
      /^env\s+\w+=\w+\s+/, // environment variable setting
    ];

    // Remove prefixes to check the actual command
    let cleanLine = line;

    for (const prefix of prefixPatterns) {
      cleanLine = cleanLine.replace(prefix, '');
    }

    // Optimized O(1) lookup using Map
    for (const [, pattern] of this._commandPatternMap) {
      if (pattern.test(cleanLine)) {
        return true;
      }
    }

    // Fallback to simple command detection
    return this._isSimpleCommand(cleanLine);
  }

  private _isCommandSequence(lines: string[]): boolean {
    // If most lines look like individual commands, treat as command sequence
    const commandLikeLines = lines.filter(
      (line) =>
        line.length > 0 && !line.startsWith('#') && (this._isSingleLineCommand(line) || this._isSimpleCommand(line)),
    );

    // If more than 70% of non-comment lines are commands, treat as command sequence
    return commandLikeLines.length / lines.length > 0.7;
  }

  private _isSimpleCommand(line: string): boolean {
    // Simple heuristics for basic commands
    const words = line.split(/\s+/);

    if (words.length === 0) {
      return false;
    }

    const firstWord = words[0];

    // Don't treat variable assignments as commands (script-like)
    if (line.includes('=') && !line.startsWith('export ') && !line.startsWith('env ') && !firstWord.includes('=')) {
      return false;
    }

    // Don't treat function definitions as commands
    if (line.includes('function ') || line.match(/^\w+\s*\(\s*\)/)) {
      return false;
    }

    // Don't treat control structures as commands
    if (/^(if|for|while|case|function|until|select)\s/.test(line)) {
      return false;
    }

    // Don't treat here-documents as commands
    if (line.includes('<<') || line.startsWith('EOF') || line.startsWith('END')) {
      return false;
    }

    // Don't treat multi-line strings as commands
    if (line.includes('"""') || line.includes("'''")) {
      return false;
    }

    // Additional command-like patterns (fallback for unmatched commands)
    const commandLikePatterns = [
      /^[a-z][a-z0-9-_]*$/i, // Simple command names (like 'ls', 'grep', 'my-script')
      /^\.\/[a-z0-9-_./]+$/i, // Relative executable paths (like './script.sh', './bin/command')
      /^\/[a-z0-9-_./]+$/i, // Absolute executable paths (like '/usr/bin/command')
      /^[a-z][a-z0-9-_]*\s+-.+/i, // Commands with flags (like 'command --flag')
    ];

    // Check if the first word looks like a command
    const looksLikeCommand = commandLikePatterns.some((pattern) => pattern.test(firstWord));

    return looksLikeCommand;
  }

  private _looksLikeScriptContent(content: string): boolean {
    const lines = content.trim().split('\n');

    // Indicators that this is a script file rather than commands to execute
    const scriptIndicators = [
      /^#!/, // Shebang
      /function\s+\w+/, // Function definitions
      /^\w+\s*\(\s*\)\s*\{/, // Function definition syntax
      /^(if|for|while|case)\s+.*?(then|do|in)/, // Control structures
      /^\w+=[^=].*$/, // Variable assignments (not comparisons)
      /^(local|declare|readonly)\s+/,
      /^(source|\.)\s+/, // Source other scripts
      /^(exit|return)\s+\d+/, // Exit codes
    ];

    // Check each line for script indicators
    for (const line of lines) {
      const trimmedLine = line.trim();

      if (trimmedLine.length === 0 || trimmedLine.startsWith('#')) {
        continue; // Skip empty lines and comments
      }

      if (scriptIndicators.some((pattern) => pattern.test(trimmedLine))) {
        return true;
      }
    }

    return false;
  }

  private _detectAndWrapShellCommands(_messageId: string, input: string, processed: Map<string, string>): string {
    // Pattern to detect standalone shell code blocks that look like commands
    const shellCommandPattern = /```(bash|sh|shell|zsh|fish|powershell|ps1)\n([\s\S]*?)```/gi;

    return input.replace(shellCommandPattern, (match, language, content) => {
      const blockHash = this._hashBlock(match);
      const cachedWrap = processed.get(blockHash);

      if (cachedWrap !== undefined) {
        return cachedWrap;
      }

      // Check if this looks like commands to execute rather than a script file
      if (this._isShellCommand(content, language)) {
        const shellWrapped = this._wrapInShellAction(content, _messageId);
        processed.set(blockHash, shellWrapped);
        logger.debug(`Auto-wrapped shell code block as command: ${language}`);

        return shellWrapped;
      }

      // If it looks like a script, let the file detection patterns handle it
      return match;
    });
  }

  reset() {
    super.reset();
    this._processedCodeBlocks.clear();
    this._toolCallArtifacts.clear();
    this._lastWrappedInput.clear();
    this._lastEmittedOutput.clear();
    this._firedEvents.clear();
    this._artifactCounter = 0;
  }
}
