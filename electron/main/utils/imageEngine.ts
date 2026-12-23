import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { app, BrowserWindow, dialog, ipcMain, net, shell } from 'electron';
import JSZip from 'jszip';
import {
  DEFAULT_LOCAL_MODEL,
  LOCAL_MODEL_CATALOG,
  findCatalogModelByFilename,
  findCatalogModelById,
  selectBestModelForSpecs,
  type LocalModelCatalogEntry,
  type LocalModelTier,
  type SystemHardwareSpecs,
} from '../../../app/lib/blog/localModelCatalog';

export {
  DEFAULT_LOCAL_MODEL,
  LOCAL_MODEL_CATALOG,
  selectBestModelForSpecs,
  type LocalModelCatalogEntry,
  type SystemHardwareSpecs,
};

export type LocalImageEngineStatus = 'ready' | 'optimizing' | 'standard';

export interface LocalImageModelInfo {
  filename: string;
  name: string;
  path: string;
  sizeBytes: number;
  isDefault: boolean;
  active: boolean;
  catalogId?: string;
  tier?: LocalModelTier;
  recommended?: boolean;
}

export type ImageComputeBackend = 'cpu' | 'vulkan' | 'cuda';
export type PreferredComputeBackend = 'auto' | ImageComputeBackend;

export interface LocalImageEngineInfo {
  status: LocalImageEngineStatus;
  port: number;
  engineDir: string;
  hasBinary: boolean;
  hasModel: boolean;
  progress?: number;
  activeModel?: string;
  lastError?: string;
  hardwareSpecs?: SystemHardwareSpecs;
  recommendedModelId?: string;
  recommendedModelFilename?: string;
  downloadingModelId?: string;
  computeBackend?: ImageComputeBackend;
  preferredBackend?: PreferredComputeBackend;
  availableBackends?: ImageComputeBackend[];
}

export const SD_SERVER_BINARY_CONFIG = {
  releaseTag: 'master-1260-4aaf34b',
  filename: 'sd-master-4aaf34b-bin-win-cpu-x64.zip',
  url: 'https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1260-4aaf34b/sd-master-4aaf34b-bin-win-cpu-x64.zip',
  expectedSize: 20695845,
  expectedSha256: 'fa991190195da788f873747ce691e61029372ced8bcf40a34dc7dacce32826bc',
} as const;

export const SD_SERVER_BACKEND_CONFIGS: Record<
  ImageComputeBackend,
  {
    backend: ImageComputeBackend;
    label: string;
    filename: string;
    url: string;
    expectedSize?: number;
    expectedSha256?: string;
  }
> = {
  cpu: {
    backend: 'cpu',
    label: 'CPU',
    filename: SD_SERVER_BINARY_CONFIG.filename,
    url: SD_SERVER_BINARY_CONFIG.url,
    expectedSize: SD_SERVER_BINARY_CONFIG.expectedSize,
    expectedSha256: SD_SERVER_BINARY_CONFIG.expectedSha256,
  },
  vulkan: {
    backend: 'vulkan',
    label: 'Vulkan GPU',
    filename: 'sd-master-4aaf34b-bin-win-vulkan-x64.zip',
    url: 'https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1260-4aaf34b/sd-master-4aaf34b-bin-win-vulkan-x64.zip',
  },
  cuda: {
    backend: 'cuda',
    label: 'CUDA GPU',
    filename: 'sd-master-4aaf34b-bin-win-cuda12-x64.zip',
    url: 'https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1260-4aaf34b/sd-master-4aaf34b-bin-win-cuda12-x64.zip',
  },
};

const ALLOWED_BINARY_RELEASE_PREFIX =
  'https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1260-4aaf34b/';

export const SD_TURBO_MODEL_CONFIG = {
  filename: DEFAULT_LOCAL_MODEL.filename,
  url: DEFAULT_LOCAL_MODEL.url,
  expectedSize: DEFAULT_LOCAL_MODEL.expectedSize,
  expectedSha256: DEFAULT_LOCAL_MODEL.expectedSha256,
} as const;

const LOCAL_HOST = '127.0.0.1';
const LOCAL_PORT = 7865;
const BINARY_NAME = process.platform === 'win32' ? 'sd-server.exe' : 'sd-server';
const REQUIRED_WIN_DLL = 'stable-diffusion.dll';
const ENGINE_CONFIG_FILE = 'engine-config.json';
const MODELS_SUBDIR_NAME = 'models';

const MIN_FREE_DISK_BYTES =
  SD_SERVER_BINARY_CONFIG.expectedSize + SD_TURBO_MODEL_CONFIG.expectedSize + 256 * 1024 * 1024;

const ALLOWED_ARCHIVE_EXTENSIONS = new Set(['.dll', '.txt']);
const SUPPORTED_MODEL_EXTENSIONS = new Set(['.gguf', '.safetensors', '.ckpt']);

let serverProcess: ChildProcess | null = null;
let currentStatus: LocalImageEngineStatus = 'standard';
let currentProgress: number | undefined;
let lastEngineError: string | undefined;
let downloadingModelId: string | undefined;
let activeWindow: BrowserWindow | null = null;
let activeDownloadController: AbortController | null = null;
let provisioningInFlight = false;

export function getImageEngineDir(): string {
  return path.join(app.getPath('appData'), 'NovaBuilder', 'image-engine');
}

export function getImageModelsDir(engineDir: string): string {
  return path.join(engineDir, MODELS_SUBDIR_NAME);
}

interface EngineConfigFile {
  activeModel?: string;
  preferredBackend?: PreferredComputeBackend;
  activeBackend?: ImageComputeBackend;
}

function isComputeBackend(value: unknown): value is ImageComputeBackend {
  return value === 'cpu' || value === 'vulkan' || value === 'cuda';
}

function isPreferredComputeBackend(value: unknown): value is PreferredComputeBackend {
  return value === 'auto' || isComputeBackend(value);
}

function readEngineConfig(engineDir: string): EngineConfigFile {
  try {
    const configPath = path.join(engineDir, ENGINE_CONFIG_FILE);

    if (!fs.existsSync(configPath)) {
      return {};
    }

    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as unknown;

    if (parsed && typeof parsed === 'object') {
      const candidate = parsed as EngineConfigFile;

      return {
        ...(typeof candidate.activeModel === 'string' ? { activeModel: path.basename(candidate.activeModel) } : {}),
        ...(isPreferredComputeBackend(candidate.preferredBackend)
          ? { preferredBackend: candidate.preferredBackend }
          : {}),
        ...(isComputeBackend(candidate.activeBackend) ? { activeBackend: candidate.activeBackend } : {}),
      };
    }
  } catch {
    // Corrupted config safely falls back to defaults.
  }

  return {};
}

function writeEngineConfig(engineDir: string, next: EngineConfigFile): void {
  try {
    fs.mkdirSync(engineDir, { recursive: true });

    const existing = readEngineConfig(engineDir);
    fs.writeFileSync(
      path.join(engineDir, ENGINE_CONFIG_FILE),
      JSON.stringify({ ...existing, ...next }, null, 2),
      'utf-8',
    );
  } catch (error) {
    console.warn('[imageEngine] Failed to persist engine-config.json:', error);
  }
}

export function detectAvailableComputeBackends(
  platform: NodeJS.Platform = process.platform,
  options?: {
    hasFile?: (filePath: string) => boolean;
    probeNvidiaSmi?: () => boolean;
  },
): ImageComputeBackend[] {
  const backends: ImageComputeBackend[] = ['cpu'];

  if (platform !== 'win32') {
    return backends;
  }

  const hasFile = options?.hasFile ?? ((filePath: string) => fs.existsSync(filePath));
  const systemRoot = process.env.SystemRoot || 'C:\\Windows';
  const vulkanDll = path.join(systemRoot, 'System32', 'vulkan-1.dll');

  if (hasFile(vulkanDll)) {
    backends.push('vulkan');
  }

  const hasNvidia =
    options?.probeNvidiaSmi?.() ??
    (() => {
      try {
        execFileSync('nvidia-smi', ['-L'], {
          stdio: 'ignore',
          timeout: 1500,
          windowsHide: true,
        });

        return true;
      } catch {
        return false;
      }
    })();

  if (hasNvidia) {
    backends.push('cuda');
  }

  return backends;
}

export function resolveComputeBackend(
  preferred: PreferredComputeBackend = 'auto',
  available: readonly ImageComputeBackend[] = detectAvailableComputeBackends(),
): ImageComputeBackend {
  if (preferred !== 'auto' && available.includes(preferred)) {
    return preferred;
  }

  // Prefer Vulkan on auto-detect (works across NVIDIA, AMD, and Intel without extra CUDA runtime pack).
  if (available.includes('vulkan')) {
    return 'vulkan';
  }

  if (available.includes('cuda')) {
    return 'cuda';
  }

  return 'cpu';
}

export function isSupportedModelFilename(filename: string): boolean {
  const base = path.basename(filename);

  if (!base || base !== filename || base.endsWith('.part')) {
    return false;
  }

  const ext = path.extname(base).toLowerCase();

  return SUPPORTED_MODEL_EXTENSIONS.has(ext);
}

export function detectSystemHardwareSpecs(targetDir: string): SystemHardwareSpecs {
  const bytesPerGb = 1024 ** 3;
  const totalRamGb = Math.round((os.totalmem() / bytesPerGb) * 10) / 10;
  const freeRamGb = Math.round((os.freemem() / bytesPerGb) * 10) / 10;
  const cpuCores = Math.max(1, os.cpus()?.length || 1);

  let freeDiskGb = 0;

  try {
    fs.mkdirSync(targetDir, { recursive: true });

    if (typeof fs.statfsSync === 'function') {
      const stats = fs.statfsSync(targetDir);
      freeDiskGb = Math.round(((stats.bavail * stats.bsize) / bytesPerGb) * 10) / 10;
    } else {
      freeDiskGb = 20;
    }
  } catch {
    freeDiskGb = 20;
  }

  return {
    totalRamGb,
    freeRamGb,
    cpuCores,
    freeDiskGb,
    platform: process.platform,
    arch: process.arch,
  };
}

export function getRecommendedModelForDir(engineDir: string): {
  specs: SystemHardwareSpecs;
  model: LocalModelCatalogEntry;
} {
  const specs = detectSystemHardwareSpecs(engineDir);
  const model = selectBestModelForSpecs(specs);

  return { specs, model };
}

export function listInstalledModels(engineDir: string): LocalImageModelInfo[] {
  const config = readEngineConfig(engineDir);
  const { model: recommendedModel } = getRecommendedModelForDir(engineDir);
  const dirsToScan = [engineDir, getImageModelsDir(engineDir)];
  const discovered = new Map<string, Omit<LocalImageModelInfo, 'active'>>();

  for (const dir of dirsToScan) {
    if (!fs.existsSync(dir)) {
      continue;
    }

    let entries: fs.Dirent[];

    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!entry.isFile() || !isSupportedModelFilename(entry.name)) {
        continue;
      }

      const fullPath = path.join(dir, entry.name);

      try {
        const stat = fs.statSync(fullPath);

        if (stat.size <= 0) {
          continue;
        }

        const catalogEntry = findCatalogModelByFilename(entry.name);
        const isDefault = entry.name === SD_TURBO_MODEL_CONFIG.filename;

        if (!discovered.has(entry.name)) {
          discovered.set(entry.name, {
            filename: entry.name,
            name: catalogEntry ? catalogEntry.label : entry.name.replace(/\.(gguf|safetensors|ckpt)$/i, ''),
            path: fullPath,
            sizeBytes: stat.size,
            isDefault,
            ...(catalogEntry ? { catalogId: catalogEntry.id, tier: catalogEntry.tier } : {}),
            recommended: entry.name === recommendedModel.filename,
          });
        }
      } catch {
        // Ignore unreadable file entry.
      }
    }
  }

  const preferredFilename =
    config.activeModel && discovered.has(config.activeModel)
      ? config.activeModel
      : discovered.has(recommendedModel.filename)
        ? recommendedModel.filename
        : discovered.has(SD_TURBO_MODEL_CONFIG.filename)
          ? SD_TURBO_MODEL_CONFIG.filename
          : discovered.keys().next().value;

  return Array.from(discovered.values())
    .sort((a, b) => {
      if (a.recommended !== b.recommended) {
        return a.recommended ? -1 : 1;
      }

      if (a.isDefault !== b.isDefault) {
        return a.isDefault ? -1 : 1;
      }

      return a.filename.localeCompare(b.filename);
    })
    .map((item) => ({
      ...item,
      active: item.filename === preferredFilename,
    }));
}

function getInstalledPaths(engineDir: string): {
  binaryPath: string | null;
  modelPath: string | null;
  activeModelFilename: string;
  targetModelPath: string;
} {
  const binaryCandidate = path.join(engineDir, BINARY_NAME);
  const hasExe = fs.existsSync(binaryCandidate);

  const hasRequiredDll = process.platform !== 'win32' || fs.existsSync(path.join(engineDir, REQUIRED_WIN_DLL));

  const binaryPath = hasExe && hasRequiredDll ? binaryCandidate : null;

  const models = listInstalledModels(engineDir);
  const activeEntry = models.find((m) => m.active) ?? models[0];
  const targetModelPath = path.join(engineDir, SD_TURBO_MODEL_CONFIG.filename);

  return {
    binaryPath,
    modelPath: activeEntry ? activeEntry.path : null,
    activeModelFilename: activeEntry ? activeEntry.filename : SD_TURBO_MODEL_CONFIG.filename,
    targetModelPath,
  };
}

/**
 * Verifies a local file against an expected SHA-256 hex digest using constant-time comparison.
 */
export async function verifyFileSha256(filePath: string, expectedSha256: string): Promise<boolean> {
  const normalizedExpected = expectedSha256.trim().toLowerCase();

  if (!/^[a-f0-9]{64}$/.test(normalizedExpected) || !fs.existsSync(filePath)) {
    return false;
  }

  return new Promise((resolve) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);

    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => {
      const actual = hash.digest('hex').toLowerCase();
      resolve(crypto.timingSafeEqual(Buffer.from(actual, 'hex'), Buffer.from(normalizedExpected, 'hex')));
    });
    stream.on('error', () => resolve(false));
  });
}

function hasEnoughDiskSpace(targetDir: string, requiredBytes: number): boolean {
  try {
    fs.mkdirSync(targetDir, { recursive: true });

    if (typeof fs.statfsSync !== 'function') {
      return true;
    }

    const stats = fs.statfsSync(targetDir);
    const available = stats.bavail * stats.bsize;

    return available >= requiredBytes;
  } catch {
    return true;
  }
}

function broadcastStatus(next: LocalImageEngineStatus, progress?: number, errorMessage?: string) {
  currentStatus = next;
  currentProgress = progress;

  if (errorMessage !== undefined) {
    lastEngineError = errorMessage || undefined;
  } else if (next === 'ready') {
    lastEngineError = undefined;
  }

  if (activeWindow && !activeWindow.isDestroyed()) {
    activeWindow.webContents.send('image-engine:status-changed', getImageEngineInfo());
  }
}

async function probeHealth(): Promise<boolean> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 900);

  try {
    const modelsRes = await fetch(`http://${LOCAL_HOST}:${LOCAL_PORT}/sdapi/v1/sd-models`, {
      signal: controller.signal,
    });

    if (modelsRes.ok) {
      return true;
    }

    const healthRes = await fetch(`http://${LOCAL_HOST}:${LOCAL_PORT}/health`, {
      signal: controller.signal,
    });

    return healthRes.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

export function getImageEngineInfo(): LocalImageEngineInfo {
  const engineDir = getImageEngineDir();
  const config = readEngineConfig(engineDir);
  const { binaryPath, modelPath, activeModelFilename } = getInstalledPaths(engineDir);
  const { specs, model: recommended } = getRecommendedModelForDir(engineDir);
  const availableBackends = detectAvailableComputeBackends();
  const preferredBackend: PreferredComputeBackend = config.preferredBackend ?? 'auto';

  const computeBackend: ImageComputeBackend =
    config.activeBackend && availableBackends.includes(config.activeBackend)
      ? config.activeBackend
      : resolveComputeBackend(preferredBackend, availableBackends);

  return {
    status: currentStatus,
    port: LOCAL_PORT,
    engineDir,
    hasBinary: Boolean(binaryPath),
    hasModel: Boolean(modelPath),
    activeModel: activeModelFilename,
    hardwareSpecs: specs,
    recommendedModelId: recommended.id,
    recommendedModelFilename: recommended.filename,
    computeBackend,
    preferredBackend,
    availableBackends,
    ...(currentProgress !== undefined ? { progress: currentProgress } : {}),
    ...(lastEngineError ? { lastError: lastEngineError } : {}),
    ...(downloadingModelId ? { downloadingModelId } : {}),
  };
}

export function stopImageEngine(): void {
  if (activeDownloadController) {
    activeDownloadController.abort();
    activeDownloadController = null;
  }

  if (!serverProcess) {
    return;
  }

  try {
    serverProcess.kill('SIGTERM');
  } catch {
    // Process may have already exited cleanly.
  } finally {
    serverProcess = null;
    broadcastStatus('standard');
  }
}

const DEFAULT_STALL_TIMEOUT_MS = 15_000;
const MAX_DOWNLOAD_ATTEMPTS = 3;

function getDownloadFetch(): typeof fetch {
  try {
    if (typeof net?.fetch === 'function') {
      return (input, init) => net.fetch(input as string | Request, init as Parameters<typeof net.fetch>[1]);
    }
  } catch {
    // Environments or test mocks without `electron.net` fall back to global `fetch`.
  }

  return fetch;
}

/**
 * Downloads a verified binary archive or GGUF model with HTTP Range resume support.
 * Uses a backpressure-safe Transform stream with a per-chunk stall watchdog and automatic retries
 * so stalled CDN sockets never leave the UI frozen at 9% or keep an unflushed 0 KB file handle.
 */
export async function downloadModelWithResume(options: {
  engineDir: string;
  url?: string;
  filename?: string;
  expectedSize?: number;
  expectedSha256?: string;
  minFreeBytes?: number;
  stallTimeoutMs?: number;
  maxAttempts?: number;
  signal?: AbortSignal;
  onProgress?: (percent: number) => void;
}): Promise<string | null> {
  const url = options.url ?? SD_TURBO_MODEL_CONFIG.url;
  const filename = options.filename ?? SD_TURBO_MODEL_CONFIG.filename;
  const expectedSize = options.expectedSize ?? SD_TURBO_MODEL_CONFIG.expectedSize;
  const expectedSha256 = options.expectedSha256 ?? SD_TURBO_MODEL_CONFIG.expectedSha256;
  const stallTimeoutMs = options.stallTimeoutMs ?? DEFAULT_STALL_TIMEOUT_MS;
  const maxAttempts = Math.max(1, options.maxAttempts ?? MAX_DOWNLOAD_ATTEMPTS);

  const targetPath = path.join(options.engineDir, filename);
  const partPath = `${targetPath}.part`;

  if (fs.existsSync(targetPath)) {
    const stat = fs.statSync(targetPath);

    if (stat.size === expectedSize && (await verifyFileSha256(targetPath, expectedSha256))) {
      options.onProgress?.(100);
      return targetPath;
    }

    try {
      fs.unlinkSync(targetPath);
    } catch {
      return null;
    }
  }

  const requiredDisk = options.minFreeBytes ?? expectedSize + 128 * 1024 * 1024;

  if (!hasEnoughDiskSpace(options.engineDir, requiredDisk)) {
    return null;
  }

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (options.signal?.aborted) {
      return null;
    }

    let existingBytes = 0;

    if (fs.existsSync(partPath)) {
      const partStat = fs.statSync(partPath);

      if (partStat.size > expectedSize) {
        fs.unlinkSync(partPath);
      } else {
        existingBytes = partStat.size;
      }
    }

    // If the partial file already reached exact size, just verify checksum & promote it.
    if (existingBytes === expectedSize) {
      const valid = await verifyFileSha256(partPath, expectedSha256);

      if (valid) {
        fs.renameSync(partPath, targetPath);
        options.onProgress?.(100);

        return targetPath;
      }

      fs.unlinkSync(partPath);
      existingBytes = 0;
    }

    const headers: Record<string, string> = {};

    if (existingBytes > 0) {
      headers.Range = `bytes=${existingBytes}-`;
    }

    const attemptController = new AbortController();
    const onParentAbort = () => attemptController.abort(options.signal?.reason);

    if (options.signal) {
      options.signal.addEventListener('abort', onParentAbort, { once: true });
    }

    let stallTimer: ReturnType<typeof setTimeout> | null = null;

    const resetStallTimer = () => {
      if (stallTimer) {
        clearTimeout(stallTimer);
      }

      stallTimer = setTimeout(() => {
        attemptController.abort(new Error(`Download stalled for ${stallTimeoutMs}ms (${filename})`));
      }, stallTimeoutMs);
    };

    try {
      resetStallTimer();
      console.info(
        `[imageEngine] Downloading ${filename} (attempt ${attempt}/${maxAttempts}, resume=${existingBytes})`,
      );

      const activeFetch = getDownloadFetch();

      const response = await activeFetch(url, {
        headers,
        redirect: 'follow',
        signal: attemptController.signal,
      });

      if (response.status === 416 && existingBytes > 0) {
        console.warn(`[imageEngine] HTTP 416 on ${filename}; resetting partial file.`);

        try {
          fs.unlinkSync(partPath);
        } catch {
          // Ignore cleanup error and retry from byte 0.
        }

        continue;
      }

      if (!response.ok || !response.body) {
        console.warn(`[imageEngine] HTTP ${response.status} downloading ${filename}`);

        if (attempt === maxAttempts) {
          return null;
        }

        continue;
      }

      // Append only when server honors Range with 206; otherwise overwrite cleanly from byte 0.
      const isResuming = response.status === 206 && existingBytes > 0;

      let downloaded = isResuming ? existingBytes : 0;
      let lastReported = -1;

      const fileStream = fs.createWriteStream(partPath, {
        flags: isResuming ? 'a' : 'w',
      });

      const nodeStream = Readable.fromWeb(response.body as import('node:stream/web').ReadableStream<Uint8Array>);

      const progressTransform = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          resetStallTimer();
          downloaded += chunk.length;

          const percent = Math.min(99, Math.floor((downloaded / expectedSize) * 100));

          if (percent !== lastReported) {
            lastReported = percent;
            options.onProgress?.(percent);
          }

          callback(null, chunk);
        },
      });

      await pipeline(nodeStream, progressTransform, fileStream, { signal: attemptController.signal });

      const finalStat = fs.statSync(partPath);

      if (finalStat.size !== expectedSize) {
        if (finalStat.size > expectedSize) {
          try {
            fs.unlinkSync(partPath);
          } catch {
            // Ignore cleanup error.
          }
        }

        if (attempt === maxAttempts) {
          return null;
        }

        continue;
      }

      const checksumOk = await verifyFileSha256(partPath, expectedSha256);

      if (!checksumOk) {
        try {
          fs.unlinkSync(partPath);
        } catch {
          // Ignore cleanup error.
        }

        if (attempt === maxAttempts) {
          return null;
        }

        continue;
      }

      fs.renameSync(partPath, targetPath);
      console.info(`[imageEngine] Verified ${filename} (${expectedSize} bytes)`);
      options.onProgress?.(100);

      return targetPath;
    } catch (error) {
      console.warn(`[imageEngine] Attempt ${attempt} failed for ${filename}:`, error);

      if (options.signal?.aborted || attempt === maxAttempts) {
        return null;
      }
    } finally {
      if (stallTimer) {
        clearTimeout(stallTimer);
      }

      options.signal?.removeEventListener('abort', onParentAbort);
    }
  }

  return null;
}

/**
 * Safely extracts `sd-server.exe` and its required `.dll` runtime libraries + license `.txt` notices
 * from a verified release zip into `engineDir`. Blocks path traversal and ignores batch/shell scripts.
 */
export async function extractServerBinaryArchive(zipPath: string, engineDir: string): Promise<string | null> {
  if (!fs.existsSync(zipPath)) {
    return null;
  }

  const zipBytes = fs.readFileSync(zipPath);
  const zip = await JSZip.loadAsync(zipBytes);
  const resolvedEngineDir = path.resolve(engineDir);
  fs.mkdirSync(resolvedEngineDir, { recursive: true });

  let extractedExePath: string | null = null;

  for (const [entryName, entry] of Object.entries(zip.files)) {
    if (entry.dir) {
      continue;
    }

    // Enforce flat entry names with no parent directory traversal (`../`) or nested escapes.
    const cleanName = entryName.replace(/\\/g, '/');

    if (cleanName.includes('..') || cleanName.startsWith('/')) {
      continue;
    }

    const baseName = path.posix.basename(cleanName);
    const ext = path.posix.extname(baseName).toLowerCase();
    const isServerExe = baseName.toLowerCase() === 'sd-server.exe';

    if (!isServerExe && !ALLOWED_ARCHIVE_EXTENSIONS.has(ext)) {
      continue;
    }

    const destination = path.resolve(resolvedEngineDir, baseName);

    if (!destination.startsWith(`${resolvedEngineDir}${path.sep}`)) {
      continue;
    }

    const content = await entry.async('nodebuffer');
    fs.writeFileSync(destination, content);

    if (isServerExe) {
      extractedExePath = destination;
    }
  }

  return extractedExePath;
}

function getWindowsBinaryPath(engineDir: string): string | null {
  const exePath = path.join(engineDir, 'sd-server.exe');
  const dllPath = path.join(engineDir, REQUIRED_WIN_DLL);

  return fs.existsSync(exePath) && fs.existsSync(dllPath) ? exePath : null;
}

async function downloadGpuBinaryArchive(options: {
  engineDir: string;
  url: string;
  filename: string;
  signal?: AbortSignal;
  onProgress?: (percent: number) => void;
}): Promise<string | null> {
  if (!options.url.startsWith(ALLOWED_BINARY_RELEASE_PREFIX)) {
    return null;
  }

  fs.mkdirSync(options.engineDir, { recursive: true });

  const targetPath = path.join(options.engineDir, options.filename);
  const partPath = `${targetPath}.part`;
  const fetchImpl = getDownloadFetch();

  try {
    const response = await fetchImpl(options.url, { signal: options.signal });

    if (!response.ok || !response.body) {
      return null;
    }

    const totalBytes = Number(response.headers.get('content-length') || 0);
    const outStream = fs.createWriteStream(partPath);

    let downloaded = 0;

    const progressStream = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        downloaded += chunk.length;

        if (totalBytes > 0) {
          options.onProgress?.(Math.min(99, Math.floor((downloaded / totalBytes) * 100)));
        }

        callback(null, chunk);
      },
    });

    await pipeline(Readable.fromWeb(response.body as never), progressStream, outStream, {
      signal: options.signal,
    });

    if (downloaded < 1024) {
      fs.unlinkSync(partPath);

      return null;
    }

    fs.renameSync(partPath, targetPath);
    options.onProgress?.(100);

    return targetPath;
  } catch {
    try {
      if (fs.existsSync(partPath)) {
        fs.unlinkSync(partPath);
      }
    } catch {
      // Ignore cleanup errors.
    }

    return null;
  }
}

/**
 * Downloads (if missing), verifies, and extracts the official `stable-diffusion.cpp`
 * Windows x64 `sd-server.exe` binary and runtime DLLs into `engineDir`.
 * Attempts GPU backend (`vulkan`/`cuda`) when available/preferred and falls back cleanly
 * to the SHA-256 verified CPU build if the GPU archive fails.
 */
export async function ensureWindowsServerBinary(options: {
  engineDir: string;
  preferredBackend?: PreferredComputeBackend;
  forceRedownload?: boolean;
  signal?: AbortSignal;
  onProgress?: (percent: number) => void;
}): Promise<string | null> {
  const existing = getWindowsBinaryPath(options.engineDir);

  if (existing && !options.forceRedownload) {
    options.onProgress?.(100);

    return existing;
  }

  const config = readEngineConfig(options.engineDir);
  const preferred = options.preferredBackend ?? config.preferredBackend ?? 'auto';
  const resolvedBackend = resolveComputeBackend(preferred);

  const candidateBackends: ImageComputeBackend[] = resolvedBackend === 'cpu' ? ['cpu'] : [resolvedBackend, 'cpu'];

  for (const backend of candidateBackends) {
    if (options.signal?.aborted) {
      return null;
    }

    const backendConfig = SD_SERVER_BACKEND_CONFIGS[backend];

    let zipPath: string | null = null;

    if (backendConfig.expectedSha256 && backendConfig.expectedSize) {
      zipPath = await downloadModelWithResume({
        engineDir: options.engineDir,
        url: backendConfig.url,
        filename: backendConfig.filename,
        expectedSize: backendConfig.expectedSize,
        expectedSha256: backendConfig.expectedSha256,
        minFreeBytes: MIN_FREE_DISK_BYTES,
        signal: options.signal,
        onProgress: options.onProgress,
      });
    } else {
      zipPath = await downloadGpuBinaryArchive({
        engineDir: options.engineDir,
        url: backendConfig.url,
        filename: backendConfig.filename,
        signal: options.signal,
        onProgress: options.onProgress,
      });
    }

    if (!zipPath) {
      continue;
    }

    try {
      const exePath = await extractServerBinaryArchive(zipPath, options.engineDir);
      const verified = getWindowsBinaryPath(options.engineDir) || exePath;

      if (verified) {
        writeEngineConfig(options.engineDir, { activeBackend: backend });

        return verified;
      }
    } catch {
      console.warn(`[imageEngine] Failed extracting ${backend} archive; falling back if possible.`);
    } finally {
      try {
        if (fs.existsSync(zipPath)) {
          fs.unlinkSync(zipPath);
        }
      } catch {
        // Non-fatal cleanup error.
      }
    }
  }

  return null;
}

async function stopRunningServerProcess(): Promise<void> {
  const running = serverProcess;

  if (!running) {
    return;
  }

  serverProcess = null;

  await new Promise<void>((resolve) => {
    let settled = false;

    const finish = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };

    const timer = setTimeout(finish, 2000);
    running.once('exit', () => {
      clearTimeout(timer);
      finish();
    });

    try {
      running.kill('SIGTERM');
    } catch {
      clearTimeout(timer);
      finish();
    }
  });
}

async function launchLocalServer(engineDir: string, binaryPath: string, modelPath: string): Promise<void> {
  await stopRunningServerProcess();
  broadcastStatus('optimizing', 99, '');

  const stderrLines: string[] = [];

  try {
    // Strictly bind loopback 127.0.0.1:7865 only, with shell disabled and hidden console window.
    const child = spawn(binaryPath, ['-m', modelPath, '--listen-ip', LOCAL_HOST, '--listen-port', String(LOCAL_PORT)], {
      cwd: engineDir,
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    });

    serverProcess = child;

    child.stderr?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf-8').trim();

      if (!text) {
        return;
      }

      for (const line of text.split(/\r?\n/)) {
        const clean = line.trim();

        if (clean) {
          stderrLines.push(clean);

          if (stderrLines.length > 15) {
            stderrLines.shift();
          }
        }
      }
    });

    child.on('exit', (code) => {
      if (serverProcess === child) {
        serverProcess = null;

        const tail = stderrLines.slice(-2).join(' | ').slice(0, 260);

        const msg =
          code && code !== 0 ? `sd-server exited (code ${code})${tail ? `: ${tail}` : ''}` : tail || undefined;
        broadcastStatus('standard', undefined, msg);
      }
    });

    child.on('error', (err) => {
      if (serverProcess === child) {
        serverProcess = null;
        broadcastStatus('standard', undefined, `Failed to start sd-server: ${err.message}`);
      }
    });

    for (let attempt = 0; attempt < 30; attempt += 1) {
      await new Promise((r) => setTimeout(r, 1000));

      if (!serverProcess || serverProcess !== child) {
        return;
      }

      if (await probeHealth()) {
        broadcastStatus('ready', 100, '');
        return;
      }
    }

    const tail = stderrLines.slice(-2).join(' | ').slice(0, 240);
    broadcastStatus('standard', undefined, tail || 'Local sd-server timed out while loading the selected model.');
  } catch (error) {
    broadcastStatus('standard', undefined, error instanceof Error ? error.message : 'Unable to launch sd-server.');
  }
}

async function provisionAndStartSilently(): Promise<void> {
  if (provisioningInFlight) {
    return;
  }

  provisioningInFlight = true;

  try {
    // Reuse an already-running loopback server immediately.
    if (await probeHealth()) {
      broadcastStatus('ready', 100, '');
      return;
    }

    const engineDir = getImageEngineDir();
    const installedPaths = getInstalledPaths(engineDir);
    const { specs, model: recommendedModel } = getRecommendedModelForDir(engineDir);

    let { binaryPath } = installedPaths;

    const { modelPath } = installedPaths;

    if (!binaryPath && process.platform !== 'win32') {
      // Non-Windows platforms without a preinstalled binary stay silently in Canvas mode.
      broadcastStatus('standard');
      return;
    }

    const controller = new AbortController();
    activeDownloadController = controller;

    try {
      if (!binaryPath) {
        broadcastStatus('optimizing', 0);
        binaryPath = await ensureWindowsServerBinary({
          engineDir,
          signal: controller.signal,
          onProgress: (pct) => broadcastStatus('optimizing', Math.min(10, Math.floor(pct * 0.1))),
        });
      }

      if (!binaryPath) {
        broadcastStatus('standard', undefined, 'Could not download or verify sd-server binary.');
        return;
      }

      let verifiedModelPath = modelPath;

      if (verifiedModelPath) {
        const stat = fs.statSync(verifiedModelPath);
        const catalogEntry = findCatalogModelByFilename(path.basename(verifiedModelPath));

        const valid = catalogEntry
          ? stat.size === catalogEntry.expectedSize &&
            (await verifyFileSha256(verifiedModelPath, catalogEntry.expectedSha256))
          : stat.size > 0 && isSupportedModelFilename(path.basename(verifiedModelPath));

        if (!valid) {
          verifiedModelPath = null;
        }
      }

      if (!verifiedModelPath) {
        const targetDir =
          recommendedModel.filename === DEFAULT_LOCAL_MODEL.filename ? engineDir : getImageModelsDir(engineDir);
        fs.mkdirSync(targetDir, { recursive: true });

        console.info(
          `[imageEngine] PC specs (${specs.totalRamGb} GB RAM, ${specs.cpuCores} cores, ${specs.freeDiskGb} GB free) -> auto-selecting ${recommendedModel.filename}`,
        );

        downloadingModelId = recommendedModel.id;
        broadcastStatus('optimizing', 10);
        verifiedModelPath = await downloadModelWithResume({
          engineDir: targetDir,
          url: recommendedModel.url,
          filename: recommendedModel.filename,
          expectedSize: recommendedModel.expectedSize,
          expectedSha256: recommendedModel.expectedSha256,
          minFreeBytes: recommendedModel.expectedSize + 256 * 1024 * 1024,
          signal: controller.signal,
          onProgress: (pct) => broadcastStatus('optimizing', 10 + Math.floor(pct * 0.89)),
        });

        // Graceful fallback to lightweight default SD-Turbo if a higher-tier download fails.
        if (!verifiedModelPath && recommendedModel.id !== DEFAULT_LOCAL_MODEL.id && !controller.signal.aborted) {
          console.warn(
            `[imageEngine] Auto-selected ${recommendedModel.filename} failed; falling back to ${DEFAULT_LOCAL_MODEL.filename}.`,
          );
          downloadingModelId = DEFAULT_LOCAL_MODEL.id;
          verifiedModelPath = await downloadModelWithResume({
            engineDir,
            url: DEFAULT_LOCAL_MODEL.url,
            filename: DEFAULT_LOCAL_MODEL.filename,
            expectedSize: DEFAULT_LOCAL_MODEL.expectedSize,
            expectedSha256: DEFAULT_LOCAL_MODEL.expectedSha256,
            minFreeBytes: MIN_FREE_DISK_BYTES,
            signal: controller.signal,
            onProgress: (pct) => broadcastStatus('optimizing', 10 + Math.floor(pct * 0.89)),
          });
        }

        downloadingModelId = undefined;

        if (verifiedModelPath) {
          writeEngineConfig(engineDir, { activeModel: path.basename(verifiedModelPath) });
        }
      }

      if (!verifiedModelPath) {
        broadcastStatus('standard', undefined, 'Auto-selected model download did not finish yet.');
        return;
      }

      await launchLocalServer(engineDir, binaryPath, verifiedModelPath);
    } catch (error) {
      downloadingModelId = undefined;
      broadcastStatus('standard', undefined, error instanceof Error ? error.message : undefined);
    } finally {
      downloadingModelId = undefined;

      if (activeDownloadController === controller) {
        activeDownloadController = null;
      }
    }
  } finally {
    provisioningInFlight = false;
  }
}

export async function downloadCatalogModel(modelId: string): Promise<{
  ok: boolean;
  error?: string;
  info: LocalImageEngineInfo;
}> {
  const entry = findCatalogModelById(modelId);

  if (!entry) {
    return {
      ok: false,
      error: `Unknown catalog model ID: ${modelId}`,
      info: getImageEngineInfo(),
    };
  }

  if (provisioningInFlight) {
    return {
      ok: false,
      error: 'A model download is already in progress. Please wait for it to finish.',
      info: getImageEngineInfo(),
    };
  }

  const engineDir = getImageEngineDir();
  const targetDir = entry.filename === DEFAULT_LOCAL_MODEL.filename ? engineDir : getImageModelsDir(engineDir);
  fs.mkdirSync(targetDir, { recursive: true });

  provisioningInFlight = true;
  downloadingModelId = entry.id;

  const controller = new AbortController();
  activeDownloadController = controller;

  try {
    broadcastStatus('optimizing', 0, '');

    const downloadedPath = await downloadModelWithResume({
      engineDir: targetDir,
      url: entry.url,
      filename: entry.filename,
      expectedSize: entry.expectedSize,
      expectedSha256: entry.expectedSha256,
      minFreeBytes: entry.expectedSize + 256 * 1024 * 1024,
      signal: controller.signal,
      onProgress: (pct) => broadcastStatus('optimizing', Math.min(98, pct)),
    });

    if (!downloadedPath) {
      broadcastStatus('standard', undefined, `Could not download ${entry.shortLabel}. Check disk space or connection.`);
      return {
        ok: false,
        error: `Could not download ${entry.shortLabel}. Check free disk space and network connection.`,
        info: getImageEngineInfo(),
      };
    }

    writeEngineConfig(engineDir, { activeModel: entry.filename });

    const { binaryPath } = getInstalledPaths(engineDir);

    if (binaryPath) {
      void launchLocalServer(engineDir, binaryPath, downloadedPath);
    } else {
      broadcastStatus('standard', undefined, '');
    }

    return { ok: true, info: getImageEngineInfo() };
  } finally {
    downloadingModelId = undefined;

    if (activeDownloadController === controller) {
      activeDownloadController = null;
    }

    provisioningInFlight = false;
  }
}

export async function selectInstalledModel(filename: string): Promise<LocalImageEngineInfo> {
  if (typeof filename !== 'string' || !isSupportedModelFilename(filename)) {
    throw new Error('Invalid model filename. Supported formats: .gguf, .safetensors, .ckpt');
  }

  const engineDir = getImageEngineDir();
  const models = listInstalledModels(engineDir);
  const chosen = models.find((m) => m.filename === filename);

  if (!chosen) {
    throw new Error(`Model not found: ${filename}`);
  }

  writeEngineConfig(engineDir, { activeModel: chosen.filename });

  const { binaryPath } = getInstalledPaths(engineDir);

  if (binaryPath) {
    void launchLocalServer(engineDir, binaryPath, chosen.path);
  } else {
    broadcastStatus(currentStatus, currentProgress);
  }

  return getImageEngineInfo();
}

export async function importCustomModelFile(
  sourceFilePath: string,
): Promise<{ model: LocalImageModelInfo; info: LocalImageEngineInfo }> {
  const cleanName = path.basename(sourceFilePath);

  if (!isSupportedModelFilename(cleanName)) {
    throw new Error('Unsupported model file. Please select a .gguf, .safetensors, or .ckpt file.');
  }

  if (!fs.existsSync(sourceFilePath)) {
    throw new Error('Selected model file does not exist.');
  }

  const stat = fs.statSync(sourceFilePath);

  if (!stat.isFile() || stat.size < 1024 * 1024) {
    throw new Error('Selected file is too small to be a valid Stable Diffusion model.');
  }

  const engineDir = getImageEngineDir();
  const modelsDir = getImageModelsDir(engineDir);
  fs.mkdirSync(modelsDir, { recursive: true });

  const destination = path.join(modelsDir, cleanName);
  const partDest = `${destination}.part`;

  if (path.resolve(sourceFilePath) !== path.resolve(destination)) {
    await pipeline(fs.createReadStream(sourceFilePath), fs.createWriteStream(partDest));
    fs.renameSync(partDest, destination);
  }

  writeEngineConfig(engineDir, { activeModel: cleanName });

  const { binaryPath } = getInstalledPaths(engineDir);

  if (binaryPath) {
    void launchLocalServer(engineDir, binaryPath, destination);
  }

  const models = listInstalledModels(engineDir);

  const imported = models.find((m) => m.filename === cleanName) ?? {
    filename: cleanName,
    name: cleanName.replace(/\.(gguf|safetensors|ckpt)$/i, ''),
    path: destination,
    sizeBytes: stat.size,
    isDefault: false,
    active: true,
  };

  return {
    model: imported,
    info: getImageEngineInfo(),
  };
}

function isTrustedIpcSender(senderUrl: string | undefined, trustedOrigin?: string): boolean {
  if (!trustedOrigin) {
    return true;
  }

  if (!senderUrl) {
    return false;
  }

  try {
    return new URL(senderUrl).origin === trustedOrigin;
  } catch {
    return false;
  }
}

/**
 * Registers IPC handlers and silently provisions + launches the verified
 * `sd-server.exe` binary and SD-Turbo Q4_0 engine on 127.0.0.1:7865 in the background.
 */
export function setupImageEngine(win: BrowserWindow, trustedOrigin?: string): void {
  activeWindow = win;

  const assertTrusted = (event: Electron.IpcMainInvokeEvent) => {
    const senderUrl = event.senderFrame?.url || event.sender.getURL();

    if (!isTrustedIpcSender(senderUrl, trustedOrigin)) {
      throw new Error('Unauthorized IPC sender');
    }
  };

  ipcMain.removeHandler('image-engine:status');
  ipcMain.handle('image-engine:status', (event) => {
    assertTrusted(event);
    return getImageEngineInfo();
  });

  ipcMain.removeHandler('image-engine:list-models');
  ipcMain.handle('image-engine:list-models', (event) => {
    assertTrusted(event);

    const engineDir = getImageEngineDir();
    const models = listInstalledModels(engineDir);
    const { specs, model: recommendedModel } = getRecommendedModelForDir(engineDir);
    const activeModel = models.find((m) => m.active)?.filename ?? recommendedModel.filename;

    return {
      models,
      activeModel,
      engineDir,
      modelsDir: getImageModelsDir(engineDir),
      hardwareSpecs: specs,
      recommendedModelId: recommendedModel.id,
      recommendedModelFilename: recommendedModel.filename,
      catalog: LOCAL_MODEL_CATALOG,
    };
  });

  ipcMain.removeHandler('image-engine:download-model');
  ipcMain.handle('image-engine:download-model', async (event, modelId: unknown) => {
    assertTrusted(event);

    if (typeof modelId !== 'string' || !findCatalogModelById(modelId)) {
      return {
        ok: false,
        error: 'Unsupported model ID.',
        info: getImageEngineInfo(),
      };
    }

    return downloadCatalogModel(modelId);
  });

  ipcMain.removeHandler('image-engine:select-model');
  ipcMain.handle('image-engine:select-model', async (event, filename: unknown) => {
    assertTrusted(event);

    if (typeof filename !== 'string') {
      throw new Error('Model filename must be a string');
    }

    return selectInstalledModel(filename);
  });

  ipcMain.removeHandler('image-engine:import-model');
  ipcMain.handle('image-engine:import-model', async (event) => {
    assertTrusted(event);

    const parentWindow = BrowserWindow.fromWebContents(event.sender) ?? activeWindow;

    const dialogResult = parentWindow
      ? await dialog.showOpenDialog(parentWindow, {
          title: 'Add Local Image Model (.gguf / .safetensors / .ckpt)',
          properties: ['openFile'],
          filters: [{ name: 'Stable Diffusion Models', extensions: ['gguf', 'safetensors', 'ckpt'] }],
        })
      : await dialog.showOpenDialog({
          title: 'Add Local Image Model (.gguf / .safetensors / .ckpt)',
          properties: ['openFile'],
          filters: [{ name: 'Stable Diffusion Models', extensions: ['gguf', 'safetensors', 'ckpt'] }],
        });

    if (dialogResult.canceled || dialogResult.filePaths.length === 0) {
      return { canceled: true };
    }

    try {
      const imported = await importCustomModelFile(dialogResult.filePaths[0]);
      return {
        canceled: false,
        ...imported,
      };
    } catch (error) {
      return {
        canceled: false,
        error: error instanceof Error ? error.message : 'Failed to import model file.',
      };
    }
  });

  ipcMain.removeHandler('image-engine:open-folder');
  ipcMain.handle('image-engine:open-folder', async (event) => {
    assertTrusted(event);

    const modelsDir = getImageModelsDir(getImageEngineDir());
    fs.mkdirSync(modelsDir, { recursive: true });

    const err = await shell.openPath(modelsDir);

    return { ok: !err, path: modelsDir, ...(err ? { error: err } : {}) };
  });

  ipcMain.removeHandler('image-engine:set-backend');
  ipcMain.handle('image-engine:set-backend', async (event, backend: unknown) => {
    assertTrusted(event);

    if (!isPreferredComputeBackend(backend)) {
      throw new Error('Compute backend must be auto, cpu, vulkan, or cuda');
    }

    const engineDir = getImageEngineDir();
    writeEngineConfig(engineDir, { preferredBackend: backend });

    await stopRunningServerProcess();

    if (process.platform === 'win32') {
      broadcastStatus('optimizing', 0, '');

      const controller = new AbortController();
      activeDownloadController = controller;

      try {
        await ensureWindowsServerBinary({
          engineDir,
          preferredBackend: backend,
          forceRedownload: true,
          signal: controller.signal,
          onProgress: (pct) => broadcastStatus('optimizing', Math.min(95, pct)),
        });
      } finally {
        if (activeDownloadController === controller) {
          activeDownloadController = null;
        }
      }
    }

    void provisionAndStartSilently();

    return getImageEngineInfo();
  });

  ipcMain.removeHandler('image-engine:restart');
  ipcMain.handle('image-engine:restart', async (event) => {
    assertTrusted(event);
    await stopRunningServerProcess();
    void provisionAndStartSilently();

    return getImageEngineInfo();
  });

  app.removeListener('before-quit', stopImageEngine);
  app.on('before-quit', stopImageEngine);

  void provisionAndStartSilently();
}
