import { describe, expect, it } from 'vitest';
import { createFallbackWebContainer } from './fallback';

describe('createFallbackWebContainer', () => {
  it('supports mkdir, writeFile, readFile, and readdir without path.posix errors', async () => {
    const wc = createFallbackWebContainer();
    const events: string[] = [];

    wc.internal.watchPaths({ include: ['**/*'] }, (batch) => {
      for (const evt of batch) {
        events.push(`${evt.type}:${evt.path}`);
      }
    });

    await wc.fs.mkdir('src/components', { recursive: true });
    await wc.fs.writeFile('index.html', '<!doctype html><html><body>Hello</body></html>');
    await wc.fs.writeFile('src/App.tsx', 'export default function App() { return null; }');

    const html = await wc.fs.readFile('index.html', 'utf-8');
    expect(html).toContain('<!doctype html>');

    const rootEntries = await wc.fs.readdir('.', { withFileTypes: true });
    expect(rootEntries.map((entry) => (typeof entry === 'string' ? entry : entry.name))).toEqual(['index.html', 'src']);
    expect(events.some((e) => e.endsWith('/index.html'))).toBe(true);
  });

  it('spawns interactive /bin/jsh shell with OSC markers and executes fs/npm commands', async () => {
    const wc = createFallbackWebContainer();
    await wc.fs.writeFile('package.json', JSON.stringify({ name: 'demo', scripts: { dev: 'vite' } }));

    const proc = await wc.spawn('/bin/jsh', ['--osc']);
    const reader = proc.output.getReader();
    const writer = proc.input.getWriter();

    let buffer = '';

    async function readUntil(substring: string): Promise<string> {
      const deadline = Date.now() + 2000;

      while (!buffer.includes(substring)) {
        if (Date.now() > deadline) {
          throw new Error(`Timed out waiting for "${substring}" in:\n${buffer}`);
        }

        const { value, done } = await reader.read();

        if (done) {
          throw new Error(`Stream ended before "${substring}" in:\n${buffer}`);
        }

        buffer += value;
      }

      return buffer;
    }

    await readUntil('~/project ❯ ');
    expect(buffer).toContain('\x1b]654;interactive\x07');
    expect(buffer).toContain('Embedded workspace shell ready');
    expect(buffer).not.toContain('WebContainer shell is unavailable');

    await writer.write('ls\r');
    await readUntil('\x1b]654;exit=0:0\x07');
    expect(buffer).toContain('package.json');

    buffer = '';
    await writer.write('npm install && npm run dev\r');
    await readUntil('\x1b]654;exit=0:0\x07');
    expect(buffer).toContain('Dependencies verified');
    expect(buffer).toContain('Project workspace ready');

    proc.kill();
    expect(await proc.exit).toBe(0);
  });
});
