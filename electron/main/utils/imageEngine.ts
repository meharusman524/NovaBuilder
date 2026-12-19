import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { app, ipcMain, net, type BrowserWindow } from 'electron';
import JSZip from 'jszip';

export type LocalImageEngineStatus = 'ready' | 'optimizing' | 'standard';

export interface LocalImageEngineInfo {
  status: LocalImageEngineStatus;
  port: number;
  engineDir: string;
  hasBinary: boolean;
  hasModel: boolean;
  progress?: number;
}

export const SD_SERVER_BINARY_CONFIG = {
  releaseTag: 'master-1260-4aaf34b',
  filename: 'sd-master-4aaf34b-bin-win-cpu-x64.zip',
  url: 'https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1260-4aaf34b/sd-master-4aaf34b-bin-win-cpu-x64.zip',
  expectedSize: 20695845,
  expectedSha256: 'fa991190195da788f873747ce691e61029372ced8bcf40a34dc7dacce32826bc',
} as const;

export const SD_TURBO_MODEL_CONFIG = {
  filename: 'sd_turbo_q4_0.gguf',
  url: 'https://huggingface.co/samoudi/sd-turbo-gguf/resolve/main/sd_turbo_q4_0.gguf',
  expectedSize: 1847909248,
  expectedSha256: 'd069ef2b2d3d5c2465662d706c242a1016db56163c109bd7e3008a94cdd00359',
} as const;

const LOCAL_HOST = '127.0.0.1';
const LOCAL_PORT = 7865;
const BINARY_NAME = process.platform === 'win32' ? 'sd-server.exe' : 'sd-server';
const REQUIRED_WIN_DLL = 'stable-diffusion.dll';

const MIN_FREE_DISK_BYTES =
  SD_SERVER_BINARY_CONFIG.expectedSize + SD_TURBO_MODEL_CONFIG.expectedSize + 256 * 1024 * 1024;

const ALLOWED_ARCHIVE_EXTENSIONS = new Set(['.dll', '.txt']);

let serverProcess: ChildProcess | null = null;
let currentStatus: LocalImageEngineStatus = 'standard';
let currentProgress: number | undefined;
let activeWindow: BrowserWindow | null = null;
let activeDownloadController: AbortController | null = null;
let provisioningInFlight = false;

export function getImageEngineDir(): string {
  return path.join(app.getPath('appData'), 'NovaBuilder', 'image-engine');
}

function getInstalledPaths(engineDir: string): {
  binaryPath: string | null;
  modelPath: string | null;
  targetModelPath: string;
} {
  const binaryCandidate = path.join(engineDir, BINARY_NAME);
  const hasExe = fs.existsSync(binaryCandidate);

  const hasRequiredDll = process.platform !== 'win32' || fs.existsSync(path.join(engineDir, REQUIRED_WIN_DLL));

  const binaryPath = hasExe && hasRequiredDll ? binaryCandidate : null;

  const targetModelPath = path.join(engineDir, SD_TURBO_MODEL_CONFIG.filename);
  const modelPath = fs.existsSync(targetModelPath) ? targetModelPath : null;

  return { binaryPath, modelPath, targetModelPath };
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

function broadcastStatus(next: LocalImageEngineStatus, progress?: number) {
  currentStatus = next;
  currentProgress = progress;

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
  const { binaryPath, modelPath } = getInstalledPaths(engineDir);

  return {
    status: currentStatus,
    port: LOCAL_PORT,
    engineDir,
    hasBinary: Boolean(binaryPath),
    hasModel: Boolean(modelPath),
    ...(currentProgress !== undefined ? { progress: currentProgress } : {}),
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

/**
 * Downloads (if missing), SHA-256 verifies, and extracts the official `stable-diffusion.cpp`
 * Windows x64 `sd-server.exe` binary and runtime DLLs into `engineDir`.
 */
export async function ensureWindowsServerBinary(options: {
  engineDir: string;
  signal?: AbortSignal;
  onProgress?: (percent: number) => void;
}): Promise<string | null> {
  const existing = getWindowsBinaryPath(options.engineDir);

  if (existing) {
    options.onProgress?.(100);
    return existing;
  }

  const zipPath = await downloadModelWithResume({
    engineDir: options.engineDir,
    url: SD_SERVER_BINARY_CONFIG.url,
    filename: SD_SERVER_BINARY_CONFIG.filename,
    expectedSize: SD_SERVER_BINARY_CONFIG.expectedSize,
    expectedSha256: SD_SERVER_BINARY_CONFIG.expectedSha256,
    minFreeBytes: MIN_FREE_DISK_BYTES,
    signal: options.signal,
    onProgress: options.onProgress,
  });

  if (!zipPath) {
    return null;
  }

  try {
    const exePath = await extractServerBinaryArchive(zipPath, options.engineDir);
    return getWindowsBinaryPath(options.engineDir) || exePath;
  } finally {
    try {
      fs.unlinkSync(zipPath);
    } catch {
      // Non-fatal cleanup error.
    }
  }
}

async function launchLocalServer(engineDir: string, binaryPath: string, modelPath: string): Promise<void> {
  broadcastStatus('optimizing', 99);

  try {
    // Strictly bind loopback 127.0.0.1:7865 only, with shell disabled and hidden console window.
    const child = spawn(binaryPath, ['-m', modelPath, '--listen-ip', LOCAL_HOST, '--listen-port', String(LOCAL_PORT)], {
      cwd: engineDir,
      shell: false,
      windowsHide: true,
      stdio: 'ignore',
    });

    serverProcess = child;

    child.on('exit', () => {
      if (serverProcess === child) {
        serverProcess = null;
        broadcastStatus('standard');
      }
    });

    child.on('error', () => {
      if (serverProcess === child) {
        serverProcess = null;
        broadcastStatus('standard');
      }
    });

    for (let attempt = 0; attempt < 25; attempt += 1) {
      await new Promise((r) => setTimeout(r, 1000));

      if (!serverProcess) {
        return;
      }

      if (await probeHealth()) {
        broadcastStatus('ready', 100);
        return;
      }
    }

    broadcastStatus('standard');
  } catch {
    broadcastStatus('standard');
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
      broadcastStatus('ready', 100);
      return;
    }

    const engineDir = getImageEngineDir();
    const installedPaths = getInstalledPaths(engineDir);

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
        broadcastStatus('standard');
        return;
      }

      let verifiedModelPath = modelPath;

      if (verifiedModelPath) {
        const stat = fs.statSync(verifiedModelPath);

        const valid =
          stat.size === SD_TURBO_MODEL_CONFIG.expectedSize &&
          (await verifyFileSha256(verifiedModelPath, SD_TURBO_MODEL_CONFIG.expectedSha256));

        if (!valid) {
          verifiedModelPath = null;
        }
      }

      if (!verifiedModelPath) {
        broadcastStatus('optimizing', 10);
        verifiedModelPath = await downloadModelWithResume({
          engineDir,
          signal: controller.signal,
          onProgress: (pct) => broadcastStatus('optimizing', 10 + Math.floor(pct * 0.89)),
        });
      }

      if (!verifiedModelPath) {
        broadcastStatus('standard');
        return;
      }

      await launchLocalServer(engineDir, binaryPath, verifiedModelPath);
    } catch {
      broadcastStatus('standard');
    } finally {
      if (activeDownloadController === controller) {
        activeDownloadController = null;
      }
    }
  } finally {
    provisioningInFlight = false;
  }
}

/**
 * Registers IPC handlers and silently provisions + launches the verified
 * `sd-server.exe` binary and SD-Turbo Q4_0 engine on 127.0.0.1:7865 in the background.
 */
export function setupImageEngine(win: BrowserWindow): void {
  activeWindow = win;

  ipcMain.removeHandler('image-engine:status');
  ipcMain.handle('image-engine:status', () => getImageEngineInfo());

  app.removeListener('before-quit', stopImageEngine);
  app.on('before-quit', stopImageEngine);

  void provisionAndStartSilently();
}
