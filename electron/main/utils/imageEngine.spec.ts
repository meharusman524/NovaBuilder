import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: {
    getPath: () => os.tmpdir(),
    removeListener: vi.fn(),
    on: vi.fn(),
  },
  BrowserWindow: {
    fromWebContents: vi.fn(() => null),
  },
  dialog: {
    showOpenDialog: vi.fn(async () => ({ canceled: true, filePaths: [] })),
  },
  ipcMain: {
    removeHandler: vi.fn(),
    handle: vi.fn(),
  },
  net: {},
  shell: {
    openPath: vi.fn(async () => ''),
  },
}));

import {
  LOCAL_MODEL_CATALOG,
  SD_SERVER_BACKEND_CONFIGS,
  SD_SERVER_BINARY_CONFIG,
  SD_TURBO_MODEL_CONFIG,
  detectAvailableComputeBackends,
  downloadModelWithResume,
  ensureWindowsServerBinary,
  extractServerBinaryArchive,
  isSupportedModelFilename,
  listInstalledModels,
  resolveComputeBackend,
  selectBestModelForSpecs,
  verifyFileSha256,
} from './imageEngine';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Electron local SD-Turbo image engine', () => {
  it('pins the verified SD-Turbo Q4_0 filename, URL, exact size, and SHA-256 checksum', () => {
    expect(SD_TURBO_MODEL_CONFIG).toEqual({
      filename: 'sd_turbo_q4_0.gguf',
      url: 'https://huggingface.co/samoudi/sd-turbo-gguf/resolve/main/sd_turbo_q4_0.gguf',
      expectedSize: 1847909248,
      expectedSha256: 'd069ef2b2d3d5c2465662d706c242a1016db56163c109bd7e3008a94cdd00359',
    });
  });

  it('pins the verified official stable-diffusion.cpp Windows x64 sd-server release asset', () => {
    expect(SD_SERVER_BINARY_CONFIG).toEqual({
      releaseTag: 'master-1260-4aaf34b',
      filename: 'sd-master-4aaf34b-bin-win-cpu-x64.zip',
      url: 'https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1260-4aaf34b/sd-master-4aaf34b-bin-win-cpu-x64.zip',
      expectedSize: 20695845,
      expectedSha256: 'fa991190195da788f873747ce691e61029372ced8bcf40a34dc7dacce32826bc',
    });
  });

  it('verifies matching SHA-256 digests and rejects corrupted files', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nb-sha-'));
    const filePath = path.join(tmpDir, 'sample.bin');
    const content = Buffer.from('novabuilder-verified-model-chunk');
    fs.writeFileSync(filePath, content);

    const expected = crypto.createHash('sha256').update(content).digest('hex');

    try {
      expect(await verifyFileSha256(filePath, expected)).toBe(true);
      expect(await verifyFileSha256(filePath, '0'.repeat(64))).toBe(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('resumes partial downloads via HTTP Range 206 and verifies SHA-256 before promoting .part', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nb-dl-'));
    const fullData = Buffer.from('HELLO_WORLD_SD_TURBO_MODEL');
    const partData = fullData.subarray(0, 6);
    const restData = fullData.subarray(6);
    const expectedSha256 = crypto.createHash('sha256').update(fullData).digest('hex');
    const partFile = path.join(tmpDir, 'test.gguf.part');
    fs.writeFileSync(partFile, partData);

    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      expect((init?.headers as Record<string, string>)?.Range).toBe('bytes=6-');

      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(restData);
            controller.close();
          },
        }),
        { status: 206 },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    try {
      const result = await downloadModelWithResume({
        engineDir: tmpDir,
        url: 'https://example.com/test.gguf',
        filename: 'test.gguf',
        expectedSize: fullData.byteLength,
        expectedSha256,
      });

      expect(result).toBe(path.join(tmpDir, 'test.gguf'));
      expect(fs.readFileSync(result!)).toEqual(fullData);
      expect(fs.existsSync(partFile)).toBe(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('overwrites from byte 0 if server ignores Range and responds HTTP 200', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nb-dl200-'));
    const fullData = Buffer.from('FRESH_COMPLETE_MODEL_BYTES');
    const expectedSha256 = crypto.createHash('sha256').update(fullData).digest('hex');
    const partFile = path.join(tmpDir, 'test.gguf.part');
    fs.writeFileSync(partFile, Buffer.from('OLD_STALE'));

    const fetchMock = vi.fn(async () => {
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(fullData);
            controller.close();
          },
        }),
        { status: 200 },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    try {
      const result = await downloadModelWithResume({
        engineDir: tmpDir,
        url: 'https://example.com/test.gguf',
        filename: 'test.gguf',
        expectedSize: fullData.byteLength,
        expectedSha256,
      });

      expect(result).toBe(path.join(tmpDir, 'test.gguf'));
      expect(fs.readFileSync(result!)).toEqual(fullData);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('extracts sd-server.exe, runtime DLLs, and licenses while blocking scripts and non-server binaries', async () => {
    const rootTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nb-zip-'));
    const engineDir = path.join(rootTmp, 'engine');
    const zipPath = path.join(rootTmp, 'release.zip');

    const zip = new JSZip();
    zip.file('sd-server.exe', Buffer.from('MZ_SD_SERVER'));
    zip.file('stable-diffusion.dll', Buffer.from('MZ_SD_DLL'));
    zip.file('nested/ggml.dll', Buffer.from('MZ_GGML_DLL'));
    zip.file('LICENSE.txt', Buffer.from('MIT'));
    zip.file('start-server.bat', Buffer.from('@echo off'));
    zip.file('start-server.sh', Buffer.from('#!/bin/sh'));
    zip.file('sd-cli.exe', Buffer.from('MZ_CLI'));

    fs.writeFileSync(zipPath, await zip.generateAsync({ type: 'nodebuffer' }));

    try {
      const exePath = await extractServerBinaryArchive(zipPath, engineDir);

      expect(exePath).toBe(path.join(engineDir, 'sd-server.exe'));
      expect(fs.existsSync(path.join(engineDir, 'sd-server.exe'))).toBe(true);
      expect(fs.existsSync(path.join(engineDir, 'stable-diffusion.dll'))).toBe(true);
      expect(fs.existsSync(path.join(engineDir, 'ggml.dll'))).toBe(true);
      expect(fs.existsSync(path.join(engineDir, 'LICENSE.txt'))).toBe(true);

      expect(fs.existsSync(path.join(engineDir, 'start-server.bat'))).toBe(false);
      expect(fs.existsSync(path.join(engineDir, 'start-server.sh'))).toBe(false);
      expect(fs.existsSync(path.join(engineDir, 'sd-cli.exe'))).toBe(false);
      expect(fs.existsSync(path.join(engineDir, 'nested'))).toBe(false);
    } finally {
      fs.rmSync(rootTmp, { recursive: true, force: true });
    }
  });

  it('skips download in ensureWindowsServerBinary when sd-server.exe and stable-diffusion.dll already exist', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nb-bin-'));
    const exePath = path.join(tmpDir, 'sd-server.exe');
    const dllPath = path.join(tmpDir, 'stable-diffusion.dll');
    fs.writeFileSync(exePath, Buffer.from('MZ'));
    fs.writeFileSync(dllPath, Buffer.from('MZ'));

    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const onProgress = vi.fn();

    try {
      const result = await ensureWindowsServerBinary({ engineDir: tmpDir, onProgress });
      expect(result).toBe(exePath);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(onProgress).toHaveBeenCalledWith(100);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('aborts stalled streams after stallTimeoutMs and resumes via HTTP Range on the next attempt', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nb-stall-'));
    const fullData = Buffer.from('STALLED_FIRST_HALF_THEN_RESUMED_SECOND_HALF');
    const firstChunk = fullData.subarray(0, 18);
    const remaining = fullData.subarray(18);
    const expectedSha256 = crypto.createHash('sha256').update(fullData).digest('hex');

    let attemptCount = 0;

    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      attemptCount += 1;

      if (attemptCount === 1) {
        return new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(firstChunk);

              // Intentionally leave open without closing to simulate a stalled CDN socket.
            },
          }),
          { status: 200 },
        );
      }

      expect((init?.headers as Record<string, string>)?.Range).toBe(`bytes=${firstChunk.byteLength}-`);

      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(remaining);
            controller.close();
          },
        }),
        { status: 206 },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    try {
      const result = await downloadModelWithResume({
        engineDir: tmpDir,
        url: 'https://example.com/sd-server.zip',
        filename: 'sd-server.zip',
        expectedSize: fullData.byteLength,
        expectedSha256,
        stallTimeoutMs: 50,
        maxAttempts: 3,
      });

      expect(attemptCount).toBe(2);
      expect(result).toBe(path.join(tmpDir, 'sd-server.zip'));
      expect(fs.readFileSync(result!)).toEqual(fullData);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('deletes stale .part and retries from byte 0 when server returns HTTP 416', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nb-416-'));
    const fullData = Buffer.from('CLEAN_RETRY_AFTER_416');
    const expectedSha256 = crypto.createHash('sha256').update(fullData).digest('hex');
    const partPath = path.join(tmpDir, 'retry.zip.part');
    fs.writeFileSync(partPath, Buffer.from('CORRUPT'));

    let calls = 0;

    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      calls += 1;

      if (calls === 1) {
        expect((init?.headers as Record<string, string>)?.Range).toBe('bytes=7-');
        return new Response(null, { status: 416 });
      }

      expect((init?.headers as Record<string, string>)?.Range).toBeUndefined();

      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(fullData);
            controller.close();
          },
        }),
        { status: 200 },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    try {
      const result = await downloadModelWithResume({
        engineDir: tmpDir,
        url: 'https://example.com/retry.zip',
        filename: 'retry.zip',
        expectedSize: fullData.byteLength,
        expectedSha256,
        maxAttempts: 2,
      });

      expect(calls).toBe(2);
      expect(result).toBe(path.join(tmpDir, 'retry.zip'));
      expect(fs.readFileSync(result!)).toEqual(fullData);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('discovers default and custom .gguf/.safetensors/.ckpt models while ignoring .part files', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nb-models-'));
    const modelsDir = path.join(tmpDir, 'models');
    fs.mkdirSync(modelsDir, { recursive: true });

    fs.writeFileSync(path.join(tmpDir, SD_TURBO_MODEL_CONFIG.filename), Buffer.from('TURBO'));
    fs.writeFileSync(path.join(modelsDir, 'custom-sd15.safetensors'), Buffer.from('CUSTOM15'));
    fs.writeFileSync(path.join(modelsDir, 'dreamshaper.gguf.part'), Buffer.from('PARTIAL'));
    fs.writeFileSync(path.join(modelsDir, 'notes.txt'), Buffer.from('IGNORE'));

    try {
      expect(isSupportedModelFilename('sd_turbo_q4_0.gguf')).toBe(true);
      expect(isSupportedModelFilename('custom.safetensors')).toBe(true);
      expect(isSupportedModelFilename('dreamshaper.gguf.part')).toBe(false);
      expect(isSupportedModelFilename('../escape.gguf')).toBe(false);

      const list = listInstalledModels(tmpDir);
      expect(list.map((m) => m.filename)).toEqual([SD_TURBO_MODEL_CONFIG.filename, 'custom-sd15.safetensors']);
      expect(list[0].isDefault).toBe(true);
      expect(list[0].active).toBe(true);
      expect(list[1].isDefault).toBe(false);
      expect(list[1].active).toBe(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('auto-selects verified GGUF models matching PC RAM, CPU cores, and free disk space', () => {
    expect(LOCAL_MODEL_CATALOG.length).toBeGreaterThanOrEqual(4);

    // Every catalog entry must pin a valid HTTPS HuggingFace URL, positive size, and 64-char SHA-256 hex digest.
    for (const entry of LOCAL_MODEL_CATALOG) {
      expect(entry.url.startsWith('https://huggingface.co/')).toBe(true);
      expect(entry.expectedSize).toBeGreaterThan(100_000_000);
      expect(/^[a-f0-9]{64}$/.test(entry.expectedSha256)).toBe(true);
    }

    // Low specs -> SD-Turbo Q4
    expect(
      selectBestModelForSpecs({
        totalRamGb: 8,
        freeRamGb: 3,
        cpuCores: 4,
        freeDiskGb: 40,
        platform: 'win32',
        arch: 'x64',
      }).id,
    ).toBe('sd-turbo-q4');

    // Mid specs -> DreamShaper XL v2 Turbo Q4
    expect(
      selectBestModelForSpecs({
        totalRamGb: 12,
        freeRamGb: 6,
        cpuCores: 4,
        freeDiskGb: 20,
        platform: 'win32',
        arch: 'x64',
      }).id,
    ).toBe('dreamshaper-xl-turbo-q4');

    // Mid-high specs -> RealVisXL V5.0 Lightning Q4
    expect(
      selectBestModelForSpecs({
        totalRamGb: 16,
        freeRamGb: 8,
        cpuCores: 6,
        freeDiskGb: 25,
        platform: 'win32',
        arch: 'x64',
      }).id,
    ).toBe('realvisxl-v5-lightning-q4');

    // High workstation specs (24 GB+ RAM, 6+ cores) -> RealVisXL V5.0 Lightning Q8
    expect(
      selectBestModelForSpecs({
        totalRamGb: 24,
        freeRamGb: 14,
        cpuCores: 6,
        freeDiskGb: 100,
        platform: 'win32',
        arch: 'x64',
      }).id,
    ).toBe('realvisxl-v5-lightning-q8');

    // High RAM but tight disk space -> safely falls back to lightweight SD-Turbo Q4
    expect(
      selectBestModelForSpecs({
        totalRamGb: 32,
        freeRamGb: 20,
        cpuCores: 12,
        freeDiskGb: 3,
        platform: 'win32',
        arch: 'x64',
      }).id,
    ).toBe('sd-turbo-q4');
  });

  it('detects available Vulkan/CUDA GPU backends and resolves preferred backend with CPU fallback', () => {
    expect(SD_SERVER_BACKEND_CONFIGS.vulkan.filename).toBe('sd-master-4aaf34b-bin-win-vulkan-x64.zip');
    expect(SD_SERVER_BACKEND_CONFIGS.cuda.filename).toBe('sd-master-4aaf34b-bin-win-cuda12-x64.zip');
    expect(SD_SERVER_BACKEND_CONFIGS.cpu.expectedSha256).toBe(SD_SERVER_BINARY_CONFIG.expectedSha256);

    const winWithBoth = detectAvailableComputeBackends('win32', {
      hasFile: () => true,
      probeNvidiaSmi: () => true,
    });
    expect(winWithBoth).toEqual(['cpu', 'vulkan', 'cuda']);
    expect(resolveComputeBackend('auto', winWithBoth)).toBe('vulkan');
    expect(resolveComputeBackend('cuda', winWithBoth)).toBe('cuda');
    expect(resolveComputeBackend('cpu', winWithBoth)).toBe('cpu');

    const winCpuOnly = detectAvailableComputeBackends('win32', {
      hasFile: () => false,
      probeNvidiaSmi: () => false,
    });
    expect(winCpuOnly).toEqual(['cpu']);
    expect(resolveComputeBackend('vulkan', winCpuOnly)).toBe('cpu');
  });
});
