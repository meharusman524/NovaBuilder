import { useStore } from '@nanostores/react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  History,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import { atom } from 'nanostores';
import { memo, useState } from 'react';
import { toast } from 'react-toastify';
import { getActionAlertSignature } from '~/lib/runtime/preview-error-detector';
import { workbenchStore, type AutoInstallStatus } from '~/lib/stores/workbench';
import type { ActionAlert } from '~/types/actions';
import { classNames } from '~/utils/classNames';

interface PreviewErrorBannerProps {
  alert: ActionAlert;
  onReloadPreview?: () => void;
}

const FALLBACK_AUTO_ENABLED = atom(true);
const FALLBACK_AUTO_INSTALL = atom<AutoInstallStatus>({ isInstalling: false });

export const PreviewErrorBanner = memo(({ alert, onReloadPreview }: PreviewErrorBannerProps) => {
  const autoHealState = useStore(workbenchStore.autoHealState);
  const autoEnabled = useStore(workbenchStore.autoInstallAndHealEnabled ?? FALLBACK_AUTO_ENABLED);
  const autoInstallStatus = useStore(workbenchStore.autoInstallStatus ?? FALLBACK_AUTO_INSTALL);
  const [isDetailsExpanded, setIsDetailsExpanded] = useState(false);
  const [isRequestingFix, setIsRequestingFix] = useState(false);
  const [isRollingBack, setIsRollingBack] = useState(false);
  const [copied, setCopied] = useState(false);

  const signature = getActionAlertSignature(alert);
  const currentAttempts = autoHealState.lastErrorSignature === signature ? autoHealState.attempts : 0;
  const maxAttemptsReached = currentAttempts >= autoHealState.maxAttempts;
  const isBusy = isRequestingFix || autoHealState.isHealing || autoInstallStatus.isInstalling;
  const sourceLabel = alert.source === 'preview' ? 'Preview Error' : 'Build Error';

  const handleFixWithAi = async () => {
    if (isBusy) {
      return;
    }

    setIsRequestingFix(true);

    try {
      const result = await workbenchStore.requestAiErrorFix(alert);

      if (!result.started) {
        toast.warning(result.reason || 'Could not start Auto-Heal for this error.');
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to prepare AI fix.');
    } finally {
      setIsRequestingFix(false);
    }
  };

  const handleToggleAutoHeal = () => {
    const next = !autoEnabled;
    workbenchStore.setAutoInstallAndHealEnabled?.(next);
    toast.info(next ? 'Auto-Install & Auto-Heal enabled' : 'Auto-Heal paused (manual mode)');
  };

  const handleRollback = async () => {
    if (!autoHealState.lastCheckpointId || isRollingBack) {
      return;
    }

    setIsRollingBack(true);

    try {
      await workbenchStore.rollbackToCheckpoint(autoHealState.lastCheckpointId);
      workbenchStore.resetAutoHeal();
      workbenchStore.clearAlert();
      toast.success('Rolled back to pre-heal checkpoint');
      onReloadPreview?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to roll back checkpoint');
    } finally {
      setIsRollingBack(false);
    }
  };

  const handleCopyError = async () => {
    const textToCopy = [alert.title, alert.description, alert.content].filter(Boolean).join('\n\n');

    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error('Failed to copy error details.');
    }
  };

  return (
    <div
      role="alert"
      data-testid="preview-error-banner"
      className="border-t border-rose-500/30 bg-bolt-elements-background-depth-2/95 px-3 py-2.5 text-bolt-elements-textPrimary shadow-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-rose-500/15 text-rose-500">
            <AlertTriangle className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-rose-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-rose-500">
                {sourceLabel}
              </span>
              <span className="truncate text-xs font-semibold text-bolt-elements-textPrimary">
                {alert.title || 'Runtime Error Detected'}
              </span>
              {currentAttempts > 0 && (
                <span className="rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-3 px-1.5 py-0.5 text-[11px] text-bolt-elements-textSecondary">
                  Attempt {currentAttempts}/{autoHealState.maxAttempts}
                </span>
              )}
              {autoInstallStatus.isInstalling && (
                <span className="flex items-center gap-1 rounded-md border border-purple-500/30 bg-purple-500/15 px-1.5 py-0.5 text-[11px] text-purple-300">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>{autoInstallStatus.reason || 'Auto-installing dependencies...'}</span>
                </span>
              )}
            </div>
            <p className="mt-1 line-clamp-2 font-mono text-xs text-bolt-elements-textSecondary">
              {alert.description || 'An error occurred while rendering the preview.'}
            </p>
            {maxAttemptsReached && (
              <p className="mt-1 text-[11px] text-amber-500">
                Auto-Heal reached {autoHealState.maxAttempts} attempts for this error. Review the details or roll back
                to your last checkpoint.
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleToggleAutoHeal}
            aria-pressed={autoEnabled}
            title="Toggle automatic dependency installation and build error healing"
            className={classNames(
              'flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors',
              autoEnabled
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20'
                : 'border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary',
            )}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Auto: {autoEnabled ? 'On' : 'Off'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleFixWithAi()}
            disabled={isBusy || maxAttemptsReached}
            className={classNames(
              'nova-gradient-btn flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium',
              'focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]/60 disabled:cursor-not-allowed disabled:opacity-50',
            )}
          >
            <Wrench className="h-3.5 w-3.5" />
            <span>{autoInstallStatus.isInstalling ? 'Installing…' : isBusy ? 'Fixing…' : 'Fix with AI'}</span>
          </button>

          {autoHealState.lastCheckpointId && (
            <button
              type="button"
              onClick={() => void handleRollback()}
              disabled={isRollingBack}
              title="Rollback to pre-heal checkpoint"
              className="flex items-center gap-1 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-3 px-2 py-1.5 text-xs font-medium text-bolt-elements-textPrimary hover:bg-bolt-elements-background-depth-1 disabled:opacity-50"
            >
              <History className="h-3.5 w-3.5" />
              <span>{isRollingBack ? 'Rolling back…' : 'Rollback'}</span>
            </button>
          )}

          {onReloadPreview && (
            <button
              type="button"
              onClick={onReloadPreview}
              title="Reload Preview"
              className="flex items-center gap-1 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 px-2 py-1.5 text-xs text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Reload</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsDetailsExpanded((prev) => !prev)}
            aria-expanded={isDetailsExpanded}
            className="flex items-center gap-1 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 px-2 py-1.5 text-xs text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary"
          >
            <span>Details</span>
            {isDetailsExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => workbenchStore.clearAlert()}
            aria-label="Dismiss preview error"
            title="Dismiss error"
            className="rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 p-1.5 text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {isDetailsExpanded && (
        <div className="mt-2.5 rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 p-2.5">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium uppercase tracking-wide text-bolt-elements-textTertiary">
              Captured Error Output
            </span>
            <button
              type="button"
              onClick={() => void handleCopyError()}
              className="flex items-center gap-1 rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-2 py-0.5 text-[11px] text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary"
            >
              {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-bolt-elements-textSecondary">
            {alert.content || alert.description}
          </pre>
        </div>
      )}
    </div>
  );
});
