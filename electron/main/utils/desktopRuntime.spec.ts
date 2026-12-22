import { describe, expect, it, vi } from 'vitest';
import {
  detectOllamaInstallCandidates,
  findInstalledOllamaExecutable,
  normalizeOllamaBaseUrlForDesktop,
  parseGpuSummaryFromInfo,
  recommendOllamaProfileFromHardware,
  resolveLoopbackIpv4Url,
} from './desktopRuntime';

vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(() => 'C:\\Users\\Test\\AppData\\Roaming'),
    getVersion: vi.fn(() => '1.0.4'),
    getGPUInfo: vi.fn(async () => ({})),
  },
  ipcMain: {
    removeHandler: vi.fn(),
    handle: vi.fn(),
  },
  shell: {
    openExternal: vi.fn(),
  },
}));

describe('Electron Windows desktopRuntime helpers', () => {
  it('rewrites localhost and IPv6 loopback URLs to IPv4 127.0.0.1 for Windows local models', () => {
    expect(resolveLoopbackIpv4Url('http://localhost:11434/api/tags')).toBe('http://127.0.0.1:11434/api/tags');
    expect(resolveLoopbackIpv4Url('http://[::1]:11434/api/chat')).toBe('http://127.0.0.1:11434/api/chat');
    expect(normalizeOllamaBaseUrlForDesktop('http://localhost:11434/api/')).toBe('http://127.0.0.1:11434');
    expect(normalizeOllamaBaseUrlForDesktop(undefined)).toBe('http://127.0.0.1:11434');
  });

  it('recommends 4K small-GPU, 8K balanced, and 16K high-VRAM profiles from hardware capabilities', () => {
    const integratedGpu = parseGpuSummaryFromInfo({
      gpuDevice: [{ vendorId: 0x8086, active: true }],
      auxAttributes: { glRenderer: 'Intel(R) UHD Graphics 630' },
    });

    expect(integratedGpu.isIntegratedLikely).toBe(true);
    expect(recommendOllamaProfileFromHardware({ totalRamGb: 8, gpuSummary: integratedGpu })).toMatchObject({
      recommendedNumCtx: 4096,
      gpuTier: 'small-gpu',
    });

    const midNvidia = parseGpuSummaryFromInfo({
      gpuDevice: [{ vendorId: 0x10de, active: true }],
      auxAttributes: { glRenderer: 'NVIDIA GeForce RTX 3060', dedicatedVideoMemoryMb: 8192 },
    });

    expect(midNvidia.isIntegratedLikely).toBe(false);
    expect(recommendOllamaProfileFromHardware({ totalRamGb: 16, gpuSummary: midNvidia })).toMatchObject({
      recommendedNumCtx: 8192,
      gpuTier: 'balanced',
    });

    const highNvidia = parseGpuSummaryFromInfo({
      gpuDevice: [{ vendorId: 0x10de, active: true }],
      auxAttributes: { glRenderer: 'NVIDIA GeForce RTX 4090', dedicatedVideoMemoryMb: 24576 },
    });

    expect(recommendOllamaProfileFromHardware({ totalRamGb: 32, gpuSummary: highNvidia })).toMatchObject({
      recommendedNumCtx: 16384,
      gpuTier: 'high-vram',
    });
  });

  it('detects Windows Ollama installation paths cleanly', () => {
    const candidates = detectOllamaInstallCandidates('win32', {
      LOCALAPPDATA: 'C:\\Users\\Ali\\AppData\\Local',
      ProgramFiles: 'C:\\Program Files',
    });

    expect(candidates).toContain('C:\\Users\\Ali\\AppData\\Local\\Programs\\Ollama\\ollama.exe');
    expect(candidates).toContain('C:\\Users\\Ali\\AppData\\Local\\Programs\\Ollama\\ollama app.exe');

    const detected = findInstalledOllamaExecutable(
      'win32',
      { LOCALAPPDATA: 'C:\\Users\\Ali\\AppData\\Local' },
      (candidate) => candidate.endsWith('ollama.exe'),
    );
    expect(detected).toBe('C:\\Users\\Ali\\AppData\\Local\\Programs\\Ollama\\ollama.exe');
  });
});
