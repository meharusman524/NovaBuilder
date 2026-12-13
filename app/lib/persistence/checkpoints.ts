import { diffLines, type Change } from 'diff';
import type { FileMap } from '~/lib/stores/files';
import { createScopedLogger } from '~/utils/logger';

const logger = createScopedLogger('CheckpointsStore');

const CHECKPOINT_DB_NAME = 'novabuilderCheckpoints';
const CHECKPOINT_DB_VERSION = 1;
const CHECKPOINT_STORE_NAME = 'checkpoints';
const MAX_CHECKPOINTS_PER_CHAT = 25;

export type CheckpointReason = 'manual' | 'ai-artifact' | 'auto-heal' | 'visual-edit' | 'pre-rollback';

export interface WorkspaceCheckpoint {
  id: string;
  chatId: string;
  label: string;
  reason: CheckpointReason;
  createdAt: number;
  fileCount: number;
  files: Record<string, string>;
}

export interface CheckpointDiffEntry {
  filePath: string;
  status: 'added' | 'modified' | 'removed';
  additions: number;
  deletions: number;
  changes: Change[];
}

const memoryFallbackStore = new Map<string, WorkspaceCheckpoint>();

export function extractTextFilesSnapshot(fileMap: FileMap): Record<string, string> {
  const snapshot: Record<string, string> = {};

  for (const [filePath, dirent] of Object.entries(fileMap)) {
    if (dirent?.type === 'file' && !dirent.isBinary) {
      snapshot[filePath] = dirent.content;
    }
  }

  return snapshot;
}

export function computeCheckpointDiff(
  checkpointFiles: Record<string, string>,
  currentFiles: Record<string, string>,
): CheckpointDiffEntry[] {
  const allPaths = new Set([...Object.keys(checkpointFiles), ...Object.keys(currentFiles)]);
  const entries: CheckpointDiffEntry[] = [];

  for (const filePath of Array.from(allPaths).sort()) {
    const before = checkpointFiles[filePath];
    const after = currentFiles[filePath];

    if (before === undefined && after !== undefined) {
      const lines = after.split('\n').length;
      entries.push({
        filePath,
        status: 'added',
        additions: lines,
        deletions: 0,
        changes: [{ added: true, removed: false, count: lines, value: after }],
      });
      continue;
    }

    if (before !== undefined && after === undefined) {
      const lines = before.split('\n').length;
      entries.push({
        filePath,
        status: 'removed',
        additions: 0,
        deletions: lines,
        changes: [{ added: false, removed: true, count: lines, value: before }],
      });
      continue;
    }

    if (before !== undefined && after !== undefined && before !== after) {
      const changes = diffLines(before.replace(/\r\n/g, '\n'), after.replace(/\r\n/g, '\n'));

      let additions = 0;
      let deletions = 0;

      for (const change of changes) {
        const lineCount = change.value
          .split('\n')
          .filter((line, index, arr) => index < arr.length - 1 || line !== '').length;

        if (change.added) {
          additions += lineCount;
        } else if (change.removed) {
          deletions += lineCount;
        }
      }

      entries.push({
        filePath,
        status: 'modified',
        additions,
        deletions,
        changes,
      });
    }
  }

  return entries;
}

async function openCheckpointsDatabase(): Promise<IDBDatabase | undefined> {
  if (typeof indexedDB === 'undefined') {
    return undefined;
  }

  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(CHECKPOINT_DB_NAME, CHECKPOINT_DB_VERSION);

      request.onupgradeneeded = (event: IDBVersionChangeEvent) => {
        const db = (event.target as IDBOpenDBRequest).result;

        if (!db.objectStoreNames.contains(CHECKPOINT_STORE_NAME)) {
          const store = db.createObjectStore(CHECKPOINT_STORE_NAME, { keyPath: 'id' });
          store.createIndex('chatId', 'chatId', { unique: false });
          store.createIndex('createdAt', 'createdAt', { unique: false });
        }
      };

      request.onsuccess = () => resolve(request.result);

      request.onerror = () => {
        logger.warn('Failed to open checkpoints IndexedDB, using memory fallback');
        resolve(undefined);
      };
    } catch {
      resolve(undefined);
    }
  });
}

function createCheckpointId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `cp-${crypto.randomUUID()}`;
  }

  return `cp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function listCheckpointsForChat(chatId: string): Promise<WorkspaceCheckpoint[]> {
  const normalizedChatId = chatId || 'default';
  const db = await openCheckpointsDatabase();

  if (!db) {
    return Array.from(memoryFallbackStore.values())
      .filter((cp) => cp.chatId === normalizedChatId)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  try {
    return await new Promise<WorkspaceCheckpoint[]>((resolve, reject) => {
      const tx = db.transaction(CHECKPOINT_STORE_NAME, 'readonly');
      const store = tx.objectStore(CHECKPOINT_STORE_NAME);
      const index = store.index('chatId');
      const request = index.getAll(IDBKeyRange.only(normalizedChatId));

      request.onsuccess = () => {
        const rows = (request.result as WorkspaceCheckpoint[]) || [];
        resolve(rows.sort((a, b) => b.createdAt - a.createdAt));
      };
      request.onerror = () => reject(request.error);
    });
  } catch (error) {
    logger.warn('Failed to list IndexedDB checkpoints, falling back to memory', error);
    return Array.from(memoryFallbackStore.values())
      .filter((cp) => cp.chatId === normalizedChatId)
      .sort((a, b) => b.createdAt - a.createdAt);
  } finally {
    db.close();
  }
}

export async function saveWorkspaceCheckpoint(params: {
  chatId: string;
  label: string;
  reason: CheckpointReason;
  files: Record<string, string>;
}): Promise<WorkspaceCheckpoint> {
  const normalizedChatId = params.chatId || 'default';

  const checkpoint: WorkspaceCheckpoint = {
    id: createCheckpointId(),
    chatId: normalizedChatId,
    label: params.label.trim() || 'Workspace Checkpoint',
    reason: params.reason,
    createdAt: Date.now(),
    fileCount: Object.keys(params.files).length,
    files: { ...params.files },
  };

  const db = await openCheckpointsDatabase();

  if (!db) {
    memoryFallbackStore.set(checkpoint.id, checkpoint);
    pruneMemoryCheckpoints(normalizedChatId);

    return checkpoint;
  }

  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CHECKPOINT_STORE_NAME, 'readwrite');
      const store = tx.objectStore(CHECKPOINT_STORE_NAME);
      store.put(checkpoint);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    await pruneIndexedDbCheckpoints(db, normalizedChatId);
  } catch (error) {
    logger.warn('Failed to persist checkpoint to IndexedDB, using memory fallback', error);
    memoryFallbackStore.set(checkpoint.id, checkpoint);
  } finally {
    db.close();
  }

  return checkpoint;
}

export async function deleteWorkspaceCheckpoint(checkpointId: string): Promise<void> {
  memoryFallbackStore.delete(checkpointId);

  const db = await openCheckpointsDatabase();

  if (!db) {
    return;
  }

  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CHECKPOINT_STORE_NAME, 'readwrite');
      tx.objectStore(CHECKPOINT_STORE_NAME).delete(checkpointId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export function clearMemoryCheckpointsForTest() {
  memoryFallbackStore.clear();
}

function selectCheckpointsToEvict(checkpoints: WorkspaceCheckpoint[]): WorkspaceCheckpoint[] {
  if (checkpoints.length <= MAX_CHECKPOINTS_PER_CHAT) {
    return [];
  }

  const sorted = [...checkpoints].sort((a, b) => b.createdAt - a.createdAt);
  const autoCandidates = sorted.filter((cp) => cp.reason !== 'manual');
  const excessCount = sorted.length - MAX_CHECKPOINTS_PER_CHAT;
  const evicted: WorkspaceCheckpoint[] = [];

  for (let i = autoCandidates.length - 1; i >= 0 && evicted.length < excessCount; i--) {
    evicted.push(autoCandidates[i]);
  }

  for (let i = sorted.length - 1; i >= 0 && evicted.length < excessCount; i--) {
    if (!evicted.some((item) => item.id === sorted[i].id)) {
      evicted.push(sorted[i]);
    }
  }

  return evicted;
}

function pruneMemoryCheckpoints(chatId: string) {
  const existing = Array.from(memoryFallbackStore.values()).filter((cp) => cp.chatId === chatId);

  for (const victim of selectCheckpointsToEvict(existing)) {
    memoryFallbackStore.delete(victim.id);
  }
}

async function pruneIndexedDbCheckpoints(db: IDBDatabase, chatId: string): Promise<void> {
  const existing = await new Promise<WorkspaceCheckpoint[]>((resolve, reject) => {
    const tx = db.transaction(CHECKPOINT_STORE_NAME, 'readonly');
    const request = tx.objectStore(CHECKPOINT_STORE_NAME).index('chatId').getAll(IDBKeyRange.only(chatId));
    request.onsuccess = () => resolve((request.result as WorkspaceCheckpoint[]) || []);
    request.onerror = () => reject(request.error);
  });

  const victims = selectCheckpointsToEvict(existing);

  if (victims.length === 0) {
    return;
  }

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(CHECKPOINT_STORE_NAME, 'readwrite');
    const store = tx.objectStore(CHECKPOINT_STORE_NAME);

    for (const victim of victims) {
      store.delete(victim.id);
    }

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
