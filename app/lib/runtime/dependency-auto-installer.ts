import type { FileMap } from '~/lib/stores/files';
import type { ActionAlert } from '~/types/actions';

const VALID_NPM_PACKAGE_NAME_RE = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/i;

const NODE_BUILTIN_MODULES = new Set([
  'assert',
  'async_hooks',
  'buffer',
  'child_process',
  'cluster',
  'console',
  'constants',
  'crypto',
  'dgram',
  'diagnostics_channel',
  'dns',
  'domain',
  'events',
  'fs',
  'http',
  'http2',
  'https',
  'inspector',
  'module',
  'net',
  'os',
  'path',
  'perf_hooks',
  'process',
  'punycode',
  'querystring',
  'readline',
  'repl',
  'stream',
  'string_decoder',
  'sys',
  'timers',
  'tls',
  'trace_events',
  'tty',
  'url',
  'util',
  'v8',
  'vm',
  'wasi',
  'worker_threads',
  'zlib',
]);

const SOURCE_FILE_RE = /\.(?:[cm]?[jt]sx?)$/i;

const IMPORT_SPECIFIER_RE =
  /(?:import\s+(?:[\s\S]*?\s+from\s+)?|export\s+[\s\S]*?\s+from\s+|import\s*\(\s*|require\s*\(\s*)["']([^"'\n]+)["']/g;

export interface PackageJsonDiff {
  changed: boolean;
  added: string[];
  updated: string[];
}

export function parsePackageJsonDependencies(rawPackageJson?: string): Record<string, string> {
  if (!rawPackageJson || typeof rawPackageJson !== 'string') {
    return {};
  }

  try {
    const parsed = JSON.parse(rawPackageJson) as {
      dependencies?: Record<string, unknown>;
      devDependencies?: Record<string, unknown>;
      peerDependencies?: Record<string, unknown>;
    };

    const result: Record<string, string> = {};

    for (const section of [parsed.dependencies, parsed.devDependencies, parsed.peerDependencies]) {
      if (!section || typeof section !== 'object') {
        continue;
      }

      for (const [name, version] of Object.entries(section)) {
        if (typeof version === 'string' && VALID_NPM_PACKAGE_NAME_RE.test(name)) {
          result[name] = version;
        }
      }
    }

    return result;
  } catch {
    return {};
  }
}

export function diffPackageJsonDependencies(previousContent?: string, nextContent?: string): PackageJsonDiff {
  const prevDeps = parsePackageJsonDependencies(previousContent);
  const nextDeps = parsePackageJsonDependencies(nextContent);

  const added: string[] = [];
  const updated: string[] = [];

  for (const [pkg, version] of Object.entries(nextDeps)) {
    if (!(pkg in prevDeps)) {
      added.push(pkg);
    } else if (prevDeps[pkg] !== version) {
      updated.push(pkg);
    }
  }

  return {
    changed: added.length > 0 || updated.length > 0,
    added: added.sort(),
    updated: updated.sort(),
  };
}

export function extractPackageNameFromSpecifier(rawSpecifier: string): string | null {
  const specifier = rawSpecifier.trim();

  if (
    !specifier ||
    specifier.startsWith('.') ||
    specifier.startsWith('/') ||
    specifier.startsWith('~/') ||
    specifier.startsWith('@/') ||
    specifier.startsWith('#') ||
    specifier.startsWith('node:') ||
    specifier.startsWith('virtual:') ||
    specifier.startsWith('data:') ||
    /^[a-z]+:\/\//i.test(specifier)
  ) {
    return null;
  }

  const clean = specifier.split(/[?#]/)[0];

  if (!clean) {
    return null;
  }

  const parts = clean.split('/');

  const packageName = clean.startsWith('@') ? (parts.length >= 2 ? `${parts[0]}/${parts[1]}` : '') : parts[0];

  if (!packageName || NODE_BUILTIN_MODULES.has(packageName) || !VALID_NPM_PACKAGE_NAME_RE.test(packageName)) {
    return null;
  }

  return packageName;
}

export function findPackageJsonContent(filesMap: FileMap): string | undefined {
  for (const [filePath, entry] of Object.entries(filesMap)) {
    if (entry?.type !== 'file' || entry.isBinary) {
      continue;
    }

    const normalized = filePath.replace(/^\/home\/project\//, '').replace(/^\/+/, '');

    if (normalized === 'package.json') {
      return entry.content;
    }
  }

  return undefined;
}

export function findMissingImportedPackages(filesMap: FileMap, maxPackages = 12): string[] {
  const packageJsonContent = findPackageJsonContent(filesMap);

  if (!packageJsonContent) {
    return [];
  }

  const declaredDeps = parsePackageJsonDependencies(packageJsonContent);
  const missing = new Set<string>();

  for (const [filePath, entry] of Object.entries(filesMap)) {
    if (entry?.type !== 'file' || entry.isBinary) {
      continue;
    }

    const normalized = filePath.replace(/^\/home\/project\//, '').replace(/^\/+/, '');

    if (
      !SOURCE_FILE_RE.test(normalized) ||
      normalized.startsWith('node_modules/') ||
      normalized.includes('/node_modules/') ||
      normalized.startsWith('dist/') ||
      normalized.startsWith('build/') ||
      normalized.startsWith('.history/')
    ) {
      continue;
    }

    IMPORT_SPECIFIER_RE.lastIndex = 0;

    let match: RegExpExecArray | null;

    while ((match = IMPORT_SPECIFIER_RE.exec(entry.content)) !== null) {
      const pkg = extractPackageNameFromSpecifier(match[1]);

      if (pkg && !(pkg in declaredDeps)) {
        missing.add(pkg);

        if (missing.size >= maxPackages) {
          return [...missing].sort();
        }
      }
    }
  }

  return [...missing].sort();
}

export function extractMissingPackageFromAlert(
  alert?: Pick<ActionAlert, 'title' | 'description' | 'content'> | null,
): string | null {
  if (!alert) {
    return null;
  }

  const combined = `${alert.title || ''}\n${alert.description || ''}\n${alert.content || ''}`;

  const patterns = [
    /Failed to resolve import\s+["']([^"']+)["']/i,
    /Cannot find (?:module|package)\s+["']([^"']+)["']/i,
    /Module not found:\s*(?:Error:\s*Can't resolve\s*)?["']([^"']+)["']/i,
    /ERR_MODULE_NOT_FOUND[^\n]*["']([^"']+)["']/i,
  ];

  for (const pattern of patterns) {
    const match = combined.match(pattern);

    if (match?.[1]) {
      const pkg = extractPackageNameFromSpecifier(match[1]);

      if (pkg) {
        return pkg;
      }
    }
  }

  return null;
}

export function buildSafeNpmInstallCommand(packages?: string[]): string {
  const validPackages = (packages ?? []).map((pkg) => pkg.trim()).filter((pkg) => VALID_NPM_PACKAGE_NAME_RE.test(pkg));

  if (validPackages.length === 0) {
    return 'npm install --no-audit --no-fund';
  }

  return `npm install --no-audit --no-fund ${validPackages.join(' ')}`;
}
