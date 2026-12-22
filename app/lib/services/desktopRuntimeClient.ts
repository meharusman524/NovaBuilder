export interface DesktopRuntimeCapabilities {
  isDesktop: boolean;
  platform?: string;
  isWindows?: boolean;
  arch?: string;
  appVersion?: string;
  totalRamGb?: number;
  freeRamGb?: number;
  cpuCores?: number;
  gpuName?: string;
  gpuSummary?: {
    renderer?: string;
    vramHintMb?: number;
    isIntegratedLikely?: boolean;
  };
  recommendedNumCtx?: 4096 | 8192 | 16384;
  gpuTier?: 'small-gpu' | 'balanced' | 'high-vram';
  recommendationReason?: string;
}

export interface DesktopOllamaCheck {
  reachable: boolean;
  baseUrl: string;
  modelsCount: number;
  runningModels: Array<{ name: string; sizeVramMb?: number; contextLength?: number }>;
  installedBinaryPath?: string;
  error?: string;
}

export interface DesktopStartOllamaResponse {
  ok: boolean;
  started: boolean;
  alreadyRunning?: boolean;
  baseUrl: string;
  error?: string;
}

interface ElectronDesktopBridge {
  getCapabilities?: () => Promise<DesktopRuntimeCapabilities>;
  checkOllama?: (baseUrl?: string) => Promise<DesktopOllamaCheck>;
  startOllama?: (baseUrl?: string) => Promise<DesktopStartOllamaResponse>;
  openOllamaDownload?: () => Promise<{ ok: boolean }>;
}

function getDesktopBridge(): ElectronDesktopBridge | undefined {
  if (typeof window === 'undefined') {
    return undefined;
  }

  return (window as Window & { desktopRuntime?: ElectronDesktopBridge }).desktopRuntime;
}

export function isElectronDesktopApp(): boolean {
  return Boolean(getDesktopBridge());
}

export async function getDesktopRuntimeCapabilities(): Promise<DesktopRuntimeCapabilities> {
  const bridge = getDesktopBridge();

  if (!bridge?.getCapabilities) {
    return { isDesktop: false };
  }

  try {
    return await bridge.getCapabilities();
  } catch {
    return { isDesktop: true };
  }
}

export async function checkDesktopOllamaRuntime(baseUrl?: string): Promise<DesktopOllamaCheck | null> {
  const bridge = getDesktopBridge();

  if (!bridge?.checkOllama) {
    return null;
  }

  try {
    return await bridge.checkOllama(baseUrl);
  } catch {
    return null;
  }
}

export async function startDesktopOllamaService(baseUrl?: string): Promise<DesktopStartOllamaResponse> {
  const bridge = getDesktopBridge();

  if (!bridge?.startOllama) {
    return {
      ok: false,
      started: false,
      baseUrl: baseUrl || 'http://127.0.0.1:11434',
      error: 'Desktop runtime bridge is only available in the NovaBuilder Desktop app.',
    };
  }

  try {
    return await bridge.startOllama(baseUrl);
  } catch (error) {
    return {
      ok: false,
      started: false,
      baseUrl: baseUrl || 'http://127.0.0.1:11434',
      error: error instanceof Error ? error.message : 'Unable to start Ollama service.',
    };
  }
}

export async function openDesktopOllamaDownloadPage(): Promise<boolean> {
  const bridge = getDesktopBridge();

  if (!bridge?.openOllamaDownload) {
    return false;
  }

  try {
    await bridge.openOllamaDownload();
    return true;
  } catch {
    return false;
  }
}
