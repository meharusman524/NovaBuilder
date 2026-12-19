import { describe, expect, it } from 'vitest';
import { executePluginTool, executeTextUtility, getPluginToolName, getPluginTools } from './adapters';

const plugin = {
  id: 'novabuilder.text-utilities',
  adapter: 'text-utils' as const,
  tools: ['count', 'transform'] as Array<'count' | 'transform'>,
};

describe('reviewed text utility plugin adapter', () => {
  it('does not expose tools unless the plugin is enabled', () => {
    expect(Object.keys(getPluginTools([]))).toEqual([]);
  });

  it('namespaces tools for each installed plugin', () => {
    const names = Object.keys(getPluginTools([plugin]));

    expect(names).toEqual([getPluginToolName(plugin.id, 'count'), getPluginToolName(plugin.id, 'transform')]);
    expect(names.every((name) => name.length <= 64)).toBe(true);
  });

  it('applies the existing per-tool disabled list', () => {
    expect(Object.keys(getPluginTools([plugin], [getPluginToolName(plugin.id, 'count')]))).toEqual([
      getPluginToolName(plugin.id, 'transform'),
    ]);
  });

  it('exposes tool schemas without server-side execution handlers', () => {
    const tools = getPluginTools([plugin]);

    expect(tools[getPluginToolName(plugin.id, 'count')].execute).toBeUndefined();
    expect(tools[getPluginToolName(plugin.id, 'transform')].execute).toBeUndefined();
  });

  it('executes only validated deterministic inputs in the local adapter', () => {
    expect(executeTextUtility('count', { text: 'one two', includeSpaces: false })).toEqual({
      characters: 6,
      words: 2,
      lines: 1,
    });
    expect(executeTextUtility('transform', { text: 'b\na\na', operation: 'unique-lines' })).toEqual({
      text: 'b\na',
    });
    expect(() => executeTextUtility('count', { text: 'x', unexpected: true })).toThrow();
  });

  it('executes NovaBuilder SEO, data formatter, and dev toolkit plugin tools deterministically', () => {
    expect(executePluginTool('slugify', { text: 'Hello, NovaBuilder 2026!' })).toEqual({
      slug: 'hello-novabuilder-2026',
    });

    const meta = executePluginTool('meta-check', {
      title: 'Edge Caching Guide for Modern Web Apps',
      description:
        'Learn how global edge caching improves performance, cuts latency, and scales modern web apps reliably across regions.',
      keyword: 'edge caching',
    });
    expect(meta).toMatchObject({ titleOk: true, keywordInTitle: true, keywordInDescription: true });

    expect(executePluginTool('json-format', { text: '{"b":1,"a":2}', mode: 'minify' })).toEqual({
      valid: true,
      mode: 'minify',
      text: '{"b":1,"a":2}',
    });

    expect(executePluginTool('csv-parse', { text: 'name,role\nAli,"Lead, Dev"' })).toEqual({
      headers: ['name', 'role'],
      rowCount: 1,
      truncated: false,
      rows: [{ name: 'Ali', role: 'Lead, Dev' }],
    });

    expect(executePluginTool('regex-test', { pattern: 'v(\\d+)', flags: 'g', text: 'v1 and v2' })).toMatchObject({
      matched: true,
      count: 2,
    });

    const encoded = executePluginTool('encode', { text: 'Nova Builder', format: 'base64-encode' }) as { text: string };
    expect(executePluginTool('encode', { text: encoded.text, format: 'base64-decode' })).toEqual({
      text: 'Nova Builder',
      format: 'base64-decode',
    });
    expect(executePluginTool('encode', { text: 'a b&c', format: 'url-encode' })).toEqual({
      text: 'a%20b%26c',
      format: 'url-encode',
    });
  });
});
