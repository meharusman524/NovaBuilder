import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PreviewErrorBanner } from './PreviewErrorBanner';
import { workbenchStore } from '~/lib/stores/workbench';
import type { ActionAlert } from '~/types/actions';

describe('PreviewErrorBanner', () => {
  beforeEach(() => {
    workbenchStore.clearAlert();
    workbenchStore.resetAutoHeal();
    workbenchStore.pendingAiFixRequest.set(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    workbenchStore.clearAlert();
    workbenchStore.resetAutoHeal();
    workbenchStore.pendingAiFixRequest.set(undefined);
  });

  it('renders error details and triggers one-click AI fix on button click', async () => {
    const alert: ActionAlert = {
      type: 'preview',
      title: 'Vite Build Error',
      description: 'Failed to resolve import "./Broken" from "src/App.tsx"',
      content: 'File: src/App.tsx:4:1\nFailed to resolve import "./Broken"',
      source: 'preview',
    };

    workbenchStore.actionAlert.set(alert);

    const requestFixSpy = vi.spyOn(workbenchStore, 'requestAiErrorFix').mockResolvedValue({ started: true });
    const reloadSpy = vi.fn();

    render(<PreviewErrorBanner alert={alert} onReloadPreview={reloadSpy} />);

    expect(screen.getByTestId('preview-error-banner')).toBeTruthy();
    expect(screen.getByText('Preview Error')).toBeTruthy();
    expect(screen.getByText('Vite Build Error')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /details/i }));
    expect(screen.getByText(/File: src\/App.tsx:4:1/)).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /fix with ai/i }));
    });

    await waitFor(() => {
      expect(requestFixSpy).toHaveBeenCalledWith(alert);
    });

    fireEvent.click(screen.getByRole('button', { name: /reload/i }));
    expect(reloadSpy).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole('button', { name: /dismiss preview error/i }));
    expect(workbenchStore.actionAlert.get()).toBeUndefined();
  });

  it('toggles hands-free Auto-Install & Auto-Heal state and renders installing indicator', () => {
    const alert: ActionAlert = {
      type: 'error',
      title: 'Missing Module',
      description: 'Cannot find module "recharts"',
      content: 'Cannot find module "recharts"',
      source: 'terminal',
    };

    workbenchStore.setAutoInstallAndHealEnabled(true);
    workbenchStore.autoInstallStatus.set({ isInstalling: true, reason: 'Installing missing package "recharts"' });

    render(<PreviewErrorBanner alert={alert} />);

    expect(screen.getByText('Installing missing package "recharts"')).toBeTruthy();

    const toggle = screen.getByRole('button', { name: /auto: on/i });
    fireEvent.click(toggle);
    expect(workbenchStore.autoInstallAndHealEnabled.get()).toBe(false);

    workbenchStore.autoInstallStatus.set({ isInstalling: false });
    workbenchStore.setAutoInstallAndHealEnabled(true);
  });
});
