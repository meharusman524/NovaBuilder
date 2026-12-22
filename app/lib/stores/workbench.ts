import { atom, map, type MapStore, type ReadableAtom, type WritableAtom } from 'nanostores';
import { EditorStore } from './editor';
import { FilesStore, type FileMap } from './files';
import { PreviewsStore } from './previews';
import { TerminalStore } from './terminal';
import type { EditorDocument, ScrollPosition } from '~/components/editor/codemirror/CodeMirrorEditor';
import * as persistence from '~/lib/persistence';
import {
  computeCheckpointDiff,
  deleteWorkspaceCheckpoint,
  extractTextFilesSnapshot,
  listCheckpointsForChat,
  saveWorkspaceCheckpoint,
  type CheckpointDiffEntry,
  type CheckpointReason,
  type WorkspaceCheckpoint,
} from '~/lib/persistence/checkpoints';
import { ActionRunner } from '~/lib/runtime/action-runner';
import {
  buildSafeNpmInstallCommand,
  diffPackageJsonDependencies,
  extractMissingPackageFromAlert,
  findMissingImportedPackages,
  findPackageJsonContent,
} from '~/lib/runtime/dependency-auto-installer';
import type { ActionCallbackData, ArtifactCallbackData } from '~/lib/runtime/message-parser';
import {
  buildAutoHealPrompt,
  getActionAlertSignature,
  normalizePreviewErrorPayload,
  type PreviewErrorPayload,
} from '~/lib/runtime/preview-error-detector';
import { webcontainer, webcontainerContext } from '~/lib/webcontainer';
import { markWorkspaceUsed } from '~/lib/webcontainer/workspace-usage';
import type { ActionAlert, BoltAction, DeployAlert, SupabaseAlert } from '~/types/actions';
import type { ITerminal } from '~/types/terminal';
import { extractRelativePath } from '~/utils/diff';
import { createScopedLogger } from '~/utils/logger';
import { path } from '~/utils/path';
import { unreachable } from '~/utils/unreachable';

const logger = createScopedLogger('WorkbenchStore');

export interface ArtifactState {
  id: string;
  title: string;
  type?: string;
  closed: boolean;
  runner: ActionRunner;
}

export type ArtifactUpdateState = Pick<ArtifactState, 'title' | 'closed'>;

type Artifacts = MapStore<Record<string, ArtifactState>>;

export type WorkbenchViewType = 'code' | 'diff' | 'preview';

export interface AutoHealState {
  isHealing: boolean;
  attempts: number;
  maxAttempts: number;
  lastErrorSignature?: string;
  lastCheckpointId?: string;
}

export interface AiFixRequest {
  id: string;
  prompt: string;
  alert: ActionAlert;
}

export interface AiEditCheckpointSummary {
  id: string;
  messageId: string;
  label: string;
  createdAt: number;
  filePaths: string[];
}

export interface AutoInstallStatus {
  isInstalling: boolean;
  lastCommand?: string;
  reason?: string;
  error?: string;
}

const AUTO_INSTALL_AND_HEAL_STORAGE_KEY = 'novabuilder.autoInstallAndHeal';
const INITIAL_ARTIFACT_IDS = new Set(['restored-project-setup', 'imported-files', 'project-setup']);

const DEFAULT_AUTO_HEAL_STATE: AutoHealState = {
  isHealing: false,
  attempts: 0,
  maxAttempts: 3,
  lastErrorSignature: undefined,
  lastCheckpointId: undefined,
};

function readInitialAutoInstallAndHealSetting(): boolean {
  if (typeof window === 'undefined') {
    return true;
  }

  try {
    return window.localStorage.getItem(AUTO_INSTALL_AND_HEAL_STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
}

export class WorkbenchStore {
  #previewsStore = new PreviewsStore(webcontainer, {
    onPreviewError: (payload) => {
      this.reportPreviewError(payload);
    },
    onPreviewErrorCleared: () => {
      this.clearResolvedPreviewAlert();
    },
  });
  #filesStore = new FilesStore(webcontainer);
  #editorStore = new EditorStore(this.#filesStore);
  #terminalStore = new TerminalStore(webcontainer);

  #reloadedMessages = new Set<string>();

  /**
   * File actions the model emitted without a path. They cannot be written, and the streaming
   * sampler re-invokes the same action on an interval, so they are only reported once.
   */
  #skippedFileActions = new WeakSet<BoltAction>();

  artifacts: Artifacts = import.meta.hot?.data.artifacts ?? map({});

  showWorkbench: WritableAtom<boolean> = import.meta.hot?.data.showWorkbench ?? atom(true);
  projectGeneration: WritableAtom<number> = import.meta.hot?.data.projectGeneration ?? atom(0);
  currentView: WritableAtom<WorkbenchViewType> = import.meta.hot?.data.currentView ?? atom('code');
  userSelectedView: WritableAtom<WorkbenchViewType | undefined> =
    import.meta.hot?.data.userSelectedView ?? atom<WorkbenchViewType | undefined>(undefined);
  unsavedFiles: WritableAtom<Set<string>> = import.meta.hot?.data.unsavedFiles ?? atom(new Set<string>());
  actionAlert: WritableAtom<ActionAlert | undefined> =
    import.meta.hot?.data.actionAlert ?? atom<ActionAlert | undefined>(undefined);
  supabaseAlert: WritableAtom<SupabaseAlert | undefined> =
    import.meta.hot?.data.supabaseAlert ?? atom<SupabaseAlert | undefined>(undefined);
  deployAlert: WritableAtom<DeployAlert | undefined> =
    import.meta.hot?.data.deployAlert ?? atom<DeployAlert | undefined>(undefined);
  checkpoints: WritableAtom<WorkspaceCheckpoint[]> =
    import.meta.hot?.data.checkpoints ?? atom<WorkspaceCheckpoint[]>([]);
  isRestoringCheckpoint: WritableAtom<boolean> = import.meta.hot?.data.isRestoringCheckpoint ?? atom<boolean>(false);
  autoHealState: WritableAtom<AutoHealState> =
    import.meta.hot?.data.autoHealState ?? atom<AutoHealState>({ ...DEFAULT_AUTO_HEAL_STATE });
  pendingAiFixRequest: WritableAtom<AiFixRequest | undefined> =
    import.meta.hot?.data.pendingAiFixRequest ?? atom<AiFixRequest | undefined>(undefined);
  pendingVisualEditRequest: WritableAtom<{ id: string; prompt: string; element: unknown } | undefined> =
    import.meta.hot?.data.pendingVisualEditRequest ??
    atom<{ id: string; prompt: string; element: unknown } | undefined>(undefined);
  lastAiEditCheckpoint: WritableAtom<AiEditCheckpointSummary | undefined> =
    import.meta.hot?.data.lastAiEditCheckpoint ?? atom<AiEditCheckpointSummary | undefined>(undefined);
  autoInstallAndHealEnabled: WritableAtom<boolean> =
    import.meta.hot?.data.autoInstallAndHealEnabled ?? atom<boolean>(readInitialAutoInstallAndHealSetting());
  autoInstallStatus: WritableAtom<AutoInstallStatus> =
    import.meta.hot?.data.autoInstallStatus ?? atom<AutoInstallStatus>({ isInstalling: false });
  modifiedFiles = new Set<string>();
  artifactIdList: string[] = [];
  #aiTurnCheckpoints = new Map<string, string>();
  #aiTurnCheckpointPromises = new Map<string, Promise<string | undefined>>();
  #lastReportedSignature: string | undefined;
  #lastReportedAt = 0;
  #globalExecutionQueue = Promise.resolve();
  #fileActionQueue = Promise.resolve();
  #actionGeneration = 0;
  #inFlightActionTasks = new Set<Promise<void>>();
  #pendingStreamActions = new Map<
    string,
    { data: ActionCallbackData; generation: number; timer: ReturnType<typeof setTimeout> }
  >();
  #artifactsWithShellInstall = new Set<string>();
  #attemptedAutoInstallPackages = new Set<string>();
  #lastKnownPackageJson: string | undefined;
  #dependencyCheckTimer: ReturnType<typeof setTimeout> | undefined;
  #autoHealTimer: ReturnType<typeof setTimeout> | undefined;
  constructor() {
    if (import.meta.hot) {
      import.meta.hot.data.artifacts = this.artifacts;
      import.meta.hot.data.unsavedFiles = this.unsavedFiles;
      import.meta.hot.data.showWorkbench = this.showWorkbench;
      import.meta.hot.data.projectGeneration = this.projectGeneration;
      import.meta.hot.data.currentView = this.currentView;
      import.meta.hot.data.userSelectedView = this.userSelectedView;
      import.meta.hot.data.actionAlert = this.actionAlert;
      import.meta.hot.data.supabaseAlert = this.supabaseAlert;
      import.meta.hot.data.deployAlert = this.deployAlert;
      import.meta.hot.data.checkpoints = this.checkpoints;
      import.meta.hot.data.isRestoringCheckpoint = this.isRestoringCheckpoint;
      import.meta.hot.data.autoHealState = this.autoHealState;
      import.meta.hot.data.pendingAiFixRequest = this.pendingAiFixRequest;
      import.meta.hot.data.pendingVisualEditRequest = this.pendingVisualEditRequest;
      import.meta.hot.data.lastAiEditCheckpoint = this.lastAiEditCheckpoint;
      import.meta.hot.data.autoInstallAndHealEnabled = this.autoInstallAndHealEnabled;
      import.meta.hot.data.autoInstallStatus = this.autoInstallStatus;

      // Ensure binary files are properly preserved across hot reloads
      const filesMap = this.files.get();

      for (const [path, dirent] of Object.entries(filesMap)) {
        if (dirent?.type === 'file' && dirent.isBinary && dirent.content) {
          // Make sure binary content is preserved
          this.files.setKey(path, { ...dirent });
        }
      }
    }
  }

  addToExecutionQueue(callback: () => Promise<void>) {
    const queuedAction = this.#globalExecutionQueue
      .then(() => callback())
      .catch((error) => {
        logger.error('Queued action failed', error);
      });

    this.#globalExecutionQueue = queuedAction;

    return queuedAction;
  }

  /** Serialize an awaited project mutation with model actions and project resets. */
  queueProjectMutation<T>(callback: () => Promise<T>): Promise<T> {
    const operation = this.#globalExecutionQueue.then(callback);
    this.#globalExecutionQueue = operation.then(
      () => undefined,
      () => undefined,
    );

    return operation;
  }

  waitForExecutionQueue() {
    return this.#waitForAllActions();
  }

  async #waitForAllActions() {
    while (true) {
      await this.#globalExecutionQueue;
      this.#flushPendingStreamActions();

      const inFlightActions = [...this.#inFlightActionTasks];

      if (inFlightActions.length > 0) {
        await Promise.allSettled(inFlightActions);
        continue;
      }

      if (this.#pendingStreamActions.size === 0) {
        return;
      }
    }
  }

  #flushPendingStreamActions() {
    for (const [actionId, pending] of this.#pendingStreamActions) {
      clearTimeout(pending.timer);
      this.#pendingStreamActions.delete(actionId);

      if (pending.generation === this.#actionGeneration) {
        void this.#trackAction(pending.data, true, pending.generation).catch((error) => {
          logger.error('Streamed action failed', error);
        });
      }
    }
  }

  async waitForFileActions() {
    while (true) {
      const queuedFiles = this.#fileActionQueue;
      await queuedFiles;

      if (queuedFiles === this.#fileActionQueue) {
        return;
      }
    }
  }

  get previews() {
    return this.#previewsStore.previews;
  }

  get files() {
    return this.#filesStore.files;
  }

  get currentDocument(): ReadableAtom<EditorDocument | undefined> {
    return this.#editorStore.currentDocument;
  }

  get selectedFile(): ReadableAtom<string | undefined> {
    return this.#editorStore.selectedFile;
  }

  get firstArtifact(): ArtifactState | undefined {
    return this.#getArtifact(this.artifactIdList[0]);
  }

  get filesCount(): number {
    return this.#filesStore.filesCount;
  }

  get showTerminal() {
    return this.#terminalStore.showTerminal;
  }
  get boltTerminal() {
    return this.#terminalStore.boltTerminal;
  }
  get alert() {
    return this.actionAlert;
  }
  clearAlert() {
    if (this.#autoHealTimer) {
      clearTimeout(this.#autoHealTimer);
      this.#autoHealTimer = undefined;
    }

    this.#lastReportedSignature = undefined;
    this.actionAlert.set(undefined);
  }

  setAutoInstallAndHealEnabled(enabled: boolean) {
    this.autoInstallAndHealEnabled.set(enabled);

    if (!enabled && this.#autoHealTimer) {
      clearTimeout(this.#autoHealTimer);
      this.#autoHealTimer = undefined;
    }

    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(AUTO_INSTALL_AND_HEAL_STORAGE_KEY, enabled ? 'true' : 'false');
      } catch {
        // Ignore storage write restrictions.
      }
    }
  }

  get lastPreviewErrorTimestamp() {
    return this.#lastReportedAt;
  }

  reportPreviewError(payload: PreviewErrorPayload): ActionAlert | null {
    const normalized = normalizePreviewErrorPayload(payload);

    if (!normalized) {
      return null;
    }

    const now = Date.now();
    const existing = this.actionAlert.get();

    if (existing && this.#lastReportedSignature === normalized.signature && now - this.#lastReportedAt < 2000) {
      return existing;
    }

    this.#lastReportedSignature = normalized.signature;
    this.#lastReportedAt = now;

    const alert: ActionAlert = {
      type: normalized.type,
      title: normalized.title,
      description: normalized.description,
      content: normalized.content,
      source: normalized.source,
    };

    this.actionAlert.set(alert);
    this.scheduleAutoHeal(alert);

    return alert;
  }

  clearResolvedPreviewAlert() {
    const current = this.actionAlert.get();

    if (!current || current.source !== 'preview' || this.autoHealState.get().isHealing) {
      return;
    }

    if (this.#autoHealTimer) {
      clearTimeout(this.#autoHealTimer);
      this.#autoHealTimer = undefined;
    }

    this.#lastReportedSignature = undefined;
    this.actionAlert.set(undefined);
  }

  get SupabaseAlert() {
    return this.supabaseAlert;
  }

  clearSupabaseAlert() {
    this.supabaseAlert.set(undefined);
  }

  get DeployAlert() {
    return this.deployAlert;
  }

  clearDeployAlert() {
    this.deployAlert.set(undefined);
  }

  resetAutoHeal() {
    this.autoHealState.set({ ...DEFAULT_AUTO_HEAL_STATE });
  }

  async loadCheckpoints(): Promise<WorkspaceCheckpoint[]> {
    const activeChatId = persistence.chatId?.get() || 'default';
    const loaded = await listCheckpointsForChat(activeChatId);
    this.checkpoints.set(loaded);

    return loaded;
  }

  async createCheckpoint(label: string, reason: CheckpointReason = 'manual'): Promise<WorkspaceCheckpoint> {
    const activeChatId = persistence.chatId?.get() || 'default';
    const filesSnapshot = extractTextFilesSnapshot(this.files.get());

    const checkpoint = await saveWorkspaceCheckpoint({
      chatId: activeChatId,
      label,
      reason,
      files: filesSnapshot,
    });

    await this.loadCheckpoints();

    return checkpoint;
  }

  diffCheckpoint(checkpointId: string): CheckpointDiffEntry[] {
    const target = this.checkpoints.get().find((cp) => cp.id === checkpointId);

    if (!target) {
      return [];
    }

    return computeCheckpointDiff(target.files, extractTextFilesSnapshot(this.files.get()));
  }

  async rollbackToCheckpoint(checkpointId: string): Promise<{ restoredCount: number; removedCount: number }> {
    let target = this.checkpoints.get().find((cp) => cp.id === checkpointId);

    if (!target) {
      const loaded = await this.loadCheckpoints();
      target = loaded.find((cp) => cp.id === checkpointId);
    }

    if (!target) {
      throw new Error('Checkpoint not found.');
    }

    await this.createCheckpoint(`Before rollback to ${target.label}`, 'pre-rollback');
    this.isRestoringCheckpoint.set(true);

    let restoredCount = 0;
    let removedCount = 0;

    try {
      const currentSnapshot = extractTextFilesSnapshot(this.files.get());

      for (const [filePath, content] of Object.entries(target.files)) {
        const existing = this.#filesStore.getFile(filePath);

        if (!existing) {
          await this.#filesStore.createFile(filePath, content);
          this.#editorStore.updateFile(filePath, content);
          restoredCount++;
        } else if (existing.content !== content) {
          await this.#filesStore.saveFile(filePath, content);
          this.#editorStore.updateFile(filePath, content);
          restoredCount++;
        }
      }

      for (const filePath of Object.keys(currentSnapshot)) {
        if (!(filePath in target.files)) {
          await this.deleteFile(filePath);
          removedCount++;
        }
      }

      this.unsavedFiles.set(new Set<string>());

      if (this.lastAiEditCheckpoint.get()?.id === checkpointId) {
        this.lastAiEditCheckpoint.set(undefined);
      }

      for (const [messageId, mappedId] of this.#aiTurnCheckpoints.entries()) {
        if (mappedId === checkpointId) {
          this.#aiTurnCheckpoints.delete(messageId);
        }
      }

      return { restoredCount, removedCount };
    } finally {
      this.isRestoringCheckpoint.set(false);
    }
  }

  #recordAiCheckpointFile(checkpointId: string, touchedFilePath?: string) {
    if (!touchedFilePath) {
      return;
    }

    const current = this.lastAiEditCheckpoint.get();

    if (!current || current.id !== checkpointId) {
      return;
    }

    const relative = extractRelativePath(touchedFilePath);

    if (!relative || current.filePaths.includes(relative)) {
      return;
    }

    this.lastAiEditCheckpoint.set({
      ...current,
      filePaths: [...current.filePaths, relative],
    });
  }

  async ensureAiTurnCheckpoint(
    messageId: string,
    touchedFilePath?: string,
    label = 'Before AI edits',
  ): Promise<string | undefined> {
    if (!messageId || this.isRestoringCheckpoint.get() || this.#reloadedMessages.has(messageId)) {
      return undefined;
    }

    const existingId = this.#aiTurnCheckpoints.get(messageId);

    if (existingId) {
      this.#recordAiCheckpointFile(existingId, touchedFilePath);
      return existingId;
    }

    const inFlight = this.#aiTurnCheckpointPromises.get(messageId);

    if (inFlight) {
      const resolvedId = await inFlight;

      if (resolvedId) {
        this.#recordAiCheckpointFile(resolvedId, touchedFilePath);
      }

      return resolvedId;
    }

    const creationPromise = (async (): Promise<string | undefined> => {
      try {
        const checkpoint = await this.createCheckpoint(label, 'ai-artifact');
        this.#aiTurnCheckpoints.set(messageId, checkpoint.id);

        const relative = touchedFilePath ? extractRelativePath(touchedFilePath) : undefined;
        this.lastAiEditCheckpoint.set({
          id: checkpoint.id,
          messageId,
          label: checkpoint.label,
          createdAt: checkpoint.createdAt,
          filePaths: relative ? [relative] : [],
        });

        return checkpoint.id;
      } catch (error) {
        logger.warn('Failed to create automatic pre-AI checkpoint', error);
        return undefined;
      } finally {
        this.#aiTurnCheckpointPromises.delete(messageId);
      }
    })();

    this.#aiTurnCheckpointPromises.set(messageId, creationPromise);

    return await creationPromise;
  }

  async removeCheckpoint(checkpointId: string): Promise<void> {
    await deleteWorkspaceCheckpoint(checkpointId);
    this.checkpoints.set(this.checkpoints.get().filter((cp) => cp.id !== checkpointId));

    if (this.lastAiEditCheckpoint.get()?.id === checkpointId) {
      this.lastAiEditCheckpoint.set(undefined);
    }
  }

  async prepareAutoHeal(alert: ActionAlert): Promise<{ allowed: boolean; prompt?: string; reason?: string }> {
    const signature = getActionAlertSignature(alert);
    const current = this.autoHealState.get();
    const sameSignature = current.lastErrorSignature === signature;
    const priorAttempts = sameSignature ? current.attempts : 0;

    if (priorAttempts >= current.maxAttempts) {
      return {
        allowed: false,
        reason: `Auto-Heal reached ${current.maxAttempts} attempts for this error.`,
      };
    }

    this.autoHealState.set({
      ...current,
      isHealing: true,
      attempts: priorAttempts + 1,
      lastErrorSignature: signature,
    });

    try {
      let checkpointId = current.lastCheckpointId;

      try {
        const checkpoint = await this.createCheckpoint(`Pre-heal (${alert.title || 'error'})`, 'auto-heal');
        checkpointId = checkpoint.id;
      } catch (error) {
        logger.warn('Failed to create pre-heal checkpoint', error);
      }

      this.autoHealState.set({
        ...this.autoHealState.get(),
        isHealing: false,
        lastCheckpointId: checkpointId,
      });

      const prompt = buildAutoHealPrompt(alert, this.files.get());

      return { allowed: true, prompt };
    } catch (error) {
      this.autoHealState.set({
        ...this.autoHealState.get(),
        isHealing: false,
      });
      throw error;
    }
  }

  async requestAiErrorFix(alert?: ActionAlert): Promise<{ started: boolean; reason?: string }> {
    const targetAlert = alert ?? this.actionAlert.get();

    if (!targetAlert) {
      return { started: false, reason: 'No active error detected to fix.' };
    }

    if (this.#autoHealTimer) {
      clearTimeout(this.#autoHealTimer);
      this.#autoHealTimer = undefined;
    }

    if (this.autoHealState.get().isHealing) {
      return { started: false, reason: 'Auto-Heal is already preparing a fix.' };
    }

    const result = await this.prepareAutoHeal(targetAlert);

    if (!result.allowed || !result.prompt) {
      return { started: false, reason: result.reason };
    }

    this.pendingAiFixRequest.set({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      prompt: result.prompt,
      alert: targetAlert,
    });

    return { started: true };
  }

  requestVisualEditWithAi(element: {
    tagName: string;
    id?: string;
    className?: string;
    textContent?: string;
    visualEdits?: Array<{ property: string; value: string }>;
  }) {
    const edits = element.visualEdits ?? [];

    const selector = [
      element.tagName.toLowerCase(),
      element.id ? `#${element.id}` : '',
      element.className ? `.${element.className.split(/\s+/).filter(Boolean).slice(0, 2).join('.')}` : '',
    ].join('');

    const editSummary = edits.map(({ property, value }) => `${property} = ${JSON.stringify(value)}`).join(', ');

    const prompt = editSummary
      ? `Update the selected \`${selector}\` element in the project source code to match these visual edits cleanly (using existing styling/Tailwind conventions where appropriate): ${editSummary}.`
      : `Update the selected \`${selector}\` element in the project source code.`;

    this.pendingVisualEditRequest.set({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      prompt,
      element,
    });
  }

  scheduleAutoHeal(alert: ActionAlert, delayMs = 800) {
    if (!this.autoInstallAndHealEnabled.get()) {
      return;
    }

    if (this.#autoHealTimer) {
      clearTimeout(this.#autoHealTimer);
      this.#autoHealTimer = undefined;
    }

    const generation = this.#actionGeneration;
    const targetSignature = getActionAlertSignature(alert);
    const missingPkg = extractMissingPackageFromAlert(alert);

    if (missingPkg && !this.#attemptedAutoInstallPackages.has(missingPkg)) {
      this.#attemptedAutoInstallPackages.add(missingPkg);

      this.addToExecutionQueue(async () => {
        if (generation !== this.#actionGeneration || !this.autoInstallAndHealEnabled.get()) {
          return;
        }

        const installed = await this.#runAutoNpmInstall([missingPkg], `Installing missing package "${missingPkg}"`);

        if (generation !== this.#actionGeneration) {
          return;
        }

        if (installed.ok) {
          this.clearAlert();
          this.#previewsStore.refreshAllPreviews();

          return;
        }

        const updatedAlert: ActionAlert = {
          type: 'error',
          title: `Failed to Install ${missingPkg}`,
          description: `Automatic installation of "${missingPkg}" failed.`,
          content: installed.output || installed.error || `npm install ${missingPkg} exited with an error`,
          source: 'terminal',
        };
        this.actionAlert.set(updatedAlert);
        this.scheduleAutoHeal(updatedAlert, 300);
      });

      return;
    }

    this.#autoHealTimer = setTimeout(() => {
      this.#autoHealTimer = undefined;

      if (generation !== this.#actionGeneration || !this.autoInstallAndHealEnabled.get()) {
        return;
      }

      const activeAlert = this.actionAlert.get();

      if (!activeAlert || getActionAlertSignature(activeAlert) !== targetSignature) {
        return;
      }

      if (this.autoHealState.get().isHealing || this.pendingAiFixRequest.get()) {
        return;
      }

      void this.requestAiErrorFix(activeAlert).catch((error) => {
        logger.warn('Automatic AI error healing failed to start', error);
      });
    }, delayMs);
  }

  async #runAutoNpmInstall(
    packages: string[] | undefined,
    reason: string,
  ): Promise<{ ok: boolean; output?: string; error?: string }> {
    let wc: Awaited<typeof webcontainer>;

    try {
      wc = await webcontainer;
    } catch {
      return { ok: false, error: 'WebContainer unavailable' };
    }

    if (!wc || typeof wc.spawn !== 'function') {
      return { ok: false, error: 'WebContainer shell spawn unavailable' };
    }

    const command = buildSafeNpmInstallCommand(packages);
    const args = command.split(/\s+/).slice(1);

    this.autoInstallStatus.set({
      isInstalling: true,
      lastCommand: command,
      reason,
    });

    try {
      markWorkspaceUsed(wc);
      this.writeToBoltTerminal?.(`\r\n\x1b[36m[NovaBuilder Auto-Install]\x1b[0m ${command}\r\n`);

      const proc = await wc.spawn('npm', args);

      let output = '';

      const pipePromise = proc.output
        .pipeTo(
          new WritableStream({
            write: (chunk) => {
              output += chunk;

              if (output.length > 16000) {
                output = output.slice(-12000);
              }

              this.writeToBoltTerminal?.(chunk);
            },
          }),
        )
        .catch(() => undefined);

      const exitCode = await proc.exit;
      await pipePromise;

      if (exitCode !== 0) {
        this.autoInstallStatus.set({
          isInstalling: false,
          lastCommand: command,
          reason,
          error: `npm exited with code ${exitCode}`,
        });

        return { ok: false, output, error: `npm exited with code ${exitCode}` };
      }

      this.autoInstallStatus.set({
        isInstalling: false,
        lastCommand: command,
        reason,
      });

      return { ok: true, output };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'npm install failed';
      this.autoInstallStatus.set({
        isInstalling: false,
        lastCommand: command,
        reason,
        error: message,
      });

      return { ok: false, error: message };
    }
  }

  async ensureProjectDependenciesInstalled(options?: { artifactId?: string; reason?: string }): Promise<boolean> {
    if (!this.autoInstallAndHealEnabled.get()) {
      return false;
    }

    const generation = this.#actionGeneration;
    const filesMap = this.files.get();
    const currentPackageJson = findPackageJsonContent(filesMap);
    const pkgDiff = diffPackageJsonDependencies(this.#lastKnownPackageJson, currentPackageJson);

    if (currentPackageJson) {
      this.#lastKnownPackageJson = currentPackageJson;
    }

    const hasExplicitShellInstall = options?.artifactId
      ? this.#artifactsWithShellInstall.has(options.artifactId)
      : false;

    const missingPackages = findMissingImportedPackages(filesMap).filter(
      (pkg) => !this.#attemptedAutoInstallPackages.has(pkg),
    );

    if ((!pkgDiff.changed || hasExplicitShellInstall) && missingPackages.length === 0) {
      return false;
    }

    if (missingPackages.length > 0) {
      missingPackages.forEach((pkg) => this.#attemptedAutoInstallPackages.add(pkg));
    }

    const packagesToInstall = missingPackages.length > 0 ? missingPackages : undefined;

    const reason =
      options?.reason ||
      (packagesToInstall
        ? `Auto-installing imported packages: ${packagesToInstall.join(', ')}`
        : `Syncing updated package.json dependencies (${[...pkgDiff.added, ...pkgDiff.updated].join(', ')})`);

    let didInstall = false;

    await this.addToExecutionQueue(async () => {
      if (generation !== this.#actionGeneration || !this.autoInstallAndHealEnabled.get()) {
        return;
      }

      const result = await this.#runAutoNpmInstall(packagesToInstall, reason);

      if (generation !== this.#actionGeneration) {
        return;
      }

      if (result.ok) {
        didInstall = true;
        this.#previewsStore.refreshAllPreviews();
      } else if (result.output || result.error) {
        const alert: ActionAlert = {
          type: 'error',
          title: 'Dependency Auto-Install Failed',
          description: reason,
          content: result.output || result.error || 'npm install failed',
          source: 'terminal',
        };
        this.actionAlert.set(alert);
        this.scheduleAutoHeal(alert, 400);
      }
    });

    return didInstall;
  }

  #schedulePostArtifactDependencyCheck(artifactId: string, generation: number) {
    if (!this.autoInstallAndHealEnabled.get()) {
      return;
    }

    if (this.#dependencyCheckTimer) {
      clearTimeout(this.#dependencyCheckTimer);
    }

    this.#dependencyCheckTimer = setTimeout(() => {
      this.#dependencyCheckTimer = undefined;

      if (generation !== this.#actionGeneration || !this.autoInstallAndHealEnabled.get()) {
        return;
      }

      void this.ensureProjectDependenciesInstalled({ artifactId });
    }, 550);
  }

  /**
   * Drops the workbench and the container contents of the chat being left behind.
   *
   * The messages, the artifacts and the files on disk all describe one chat, so
   * a switch has to clear them together. Awaited by the caller so the incoming
   * chat only starts writing once the outgoing project is gone.
   */
  async resetWorkbench(isCurrent: () => boolean = () => true) {
    if (!isCurrent()) {
      return;
    }

    /*
     * Invalidate streamed callbacks immediately, then let any filesystem work
     * already in progress finish before clearing the container.
     */
    this.#actionGeneration++;
    this.projectGeneration.set(this.projectGeneration.get() + 1);

    if (this.#autoHealTimer) {
      clearTimeout(this.#autoHealTimer);
      this.#autoHealTimer = undefined;
    }

    if (this.#dependencyCheckTimer) {
      clearTimeout(this.#dependencyCheckTimer);
      this.#dependencyCheckTimer = undefined;
    }

    for (const pending of this.#pendingStreamActions.values()) {
      clearTimeout(pending.timer);
    }

    this.#pendingStreamActions.clear();

    const outgoingArtifacts = Object.values(this.artifacts.get());
    const outgoingExecution = this.boltTerminal.executionState.get();

    for (const artifact of outgoingArtifacts) {
      artifact.runner.abortAllActions();
    }

    /*
     * Capture and interrupt the outgoing command before awaiting the queue.
     * A later command must never be stopped by a delayed reset.
     */
    const stopped = outgoingExecution?.active ? this.boltTerminal.stop(outgoingExecution.sessionId) : Promise.resolve();

    await Promise.all([this.waitForExecutionQueue(), stopped]);

    if (!isCurrent()) {
      return;
    }

    this.#previewsStore.reset();

    this.artifacts.set({});
    this.artifactIdList = [];
    this.showWorkbench.set(true);
    this.currentView.set('code');
    this.userSelectedView.set(undefined);
    this.unsavedFiles.set(new Set<string>());
    this.setSelectedFile(undefined);
    this.#editorStore.setDocuments({});
    this.clearAlert();
    this.clearSupabaseAlert();
    this.clearDeployAlert();
    this.checkpoints.set([]);
    this.isRestoringCheckpoint.set(false);
    this.resetAutoHeal();
    this.pendingAiFixRequest.set(undefined);
    this.pendingVisualEditRequest.set(undefined);
    this.lastAiEditCheckpoint.set(undefined);
    this.autoInstallStatus.set({ isInstalling: false });
    this.#aiTurnCheckpoints.clear();
    this.#aiTurnCheckpointPromises.clear();
    this.#reloadedMessages.clear();
    this.#artifactsWithShellInstall.clear();
    this.#attemptedAutoInstallPackages.clear();
    this.#lastKnownPackageJson = undefined;

    // A fresh container cannot have any outgoing project files to clear.
    await this.#filesStore.reset({ clearContainer: webcontainerContext.loaded, skipUnusedWorkspace: true });
  }

  toggleTerminal(value?: boolean) {
    this.#terminalStore.toggleTerminal(value);
  }

  writeToBoltTerminal(data: string) {
    this.#terminalStore.writeToBoltTerminal(data);
  }

  attachTerminal(terminal: ITerminal, terminalName?: string) {
    this.#terminalStore.attachTerminal(terminal, terminalName);
  }
  attachBoltTerminal(terminal: ITerminal) {
    this.#terminalStore.attachBoltTerminal(terminal);
  }

  detachTerminal(terminal: ITerminal) {
    this.#terminalStore.detachTerminal(terminal);
  }

  onTerminalResize(cols: number, rows: number) {
    this.#terminalStore.onTerminalResize(cols, rows);
  }

  setDocuments(files: FileMap) {
    this.#editorStore.setDocuments(files);

    if (this.currentDocument.get() === undefined) {
      // we find the first file and select it
      for (const [filePath, dirent] of Object.entries(files)) {
        if (dirent?.type === 'file') {
          this.setSelectedFile(filePath);
          break;
        }
      }
    }
  }

  setShowWorkbench(show: boolean) {
    this.showWorkbench.set(show);
  }

  /**
   * Select a workbench view tab. When `userInitiated` is true, the choice is
   * remembered so that automatic view switches (e.g. preview becoming available)
   * don't override the user's explicit preference.
   */
  selectWorkbenchView(view: WorkbenchViewType, options?: { userInitiated?: boolean }) {
    if (options?.userInitiated) {
      this.userSelectedView.set(view);
    }

    this.currentView.set(view);
  }

  setCurrentDocumentContent(newContent: string) {
    const filePath = this.currentDocument.get()?.filePath;

    if (!filePath) {
      return;
    }

    const originalContent = this.#filesStore.getFile(filePath)?.content;
    const unsavedChanges = originalContent !== undefined && originalContent !== newContent;

    this.#editorStore.updateFile(filePath, newContent);

    const currentDocument = this.currentDocument.get();

    if (currentDocument) {
      const previousUnsavedFiles = this.unsavedFiles.get();

      if (unsavedChanges && previousUnsavedFiles.has(currentDocument.filePath)) {
        return;
      }

      const newUnsavedFiles = new Set(previousUnsavedFiles);

      if (unsavedChanges) {
        newUnsavedFiles.add(currentDocument.filePath);
      } else {
        newUnsavedFiles.delete(currentDocument.filePath);
      }

      this.unsavedFiles.set(newUnsavedFiles);
    }
  }

  setCurrentDocumentScrollPosition(position: ScrollPosition) {
    const editorDocument = this.currentDocument.get();

    if (!editorDocument) {
      return;
    }

    const { filePath } = editorDocument;

    this.#editorStore.updateScrollPosition(filePath, position);
  }

  setSelectedFile(filePath: string | undefined) {
    this.#editorStore.setSelectedFile(filePath);
  }

  async saveFile(filePath: string) {
    const documents = this.#editorStore.documents.get();
    const document = documents[filePath];

    if (document === undefined) {
      return;
    }

    /*
     * For scoped locks, we would need to implement diff checking here
     * to determine if the user is modifying existing code or just adding new code
     * This is a more complex feature that would be implemented in a future update
     */

    await this.#filesStore.saveFile(filePath, document.value);

    const newUnsavedFiles = new Set(this.unsavedFiles.get());
    newUnsavedFiles.delete(filePath);

    this.unsavedFiles.set(newUnsavedFiles);
  }

  /** Persist a complete UTF-8 file body while preserving FilesStore change history. */
  async saveFileContent(filePath: string, content: string) {
    const file = this.#filesStore.getFile(filePath);

    if (!file) {
      return this.createFile(filePath, content);
    }

    if (file.isBinary) {
      throw new Error(`Cannot write text content to a binary file: ${filePath}`);
    }

    if (this.isFileLocked(filePath).locked) {
      throw new Error(`Cannot write a locked file: ${filePath}`);
    }

    this.#editorStore.updateFile(filePath, content);
    await this.#filesStore.saveFile(filePath, content);

    const newUnsavedFiles = new Set(this.unsavedFiles.get());
    newUnsavedFiles.delete(filePath);
    this.unsavedFiles.set(newUnsavedFiles);

    return true;
  }

  /** Creates a pre-apply checkpoint before writing a code block snippet directly to disk. */
  async applyCodeBlockWithCheckpoint(
    filePath: string,
    content: string,
  ): Promise<{ checkpointId?: string; relativePath: string }> {
    const relativePath = extractRelativePath(filePath);

    let checkpointId: string | undefined;

    try {
      const checkpoint = await this.createCheckpoint(`Before applying ${relativePath}`, 'ai-artifact');
      checkpointId = checkpoint.id;
      this.lastAiEditCheckpoint.set({
        id: checkpoint.id,
        messageId: `codeblock-${Date.now()}`,
        label: checkpoint.label,
        createdAt: checkpoint.createdAt,
        filePaths: [relativePath],
      });
    } catch (error) {
      logger.warn('Failed to create pre-apply checkpoint', error);
    }

    await this.saveFileContent(filePath, content);

    return { checkpointId, relativePath };
  }

  async saveCurrentDocument() {
    const currentDocument = this.currentDocument.get();

    if (currentDocument === undefined) {
      return;
    }

    await this.saveFile(currentDocument.filePath);
  }

  resetCurrentDocument() {
    const currentDocument = this.currentDocument.get();

    if (currentDocument === undefined) {
      return;
    }

    const { filePath } = currentDocument;
    const file = this.#filesStore.getFile(filePath);

    if (!file) {
      return;
    }

    this.setCurrentDocumentContent(file.content);
  }

  async saveAllFiles() {
    for (const filePath of this.unsavedFiles.get()) {
      await this.saveFile(filePath);
    }
  }

  getFileModifcations() {
    return this.#filesStore.getFileModifications();
  }

  getModifiedFiles() {
    return this.#filesStore.getModifiedFiles();
  }

  resetAllFileModifications() {
    this.#filesStore.resetFileModifications();
  }

  /**
   * Lock a file to prevent edits
   * @param filePath Path to the file to lock
   * @returns True if the file was successfully locked
   */
  lockFile(filePath: string) {
    return this.#filesStore.lockFile(filePath);
  }

  /**
   * Lock a folder and all its contents to prevent edits
   * @param folderPath Path to the folder to lock
   * @returns True if the folder was successfully locked
   */
  lockFolder(folderPath: string) {
    return this.#filesStore.lockFolder(folderPath);
  }

  /**
   * Unlock a file to allow edits
   * @param filePath Path to the file to unlock
   * @returns True if the file was successfully unlocked
   */
  unlockFile(filePath: string) {
    return this.#filesStore.unlockFile(filePath);
  }

  /**
   * Unlock a folder and all its contents to allow edits
   * @param folderPath Path to the folder to unlock
   * @returns True if the folder was successfully unlocked
   */
  unlockFolder(folderPath: string) {
    return this.#filesStore.unlockFolder(folderPath);
  }

  /**
   * Check if a file is locked
   * @param filePath Path to the file to check
   * @returns Object with locked status, lock mode, and what caused the lock
   */
  isFileLocked(filePath: string) {
    return this.#filesStore.isFileLocked(filePath);
  }

  /**
   * Check if a folder is locked
   * @param folderPath Path to the folder to check
   * @returns Object with locked status, lock mode, and what caused the lock
   */
  isFolderLocked(folderPath: string) {
    return this.#filesStore.isFolderLocked(folderPath);
  }

  /**
   * Clear all locks for the current chat (useful when streaming errors occur)
   */
  clearAllLocks() {
    return this.#filesStore.clearAllLocksForCurrentChat();
  }

  async createFile(filePath: string, content: string | Uint8Array = '') {
    try {
      const success = await this.#filesStore.createFile(filePath, content);

      if (success) {
        this.setSelectedFile(filePath);

        /*
         * For empty files, we need to ensure they're not marked as unsaved
         * Only check for empty string, not empty Uint8Array
         */
        if (typeof content === 'string' && content === '') {
          const newUnsavedFiles = new Set(this.unsavedFiles.get());
          newUnsavedFiles.delete(filePath);
          this.unsavedFiles.set(newUnsavedFiles);
        }
      }

      return success;
    } catch (error) {
      console.error('Failed to create file:', error);
      throw error;
    }
  }

  async createFolder(folderPath: string) {
    try {
      return await this.#filesStore.createFolder(folderPath);
    } catch (error) {
      console.error('Failed to create folder:', error);
      throw error;
    }
  }

  async deleteFile(filePath: string) {
    try {
      const currentDocument = this.currentDocument.get();
      const isCurrentFile = currentDocument?.filePath === filePath;

      const success = await this.#filesStore.deleteFile(filePath);

      if (success) {
        const newUnsavedFiles = new Set(this.unsavedFiles.get());

        if (newUnsavedFiles.has(filePath)) {
          newUnsavedFiles.delete(filePath);
          this.unsavedFiles.set(newUnsavedFiles);
        }

        if (isCurrentFile) {
          const files = this.files.get();

          let nextFile: string | undefined = undefined;

          for (const [path, dirent] of Object.entries(files)) {
            if (dirent?.type === 'file') {
              nextFile = path;
              break;
            }
          }

          this.setSelectedFile(nextFile);
        }
      }

      return success;
    } catch (error) {
      console.error('Failed to delete file:', error);
      throw error;
    }
  }

  async deleteFolder(folderPath: string) {
    try {
      const currentDocument = this.currentDocument.get();
      const isInCurrentFolder = currentDocument?.filePath?.startsWith(folderPath + '/');

      const success = await this.#filesStore.deleteFolder(folderPath);

      if (success) {
        const unsavedFiles = this.unsavedFiles.get();
        const newUnsavedFiles = new Set<string>();

        for (const file of unsavedFiles) {
          if (!file.startsWith(folderPath + '/')) {
            newUnsavedFiles.add(file);
          }
        }

        if (newUnsavedFiles.size !== unsavedFiles.size) {
          this.unsavedFiles.set(newUnsavedFiles);
        }

        if (isInCurrentFolder) {
          const files = this.files.get();

          let nextFile: string | undefined = undefined;

          for (const [path, dirent] of Object.entries(files)) {
            if (dirent?.type === 'file') {
              nextFile = path;
              break;
            }
          }

          this.setSelectedFile(nextFile);
        }
      }

      return success;
    } catch (error) {
      console.error('Failed to delete folder:', error);
      throw error;
    }
  }

  abortAllActions() {
    const artifacts = this.artifacts.get();

    for (const artifact of Object.values(artifacts)) {
      if (artifact.runner) {
        artifact.runner.abortAllActions();
      }
    }

    if (this.boltTerminal) {
      try {
        this.boltTerminal.terminal?.input('\x03');
      } catch (error) {
        console.error('Failed to interrupt terminal during abort:', error);
      }
    }

    if (this.#dependencyCheckTimer) {
      clearTimeout(this.#dependencyCheckTimer);
      this.#dependencyCheckTimer = undefined;
    }

    this.clearAlert();
  }

  setReloadedMessages(messages: string[]) {
    this.#reloadedMessages = new Set(messages);
  }

  addArtifact({ messageId, title, id, type }: ArtifactCallbackData) {
    const artifact = this.#getArtifact(id);

    if (artifact) {
      return;
    }

    if (!this.artifactIdList.includes(id)) {
      this.artifactIdList.push(id);
    }

    this.artifacts.setKey(id, {
      id,
      title,
      closed: false,
      type,
      runner: new ActionRunner(
        webcontainer,
        () => this.boltTerminal,
        (alert) => {
          if (this.#reloadedMessages.has(messageId)) {
            return;
          }

          this.actionAlert.set(alert);
          this.scheduleAutoHeal(alert);
        },
        (alert) => {
          if (this.#reloadedMessages.has(messageId)) {
            return;
          }

          this.supabaseAlert.set(alert);
        },
        (alert) => {
          if (this.#reloadedMessages.has(messageId)) {
            return;
          }

          this.deployAlert.set(alert);
        },
      ),
    });
  }

  updateArtifact({ artifactId }: ArtifactCallbackData, state: Partial<ArtifactUpdateState>) {
    if (!artifactId) {
      return;
    }

    const artifact = this.#getArtifact(artifactId);

    if (!artifact) {
      return;
    }

    this.artifacts.setKey(artifactId, { ...artifact, ...state });
  }
  addAction(data: ActionCallbackData) {
    // this._addAction(data);

    this.addToExecutionQueue(() => this._addAction(data));
  }
  async _addAction(data: ActionCallbackData) {
    const { artifactId } = data;

    const artifact = this.#getArtifact(artifactId);

    if (!artifact) {
      unreachable('Artifact not found');
    }

    return artifact.runner.addAction(data);
  }

  runAction(data: ActionCallbackData, isStreaming: boolean = false) {
    const generation = this.#actionGeneration;
    const streamKey = `${data.artifactId}:${data.actionId}`;

    if (isStreaming) {
      const pending = this.#pendingStreamActions.get(streamKey);

      if (pending) {
        clearTimeout(pending.timer);
      }

      const timer = setTimeout(() => {
        this.#pendingStreamActions.delete(streamKey);

        if (generation === this.#actionGeneration) {
          void this.#trackAction(data, true, generation).catch((error) => {
            logger.error('Streamed action failed', error);
          });
        }
      }, 100);

      this.#pendingStreamActions.set(streamKey, { data, generation, timer });
    } else {
      const queuedAction = this.addToExecutionQueue(() => this.#trackAction(data, isStreaming, generation));

      if (data.action.type === 'file') {
        this.#fileActionQueue = queuedAction;
      }
    }
  }
  async #trackAction(data: ActionCallbackData, isStreaming: boolean, generation: number) {
    if (generation !== this.#actionGeneration) {
      return;
    }

    const task = this._runAction(data, isStreaming, generation);
    this.#inFlightActionTasks.add(task);

    try {
      await task;
    } finally {
      this.#inFlightActionTasks.delete(task);
    }
  }

  async _runAction(data: ActionCallbackData, isStreaming: boolean = false, generation = this.#actionGeneration) {
    if (generation !== this.#actionGeneration) {
      return;
    }

    const { artifactId } = data;

    const artifact = this.#getArtifact(artifactId);

    if (!artifact) {
      unreachable('Artifact not found');
    }

    const action = artifact.runner.actions.get()[data.actionId];

    if (!action || action.executed) {
      return;
    }

    if (data.action.type === 'file') {
      if (!data.action.filePath) {
        if (!this.#skippedFileActions.has(action)) {
          this.#skippedFileActions.add(action);
          logger.warn('File action has no filePath; it cannot be written to the project');
        }

        return;
      }

      const wc = await webcontainer;

      if (generation !== this.#actionGeneration) {
        return;
      }

      const fullPath = path.isAbsolute(data.action.filePath)
        ? path.normalize(data.action.filePath)
        : path.join(wc.workdir, data.action.filePath);

      const relativePath = path.relative(wc.workdir, fullPath);

      if (relativePath === '..' || relativePath.startsWith('../') || path.isAbsolute(relativePath)) {
        throw new Error(`Cannot update file outside the project directory: ${data.action.filePath}`);
      }

      if (!INITIAL_ARTIFACT_IDS.has(artifactId) && data.messageId) {
        await this.ensureAiTurnCheckpoint(data.messageId, fullPath);

        if (generation !== this.#actionGeneration) {
          return;
        }
      }

      /*
       * For scoped locks, we would need to implement diff checking here
       * to determine if the AI is modifying existing code or just adding new code
       * This is a more complex feature that would be implemented in a future update
       */

      if (this.selectedFile.value !== fullPath) {
        this.setSelectedFile(fullPath);
      }

      if (this.currentView.value !== 'code' && this.userSelectedView.get() === undefined) {
        this.currentView.set('code');
      }

      const doc = this.#editorStore.documents.get()[fullPath];

      if (!doc) {
        await artifact.runner.runAction(data, isStreaming);

        if (generation !== this.#actionGeneration) {
          return;
        }
      }

      /*
       * The first write can happen before FilesStore's WebContainer watcher
       * is ready. Register the file directly when that watcher has not
       * populated the store, so imported projects do not remain invisible
       * in the file tree and editor.
       */
      if (!this.#filesStore.getFile(fullPath)) {
        await this.#filesStore.createFile(fullPath, data.action.content);

        if (generation !== this.#actionGeneration) {
          return;
        }
      }

      this.#editorStore.updateFile(fullPath, data.action.content);

      if (!isStreaming && data.action.content) {
        await this.saveFile(fullPath);

        if (generation !== this.#actionGeneration) {
          return;
        }
      }

      if (this.#lastKnownPackageJson === undefined) {
        const existingPkgJson = findPackageJsonContent(this.files.get());

        if (existingPkgJson !== undefined) {
          this.#lastKnownPackageJson = existingPkgJson;
        }
      }

      if (!isStreaming) {
        await artifact.runner.runAction(data);
        this.resetAllFileModifications();

        if (!INITIAL_ARTIFACT_IDS.has(artifactId)) {
          if (relativePath === 'package.json' || /\.(?:[cm]?[jt]sx?)$/i.test(relativePath)) {
            this.#schedulePostArtifactDependencyCheck(artifactId, generation);
          }
        } else if (relativePath === 'package.json' && typeof data.action.content === 'string') {
          this.#lastKnownPackageJson = data.action.content;
        }
      }
    } else {
      if (
        data.action.type === 'shell' &&
        typeof data.action.content === 'string' &&
        /\b(?:npm|pnpm|yarn|bun)\s+(?:i|install|add)\b/i.test(data.action.content)
      ) {
        this.#artifactsWithShellInstall.add(artifactId);
      }

      await artifact.runner.runAction(data);
    }
  }

  #getArtifact(id: string) {
    const artifacts = this.artifacts.get();
    return artifacts[id];
  }

  async downloadZip() {
    const files = this.files.get();
    const [zipModule, fileSaverModule] = await Promise.all([import('jszip'), import('file-saver')]);
    const zip = new zipModule.default();

    // Get the project name from the description input, or use a default name
    const projectName = (persistence.description?.value ?? 'project').toLocaleLowerCase().split(' ').join('_');

    // Generate a simple 6-character hash based on the current timestamp
    const timestampHash = Date.now().toString(36).slice(-6);
    const uniqueProjectName = `${projectName}_${timestampHash}`;

    for (const [filePath, dirent] of Object.entries(files)) {
      if (dirent?.type === 'file' && !dirent.isBinary) {
        const relativePath = extractRelativePath(filePath);

        // split the path into segments
        const pathSegments = relativePath.split('/');

        // if there's more than one segment, we need to create folders
        if (pathSegments.length > 1) {
          let currentFolder = zip;

          for (let i = 0; i < pathSegments.length - 1; i++) {
            currentFolder = currentFolder.folder(pathSegments[i])!;
          }
          currentFolder.file(pathSegments[pathSegments.length - 1], dirent.content);
        } else {
          // if there's only one segment, it's a file in the root
          zip.file(relativePath, dirent.content);
        }
      }
    }

    // Generate the zip file and save it
    const content = await zip.generateAsync({ type: 'blob' });
    fileSaverModule.default.saveAs(content, `${uniqueProjectName}.zip`);
  }

  async syncFiles(targetHandle: FileSystemDirectoryHandle) {
    const files = this.files.get();
    const syncedFiles = [];

    for (const [filePath, dirent] of Object.entries(files)) {
      if (dirent?.type === 'file' && !dirent.isBinary) {
        const relativePath = extractRelativePath(filePath);
        const pathSegments = relativePath.split('/');

        let currentHandle = targetHandle;

        for (let i = 0; i < pathSegments.length - 1; i++) {
          currentHandle = await currentHandle.getDirectoryHandle(pathSegments[i], { create: true });
        }

        // create or get the file
        const fileHandle = await currentHandle.getFileHandle(pathSegments[pathSegments.length - 1], {
          create: true,
        });

        // write the file content
        const writable = await fileHandle.createWritable();
        await writable.write(dirent.content);
        await writable.close();

        syncedFiles.push(relativePath);
      }
    }

    return syncedFiles;
  }

  async pushToRepository(
    provider: 'github' | 'gitlab',
    repoName: string,
    commitMessage?: string,
    username?: string,
    token?: string,
    isPrivate: boolean = false,
    branchName: string = 'main',
  ) {
    const { pushProjectToRepository } = await import('~/lib/services/repository-push');
    return pushProjectToRepository(
      () => this.files.get(),
      provider,
      repoName,
      commitMessage,
      username,
      token,
      isPrivate,
      branchName,
    );
  }
}

export const workbenchStore = new WorkbenchStore();
