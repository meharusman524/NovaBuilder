import { useStore } from '@nanostores/react';
import { AnimatePresence, motion } from 'framer-motion';
import { ShieldCheck } from 'lucide-react';
import { atom } from 'nanostores';
import { useState } from 'react';
import { toast } from 'react-toastify';
import { getActionAlertSignature } from '~/lib/runtime/preview-error-detector';
import { workbenchStore, type AutoInstallStatus } from '~/lib/stores/workbench';
import type { ActionAlert } from '~/types/actions';
import { classNames } from '~/utils/classNames';

interface Props {
  alert: ActionAlert;
  clearAlert: () => void;
  postMessage: (message: string) => void;
}

const FALLBACK_AUTO_ENABLED = atom(true);
const FALLBACK_AUTO_INSTALL = atom<AutoInstallStatus>({ isInstalling: false });

export default function ChatAlert({ alert, clearAlert, postMessage }: Props) {
  const { description, content, source } = alert;
  const autoHealState = useStore(workbenchStore.autoHealState);
  const autoEnabled = useStore(workbenchStore.autoInstallAndHealEnabled ?? FALLBACK_AUTO_ENABLED);
  const autoInstallStatus = useStore(workbenchStore.autoInstallStatus ?? FALLBACK_AUTO_INSTALL);
  const [isPreparingHeal, setIsPreparingHeal] = useState(false);
  const [isRollingBack, setIsRollingBack] = useState(false);

  const isPreview = source === 'preview';
  const title = isPreview ? 'Preview Error' : 'Terminal Error';

  const message = autoInstallStatus.isInstalling
    ? autoInstallStatus.reason || 'Installing missing dependencies automatically...'
    : autoEnabled
      ? 'Auto-Heal is enabled and will diagnose and repair this error automatically with a safety checkpoint.'
      : isPreview
        ? 'We encountered a runtime error while running the preview. Would you like NovaBuilder to analyze and auto-heal this issue?'
        : 'We encountered an error while running terminal commands. Would you like NovaBuilder to analyze and auto-heal this issue?';

  const signature = getActionAlertSignature(alert);
  const currentAttempts = autoHealState.lastErrorSignature === signature ? autoHealState.attempts : 0;
  const maxAttemptsReached = currentAttempts >= autoHealState.maxAttempts;

  const handleAutoHeal = async () => {
    if (isPreparingHeal || autoHealState.isHealing) {
      return;
    }

    setIsPreparingHeal(true);

    try {
      const result = await workbenchStore.prepareAutoHeal(alert);

      if (!result.allowed || !result.prompt) {
        toast.warning(result.reason || 'Auto-Heal attempt limit reached for this error.');
        return;
      }

      postMessage(result.prompt);
    } finally {
      setIsPreparingHeal(false);
    }
  };

  const handleRollbackCheckpoint = async () => {
    if (!autoHealState.lastCheckpointId || isRollingBack) {
      return;
    }

    setIsRollingBack(true);

    try {
      await workbenchStore.rollbackToCheckpoint(autoHealState.lastCheckpointId);
      workbenchStore.resetAutoHeal();
      clearAlert();
      toast.success('Rolled back to pre-heal checkpoint');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to roll back checkpoint');
    } finally {
      setIsRollingBack(false);
    }
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -20 }}
        transition={{ duration: 0.3 }}
        className={`rounded-2xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2/95 p-4 mb-2 shadow-lg`}
      >
        <div className="flex items-start">
          {/* Icon */}
          <motion.div
            className="flex-shrink-0"
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ delay: 0.2 }}
          >
            <div className={`i-ph:warning-duotone text-xl text-bolt-elements-button-danger-text`}></div>
          </motion.div>
          {/* Content */}
          <div className="ml-3 flex-1">
            <div className="flex items-center justify-between gap-2">
              <motion.h3
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.1 }}
                className={`text-sm font-semibold text-bolt-elements-textPrimary`}
              >
                {title}
              </motion.h3>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => workbenchStore.setAutoInstallAndHealEnabled?.(!autoEnabled)}
                  className={classNames(
                    'flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-medium transition-colors',
                    autoEnabled
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                      : 'border-bolt-elements-borderColor bg-bolt-elements-background-depth-3 text-bolt-elements-textSecondary',
                  )}
                >
                  <ShieldCheck className="h-3 w-3" />
                  <span>Auto: {autoEnabled ? 'On' : 'Off'}</span>
                </button>
                {currentAttempts > 0 && (
                  <span className="rounded-lg bg-bolt-elements-background-depth-3 border border-bolt-elements-borderColor px-2 py-0.5 text-[11px] text-bolt-elements-textSecondary">
                    Auto-Heal {currentAttempts}/{autoHealState.maxAttempts}
                  </span>
                )}
              </div>
            </div>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.2 }}
              className={`mt-2 text-sm text-bolt-elements-textSecondary`}
            >
              <p>{message}</p>
              {description && (
                <div className="text-xs font-mono text-bolt-elements-textSecondary p-2.5 bg-bolt-elements-background-depth-1 border border-bolt-elements-borderColor rounded-xl mt-3 mb-3">
                  Error: {description}
                </div>
              )}
              {maxAttemptsReached && (
                <p className="text-xs text-amber-500 mt-2">
                  Auto-Heal reached {autoHealState.maxAttempts} attempts for this error. Inspect the code manually or
                  roll back to the pre-heal checkpoint.
                </p>
              )}
            </motion.div>

            {/* Actions */}
            <motion.div
              className="mt-4"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3 }}
            >
              <div className={classNames('flex flex-wrap gap-2')}>
                <button
                  onClick={() => void handleAutoHeal()}
                  disabled={
                    isPreparingHeal || autoHealState.isHealing || autoInstallStatus.isInstalling || maxAttemptsReached
                  }
                  className={classNames(
                    `px-3 py-1.5 rounded-xl text-sm font-medium`,
                    'nova-gradient-btn',
                    'focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]/60',
                    'flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed',
                  )}
                >
                  <div className="i-ph:wrench-duotone"></div>
                  {autoInstallStatus.isInstalling
                    ? 'Installing...'
                    : isPreparingHeal || autoHealState.isHealing
                      ? 'Healing...'
                      : 'Auto-Heal with AI'}
                </button>
                <button
                  onClick={() =>
                    postMessage(
                      `*Fix this ${isPreview ? 'preview' : 'terminal'} error* \n\`\`\`${isPreview ? 'js' : 'sh'}\n${content}\n\`\`\`\n`,
                    )
                  }
                  className={classNames(
                    `px-3 py-1.5 rounded-xl text-sm font-medium`,
                    'bg-bolt-elements-button-primary-background',
                    'hover:bg-bolt-elements-button-primary-backgroundHover',
                    'focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]/60',
                    'text-bolt-elements-button-primary-text',
                    'flex items-center gap-1.5',
                  )}
                >
                  <div className="i-ph:chat-circle-duotone"></div>
                  Ask NovaBuilder
                </button>
                {autoHealState.lastCheckpointId && (
                  <button
                    onClick={() => void handleRollbackCheckpoint()}
                    disabled={isRollingBack}
                    className={classNames(
                      `px-3 py-1.5 rounded-xl text-sm font-medium`,
                      'bg-bolt-elements-background-depth-3 hover:bg-bolt-elements-background-depth-1',
                      'border border-bolt-elements-borderColor text-bolt-elements-textPrimary',
                      'flex items-center gap-1.5 disabled:opacity-50',
                    )}
                  >
                    <div className="i-ph:clock-counter-clockwise"></div>
                    {isRollingBack ? 'Rolling back...' : 'Rollback Checkpoint'}
                  </button>
                )}
                <button
                  onClick={clearAlert}
                  className={classNames(
                    `px-3 py-1.5 rounded-xl text-sm font-medium`,
                    'bg-bolt-elements-button-secondary-background border border-bolt-elements-borderColor',
                    'hover:bg-bolt-elements-button-secondary-backgroundHover',
                    'focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]/60',
                    'text-bolt-elements-button-secondary-text',
                  )}
                >
                  Dismiss
                </button>
              </div>
            </motion.div>
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
