import { jsonSchema, tool, type JSONSchema7, type ToolSet } from 'ai';
import { z } from 'zod';

export const TEXT_UTILITIES_PLUGIN_ID = 'novabuilder.text-utilities';
export const SEO_HELPERS_PLUGIN_ID = 'novabuilder.seo-helpers';
export const DATA_FORMATTER_PLUGIN_ID = 'novabuilder.data-formatter';
export const DEV_TOOLKIT_PLUGIN_ID = 'novabuilder.dev-toolkit';

export const SUPPORTED_PLUGIN_ADAPTERS = ['text-utils', 'seo-helpers', 'data-formatter', 'dev-toolkit'] as const;
export type PluginAdapterId = (typeof SUPPORTED_PLUGIN_ADAPTERS)[number];

export const SUPPORTED_PLUGIN_TOOLS = [
  'count',
  'transform',
  'slugify',
  'meta-check',
  'json-format',
  'csv-parse',
  'regex-test',
  'encode',
] as const;
export type PluginToolId = (typeof SUPPORTED_PLUGIN_TOOLS)[number];

export const PLUGIN_TOOL_DESCRIPTIONS: Record<PluginToolId, string> = {
  count: 'Count the characters, words, and lines in text provided by the user.',
  transform: 'Transform text provided by the user using a selected deterministic text operation.',
  slugify: 'Generate a clean SEO-friendly URL slug from a title or phrase.',
  'meta-check': 'Audit an SEO title, meta description, and optional target keyword for length and coverage.',
  'json-format': 'Validate and pretty-print or minify JSON text.',
  'csv-parse': 'Parse CSV text into structured JSON row objects with header summary.',
  'regex-test': 'Safely test a regular expression against text and return match details.',
  encode: 'Encode or decode text using Base64 or URL encoding.',
};

const schemas = {
  count: {
    type: 'object',
    properties: {
      text: { type: 'string', maxLength: 30000 },
      includeSpaces: { type: 'boolean' },
    },
    required: ['text'],
    additionalProperties: false,
  },
  transform: {
    type: 'object',
    properties: {
      text: { type: 'string', maxLength: 30000 },
      operation: { type: 'string', enum: ['trim', 'uppercase', 'lowercase', 'sort-lines', 'unique-lines'] },
    },
    required: ['text', 'operation'],
    additionalProperties: false,
  },
  slugify: {
    type: 'object',
    properties: {
      text: { type: 'string', maxLength: 1000 },
      separator: { type: 'string', enum: ['-', '_'] },
    },
    required: ['text'],
    additionalProperties: false,
  },
  'meta-check': {
    type: 'object',
    properties: {
      title: { type: 'string', maxLength: 500 },
      description: { type: 'string', maxLength: 1000 },
      keyword: { type: 'string', maxLength: 160 },
    },
    required: ['title', 'description'],
    additionalProperties: false,
  },
  'json-format': {
    type: 'object',
    properties: {
      text: { type: 'string', maxLength: 30000 },
      mode: { type: 'string', enum: ['pretty', 'minify'] },
    },
    required: ['text'],
    additionalProperties: false,
  },
  'csv-parse': {
    type: 'object',
    properties: {
      text: { type: 'string', maxLength: 30000 },
      maxRows: { type: 'integer', minimum: 1, maximum: 200 },
    },
    required: ['text'],
    additionalProperties: false,
  },
  'regex-test': {
    type: 'object',
    properties: {
      pattern: { type: 'string', maxLength: 200 },
      flags: { type: 'string', maxLength: 8 },
      text: { type: 'string', maxLength: 10000 },
    },
    required: ['pattern', 'text'],
    additionalProperties: false,
  },
  encode: {
    type: 'object',
    properties: {
      text: { type: 'string', maxLength: 30000 },
      format: { type: 'string', enum: ['base64-encode', 'base64-decode', 'url-encode', 'url-decode'] },
    },
    required: ['text', 'format'],
    additionalProperties: false,
  },
} satisfies Record<PluginToolId, JSONSchema7>;

const inputSchemas = {
  count: z.object({ text: z.string().max(30000), includeSpaces: z.boolean().optional() }).strict(),
  transform: z
    .object({
      text: z.string().max(30000),
      operation: z.enum(['trim', 'uppercase', 'lowercase', 'sort-lines', 'unique-lines']),
    })
    .strict(),
  slugify: z
    .object({
      text: z.string().max(1000),
      separator: z.enum(['-', '_']).optional(),
    })
    .strict(),
  'meta-check': z
    .object({
      title: z.string().max(500),
      description: z.string().max(1000),
      keyword: z.string().max(160).optional(),
    })
    .strict(),
  'json-format': z
    .object({
      text: z.string().max(30000),
      mode: z.enum(['pretty', 'minify']).optional(),
    })
    .strict(),
  'csv-parse': z
    .object({
      text: z.string().max(30000),
      maxRows: z.number().int().min(1).max(200).optional(),
    })
    .strict(),
  'regex-test': z
    .object({
      pattern: z.string().max(200),
      flags: z.string().max(8).optional(),
      text: z.string().max(10000),
    })
    .strict(),
  encode: z
    .object({
      text: z.string().max(30000),
      format: z.enum(['base64-encode', 'base64-decode', 'url-encode', 'url-decode']),
    })
    .strict(),
};

function countText(text: string, includeSpaces: boolean) {
  const characters = Array.from(includeSpaces ? text : text.replace(/\s/gu, '')).length;

  return {
    characters,
    words: text.trim() ? text.trim().split(/\s+/u).length : 0,
    lines: text.length === 0 ? 0 : text.split(/\r\n|\r|\n/u).length,
  };
}

function transformText(text: string, operation: string): string {
  switch (operation) {
    case 'trim':
      return text.trim();
    case 'uppercase':
      return text.toLocaleUpperCase();
    case 'lowercase':
      return text.toLocaleLowerCase();
    case 'sort-lines':
      return text
        .split(/\r\n|\r|\n/u)
        .sort((left, right) => left.localeCompare(right))
        .join('\n');
    case 'unique-lines':
      return [...new Set(text.split(/\r\n|\r|\n/u))].join('\n');
    default:
      throw new Error('Unsupported text operation.');
  }
}

function slugifyText(text: string, separator: '-' | '_'): string {
  const escapedSep = separator === '-' ? '-' : '_';

  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, escapedSep)
    .replace(new RegExp(`^${escapedSep}+|${escapedSep}+$`, 'g'), '');
}

function parseSimpleCsv(csvText: string): string[][] {
  const rows: string[][] = [];

  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const cleaned = csvText.replace(/^\uFEFF/, '');

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }

      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }

  return rows.filter((cells) => cells.some((cell) => cell.length > 0));
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);

  let binary = '';

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary);
}

function base64ToUtf8(encoded: string): string {
  const binary = atob(encoded.trim());
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }

  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

export type EnabledPluginAdapter = { id: string; adapter: PluginAdapterId; tools: PluginToolId[] };

export function getPluginToolName(pluginId: string, toolId: PluginToolId): string {
  let hash = 0xcbf29ce484222325n;

  for (const character of pluginId) {
    hash ^= BigInt(character.codePointAt(0) ?? 0);
    hash = BigInt.asUintN(64, hash * 0x100000001b3n);
  }

  return `plugin_${hash.toString(16).padStart(16, '0')}_${toolId}`;
}

export function getPluginTools(plugins: EnabledPluginAdapter[], disabledTools: string[] = []): ToolSet {
  const tools: ToolSet = {};

  for (const plugin of plugins) {
    if (!SUPPORTED_PLUGIN_ADAPTERS.includes(plugin.adapter)) {
      continue;
    }

    for (const toolId of plugin.tools) {
      if (!SUPPORTED_PLUGIN_TOOLS.includes(toolId)) {
        continue;
      }

      const name = getPluginToolName(plugin.id, toolId);

      if (disabledTools.includes(name)) {
        continue;
      }

      tools[name] = tool({
        description: PLUGIN_TOOL_DESCRIPTIONS[toolId],
        inputSchema: jsonSchema(schemas[toolId]),
      });
    }
  }

  return tools;
}

export function executePluginTool(toolId: PluginToolId, input: unknown) {
  switch (toolId) {
    case 'count': {
      const parsed = inputSchemas.count.parse(input);
      return countText(parsed.text, parsed.includeSpaces ?? true);
    }
    case 'transform': {
      const parsed = inputSchemas.transform.parse(input);
      return { text: transformText(parsed.text, parsed.operation) };
    }
    case 'slugify': {
      const parsed = inputSchemas.slugify.parse(input);
      return { slug: slugifyText(parsed.text, parsed.separator ?? '-') };
    }
    case 'meta-check': {
      const parsed = inputSchemas['meta-check'].parse(input);
      const titleLength = parsed.title.trim().length;
      const descriptionLength = parsed.description.trim().length;
      const kw = parsed.keyword?.trim().toLowerCase() ?? '';
      const issues: string[] = [];

      if (titleLength < 30 || titleLength > 60) {
        issues.push(`Title length is ${titleLength} chars (recommended 30-60).`);
      }

      if (descriptionLength < 120 || descriptionLength > 160) {
        issues.push(`Meta description length is ${descriptionLength} chars (recommended 120-160).`);
      }

      const keywordInTitle = kw ? parsed.title.toLowerCase().includes(kw) : null;
      const keywordInDescription = kw ? parsed.description.toLowerCase().includes(kw) : null;

      if (kw && !keywordInTitle) {
        issues.push(`Target keyword "${parsed.keyword}" is missing from the title.`);
      }

      if (kw && !keywordInDescription) {
        issues.push(`Target keyword "${parsed.keyword}" is missing from the meta description.`);
      }

      return {
        titleLength,
        descriptionLength,
        titleOk: titleLength >= 30 && titleLength <= 60,
        descriptionOk: descriptionLength >= 120 && descriptionLength <= 160,
        keywordInTitle,
        keywordInDescription,
        issues,
      };
    }
    case 'json-format': {
      const parsed = inputSchemas['json-format'].parse(input);
      const value = JSON.parse(parsed.text);
      const mode = parsed.mode ?? 'pretty';

      return {
        valid: true,
        mode,
        text: mode === 'minify' ? JSON.stringify(value) : JSON.stringify(value, null, 2),
      };
    }
    case 'csv-parse': {
      const parsed = inputSchemas['csv-parse'].parse(input);
      const matrix = parseSimpleCsv(parsed.text);

      if (matrix.length === 0) {
        return { headers: [], rowCount: 0, rows: [] };
      }

      const headers = matrix[0];
      const maxRows = parsed.maxRows ?? 50;

      const rows = matrix.slice(1, 1 + maxRows).map((cells) => {
        const record: Record<string, string> = {};
        headers.forEach((header, idx) => {
          record[header || `column_${idx + 1}`] = cells[idx] ?? '';
        });

        return record;
      });

      return { headers, rowCount: matrix.length - 1, truncated: matrix.length - 1 > maxRows, rows };
    }
    case 'regex-test': {
      const parsed = inputSchemas['regex-test'].parse(input);
      const safeFlags = [...new Set((parsed.flags ?? 'g').replace(/[^gimsuy]/g, ''))].join('');
      const regex = new RegExp(parsed.pattern, safeFlags);
      const matches: Array<{ match: string; index: number; groups: string[] }> = [];

      if (regex.global) {
        let match: RegExpExecArray | null;
        let guard = 0;

        while ((match = regex.exec(parsed.text)) !== null && guard < 100) {
          matches.push({ match: match[0], index: match.index, groups: match.slice(1) });
          guard += 1;

          if (match[0].length === 0) {
            regex.lastIndex += 1;
          }
        }
      } else {
        const match = regex.exec(parsed.text);

        if (match) {
          matches.push({ match: match[0], index: match.index, groups: match.slice(1) });
        }
      }

      return { pattern: parsed.pattern, flags: safeFlags, matched: matches.length > 0, count: matches.length, matches };
    }
    case 'encode': {
      const parsed = inputSchemas.encode.parse(input);

      switch (parsed.format) {
        case 'base64-encode':
          return { text: utf8ToBase64(parsed.text), format: parsed.format };
        case 'base64-decode':
          return { text: base64ToUtf8(parsed.text), format: parsed.format };
        case 'url-encode':
          return { text: encodeURIComponent(parsed.text), format: parsed.format };
        case 'url-decode':
          return { text: decodeURIComponent(parsed.text), format: parsed.format };
      }
    }
    default:
      throw new Error(`Unsupported plugin tool: ${String(toolId)}`);
  }
}

export function executeTextUtility(toolId: 'count' | 'transform', input: unknown) {
  return executePluginTool(toolId, input);
}

export function getPluginToolDescriptions(plugins: EnabledPluginAdapter[]) {
  return Object.fromEntries(
    plugins.flatMap((plugin) =>
      plugin.tools.map((toolId) => [
        getPluginToolName(plugin.id, toolId),
        {
          pluginId: plugin.id,
          description: PLUGIN_TOOL_DESCRIPTIONS[toolId],
        },
      ]),
    ),
  ) as Record<string, { pluginId: string; description: string }>;
}

export function isSupportedAdapter(manifest: { id: string; contribution: { adapter: string } }) {
  return (SUPPORTED_PLUGIN_ADAPTERS as readonly string[]).includes(manifest.contribution.adapter);
}
