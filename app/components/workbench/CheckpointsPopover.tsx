import { useStore } from '@nanostores/react';
import * as Popover from '@radix-ui/react-popover';
import { memo, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import { ConfirmationDialog } from '~/components/ui/Dialog';
import type { CheckpointDiffEntry, CheckpointReason, WorkspaceCheckpoint } from '~/lib/persistence/checkpoints';
import { workbenchStore } from '~/lib/stores/workbench';
import { classNames } from '~/utils/classNames';

const REASON_LABELS: Record<CheckpointReason, string> = {
  manual: 'Manual',
  'ai-artifact': 'Pre-AI',
  'auto-heal': 'Pre-Heal',
  'visual-edit': 'Visual Edit',
  'pre-rollback': 'Pre-Rollback',
};

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));

  if (diffSec < 60) {
    return `${diffSec}s ago`;
  }

  const diffMin = Math.floor(diffSec / 60);

  if (diffMin < 60) {
    return `${diffMin}m ago`;
  }

  const diffHr = Math.floor(diffMin / 60);

  if (diffHr < 24) {
    return `${diffHr}h ago`;
  }

  return new Date(timestamp).toLocaleDateString();
}

export const CheckpointsPopover = memo(() => {
  const checkpoints = useStore(workbenchStore.checkpoints);
  const isRestoring = useStore(workbenchStore.isRestoringCheckpoint);
  const [open, setOpen] = useState(false);
  const [snapshotLabel, setSnapshotLabel] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [expandedDiffId, setExpandedDiffId] = useState<string | null>(null);
  const [confirmRollback, setConfirmRollback] = useState<WorkspaceCheckpoint | null>(null);

  useEffect(() => {
    if (open) {
      void workbenchStore.loadCheckpoints();
    }
  }, [open]);

  const activeDiffEntries = useMemo<CheckpointDiffEntry[]>(() => {
    if (!expandedDiffId) {
      return [];
    }

    return workbenchStore.diffCheckpoint(expandedDiffId);
  }, [expandedDiffId, checkpoints]);

  const handleSaveSnapshot = async () => {
    setIsSaving(true);

    try {
      const label = snapshotLabel.trim() || `Checkpoint ${checkpoints.length + 1}`;
      await workbenchStore.createCheckpoint(label, 'manual');
      setSnapshotLabel('');
      toast.success(`Saved checkpoint "${label}"`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to create checkpoint');
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmRollback = async () => {
    if (!confirmRollback) {
      return;
    }

    const target = confirmRollback;
    setConfirmRollback(null);

    try {
      const { restoredCount, removedCount } = await workbenchStore.rollbackToCheckpoint(target.id);
      toast.success(`Rolled back to "${target.label}" (${restoredCount} restored, ${removedCount} removed)`);
      setExpandedDiffId(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to roll back checkpoint');
    }
  };

  const handleDeleteCheckpoint = async (checkpoint: WorkspaceCheckpoint) => {
    try {
      await workbenchStore.removeCheckpoint(checkpoint.id);

      if (expandedDiffId === checkpoint.id) {
        setExpandedDiffId(null);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to delete checkpoint');
    }
  };

  return (
    <>
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger asChild>
          <button
            type="button"
            className="flex items-center gap-1.5 rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 px-2.5 py-1 text-xs font-medium text-bolt-elements-textPrimary transition-colors hover:bg-bolt-elements-background-depth-3"
            title="Manage workspace checkpoints and rollback"
          >
            <span className="i-ph:clock-counter-clockwise text-sm text-accent-500" />
            <span>Checkpoints</span>
            {checkpoints.length > 0 && (
              <span className="rounded bg-bolt-elements-background-depth-3 px-1.5 py-0.5 text-[10px] text-bolt-elements-textSecondary">
                {checkpoints.length}
              </span>
            )}
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            align="end"
            sideOffset={8}
            className="z-[260] w-96 max-w-[calc(100vw-2rem)] rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-3 shadow-2xl outline-none"
          >
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-bolt-elements-textPrimary">Workspace Checkpoints</h3>
                <p className="text-[11px] text-bolt-elements-textTertiary">
                  Create snapshots or roll back files atomically
                </p>
              </div>
              {isRestoring && <span className="i-ph:spinner animate-spin text-base text-accent-500" />}
            </div>

            <div className="mb-3 flex gap-1.5">
              <input
                type="text"
                value={snapshotLabel}
                onChange={(event) => setSnapshotLabel(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !isSaving) {
                    void handleSaveSnapshot();
                  }
                }}
                placeholder="Snapshot label (optional)"
                aria-label="Checkpoint label"
                className="flex-1 rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 px-2.5 py-1.5 text-xs text-bolt-elements-textPrimary placeholder:text-bolt-elements-textTertiary focus:border-accent-500 focus:outline-none"
              />
              <button
                type="button"
                disabled={isSaving || isRestoring}
                onClick={() => void handleSaveSnapshot()}
                className="rounded-md bg-accent-500 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSaving ? 'Saving...' : 'Save'}
              </button>
            </div>

            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {checkpoints.length === 0 ? (
                <div className="rounded-lg border border-dashed border-bolt-elements-borderColor p-4 text-center text-xs text-bolt-elements-textTertiary">
                  No checkpoints saved for this workspace yet. Automatic snapshots are created before AI edits and
                  auto-heal runs.
                </div>
              ) : (
                checkpoints.map((cp) => {
                  const isDiffOpen = expandedDiffId === cp.id;

                  return (
                    <div
                      key={cp.id}
                      className="rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 p-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-medium text-bolt-elements-textPrimary">
                              {cp.label}
                            </span>
                            <span className="shrink-0 rounded bg-bolt-elements-background-depth-3 px-1.5 py-0.5 text-[10px] text-bolt-elements-textSecondary">
                              {REASON_LABELS[cp.reason]}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-bolt-elements-textTertiary">
                            {formatRelativeTime(cp.createdAt)} · {cp.fileCount} files
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setExpandedDiffId(isDiffOpen ? null : cp.id)}
                            className={classNames(
                              'rounded border border-bolt-elements-borderColor px-2 py-1 text-[11px] transition-colors',
                              isDiffOpen
                                ? 'bg-bolt-elements-item-backgroundAccent text-bolt-elements-item-contentAccent'
                                : 'bg-bolt-elements-background-depth-2 text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary',
                            )}
                          >
                            Diff
                          </button>
                          <button
                            type="button"
                            disabled={isRestoring}
                            onClick={() => setConfirmRollback(cp)}
                            className="rounded bg-bolt-elements-button-primary-background px-2 py-1 text-[11px] font-medium text-bolt-elements-button-primary-text transition-colors hover:bg-bolt-elements-button-primary-backgroundHover disabled:opacity-50"
                          >
                            Rollback
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete checkpoint ${cp.label}`}
                            onClick={() => void handleDeleteCheckpoint(cp)}
                            className="rounded p-1 text-bolt-elements-textTertiary transition-colors hover:bg-bolt-elements-background-depth-3 hover:text-bolt-elements-button-danger-text"
                          >
                            <span className="i-ph:trash text-xs" />
                          </button>
                        </div>
                      </div>

                      {isDiffOpen && (
                        <div className="mt-2 max-h-36 overflow-y-auto rounded border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-2 text-[11px]">
                          {activeDiffEntries.length === 0 ? (
                            <p className="text-bolt-elements-textTertiary">
                              Workspace matches this checkpoint (0 differences).
                            </p>
                          ) : (
                            <ul className="space-y-1">
                              {activeDiffEntries.map((entry) => (
                                <li key={entry.filePath} className="flex items-center justify-between gap-2 font-mono">
                                  <span className="truncate text-bolt-elements-textSecondary">{entry.filePath}</span>
                                  <span className="shrink-0">
                                    {entry.status === 'added' && <span className="text-amber-500">added</span>}
                                    {entry.status === 'removed' && <span className="text-red-500">removed</span>}
                                    {entry.status === 'modified' && (
                                      <span>
                                        <span className="text-green-500">+{entry.additions}</span>{' '}
                                        <span className="text-red-500">-{entry.deletions}</span>
                                      </span>
                                    )}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>

      <ConfirmationDialog
        isOpen={confirmRollback !== null}
        onClose={() => setConfirmRollback(null)}
        onConfirm={() => void handleConfirmRollback()}
        title="Roll back workspace checkpoint?"
        description={
          confirmRollback
            ? `This will restore ${confirmRollback.fileCount} files to "${confirmRollback.label}". A safety snapshot of your current state will be saved automatically before restoring.`
            : ''
        }
        confirmLabel="Roll Back"
        cancelLabel="Cancel"
        variant="default"
      />
    </>
  );
});
