import { builtinModules } from 'node:module';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const NODE_BUILTINS = builtinModules.flatMap((mod) => (mod.startsWith('node:') ? [mod] : [mod, `node:${mod}`]));

export default defineConfig({
  publicDir: false,
  build: {
    lib: {
      entry: resolve('electron/main/index.ts'),
      formats: ['es'],
    },
    rollupOptions: {
      external: [
        'vite',
        'electron',
        'electron-log',
        'electron-store',
        '@react-router/node',
        'react-router',
        'electron-updater',
        ...NODE_BUILTINS,
      ],
      output: {
        dir: 'build/electron',
        entryFileNames: 'main/[name].mjs',
        format: 'esm',
      },
    },
    minify: false,
    emptyOutDir: false,
  },
  esbuild: {
    platform: 'node',
  },
});
