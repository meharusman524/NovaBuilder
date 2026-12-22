import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OllamaModelSettings } from './OllamaModelSettings';
import * as ollamaSyncClient from '~/lib/services/ollamaSyncClient';
import { providersStore } from '~/lib/stores/settings';

describe('OllamaModelSettings', () => {
  beforeEach(() => {
    vi.spyOn(ollamaSyncClient, 'syncFromOllama').mockResolvedValue({
      reachable: true,
      syncing: false,
      applying: false,
      runtimeNumCtx: 4096,
      runningModels: [],
    });
    vi.spyOn(ollamaSyncClient, 'pushContextLengthToOllama').mockResolvedValue({
      ok: true,
      verifiedNumCtx: 4096,
    });
  });

  afterEach(() => {
    delete (window as Window & { desktopRuntime?: unknown }).desktopRuntime;
    vi.restoreAllMocks();
  });

  it('renders GPU presets and applies 4K Small GPU optimization settings', async () => {
    render(<OllamaModelSettings model="qwen3.5:4b" />);

    expect(screen.getByText('4K Small GPU')).toBeTruthy();
    expect(screen.getByText('8K Balanced')).toBeTruthy();
    expect(screen.getByText('16K High VRAM')).toBeTruthy();

    const trimSwitch = screen.getByRole('switch', { name: 'GPU Context Trimming' });
    expect(trimSwitch.getAttribute('aria-checked')).toBe('true');

    await act(async () => {
      fireEvent.click(screen.getByText('8K Balanced'));
    });

    await waitFor(() => {
      expect(ollamaSyncClient.pushContextLengthToOllama).toHaveBeenCalledWith(8192, {
        model: 'qwen3.5:4b',
        baseUrl: undefined,
      });
    });
    expect(providersStore.get().Ollama?.settings?.ollamaNumCtx).toBe(8192);
    expect(providersStore.get().Ollama?.settings?.ollamaContextTrimming).toBe(true);
    expect(providersStore.get().Ollama?.settings?.ollamaThink).toBe(false);
  });

  it('shows Windows Electron Desktop bridge info and Start Ollama button when Ollama is offline', async () => {
    vi.spyOn(ollamaSyncClient, 'syncFromOllama').mockResolvedValue({
      reachable: false,
      syncing: false,
      applying: false,
      runningModels: [],
    });

    const startOllamaMock = vi.fn(async () => ({
      ok: true,
      started: true,
      baseUrl: 'http://127.0.0.1:11434',
    }));

    (window as Window & { desktopRuntime?: unknown }).desktopRuntime = {
      getCapabilities: vi.fn(async () => ({
        isDesktop: true,
        isWindows: true,
        platform: 'win32',
        totalRamGb: 16,
        recommendedNumCtx: 8192,
      })),
      checkOllama: vi.fn(async () => ({
        reachable: false,
        baseUrl: 'http://127.0.0.1:11434',
        modelsCount: 0,
        runningModels: [],
        installedBinaryPath: 'C:\\Users\\Ali\\AppData\\Local\\Programs\\Ollama\\ollama.exe',
      })),
      startOllama: startOllamaMock,
    };

    render(<OllamaModelSettings model="qwen3.5:4b" />);

    await waitFor(() => {
      expect(screen.getByText(/Desktop Windows • 16 GB RAM • Rec: 8K/i)).toBeTruthy();
    });

    const startBtn = screen.getByRole('button', { name: /start ollama/i });

    await act(async () => {
      fireEvent.click(startBtn);
    });

    await waitFor(() => {
      expect(startOllamaMock).toHaveBeenCalledOnce();
    });
  });
});
