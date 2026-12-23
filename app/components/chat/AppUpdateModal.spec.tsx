// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppUpdateModal } from './AppUpdateModal';
import { UPDATE_POSTPONE_STORAGE_KEY, type AppUpdaterBridge, type AppUpdaterSnapshot } from '~/lib/api/updates';

describe('AppUpdateModal', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    delete (window as Window & { appUpdater?: AppUpdaterBridge }).appUpdater;
    vi.restoreAllMocks();
  });

  it('shows update popup from electron-updater, supports postpone (Later), download progress, and restart & install', async () => {
    let statusListener: ((snap: AppUpdaterSnapshot) => void) | undefined;

    const downloadUpdate = vi.fn(async (): Promise<AppUpdaterSnapshot> => {
      const downloading: AppUpdaterSnapshot = {
        status: 'downloading',
        currentVersion: '1.0.4',
        latestVersion: '1.0.5',
        progress: 48,
        bytesPerSecond: 1024 * 1024 * 2,
      };
      statusListener?.(downloading);

      return downloading;
    });

    const quitAndInstall = vi.fn(async () => ({ ok: true }));

    const mockBridge: AppUpdaterBridge = {
      getStatus: vi.fn(async () => ({
        status: 'available' as const,
        currentVersion: '1.0.4',
        latestVersion: '1.0.5',
        releaseNotes: 'Added GPU acceleration and Image Studio upgrades.',
      })),
      checkForUpdates: vi.fn(async () => ({
        status: 'available' as const,
        currentVersion: '1.0.4',
        latestVersion: '1.0.5',
      })),
      downloadUpdate,
      quitAndInstall,
      onStatusChange: vi.fn((cb) => {
        statusListener = cb;

        return () => {
          statusListener = undefined;
        };
      }),
    };

    (window as Window & { appUpdater?: AppUpdaterBridge }).appUpdater = mockBridge;

    render(<AppUpdateModal enableWebCheck={false} />);

    await waitFor(() => {
      expect(screen.getByText('New App Update Available')).toBeTruthy();
    });

    expect(screen.getByText('Current v1.0.4 → Latest v1.0.5')).toBeTruthy();
    expect(screen.getByText(/Added GPU acceleration/i)).toBeTruthy();

    // Test Update Now -> downloading progress -> downloaded -> Restart & Install
    fireEvent.click(screen.getByRole('button', { name: /Update Now/i }));

    await waitFor(() => {
      expect(downloadUpdate).toHaveBeenCalledTimes(1);
      expect(screen.getByText('Downloading Update...')).toBeTruthy();
    });

    act(() => {
      statusListener?.({
        status: 'downloaded',
        currentVersion: '1.0.4',
        latestVersion: '1.0.5',
        progress: 100,
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Update Ready to Install')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Restart & Install/i }));

    await waitFor(() => {
      expect(quitAndInstall).toHaveBeenCalledTimes(1);
    });
  });

  it('postpones the update reminder when user clicks Later', async () => {
    const mockBridge: AppUpdaterBridge = {
      getStatus: vi.fn(async () => ({
        status: 'available' as const,
        currentVersion: '1.0.4',
        latestVersion: '1.0.6',
      })),
      checkForUpdates: vi.fn(async () => ({
        status: 'available' as const,
        currentVersion: '1.0.4',
        latestVersion: '1.0.6',
      })),
      downloadUpdate: vi.fn(async () => ({
        status: 'downloading' as const,
        currentVersion: '1.0.4',
        latestVersion: '1.0.6',
      })),
      quitAndInstall: vi.fn(async () => ({ ok: true })),
      onStatusChange: vi.fn(() => vi.fn()),
    };

    (window as Window & { appUpdater?: AppUpdaterBridge }).appUpdater = mockBridge;

    render(<AppUpdateModal enableWebCheck={false} />);

    await waitFor(() => {
      expect(screen.getByText('New App Update Available')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Later/i }));

    await waitFor(() => {
      expect(screen.queryByText('New App Update Available')).toBeNull();
    });

    const saved = JSON.parse(localStorage.getItem(UPDATE_POSTPONE_STORAGE_KEY) || '{}') as {
      version?: string;
      until?: number;
    };
    expect(saved.version).toBe('1.0.6');
    expect(typeof saved.until).toBe('number');
    expect(saved.until!).toBeGreaterThan(Date.now());
  });
});
