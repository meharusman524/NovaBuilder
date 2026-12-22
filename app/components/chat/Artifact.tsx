import { useStore } from '@nanostores/react';
import { AnimatePresence, motion } from 'framer-motion';
import { RotateCcw } from 'lucide-react';
import { atom, map } from 'nanostores';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import { CodeBlock } from './CodeBlock';
import type { ActionState } from '~/lib/runtime/action-runner';
import { workbenchStore, type AiEditCheckpointSummary } from '~/lib/stores/workbench';
import { classNames } from '~/utils/classNames';
import { WORK_DIR } from '~/utils/constants';
import { cubicEasingFn } from '~/utils/easings';

interface ArtifactProps {
  messageId: string;
  artifactId: string;
}

const EMPTY_ACTIONS_STORE = map<Record<string, ActionState>>({});
const EMPTY_CHECKPOINT_ATOM = atom<AiEditCheckpointSummary | undefined>(undefined);
const FALSE_ATOM = atom<boolean>(false);

export const Artifact = memo(({ messageId, artifactId }: ArtifactProps) => {
  const userToggledActions = useRef(false);
  const [showActions, setShowActions] = useState(false);

  const artifacts = useStore(workbenchStore.artifacts);
  const lastAiEditCheckpoint = useStore(workbenchStore.lastAiEditCheckpoint ?? EMPTY_CHECKPOINT_ATOM);
  const isRestoringCheckpoint = useStore(workbenchStore.isRestoringCheckpoint ?? FALSE_ATOM);
  const artifact = artifacts[artifactId];

  /*
   * `artifactId` comes from the rendered message text, while the artifacts map
   * is filled by a parse pass that runs after render. The two are therefore out
   * of step for a render or two whenever the workbench is emptied, e.g. when
   * another chat is opened. Nothing to draw until the entry comes back.
   */
  const actionStates = artifact?.runner?.actions ?? EMPTY_ACTIONS_STORE;

  const rawActions = useStore(actionStates);

  const actions = useMemo(() => {
    // Filter out Supabase actions except for migrations
    return Object.values(rawActions).filter((action) => {
      // Exclude actions with type 'supabase' or actions that contain 'supabase' in their content
      return action.type !== 'supabase' && !(action.type === 'shell' && action.content?.includes('supabase'));
    });
  }, [rawActions]);

  const toggleActions = () => {
    userToggledActions.current = true;
    setShowActions(!showActions);
  };

  useEffect(() => {
    if (actions.length > 0 && !showActions && !userToggledActions.current) {
      setShowActions(true);
    }
  }, [actions.length, showActions]);

  if (!artifact) {
    return null;
  }

  const failed = actions.some((action) => action.status === 'failed');
  const interrupted = actions.some((action) => action.status === 'aborted');
  const emptySetup = artifact.closed && actions.length === 0;

  const allActionFinished =
    actions.length > 0 &&
    actions.every((action) => action.status === 'complete' || (action.type === 'start' && action.status === 'running'));
  const setupStatus = failed
    ? 'failed'
    : interrupted || emptySetup
      ? 'aborted'
      : allActionFinished
        ? 'complete'
        : 'running';

  const restored = artifact.id === 'restored-project-setup';

  // Render terminal states for empty, failed, and cancelled setup artifacts.
  const setupTitles = {
    failed: restored ? 'Project Restore Failed' : 'Project Setup Failed',
    aborted: restored ? 'Project Restore Incomplete' : 'Project Setup Incomplete',
    complete: restored ? 'Project Restored' : 'Project Created',
    running: restored ? 'Restoring Project...' : 'Creating Project...',
  };

  const dynamicTitle = artifact.type === 'bundled' ? setupTitles[setupStatus] : artifact.title;

  const setupDescription = failed
    ? 'One or more setup actions failed.'
    : interrupted
      ? 'Project setup was interrupted.'
      : emptySetup
        ? 'No setup actions were generated.'
        : allActionFinished
          ? restored
            ? 'Restore files from snapshot'
            : 'Initial files created'
          : 'Creating initial files';

  const hasMatchingCheckpoint = Boolean(
    lastAiEditCheckpoint &&
    messageId &&
    lastAiEditCheckpoint.messageId === messageId &&
    actions.some((a) => a.type === 'file'),
  );

  const handleInstantRollback = async () => {
    if (!lastAiEditCheckpoint || isRestoringCheckpoint) {
      return;
    }

    try {
      const { restoredCount, removedCount } = await workbenchStore.rollbackToCheckpoint(lastAiEditCheckpoint.id);
      toast.success(`Rolled back AI edits (${restoredCount} restored, ${removedCount} removed)`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to roll back checkpoint');
    }
  };

  return (
    <>
      <div className="artifact border border-bolt-elements-borderColor flex flex-col overflow-hidden rounded-2xl w-full shadow-sm transition-border duration-150">
        <div className="flex">
          <button
            className="flex items-stretch bg-bolt-elements-artifacts-background hover:bg-bolt-elements-artifacts-backgroundHover w-full overflow-hidden"
            onClick={() => {
              const showWorkbench = workbenchStore.showWorkbench.get();
              workbenchStore.showWorkbench.set(!showWorkbench);
            }}
          >
            <div className="px-5 p-3.5 w-full text-left">
              <div className="w-full text-bolt-elements-textPrimary font-medium leading-5 text-sm">
                {/* Use the dynamic title here */}
                {dynamicTitle}
              </div>
              <div className="w-full w-full text-bolt-elements-textSecondary text-xs mt-0.5">
                Click to open Workbench
              </div>
            </div>
          </button>
          {artifact.type !== 'bundled' && <div className="bg-bolt-elements-artifacts-borderColor w-[1px]" />}
          <AnimatePresence>
            {actions.length && artifact.type !== 'bundled' && (
              <motion.button
                initial={{ width: 0 }}
                animate={{ width: 'auto' }}
                exit={{ width: 0 }}
                transition={{ duration: 0.15, ease: cubicEasingFn }}
                className="bg-bolt-elements-artifacts-background hover:bg-bolt-elements-artifacts-backgroundHover"
                onClick={toggleActions}
              >
                <div className="p-4">
                  <div className={showActions ? 'i-ph:caret-up-bold' : 'i-ph:caret-down-bold'}></div>
                </div>
              </motion.button>
            )}
          </AnimatePresence>
        </div>
        {artifact.type === 'bundled' && (
          <div className="flex items-center gap-1.5 p-5 bg-bolt-elements-actions-background border-t border-bolt-elements-artifacts-borderColor">
            <div className={classNames('text-lg', getIconColor(setupStatus))}>
              {setupStatus === 'complete' ? (
                <div className="i-ph:check"></div>
              ) : setupStatus !== 'running' ? (
                <div className="i-ph:warning-circle"></div>
              ) : (
                <div className="i-svg-spinners:90-ring-with-bg"></div>
              )}
            </div>
            <div className="text-bolt-elements-textPrimary font-medium leading-5 text-sm">{setupDescription}</div>
          </div>
        )}
        <AnimatePresence>
          {artifact.type !== 'bundled' && showActions && actions.length > 0 && (
            <motion.div
              className="actions"
              initial={{ height: 0 }}
              animate={{ height: 'auto' }}
              exit={{ height: '0px' }}
              transition={{ duration: 0.15 }}
            >
              <div className="bg-bolt-elements-artifacts-borderColor h-[1px]" />

              <div className="p-5 text-left bg-bolt-elements-actions-background">
                <ActionList actions={actions} />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        {hasMatchingCheckpoint && lastAiEditCheckpoint && (
          <div className="flex items-center justify-between gap-2 border-t border-bolt-elements-artifacts-borderColor bg-bolt-elements-background-depth-2/90 px-4 py-2 text-xs">
            <span className="truncate text-bolt-elements-textSecondary">
              Checkpoint saved before applying {lastAiEditCheckpoint.filePaths.length || 1} file
              {(lastAiEditCheckpoint.filePaths.length || 1) === 1 ? '' : 's'}
            </span>
            <button
              type="button"
              disabled={isRestoringCheckpoint}
              onClick={() => void handleInstantRollback()}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 px-2.5 py-1 text-[11px] font-medium text-bolt-elements-textPrimary hover:bg-bolt-elements-background-depth-3 disabled:opacity-50 cursor-pointer"
            >
              <RotateCcw size={12} />
              <span>{isRestoringCheckpoint ? 'Rolling back...' : 'Rollback'}</span>
            </button>
          </div>
        )}
      </div>
    </>
  );
});

interface ActionListProps {
  actions: ActionState[];
}

const actionVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0 },
};

export function openArtifactInWorkbench(filePath: any) {
  if (workbenchStore.currentView.get() !== 'code') {
    workbenchStore.currentView.set('code');
  }

  workbenchStore.setSelectedFile(`${WORK_DIR}/${filePath}`);
}

const ActionList = memo(({ actions }: ActionListProps) => {
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
      <ul className="list-none space-y-2.5">
        {actions.map((action, index) => {
          const { status, type, content } = action;
          const isLast = index === actions.length - 1;

          return (
            <motion.li
              key={index}
              variants={actionVariants}
              initial="hidden"
              animate="visible"
              transition={{
                duration: 0.2,
                ease: cubicEasingFn,
              }}
            >
              <div className="flex items-center gap-1.5 text-sm">
                <div className={classNames('text-lg', getIconColor(action.status))}>
                  {status === 'running' ? (
                    <>
                      {type !== 'start' ? (
                        <div className="i-svg-spinners:90-ring-with-bg"></div>
                      ) : (
                        <div className="i-ph:terminal-window-duotone"></div>
                      )}
                    </>
                  ) : status === 'pending' ? (
                    <div className="i-ph:circle-duotone"></div>
                  ) : status === 'complete' ? (
                    <div className="i-ph:check"></div>
                  ) : status === 'failed' || status === 'aborted' ? (
                    <div className="i-ph:x"></div>
                  ) : null}
                </div>
                {type === 'file' ? (
                  <div>
                    Create{' '}
                    <code
                      className="bg-bolt-elements-artifacts-inlineCode-background text-bolt-elements-artifacts-inlineCode-text px-1.5 py-1 rounded-md text-bolt-elements-item-contentAccent hover:underline cursor-pointer"
                      onClick={() => openArtifactInWorkbench(action.filePath)}
                    >
                      {action.filePath}
                    </code>
                  </div>
                ) : type === 'shell' ? (
                  <div className="flex items-center w-full min-h-[28px]">
                    <span className="flex-1">Run command</span>
                  </div>
                ) : type === 'start' ? (
                  <a
                    onClick={(e) => {
                      e.preventDefault();
                      workbenchStore.currentView.set('preview');
                    }}
                    className="flex items-center w-full min-h-[28px]"
                  >
                    <span className="flex-1">Start Application</span>
                  </a>
                ) : null}
              </div>
              {(type === 'shell' || type === 'start') && (
                <CodeBlock
                  className={classNames('mt-1 text-xs', {
                    'mb-3.5': !isLast,
                  })}
                  code={content}
                  language="shell"
                  disableCopy
                />
              )}
            </motion.li>
          );
        })}
      </ul>
    </motion.div>
  );
});

function getIconColor(status: ActionState['status']) {
  switch (status) {
    case 'pending': {
      return 'text-bolt-elements-textTertiary';
    }
    case 'running': {
      return 'text-bolt-elements-loader-progress';
    }
    case 'complete': {
      return 'text-bolt-elements-icon-success';
    }
    case 'aborted': {
      return 'text-bolt-elements-textSecondary';
    }
    case 'failed': {
      return 'text-bolt-elements-icon-error';
    }
    default: {
      return undefined;
    }
  }
}
