import fs from 'node:fs';
import path from 'node:path';
import type { BrowserWindow, MessageBoxOptions } from 'electron';
import { app, dialog, ipcMain } from 'electron';
import logger from 'electron-log';
import type { AppUpdater, ProgressInfo, UpdateDownloadedEvent, UpdateInfo } from 'electron-updater';

// NOTE: workaround to use electron-updater.
import * as electronUpdater from 'electron-updater';
import { isDev } from './constants';

export type AppUpdaterState =
  'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'not-available' | 'error';

export interface AppUpdaterSnapshot {
  status: AppUpdaterState;
  currentVersion: string;
  latestVersion?: string;
  releaseNotes?: string;
  progress?: number;
  bytesPerSecond?: number;
  transferred?: number;
  total?: number;
  error?: string;
  checkedAt?: string;
}

const autoUpdater: AppUpdater = (electronUpdater as any).default.autoUpdater;

let activeWindow: BrowserWindow | null = null;
let updateTimer: ReturnType<typeof setInterval> | null = null;
let listenersBound = false;

let snapshot: AppUpdaterSnapshot = {
  status: 'idle',
  currentVersion: safeGetAppVersion(),
};

function safeGetAppVersion(): string {
  try {
    return typeof app?.getVersion === 'function' ? app.getVersion() : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

function resolveUpdateConfigPath(): string {
  const candidates = isDev
    ? [path.join(process.cwd(), 'electron-update.yml')]
    : [
        path.join(process.resourcesPath || '', 'electron-update.yml'),
        path.join(app.getAppPath(), 'electron-update.yml'),
        path.join(app.getAppPath().replace(/app\.asar$/, 'app.asar.unpacked'), 'electron-update.yml'),
      ];

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return isDev ? path.join(process.cwd(), 'electron-update.yml') : path.join(app.getAppPath(), 'electron-update.yml');
}

function formatReleaseNotes(notes: UpdateInfo['releaseNotes']): string | undefined {
  if (!notes) {
    return undefined;
  }

  if (typeof notes === 'string') {
    const plain = notes
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    return plain || undefined;
  }

  if (Array.isArray(notes)) {
    const combined = notes
      .map((entry) => (typeof entry?.note === 'string' ? entry.note.replace(/<[^>]+>/g, ' ').trim() : ''))
      .filter(Boolean)
      .join('\n')
      .trim();

    return combined || undefined;
  }

  return undefined;
}

function isTrustedIpcSender(senderUrl: string, trustedOrigin?: string): boolean {
  if (!trustedOrigin) {
    return true;
  }

  try {
    return new URL(senderUrl).origin === trustedOrigin;
  } catch {
    return false;
  }
}

function updateSnapshot(patch: Partial<AppUpdaterSnapshot>): AppUpdaterSnapshot {
  snapshot = {
    ...snapshot,
    currentVersion: safeGetAppVersion(),
    ...patch,
  };

  if (activeWindow && !activeWindow.isDestroyed() && !activeWindow.webContents.isDestroyed()) {
    activeWindow.webContents.send('app-updater:status-changed', snapshot);
  }

  return snapshot;
}

export function getAppUpdaterSnapshot(): AppUpdaterSnapshot {
  return {
    ...snapshot,
    currentVersion: safeGetAppVersion(),
  };
}

function hasLiveRenderer(): boolean {
  return Boolean(activeWindow && !activeWindow.isDestroyed() && !activeWindow.webContents.isDestroyed());
}

function formatUpdateDownloadedEvent(event: UpdateDownloadedEvent): string {
  return JSON.stringify({
    version: event.version,
    downloadedFile: event.downloadedFile,
    files: event.files.map((e) => ({ files: { url: e.url, size: e.size } })),
  });
}

function bindUpdaterListeners(): void {
  if (listenersBound) {
    return;
  }

  listenersBound = true;

  autoUpdater.on('checking-for-update', () => {
    logger.info('checking-for-update...');
    updateSnapshot({
      status: 'checking',
      error: undefined,
      progress: undefined,
    });
  });

  autoUpdater.on('update-available', async (info: UpdateInfo) => {
    logger.info('Update available.', info);
    updateSnapshot({
      status: 'available',
      latestVersion: info.version,
      releaseNotes: formatReleaseNotes(info.releaseNotes),
      progress: undefined,
      error: undefined,
      checkedAt: new Date().toISOString(),
    });

    // Fallback to native dialog only when no renderer window is attached to display the in-app modal.
    if (!hasLiveRenderer()) {
      const dialogOpts: MessageBoxOptions = {
        type: 'info' as const,
        buttons: ['Update', 'Later'],
        title: 'Application Update',
        message: `Version ${info.version} is available.`,
        detail: 'A new version is available. Would you like to update now?',
      };

      const response = await dialog.showMessageBox(dialogOpts);

      if (response.response === 0) {
        void autoUpdater.downloadUpdate();
      }
    }
  });

  autoUpdater.on('update-not-available', (info?: UpdateInfo) => {
    logger.info('Update not available.');
    updateSnapshot({
      status: 'not-available',
      latestVersion: info?.version || safeGetAppVersion(),
      progress: undefined,
      error: undefined,
      checkedAt: new Date().toISOString(),
    });
  });

  autoUpdater.on('error', (err) => {
    const message = err instanceof Error ? err.message : String(err);
    logger.error('Error in auto-updater:', message);
    updateSnapshot({
      status: 'error',
      error: message,
      progress: undefined,
      checkedAt: new Date().toISOString(),
    });
  });

  autoUpdater.on('download-progress', (progressObj: ProgressInfo) => {
    logger.info('Download progress:', progressObj);
    updateSnapshot({
      status: 'downloading',
      progress: Math.max(0, Math.min(100, Math.round(progressObj.percent || 0))),
      bytesPerSecond: progressObj.bytesPerSecond,
      transferred: progressObj.transferred,
      total: progressObj.total,
      error: undefined,
    });
  });

  autoUpdater.on('update-downloaded', async (event: UpdateDownloadedEvent) => {
    logger.info('Update downloaded:', formatUpdateDownloadedEvent(event));
    updateSnapshot({
      status: 'downloaded',
      latestVersion: event.version,
      releaseNotes: formatReleaseNotes(event.releaseNotes) ?? snapshot.releaseNotes,
      progress: 100,
      error: undefined,
    });

    if (!hasLiveRenderer()) {
      const dialogOpts: MessageBoxOptions = {
        type: 'info' as const,
        buttons: ['Restart', 'Later'],
        title: 'Application Update',
        message: 'Update Downloaded',
        detail: 'A new version has been downloaded. Restart the application to apply the updates.',
      };

      const response = await dialog.showMessageBox(dialogOpts);

      if (response.response === 0) {
        autoUpdater.quitAndInstall(false);
      }
    }
  });
}

export async function setupAutoUpdater(win?: BrowserWindow, trustedOrigin?: string) {
  if (win) {
    activeWindow = win;
  }

  // Configure logger
  logger.transports.file.level = 'debug';
  autoUpdater.logger = logger;

  // Configure custom update config file
  const resourcePath = resolveUpdateConfigPath();
  logger.info('Update config path:', resourcePath);
  autoUpdater.updateConfigPath = resourcePath;

  // Disable auto download - let user choose Update or Later inside the in-app modal
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  bindUpdaterListeners();

  if (win) {
    const assertTrusted = (event: Electron.IpcMainInvokeEvent) => {
      const senderUrl = event.senderFrame?.url || event.sender.getURL();

      if (!isTrustedIpcSender(senderUrl, trustedOrigin)) {
        throw new Error('Unauthorized IPC sender');
      }
    };

    ipcMain.removeHandler('app-updater:get-status');
    ipcMain.handle('app-updater:get-status', (event) => {
      assertTrusted(event);

      return getAppUpdaterSnapshot();
    });

    ipcMain.removeHandler('app-updater:check');
    ipcMain.handle('app-updater:check', async (event) => {
      assertTrusted(event);

      try {
        await autoUpdater.checkForUpdates();
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        logger.error('Manual update check failed:', message);
        updateSnapshot({ status: 'error', error: message, checkedAt: new Date().toISOString() });
      }

      return getAppUpdaterSnapshot();
    });

    ipcMain.removeHandler('app-updater:download');
    ipcMain.handle('app-updater:download', async (event) => {
      assertTrusted(event);

      if (snapshot.status === 'downloaded') {
        return getAppUpdaterSnapshot();
      }

      try {
        updateSnapshot({ status: 'downloading', progress: 0, error: undefined });
        await autoUpdater.downloadUpdate();
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        logger.error('Update download failed:', message);
        updateSnapshot({ status: 'error', error: message, progress: undefined });
      }

      return getAppUpdaterSnapshot();
    });

    ipcMain.removeHandler('app-updater:install');
    ipcMain.handle('app-updater:install', (event) => {
      assertTrusted(event);

      if (snapshot.status !== 'downloaded') {
        return { ok: false, error: 'Update has not finished downloading yet.' };
      }

      setImmediate(() => {
        autoUpdater.quitAndInstall(false);
      });

      return { ok: true };
    });

    win.on('closed', () => {
      if (activeWindow === win) {
        activeWindow = null;
      }
    });
  }

  // Initial check after renderer has a chance to subscribe
  setTimeout(() => {
    logger.info('Checking for updates. Current version:', safeGetAppVersion());
    autoUpdater.checkForUpdates().catch((err) => {
      logger.error('Failed to check for updates:', err);
    });
  }, 2500);

  // Set up periodic update checks (every 4 hours)
  if (!updateTimer) {
    updateTimer = setInterval(
      () => {
        autoUpdater.checkForUpdates().catch((err) => {
          logger.error('Periodic update check failed:', err);
        });
      },
      4 * 60 * 60 * 1000,
    );

    app.on('before-quit', () => {
      if (updateTimer) {
        clearInterval(updateTimer);
        updateTimer = null;
      }
    });
  }
}
