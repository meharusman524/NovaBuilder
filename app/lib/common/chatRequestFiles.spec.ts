import type { UIMessage } from 'ai';
import { describe, expect, it } from 'vitest';
import { compactChatRequestFiles, compactChatRequestMessages, getChatRequestFiles } from './chatRequestFiles';
import { chatRequestSchema } from '~/lib/.server/api/schemas';
import type { FileMap } from '~/lib/stores/files';

describe('chat request file context', () => {
  const files: FileMap = {
    '/home/project/public.ts': { type: 'file', content: 'public content', isBinary: false },
    '/home/project/protected': { type: 'folder', isLocked: true },
    '/home/project/protected/private.ts': {
      type: 'file',
      content: 'locked content',
      isBinary: false,
      isLocked: true,
      lockedByFolder: '/home/project/protected',
    },
  };

  it('preserves full file context for the classic path', () => {
    expect(getChatRequestFiles(files, false)).toBe(files);
  });

  it('keeps the native agent request compatible with the API and retains lock metadata', () => {
    const requestFiles = getChatRequestFiles(files, true);

    const request = chatRequestSchema.parse({
      chatMode: 'build',
      agentMode: true,
      messages: [{ id: 'prompt', role: 'user', parts: [{ type: 'text', text: 'Summarize the project' }] }],
      files: requestFiles,
    });

    expect(request.files).toEqual({
      '/home/project/protected': files['/home/project/protected'],
      '/home/project/protected/private.ts': { ...files['/home/project/protected/private.ts'], content: '' },
    });
    expect(files['/home/project/protected/private.ts']).toMatchObject({ content: 'locked content' });
  });

  it('compacts heavy directories, lockfiles, and binary contents before sending payloads', () => {
    const heavyFiles: FileMap = {
      '/home/project/src/App.tsx': { type: 'file', content: 'export default function App() {}', isBinary: false },
      '/home/project/node_modules/react/index.js': { type: 'file', content: 'module.exports = {}', isBinary: false },
      '/home/project/.git/objects/abc': { type: 'file', content: 'blob', isBinary: false },
      '/home/project/package-lock.json': { type: 'file', content: '{"lockfileVersion":3}', isBinary: false },
      '/home/project/logo.png': { type: 'file', content: 'base64data', isBinary: true },
    };

    const compacted = compactChatRequestFiles(heavyFiles);

    expect(compacted).toEqual({
      '/home/project/src/App.tsx': { type: 'file', content: 'export default function App() {}', isBinary: false },
      '/home/project/logo.png': { type: 'file', content: '', isBinary: true },
    });
  });

  it('trims duplicate message content, historical import dumps, and oversized old tool outputs', () => {
    const longOutput = 'x'.repeat(30_000);

    const messages = [
      {
        id: 'm1',
        role: 'assistant',
        content: 'duplicate legacy text',
        parts: [
          {
            type: 'text',
            text: '<boltArtifact id="imported-files" title="Import"><boltAction type="file" filePath="src/a.ts">big</boltAction></boltArtifact>',
          },
          {
            type: 'tool-project_read_file',
            output: { content: longOutput },
          },
        ],
      },
      ...Array.from({ length: 6 }, (_, idx) => ({
        id: `m-${idx + 2}`,
        role: 'user' as const,
        parts: [{ type: 'text' as const, text: `Turn ${idx}` }],
      })),
    ] as unknown as UIMessage[];

    const compacted = compactChatRequestMessages(messages, true);
    const first = compacted[0] as unknown as Record<string, unknown>;
    const firstParts = compacted[0].parts as Array<Record<string, unknown>>;

    expect(first.content).toBeUndefined();
    expect(firstParts[0].text).toContain('[Imported project files already loaded in workspace: src/a.ts]');
    expect((firstParts[1].output as { content: string; truncated?: boolean }).truncated).toBe(true);
    expect((firstParts[1].output as { content: string }).content.length).toBeLessThan(25_000);
  });
});
