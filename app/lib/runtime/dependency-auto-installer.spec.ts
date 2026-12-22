import { describe, expect, it } from 'vitest';
import {
  buildSafeNpmInstallCommand,
  diffPackageJsonDependencies,
  extractMissingPackageFromAlert,
  findMissingImportedPackages,
} from './dependency-auto-installer';
import type { FileMap } from '~/lib/stores/files';

describe('dependency-auto-installer', () => {
  it('detects added and updated dependencies when package.json changes', () => {
    const prev = JSON.stringify({
      dependencies: { react: '^19.0.0' },
      devDependencies: { vite: '^6.0.0' },
    });
    const next = JSON.stringify({
      dependencies: { react: '^19.0.0', 'lucide-react': '^0.500.0' },
      devDependencies: { vite: '^7.0.0', tailwindcss: '^4.0.0' },
    });

    expect(diffPackageJsonDependencies(prev, next)).toEqual({
      changed: true,
      added: ['lucide-react', 'tailwindcss'],
      updated: ['vite'],
    });

    expect(diffPackageJsonDependencies(prev, prev)).toEqual({
      changed: false,
      added: [],
      updated: [],
    });
  });

  it('finds missing external imported npm packages and ignores local aliases and node builtins', () => {
    const files: FileMap = {
      '/home/project/package.json': {
        type: 'file',
        isBinary: false,
        content: JSON.stringify({
          dependencies: {
            react: '^19.0.0',
          },
        }),
      },
      '/home/project/src/App.tsx': {
        type: 'file',
        isBinary: false,
        content: `
          import React from 'react';
          import { motion } from 'framer-motion';
          import * as Dialog from '@radix-ui/react-dialog/subpath';
          import { Sparkles } from 'lucide-react';
          import Helper from './Helper';
          import { util } from '~/lib/util';
          import fs from 'node:fs';
          import path from 'path';
        `,
      },
    };

    expect(findMissingImportedPackages(files)).toEqual(['@radix-ui/react-dialog', 'framer-motion', 'lucide-react']);
  });

  it('extracts missing npm packages from build/preview errors while ignoring relative imports', () => {
    expect(
      extractMissingPackageFromAlert({
        title: 'Missing Import Error',
        description: 'Failed to resolve import "recharts" from "src/Chart.tsx"',
        content: 'Failed to resolve import "recharts" from "src/Chart.tsx"',
      }),
    ).toBe('recharts');

    expect(
      extractMissingPackageFromAlert({
        title: 'Missing Module',
        description: "Cannot find module '@tanstack/react-table'",
        content: "Cannot find module '@tanstack/react-table'",
      }),
    ).toBe('@tanstack/react-table');

    expect(
      extractMissingPackageFromAlert({
        title: 'Vite Build Error',
        description: 'Failed to resolve import "./Broken" from "src/App.tsx"',
        content: 'Failed to resolve import "./Broken" from "src/App.tsx"',
      }),
    ).toBeNull();
  });

  it('builds safe npm install commands rejecting non-package arguments', () => {
    expect(buildSafeNpmInstallCommand()).toBe('npm install --no-audit --no-fund');
    expect(buildSafeNpmInstallCommand(['recharts', 'rm -rf /', '@radix-ui/react-dialog'])).toBe(
      'npm install --no-audit --no-fund recharts @radix-ui/react-dialog',
    );
  });
});
