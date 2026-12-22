import { describe, expect, it } from 'vitest';
import {
  buildAutoHealPrompt,
  detectTerminalDevError,
  extractFilePathsFromError,
  isIgnorablePreviewError,
  normalizePreviewErrorPayload,
  stripAnsiAndOsc,
} from './preview-error-detector';
import type { FileMap } from '~/lib/stores/files';

describe('preview-error-detector', () => {
  it('strips ANSI color codes and OSC shell sequences cleanly', () => {
    const raw = '\x1b]654;interactive\x07\x1b[31mERROR\x1b[39m: Something broke\r\n';
    expect(stripAnsiAndOsc(raw)).toBe('ERROR: Something broke\n');
  });

  it('filters benign preview noise while preserving real errors', () => {
    expect(isIgnorablePreviewError('ResizeObserver loop completed with undelivered notifications.')).toBe(true);
    expect(isIgnorablePreviewError('[vite] connecting...')).toBe(true);
    expect(isIgnorablePreviewError('chrome-extension://abc123/content.js failed')).toBe(true);
    expect(isIgnorablePreviewError('ReferenceError: handleSubmit is not defined')).toBe(false);
  });

  it('normalizes preview runtime errors and cleans WebContainer stack URLs', () => {
    const normalized = normalizePreviewErrorPayload({
      kind: 'uncaught-exception',
      title: 'Uncaught Exception',
      message: 'ReferenceError: count is not defined',
      stack:
        'ReferenceError: count is not defined\n    at Counter (https://abc123.local-credentialless.webcontainer-api.io/src/App.tsx:14:9)',
      pathname: '/dashboard',
      port: 5173,
    });

    expect(normalized).not.toBeNull();
    expect(normalized?.source).toBe('preview');
    expect(normalized?.title).toBe('Uncaught Exception');
    expect(normalized?.description).toBe('ReferenceError: count is not defined');
    expect(normalized?.content).toContain('Location: /dashboard');
    expect(normalized?.content).toContain('Port: 5173');
    expect(normalized?.content).toContain('src/App.tsx:14:9');
    expect(normalized?.content).not.toContain('webcontainer-api.io');
  });

  it('detects live Vite and TypeScript build errors from dev-server output without waiting for exit', () => {
    const healthyOutput = '\x1b[32mVITE v5.4.0  ready in 210 ms\x1b[39m\n  ➜  Local: http://localhost:5173/\n';
    expect(detectTerminalDevError(healthyOutput)).toBeNull();

    const viteCompileFailure = [
      '\x1b[31m[vite] Internal server error:\x1b[39m /home/project/src/App.tsx: Unexpected token (18:10)',
      '  16 |   return (',
      '  17 |     <div>',
      '> 18 |       <span>{user.name</span>',
      '     |           ^',
      '  Plugin: vite:react-babel',
    ].join('\n');

    const detected = detectTerminalDevError(viteCompileFailure);
    expect(detected).not.toBeNull();
    expect(detected?.title).toBe('Vite Build Error');
    expect(detected?.source).toBe('preview');
    expect(detected?.description).toContain('Unexpected token (18:10)');
    expect(detected?.content).toContain('src/App.tsx');

    const missingImport = detectTerminalDevError('Failed to resolve import "./MissingCard" from "src/App.tsx".');
    expect(missingImport?.title).toBe('Missing Import Error');
    expect(missingImport?.source).toBe('preview');

    const portInUse = detectTerminalDevError('Error: listen EADDRINUSE: address already in use :::3000');
    expect(portInUse?.title).toBe('Dev Server Error');
    expect(portInUse?.source).toBe('terminal');
  });

  it('extracts affected project files and embeds targeted source context into the auto-heal prompt', () => {
    const files: FileMap = {
      '/home/project/src/App.tsx': {
        type: 'file',
        isBinary: false,
        content: [
          'import { useState } from "react";',
          'export default function App() {',
          '  return <div>{missingVar}</div>;',
          '}',
        ].join('\n'),
      },
      '/home/project/src/other.ts': {
        type: 'file',
        isBinary: false,
        content: 'export const x = 1;',
      },
    };

    const extracted = extractFilePathsFromError(
      'ReferenceError: missingVar is not defined at /home/project/src/App.tsx:3:16',
      Object.keys(files),
    );
    expect(extracted).toEqual([{ path: '/home/project/src/App.tsx', line: 3 }]);

    const prompt = buildAutoHealPrompt(
      {
        type: 'preview',
        title: 'Uncaught Exception',
        description: 'ReferenceError: missingVar is not defined',
        content: 'ReferenceError: missingVar is not defined\nat /home/project/src/App.tsx:3:16',
        source: 'preview',
      },
      files,
    );

    expect(prompt).toContain('*Fix this preview error*');
    expect(prompt).toContain('src/App.tsx (around line 3)');
    expect(prompt).toContain('return <div>{missingVar}</div>;');
    expect(prompt).toContain('<boltAction type="file">');
  });
});
