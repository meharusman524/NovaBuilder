import type { UIMessage } from 'ai';
import type { ChatHistoryItem } from './useChatHistory';
import type { FileMap } from '~/lib/stores/files';

const ACTIVE_RECOVERY_KEY = 'novabuilder:crash_recovery:active_v1';
const CHATS_BACKUP_KEY = 'novabuilder:crash_recovery:chats_v1';

const MAX_FILE_CHARS_FOR_BACKUP = 120 * 1024;
const MAX_TOTAL_BACKUP_CHARS = 2 * 1024 * 1024;
const MAX_BACKED_UP_CHATS = 40;

const IGNORED_PATH_PREFIXES = [
  '/home/project/node_modules/',
  '/home/project/.git/',
  '/home/project/dist/',
  '/home/project/build/',
  'node_modules/',
  '.git/',
  'dist/',
  'build/',
];

export interface CrashRecoveryFileEntry {
  type: 'file';
  content: string;
  isBinary: boolean;
}

export interface CrashRecoveryState {
  version: 1;
  chatId?: string;
  urlId?: string;
  description?: string;
  messages: UIMessage[];
  files: Record<string, CrashRecoveryFileEntry>;
  committed: boolean;
  updatedAt: string;
}

export interface BackupChatSummary {
  id: string;
  urlId: string;
  description: string;
  timestamp: string;
  messages?: UIMessage[];
}

function hasLocalStorage(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
  } catch {
    return false;
  }
}

function shouldBackupPath(filePath: string): boolean {
  return !IGNORED_PATH_PREFIXES.some((prefix) => filePath.startsWith(prefix) || filePath.includes(`/${prefix}`));
}

export function extractRecoverableFiles(
  files: FileMap | Record<string, unknown> | undefined,
): Record<string, CrashRecoveryFileEntry> {
  if (!files || typeof files !== 'object') {
    return {};
  }

  const recoverable: Record<string, CrashRecoveryFileEntry> = {};

  let totalChars = 0;

  for (const [filePath, entry] of Object.entries(files)) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }

    const dirent = entry as { type?: string; content?: unknown; isBinary?: boolean };

    if (dirent.type !== 'file' || dirent.isBinary || typeof dirent.content !== 'string') {
      continue;
    }

    if (!shouldBackupPath(filePath)) {
      continue;
    }

    if (dirent.content.length > MAX_FILE_CHARS_FOR_BACKUP) {
      continue;
    }

    if (totalChars + dirent.content.length > MAX_TOTAL_BACKUP_CHARS) {
      break;
    }

    totalChars += dirent.content.length;
    recoverable[filePath] = {
      type: 'file',
      content: dirent.content,
      isBinary: false,
    };
  }

  return recoverable;
}

function safeSetLocalStorage(key: string, value: string): boolean {
  if (!hasLocalStorage()) {
    return false;
  }

  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function saveCrashRecoveryCheckpoint(input: {
  chatId?: string;
  urlId?: string;
  description?: string;
  messages: UIMessage[];
  files?: FileMap;
  committed?: boolean;
}): void {
  if (!hasLocalStorage()) {
    return;
  }

  const sanitizedMessages = Array.isArray(input.messages)
    ? input.messages.filter((m) => m && typeof m === 'object' && typeof m.id === 'string')
    : [];

  const recoverableFiles = extractRecoverableFiles(input.files);

  if (sanitizedMessages.length === 0 && Object.keys(recoverableFiles).length === 0) {
    return;
  }

  const state: CrashRecoveryState = {
    version: 1,
    chatId: input.chatId,
    urlId: input.urlId,
    description: input.description,
    messages: sanitizedMessages,
    files: recoverableFiles,
    committed: Boolean(input.committed),
    updatedAt: new Date().toISOString(),
  };

  if (safeSetLocalStorage(ACTIVE_RECOVERY_KEY, JSON.stringify(state))) {
    return;
  }

  // Fallback on QuotaExceededError: keep recent messages and only essential source files
  const compactFiles: Record<string, CrashRecoveryFileEntry> = {};

  let chars = 0;

  for (const [path, file] of Object.entries(recoverableFiles)) {
    if (chars + file.content.length > 256 * 1024) {
      break;
    }

    chars += file.content.length;
    compactFiles[path] = file;
  }

  const reducedState: CrashRecoveryState = {
    ...state,
    messages: sanitizedMessages.slice(-20),
    files: compactFiles,
  };

  if (!safeSetLocalStorage(ACTIVE_RECOVERY_KEY, JSON.stringify(reducedState))) {
    // Final minimal fallback: preserve metadata + latest messages without files
    safeSetLocalStorage(
      ACTIVE_RECOVERY_KEY,
      JSON.stringify({
        ...reducedState,
        files: {},
      }),
    );
  }
}

export function loadActiveCrashRecovery(): CrashRecoveryState | undefined {
  if (!hasLocalStorage()) {
    return undefined;
  }

  try {
    const raw = window.localStorage.getItem(ACTIVE_RECOVERY_KEY);

    if (!raw) {
      return undefined;
    }

    const parsed = JSON.parse(raw) as Partial<CrashRecoveryState> | null;

    if (!parsed || typeof parsed !== 'object' || parsed.version !== 1) {
      return undefined;
    }

    const messages = Array.isArray(parsed.messages)
      ? parsed.messages.filter((m): m is UIMessage => Boolean(m && typeof m === 'object' && typeof m.id === 'string'))
      : [];

    const files: Record<string, CrashRecoveryFileEntry> = {};

    if (parsed.files && typeof parsed.files === 'object') {
      for (const [path, file] of Object.entries(parsed.files)) {
        if (
          file &&
          typeof file === 'object' &&
          file.type === 'file' &&
          typeof file.content === 'string' &&
          typeof file.isBinary === 'boolean'
        ) {
          files[path] = file;
        }
      }
    }

    if (messages.length === 0 && Object.keys(files).length === 0) {
      return undefined;
    }

    return {
      version: 1,
      chatId: typeof parsed.chatId === 'string' ? parsed.chatId : undefined,
      urlId: typeof parsed.urlId === 'string' ? parsed.urlId : undefined,
      description: typeof parsed.description === 'string' ? parsed.description : undefined,
      messages,
      files,
      committed: Boolean(parsed.committed),
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return undefined;
  }
}

export function markCrashRecoveryCommitted(committedChatId?: string): void {
  const existing = loadActiveCrashRecovery();

  if (!existing) {
    return;
  }

  safeSetLocalStorage(
    ACTIVE_RECOVERY_KEY,
    JSON.stringify({
      ...existing,
      chatId: committedChatId ?? existing.chatId,
      committed: true,
      updatedAt: new Date().toISOString(),
    }),
  );
}

export function clearActiveCrashRecovery(): void {
  if (!hasLocalStorage()) {
    return;
  }

  try {
    window.localStorage.removeItem(ACTIVE_RECOVERY_KEY);
  } catch {
    // Ignore storage access errors
  }
}

export function backupChatRecordsMetadata(records: ChatHistoryItem[]): void {
  if (!hasLocalStorage() || !Array.isArray(records) || records.length === 0) {
    return;
  }

  const summaries: BackupChatSummary[] = records
    .filter((item) => item && typeof item.id === 'string' && Array.isArray(item.messages) && item.messages.length > 0)
    .slice(0, MAX_BACKED_UP_CHATS)
    .map((item, idx) => ({
      id: item.id,
      urlId: item.urlId || item.id,
      description: item.description?.trim() || 'Saved project',
      timestamp: item.timestamp || new Date(0).toISOString(),

      // Keep full messages for the 5 most recent projects as an emergency backup within quota
      ...(idx < 5 ? { messages: item.messages.slice(-30) } : {}),
    }));

  if (safeSetLocalStorage(CHATS_BACKUP_KEY, JSON.stringify(summaries))) {
    return;
  }

  // Metadata-only fallback if quota is tight
  const metadataOnly = summaries.map(({ messages: _messages, ...rest }) => rest);
  safeSetLocalStorage(CHATS_BACKUP_KEY, JSON.stringify(metadataOnly));
}

export function loadBackupChatRecordsMetadata(): BackupChatSummary[] {
  if (!hasLocalStorage()) {
    return [];
  }

  try {
    const raw = window.localStorage.getItem(CHATS_BACKUP_KEY);

    if (!raw) {
      return [];
    }

    const parsed = JSON.parse(raw);

    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed.filter((entry): entry is BackupChatSummary =>
      Boolean(entry && typeof entry === 'object' && typeof entry.id === 'string' && typeof entry.urlId === 'string'),
    );
  } catch {
    return [];
  }
}
