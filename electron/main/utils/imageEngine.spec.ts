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
  ipcMain: {
    removeHandler: vi.fn(),
    handle: vi.fn(),
  },
  net: {},
}));

import {
  SD_SERVER_BINARY_CONFIG,
  SD_TURBO_MODEL_CONFIG,
  downloadModelWithResume,
  ensureWindowsServerBinary,
  extractServerBinaryArchive,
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
});
