import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app, type BrowserWindow, ipcMain, shell } from 'electron';

export interface DesktopGpuInfoSummary {
  vendorId?: number;
  deviceId?: number;
  renderer?: string;
  vramHintMb?: number;
  isIntegratedLikely: boolean;
}

export interface DesktopHardwareCapabilities {
  isDesktop: true;
  platform: NodeJS.Platform;
  isWindows: boolean;
  arch: string;
  appVersion: string;
  totalRamGb: number;
  freeRamGb: number;
  cpuCores: number;
  gpuName?: string;
  gpuSummary: DesktopGpuInfoSummary;
  recommendedNumCtx: 4096 | 8192 | 16384;
  gpuTier: 'small-gpu' | 'balanced' | 'high-vram';
  recommendationReason: string;
}

export interface DesktopOllamaCheckResult {
  reachable: boolean;
  baseUrl: string;
  modelsCount: number;
  runningModels: Array<{ name: string; sizeVramMb?: number; contextLength?: number }>;
  installedBinaryPath?: string;
  error?: string;
}

export interface DesktopStartOllamaResult {
  ok: boolean;
  started: boolean;
  alreadyRunning?: boolean;
  baseUrl: string;
  error?: string;
}

const DEFAULT_OLLAMA_IPV4_URL = 'http://127.0.0.1:11434';
const TRUSTED_OLLAMA_DOWNLOAD_URL = 'https://ollama.com/download';

export function resolveLoopbackIpv4Url(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);

    if (parsed.hostname.toLowerCase() === 'localhost' || parsed.hostname === '::1' || parsed.hostname === '[::1]') {
      parsed.hostname = '127.0.0.1';
    }

    return parsed.toString();
  } catch {
    return rawUrl.replace(/^(https?:\/\/)(?:localhost|\[::1\]|::1)(?=(?::|\/|$))/i, '$1127.0.0.1');
  }
}

export function normalizeOllamaBaseUrlForDesktop(rawUrl?: string): string {
  const candidate = (rawUrl || DEFAULT_OLLAMA_IPV4_URL).trim();

  if (!candidate) {
    return DEFAULT_OLLAMA_IPV4_URL;
  }

  return resolveLoopbackIpv4Url(candidate).replace(/\/+(?:api|v1)?\/?$/i, '');
}

export function parseGpuSummaryFromInfo(rawInfo: unknown): DesktopGpuInfoSummary {
  if (!rawInfo || typeof rawInfo !== 'object') {
    return { isIntegratedLikely: true };
  }

  const info = rawInfo as {
    gpuDevice?: Array<{
      vendorId?: number;
      deviceId?: number;
      driverVendor?: string;
      active?: boolean;
      cudaCores?: number;
    }>;
    auxAttributes?: Record<string, unknown>;
  };

  const devices = Array.isArray(info.gpuDevice) ? info.gpuDevice : [];
  const primary = devices.find((d) => d?.active) || devices[0];
  const aux = info.auxAttributes && typeof info.auxAttributes === 'object' ? info.auxAttributes : {};

  const rendererCandidates = [
    typeof aux.glRenderer === 'string' ? aux.glRenderer : undefined,
    typeof aux.directRenderingDisplayType === 'string' ? aux.directRenderingDisplayType : undefined,
    typeof primary?.driverVendor === 'string' ? primary.driverVendor : undefined,
  ].filter((val): val is string => Boolean(val && val.trim().length > 0));

  const renderer = rendererCandidates[0];
  const combined = rendererCandidates.join(' ').toLowerCase();

  // NVIDIA (0x10de), AMD discrete Radeon RX/RTX, Intel Arc are dedicated; Intel UHD/Iris or Vega APU often integrated
  const looksDedicated =
    primary?.vendorId === 0x10de ||
    /\b(?:rtx|gtx|nvidia|geforce|quadro|radeon\s+rx|arc\s+a\d|arc\s+b\d)\b/i.test(combined);
  const looksIntegrated =
    !looksDedicated &&
    (/\b(?:intel|uhd|iris|integrated|microsoft basic|swiftshader|llvmpipe)\b/i.test(combined) || devices.length === 0);

  let vramHintMb: number | undefined;

  const rawMemoryMb = aux.videoMemoryMb ?? aux.dedicatedVideoMemoryMb;

  if (typeof rawMemoryMb === 'number' && Number.isFinite(rawMemoryMb) && rawMemoryMb > 0) {
    vramHintMb = Math.round(rawMemoryMb);
  }

  return {
    vendorId: primary?.vendorId,
    deviceId: primary?.deviceId,
    renderer,
    vramHintMb,
    isIntegratedLikely: looksIntegrated,
  };
}

export function recommendOllamaProfileFromHardware(params: { totalRamGb: number; gpuSummary: DesktopGpuInfoSummary }): {
  recommendedNumCtx: 4096 | 8192 | 16384;
  gpuTier: 'small-gpu' | 'balanced' | 'high-vram';
  recommendationReason: string;
} {
  const { totalRamGb, gpuSummary } = params;
  const vramGb = gpuSummary.vramHintMb ? gpuSummary.vramHintMb / 1024 : undefined;

  if (vramGb !== undefined) {
    if (vramGb >= 16 && totalRamGb >= 24) {
      return {
        recommendedNumCtx: 16384,
        gpuTier: 'high-vram',
        recommendationReason: `${Math.round(vramGb)} GB VRAM & ${totalRamGb} GB RAM detected — 16K context supported.`,
      };
    }

    if (vramGb >= 8 && totalRamGb >= 16) {
      return {
        recommendedNumCtx: 8192,
        gpuTier: 'balanced',
        recommendationReason: `${Math.round(vramGb)} GB VRAM detected — 8K balanced context recommended.`,
      };
    }

    return {
      recommendedNumCtx: 4096,
      gpuTier: 'small-gpu',
      recommendationReason: `${Math.round(vramGb)} GB VRAM detected — 4K Small-GPU mode avoids CPU offload.`,
    };
  }

  if (!gpuSummary.isIntegratedLikely && totalRamGb >= 32) {
    return {
      recommendedNumCtx: 16384,
      gpuTier: 'high-vram',
      recommendationReason: `Dedicated GPU + ${totalRamGb} GB RAM — 16K context enabled.`,
    };
  }

  if (!gpuSummary.isIntegratedLikely && totalRamGb >= 16) {
    return {
      recommendedNumCtx: 8192,
      gpuTier: 'balanced',
      recommendationReason: `${totalRamGb} GB RAM + dedicated GPU — 8K context keeps KV cache fast.`,
    };
  }

  return {
    recommendedNumCtx: 4096,
    gpuTier: 'small-gpu',
    recommendationReason: `${totalRamGb} GB RAM (${gpuSummary.isIntegratedLikely ? 'shared/entry GPU' : 'compact profile'}) — 4K mode keeps responses fast.`,
  };
}

export function detectOllamaInstallCandidates(
  platform: NodeJS.Platform = process.platform,
  env: Record<string, string | undefined> = process.env,
): string[] {
  if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA || path.win32.join(os.homedir(), 'AppData', 'Local');
    const programFiles = env.ProgramFiles || 'C:\\Program Files';

    return [
      path.win32.join(localAppData, 'Programs', 'Ollama', 'ollama.exe'),
      path.win32.join(localAppData, 'Programs', 'Ollama', 'ollama app.exe'),
      path.win32.join(programFiles, 'Ollama', 'ollama.exe'),
      path.win32.join(programFiles, 'Ollama', 'ollama app.exe'),
    ];
  }

  if (platform === 'darwin') {
    return ['/Applications/Ollama.app/Contents/MacOS/Ollama', '/usr/local/bin/ollama', '/opt/homebrew/bin/ollama'];
  }

  return ['/usr/local/bin/ollama', '/usr/bin/ollama'];
}

export function findInstalledOllamaExecutable(
  platform: NodeJS.Platform = process.platform,
  env: Record<string, string | undefined> = process.env,
  existsSync: (candidate: string) => boolean = fs.existsSync,
): string | undefined {
  const candidates = detectOllamaInstallCandidates(platform, env);

  return candidates.find((candidate) => {
    try {
      return existsSync(candidate);
    } catch {
      return false;
    }
  });
}

function isTrustedOrigin(rawUrl: string | undefined, trustedOrigin: string): boolean {
  if (!rawUrl) {
    return false;
  }

  try {
    return new URL(rawUrl).origin === trustedOrigin;
  } catch {
    return false;
  }
}

export async function getDesktopCapabilitiesSnapshot(): Promise<DesktopHardwareCapabilities> {
  const totalRamGb = Math.max(1, Math.round(os.totalmem() / 1024 ** 3));
  const freeRamGb = Math.max(0, Number((os.freemem() / 1024 ** 3).toFixed(1)));
  const cpuCores = Math.max(1, os.cpus().length);

  let rawGpuInfo: unknown = undefined;

  try {
    if (typeof app?.getGPUInfo === 'function') {
      rawGpuInfo = await app.getGPUInfo('basic');
    }
  } catch {
    rawGpuInfo = undefined;
  }

  const gpuSummary = parseGpuSummaryFromInfo(rawGpuInfo);
  const recommendation = recommendOllamaProfileFromHardware({ totalRamGb, gpuSummary });

  return {
    isDesktop: true,
    platform: process.platform,
    isWindows: process.platform === 'win32',
    arch: process.arch,
    appVersion: typeof app?.getVersion === 'function' ? app.getVersion() : '1.0.0',
    totalRamGb,
    freeRamGb,
    cpuCores,
    gpuName: gpuSummary.renderer,
    gpuSummary,
    ...recommendation,
  };
}

export async function checkDesktopOllama(rawBaseUrl?: string): Promise<DesktopOllamaCheckResult> {
  const baseUrl = normalizeOllamaBaseUrlForDesktop(rawBaseUrl);
  const installedBinaryPath = findInstalledOllamaExecutable();

  try {
    const signal = AbortSignal.timeout(2500);

    const [tagsRes, psRes] = await Promise.all([
      fetch(`${baseUrl}/api/tags`, { signal }),
      fetch(`${baseUrl}/api/ps`, { signal }).catch(() => undefined),
    ]);

    if (!tagsRes.ok) {
      return {
        reachable: false,
        baseUrl,
        modelsCount: 0,
        runningModels: [],
        installedBinaryPath,
        error: `Ollama returned HTTP ${tagsRes.status}`,
      };
    }

    const tagsData = (await tagsRes.json()) as { models?: Array<{ name?: string }> };

    const psData =
      psRes && psRes.ok ? ((await psRes.json()) as { models?: Array<Record<string, unknown>> }) : undefined;

    const runningModels = Array.isArray(psData?.models)
      ? psData.models.map((item) => ({
          name: String(item.name || item.model || ''),
          sizeVramMb: typeof item.size_vram === 'number' ? Math.round(item.size_vram / 1024 ** 2) : undefined,
          contextLength: typeof item.context_length === 'number' ? item.context_length : undefined,
        }))
      : [];

    return {
      reachable: true,
      baseUrl,
      modelsCount: Array.isArray(tagsData.models) ? tagsData.models.length : 0,
      runningModels,
      installedBinaryPath,
    };
  } catch (error) {
    return {
      reachable: false,
      baseUrl,
      modelsCount: 0,
      runningModels: [],
      installedBinaryPath,
      error: error instanceof Error ? error.message : 'Unable to reach local Ollama',
    };
  }
}

export async function startDesktopOllama(rawBaseUrl?: string): Promise<DesktopStartOllamaResult> {
  const baseUrl = normalizeOllamaBaseUrlForDesktop(rawBaseUrl);
  const initialCheck = await checkDesktopOllama(baseUrl);

  if (initialCheck.reachable) {
    return {
      ok: true,
      started: false,
      alreadyRunning: true,
      baseUrl,
    };
  }

  const executable = findInstalledOllamaExecutable() ?? 'ollama';
  const isGuiLauncher = /ollama app\.exe$/i.test(executable) || executable.endsWith('/Ollama');

  try {
    const child = spawn(executable, isGuiLauncher ? [] : ['serve'], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: {
        ...process.env,
        OLLAMA_HOST: '127.0.0.1:11434',
      },
    });
    child.unref();
  } catch (error) {
    return {
      ok: false,
      started: false,
      baseUrl,
      error: error instanceof Error ? error.message : 'Failed to start Ollama executable',
    };
  }

  // Poll briefly for Ollama API readiness (up to 6s)
  for (let attempt = 0; attempt < 12; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 500));

    const check = await checkDesktopOllama(baseUrl);

    if (check.reachable) {
      return {
        ok: true,
        started: true,
        baseUrl,
      };
    }
  }

  return {
    ok: false,
    started: true,
    baseUrl,
    error: 'Ollama launch triggered, waiting for API readiness timed out.',
  };
}

export function setupDesktopRuntime(_win: BrowserWindow, trustedOrigin: string) {
  const assertTrusted = (event: Electron.IpcMainInvokeEvent) => {
    const senderUrl = event.senderFrame?.url || event.sender.getURL();

    if (!isTrustedOrigin(senderUrl, trustedOrigin)) {
      throw new Error('Unauthorized IPC sender');
    }
  };

  ipcMain.removeHandler('desktop-runtime:get-capabilities');
  ipcMain.handle('desktop-runtime:get-capabilities', async (event) => {
    assertTrusted(event);
    return await getDesktopCapabilitiesSnapshot();
  });

  ipcMain.removeHandler('desktop-runtime:check-ollama');
  ipcMain.handle('desktop-runtime:check-ollama', async (event, baseUrl?: unknown) => {
    assertTrusted(event);

    const safeUrl = typeof baseUrl === 'string' && baseUrl.length <= 2048 ? baseUrl : undefined;

    return await checkDesktopOllama(safeUrl);
  });

  ipcMain.removeHandler('desktop-runtime:start-ollama');
  ipcMain.handle('desktop-runtime:start-ollama', async (event, baseUrl?: unknown) => {
    assertTrusted(event);

    const safeUrl = typeof baseUrl === 'string' && baseUrl.length <= 2048 ? baseUrl : undefined;

    return await startDesktopOllama(safeUrl);
  });

  ipcMain.removeHandler('desktop-runtime:open-ollama-download');
  ipcMain.handle('desktop-runtime:open-ollama-download', async (event) => {
    assertTrusted(event);
    await shell.openExternal(TRUSTED_OLLAMA_DOWNLOAD_URL);

    return { ok: true };
  });
}
