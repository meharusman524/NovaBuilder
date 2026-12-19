import type { PluginManifest } from './schema';

export interface OfficialPluginEntry {
  manifest: PluginManifest;
  changelog: string;
}

export const OFFICIAL_NOVABUILDER_PLUGINS: OfficialPluginEntry[] = [
  {
    manifest: {
      schemaVersion: 1,
      pluginApiVersion: 1,
      id: 'novabuilder.text-utilities',
      name: 'NovaBuilder Text Utilities',
      description: 'Count characters, words, and lines or run deterministic text transforms directly inside AI Chat.',
      publisher: 'NovaBuilder',
      license: 'MIT',
      category: 'Productivity',
      version: '1.0.0',
      contribution: { type: 'host-tool', adapter: 'text-utils' },
      capabilities: [],
      tools: ['count', 'transform'],
      settings: [],
    },
    changelog: [
      '# NovaBuilder Text Utilities v1.0.0',
      '',
      '- Added `count` tool for characters, words, and lines.',
      '- Added `transform` tool for trim, uppercase, lowercase, sort-lines, and unique-lines.',
    ].join('\n'),
  },
  {
    manifest: {
      schemaVersion: 1,
      pluginApiVersion: 1,
      id: 'novabuilder.seo-helpers',
      name: 'NovaBuilder SEO Helpers',
      description:
        'Generate clean URL slugs and audit SEO titles, meta descriptions, and keyword placement in AI Chat.',
      publisher: 'NovaBuilder',
      license: 'MIT',
      category: 'AI',
      version: '1.0.0',
      contribution: { type: 'host-tool', adapter: 'seo-helpers' },
      capabilities: [],
      tools: ['slugify', 'meta-check'],
      settings: [],
    },
    changelog: [
      '# NovaBuilder SEO Helpers v1.0.0',
      '',
      '- Added `slugify` tool to build clean URL slugs with hyphen or underscore separators.',
      '- Added `meta-check` tool to verify SEO title/description lengths and target keyword coverage.',
    ].join('\n'),
  },
  {
    manifest: {
      schemaVersion: 1,
      pluginApiVersion: 1,
      id: 'novabuilder.data-formatter',
      name: 'NovaBuilder Data Formatter',
      description: 'Validate and pretty-print or minify JSON, and parse CSV text into structured JSON rows.',
      publisher: 'NovaBuilder',
      license: 'MIT',
      category: 'Data',
      version: '1.0.0',
      contribution: { type: 'host-tool', adapter: 'data-formatter' },
      capabilities: [],
      tools: ['json-format', 'csv-parse'],
      settings: [],
    },
    changelog: [
      '# NovaBuilder Data Formatter v1.0.0',
      '',
      '- Added `json-format` tool to validate, format, or minify JSON payloads.',
      '- Added `csv-parse` tool to convert CSV text (with quoted cells) into structured JSON rows.',
    ].join('\n'),
  },
  {
    manifest: {
      schemaVersion: 1,
      pluginApiVersion: 1,
      id: 'novabuilder.dev-toolkit',
      name: 'NovaBuilder Dev Toolkit',
      description: 'Test regular expressions safely and run Base64 or URL encoding and decoding helpers in AI Chat.',
      publisher: 'NovaBuilder',
      license: 'MIT',
      category: 'Developer Tools',
      version: '1.0.0',
      contribution: { type: 'host-tool', adapter: 'dev-toolkit' },
      capabilities: [],
      tools: ['regex-test', 'encode'],
      settings: [],
    },
    changelog: [
      '# NovaBuilder Dev Toolkit v1.0.0',
      '',
      '- Added `regex-test` tool with safe match capping and capture group reporting.',
      '- Added `encode` tool for Base64 and URL encode/decode operations.',
    ].join('\n'),
  },
];

export function getOfficialPluginEntry(pluginId: string): OfficialPluginEntry | undefined {
  return OFFICIAL_NOVABUILDER_PLUGINS.find((entry) => entry.manifest.id === pluginId);
}
