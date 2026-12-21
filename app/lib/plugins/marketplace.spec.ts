import { webcrypto } from 'node:crypto';
import JSZip from 'jszip';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  fetchMarketplace,
  fetchMarketplaceChangelog,
  inspectLocalPackage,
  installMarketplacePlugin,
  isExcludedPluginId,
} from './marketplace';
import type { PluginManifest } from './schema';

const manifest: PluginManifest = {
  schemaVersion: 1,
  pluginApiVersion: 1,
  id: 'novabuilder.text-utilities',
  name: 'Text Utilities',
  description: 'Count and transform supplied text.',
  publisher: 'NovaBuilder',
  license: 'MIT',
  category: 'Productivity',
  version: '1.0.0',
  contribution: { type: 'host-tool', adapter: 'text-utils' },
  capabilities: [],
  tools: ['count', 'transform'],
  settings: [],
};

async function asFile(zip: JSZip): Promise<File> {
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });

  return new File([bytes.slice().buffer as ArrayBuffer], 'plugin.zip', { type: 'application/zip' });
}

describe('plugin package validation', () => {
  beforeAll(() => {
    if (!globalThis.crypto?.subtle) {
      Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
    }
  });

  it('accepts a declarative package with a validated root manifest', async () => {
    const zip = new JSZip();
    zip.file('manifest.json', JSON.stringify(manifest));

    const inspected = await inspectLocalPackage(await asFile(zip));

    expect(inspected.manifest.id).toBe(manifest.id);
    expect(inspected.packageSha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it('rejects traversal paths before importing an archive', async () => {
    const zip = new JSZip();
    zip.file('manifest.json', JSON.stringify(manifest));
    zip.file('../outside.txt', 'untrusted');

    await expect(inspectLocalPackage(await asFile(zip))).rejects.toThrow(/unsafe file path/i);
  });

  it('rejects executable files in a declarative package', async () => {
    const zip = new JSZip();
    zip.file('manifest.json', JSON.stringify(manifest));
    zip.file('assets/launch.js', 'alert(1)');

    await expect(inspectLocalPackage(await asFile(zip))).rejects.toThrow(/unsafe file path/i);
  });

  it('rejects an archive whose declared expansion exceeds the package bound', async () => {
    const zip = new JSZip();
    zip.file('manifest.json', JSON.stringify(manifest));
    zip.file('assets/large.txt', 'a'.repeat(20_000_001));

    await expect(inspectLocalPackage(await asFile(zip))).rejects.toThrow(/exceeds 20 MB/i);
  });

  it('blocks all legacy Bolt, Bolt.diy, and dustinwloring1988 marketplace plugins', () => {
    expect(isExcludedPluginId('bolt.demo')).toBe(true);
    expect(isExcludedPluginId(' BOLT.THEME ')).toBe(true);
    expect(isExcludedPluginId('boltdiy.text-utilities')).toBe(true);
    expect(isExcludedPluginId('dustinwloring1988.simple')).toBe(true);
    expect(isExcludedPluginId('novabuilder.text-utilities')).toBe(false);
    expect(isExcludedPluginId('novabuilder.seo-helpers')).toBe(false);
  });

  it('loads all 4 built-in NovaBuilder official plugins with verified packages and changelogs', async () => {
    const snapshot = await fetchMarketplace();
    const ids = snapshot.plugins.map((entry) => entry.id);

    expect(ids).toEqual([
      'novabuilder.text-utilities',
      'novabuilder.seo-helpers',
      'novabuilder.data-formatter',
      'novabuilder.dev-toolkit',
    ]);
    expect(snapshot.stale).toBe(false);

    const seoPlugin = snapshot.plugins.find((entry) => entry.id === 'novabuilder.seo-helpers')!;
    const installed = await installMarketplacePlugin(snapshot, seoPlugin.id, seoPlugin.versions[0]);
    const changelog = await fetchMarketplaceChangelog(snapshot, seoPlugin.versions[0]);

    expect(installed.manifest.id).toBe('novabuilder.seo-helpers');
    expect(installed.packageBytes.byteLength).toBeGreaterThan(0);
    expect(changelog).toContain('NovaBuilder SEO Helpers');
  });

  it('keeps package integrity valid even when install runs long after catalog fetch', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });

    try {
      vi.setSystemTime(new Date('2026-12-20T07:00:00.000Z'));

      const snapshot = await fetchMarketplace();
      const plugin = snapshot.plugins[0];

      // Advance well past the 2-second DOS ZIP timestamp resolution.
      vi.setSystemTime(new Date('2026-12-20T08:15:37.000Z'));

      const installed = await installMarketplacePlugin(snapshot, plugin.id, plugin.versions[0]);

      expect(installed.packageSha256).toBe(plugin.versions[0].packageSha256);

      await expect(
        installMarketplacePlugin(snapshot, plugin.id, {
          ...plugin.versions[0],
          packageSha256: '0'.repeat(64),
        }),
      ).rejects.toThrow(/Plugin integrity check failed/i);
    } finally {
      vi.useRealTimers();
    }
  });
});
