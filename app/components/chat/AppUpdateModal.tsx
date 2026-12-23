import * as RadixDialog from '@radix-ui/react-dialog';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import {
  GITHUB_RELEASES_LATEST_URL,
  checkForUpdates as checkWebUpdates,
  clearPostponedUpdate,
  getElectronUpdaterBridge,
  isUpdatePostponed,
  postponeUpdate,
  type AppUpdaterSnapshot,
} from '~/lib/api/updates';

function formatBytes(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) {
    return '';
  }

  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  return `${Math.round(bytes / 1024)} KB`;
}

function getInitialVersion(): string {
  return typeof __APP_VERSION === 'string' && __APP_VERSION.trim() ? __APP_VERSION.trim() : '0.0.0';
}

export interface AppUpdateModalProps {
  /** Optional override for checking web updates when running outside Electron. */
  enableWebCheck?: boolean;
}

export function AppUpdateModal({ enableWebCheck = true }: AppUpdateModalProps) {
  const [open, setOpen] = useState(false);

  const [snapshot, setSnapshot] = useState<AppUpdaterSnapshot>(() => ({
    status: 'idle',
    currentVersion: getInitialVersion(),
  }));

  const [isElectronMode, setIsElectronMode] = useState(false);
  const [busy, setBusy] = useState(false);

  const applySnapshot = useCallback((next: AppUpdaterSnapshot, forceOpen = false) => {
    setSnapshot(next);

    if (next.status === 'available' || next.status === 'downloaded') {
      const targetVersion = next.latestVersion || '';

      if (forceOpen || !targetVersion || !isUpdatePostponed(targetVersion)) {
        setOpen(true);
      }
    } else if (next.status === 'downloading' || (forceOpen && next.status === 'error')) {
      setOpen(true);
    }
  }, []);

  const runManualCheck = useCallback(async () => {
    clearPostponedUpdate();
    setBusy(true);

    const bridge = getElectronUpdaterBridge();

    try {
      if (bridge) {
        const res = await bridge.checkForUpdates();
        applySnapshot(res, true);
        setOpen(true);
      } else {
        const res = await checkWebUpdates();
        setSnapshot({
          status: res.error ? 'error' : res.available ? 'available' : 'not-available',
          currentVersion: getInitialVersion(),
          latestVersion: res.version !== 'unknown' ? res.version : undefined,
          releaseNotes: res.releaseNotes,
          error: res.error?.message,
          checkedAt: new Date().toISOString(),
        });
        setOpen(true);
      }
    } finally {
      setBusy(false);
    }
  }, [applySnapshot]);

  useEffect(() => {
    const bridge = getElectronUpdaterBridge();

    if (bridge) {
      setIsElectronMode(true);

      void bridge
        .getStatus()
        .then((initial) => {
          if (initial) {
            applySnapshot(initial, false);
          }
        })
        .catch(() => {
          // Ignore transient IPC init error.
        });

      const unsubscribe = bridge.onStatusChange((next) => {
        applySnapshot(next, false);
      });

      const handleManualTrigger = () => {
        void runManualCheck();
      };

      document.addEventListener('open-app-update-check', handleManualTrigger);

      return () => {
        unsubscribe?.();
        document.removeEventListener('open-app-update-check', handleManualTrigger);
      };
    }

    setIsElectronMode(false);

    const handleManualTrigger = () => {
      void runManualCheck();
    };

    document.addEventListener('open-app-update-check', handleManualTrigger);

    if (enableWebCheck) {
      let cancelled = false;

      void checkWebUpdates()
        .then((res) => {
          if (cancelled || res.error || !res.available) {
            return;
          }

          if (!isUpdatePostponed(res.version)) {
            setSnapshot({
              status: 'available',
              currentVersion: getInitialVersion(),
              latestVersion: res.version,
              releaseNotes: res.releaseNotes,
              checkedAt: new Date().toISOString(),
            });
            setOpen(true);
          }
        })
        .catch(() => {
          // Silent in offline or restricted environments.
        });

      return () => {
        cancelled = true;
        document.removeEventListener('open-app-update-check', handleManualTrigger);
      };
    }

    return () => {
      document.removeEventListener('open-app-update-check', handleManualTrigger);
    };
  }, [applySnapshot, enableWebCheck, runManualCheck]);

  const handlePostpone = () => {
    if (snapshot.latestVersion && (snapshot.status === 'available' || snapshot.status === 'downloaded')) {
      postponeUpdate(snapshot.latestVersion);
    }

    setOpen(false);
  };

  const handleDownload = async () => {
    const bridge = getElectronUpdaterBridge();

    if (!bridge || busy) {
      return;
    }

    clearPostponedUpdate();
    setBusy(true);

    try {
      const next = await bridge.downloadUpdate();
      setSnapshot(next);
    } finally {
      setBusy(false);
    }
  };

  const handleInstall = async () => {
    const bridge = getElectronUpdaterBridge();

    if (!bridge || busy) {
      return;
    }

    setBusy(true);

    try {
      await bridge.quitAndInstall();
    } finally {
      setBusy(false);
    }
  };

  const percent = Math.max(0, Math.min(100, Math.round(snapshot.progress ?? 0)));
  const speedText = formatBytes(snapshot.bytesPerSecond);

  return (
    <RadixDialog.Root open={open} onOpenChange={(nextOpen) => (!nextOpen ? handlePostpone() : undefined)}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-[260] bg-black/75 backdrop-blur-sm" />
        <RadixDialog.Content
          aria-describedby="app-update-modal-desc"
          className="fixed left-1/2 top-1/2 z-[261] w-[min(460px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl border border-purple-400/25 bg-[#0D0A1D] text-gray-100 shadow-[0_28px_90px_rgba(0,0,0,0.85)] focus:outline-none"
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] bg-[#140F2A] px-5 py-4">
            <div className="flex items-center gap-3">
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                  snapshot.status === 'downloaded' || snapshot.status === 'not-available'
                    ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                    : snapshot.status === 'error'
                      ? 'border-rose-400/40 bg-rose-500/15 text-rose-300'
                      : 'border-purple-400/40 bg-purple-500/15 text-purple-300'
                }`}
              >
                {snapshot.status === 'downloaded' || snapshot.status === 'not-available' ? (
                  <CheckCircle2 size={18} />
                ) : snapshot.status === 'error' ? (
                  <AlertCircle size={18} />
                ) : snapshot.status === 'downloading' || snapshot.status === 'checking' ? (
                  <Loader2 size={18} className="animate-spin" />
                ) : (
                  <Sparkles size={18} />
                )}
              </div>
              <div>
                <RadixDialog.Title className="text-sm font-semibold text-white">
                  {snapshot.status === 'downloaded'
                    ? 'Update Ready to Install'
                    : snapshot.status === 'downloading'
                      ? 'Downloading Update...'
                      : snapshot.status === 'not-available'
                        ? "You're Up to Date"
                        : snapshot.status === 'error'
                          ? 'Update Check Failed'
                          : 'New App Update Available'}
                </RadixDialog.Title>
                <p id="app-update-modal-desc" className="mt-0.5 text-[11px] text-gray-400">
                  {snapshot.latestVersion &&
                  (snapshot.status === 'available' ||
                    snapshot.status === 'downloading' ||
                    snapshot.status === 'downloaded')
                    ? `Current v${snapshot.currentVersion} → Latest v${snapshot.latestVersion}`
                    : `Installed version v${snapshot.currentVersion}`}
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close update notification"
              onClick={handlePostpone}
              style={{ backgroundColor: 'transparent' }}
              className="rounded-lg p-1 text-gray-400 hover:bg-white/[0.08] hover:text-white cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>

          {/* Body */}
          <div className="space-y-4 px-5 py-4">
            {snapshot.status === 'available' && (
              <p className="text-xs leading-relaxed text-gray-300">
                A newer version of NovaBuilder (<strong className="text-white">v{snapshot.latestVersion}</strong>) is
                available with improvements and bug fixes. You can update now or postpone this reminder for 24 hours.
              </p>
            )}

            {snapshot.status === 'downloaded' && (
              <p className="text-xs leading-relaxed text-gray-300">
                Version <strong className="text-white">v{snapshot.latestVersion}</strong> has been downloaded. Restart
                NovaBuilder to finish installing it, or choose Later to install on exit.
              </p>
            )}

            {snapshot.status === 'not-available' && (
              <p className="text-xs leading-relaxed text-gray-300">
                NovaBuilder <strong className="text-white">v{snapshot.currentVersion}</strong> is already the latest
                available release.
              </p>
            )}

            {snapshot.status === 'checking' && (
              <p className="text-xs text-gray-300">Checking GitHub Releases for the latest NovaBuilder version…</p>
            )}

            {snapshot.status === 'downloading' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] text-gray-300">
                  <span>Downloading v{snapshot.latestVersion || 'latest'}…</span>
                  <span className="font-mono text-purple-200">
                    {percent}%{speedText ? ` · ${speedText}/s` : ''}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.08]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-purple-500 to-emerald-400 transition-all duration-300"
                    style={{ width: `${percent}%` }}
                  />
                </div>
              </div>
            )}

            {snapshot.status === 'error' && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {snapshot.error || 'Could not check for updates right now. Please try again later.'}
              </div>
            )}

            {snapshot.releaseNotes && (snapshot.status === 'available' || snapshot.status === 'downloaded') && (
              <div className="rounded-xl border border-white/[0.08] bg-[#140F2A]/80 p-3">
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-purple-300">
                  What&apos;s New
                </div>
                <p className="max-h-28 overflow-y-auto whitespace-pre-wrap text-[11px] leading-relaxed text-gray-300">
                  {snapshot.releaseNotes}
                </p>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-2 border-t border-white/[0.08] bg-[#140F2A] px-5 py-3">
            {(snapshot.status === 'available' || snapshot.status === 'downloaded') && (
              <button
                type="button"
                onClick={handlePostpone}
                style={{ backgroundColor: 'transparent' }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] px-3 py-1.5 text-xs font-medium text-gray-300 hover:bg-white/[0.06] hover:text-white cursor-pointer"
              >
                <Clock size={12} />
                <span>Later</span>
              </button>
            )}

            {snapshot.status === 'not-available' && (
              <button
                type="button"
                onClick={() => setOpen(false)}
                style={{ backgroundColor: '#6D28D9' }}
                className="rounded-lg px-4 py-1.5 text-xs font-semibold text-white hover:opacity-95 cursor-pointer"
              >
                Done
              </button>
            )}

            {snapshot.status === 'error' && (
              <>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  style={{ backgroundColor: 'transparent' }}
                  className="rounded-lg border border-white/[0.12] px-3 py-1.5 text-xs text-gray-300 hover:bg-white/[0.06] hover:text-white cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runManualCheck()}
                  style={{ backgroundColor: '#6D28D9' }}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-60 cursor-pointer"
                >
                  <RefreshCw size={12} />
                  <span>Retry</span>
                </button>
              </>
            )}

            {snapshot.status === 'available' &&
              (isElectronMode ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDownload()}
                  style={{ backgroundColor: '#6D28D9' }}
                  className="inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-60 cursor-pointer"
                >
                  {busy ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                  <span>Update Now</span>
                </button>
              ) : (
                <a
                  href={GITHUB_RELEASES_LATEST_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setOpen(false)}
                  style={{ backgroundColor: '#6D28D9' }}
                  className="inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold text-white hover:opacity-95 cursor-pointer"
                >
                  <ExternalLink size={13} />
                  <span>Download Update</span>
                </a>
              ))}

            {snapshot.status === 'downloaded' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleInstall()}
                style={{ backgroundColor: '#059669' }}
                className="inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-60 cursor-pointer"
              >
                {busy ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />}
                <span>Restart &amp; Install</span>
              </button>
            )}
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

export default AppUpdateModal;
