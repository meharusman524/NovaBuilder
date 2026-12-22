import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildStarterManifestSummary,
  getInstantStarterFiles,
  hasInstantStarterTemplate,
} from './instantStarterTemplates';
import { getTemplates } from './selectStarterTemplate';

describe('instantStarterTemplates', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each(['Vite React', 'Vite Shadcn', 'Vite Typescript', 'Vanilla Vite'])(
    'provides a complete built-in starter scaffold for %s',
    (templateName) => {
      expect(hasInstantStarterTemplate(templateName)).toBe(true);

      const files = getInstantStarterFiles(templateName);
      expect(files).not.toBeNull();
      expect(files!.some((file) => file.path === 'package.json')).toBe(true);
      expect(files!.some((file) => file.path === 'index.html')).toBe(true);

      const pkg = JSON.parse(files!.find((file) => file.path === 'package.json')!.content);
      expect(pkg.scripts?.dev).toBeTruthy();
    },
  );

  it('builds a concise workspace summary with package setup and skips lockfiles', () => {
    const summary = buildStarterManifestSummary([
      { name: 'package-lock.json', path: 'package-lock.json', content: '{}' },
      {
        name: 'package.json',
        path: 'package.json',
        content: JSON.stringify({
          scripts: { dev: 'vite', build: 'vite build' },
          dependencies: { react: '^18.3.1', 'lucide-react': '^0.468.0' },
          devDependencies: { vite: '^5.4.11' },
        }),
      },
      { name: 'App.tsx', path: 'src/App.tsx', content: 'export default function App() { return null; }' },
    ]);

    expect(summary).toContain('Files: package.json, src/App.tsx');
    expect(summary).not.toContain('package-lock.json');
    expect(summary).toContain('dependencies: react, lucide-react');
    expect(summary).toContain('scripts: dev, build');
  });

  it('falls back to the built-in instant starter if remote GitHub template fetch fails', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockRejectedValue(new Error('Network offline')));

    const result = await getTemplates('Vite React', 'Task Tracker');

    expect(result).not.toBeNull();
    expect(result?.files.some((file) => file.path === 'src/App.tsx')).toBe(true);
    expect(result?.assistantMessage).toContain('<boltArtifact id="imported-files"');
    expect(result?.userMessage).toContain('STARTER WORKSPACE SUMMARY');
  });
});
