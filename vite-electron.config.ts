import { execSync } from 'node:child_process';
import fs from 'node:fs';
import { reactRouter } from '@react-router/dev/vite';
import UnoCSS from 'unocss/vite';
import { defineConfig } from 'vite';
import { nodePolyfills } from 'vite-plugin-node-polyfills';
import { optimizeCssModules } from 'vite-plugin-optimize-css-modules';

// Get git hash with fallback
const getGitHash = () => {
  try {
    return execSync('git rev-parse --short HEAD').toString().trim();
  } catch {
    return 'no-git-info';
  }
};

const getPackageVersion = () => {
  try {
    const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8')) as { version?: string };

    return pkg.version || process.env.npm_package_version || '0.0.0';
  } catch {
    return process.env.npm_package_version || '0.0.0';
  }
};

export default defineConfig((config) => {
  return {
    define: {
      __COMMIT_HASH: JSON.stringify(getGitHash()),
      __APP_VERSION: JSON.stringify(getPackageVersion()),
    },
    resolve: {
      tsconfigPaths: true,
    },
    build: {
      target: 'esnext',
    },
    ssr: {
      noExternal: true,
    },
    plugins: [
      nodePolyfills({
        include: ['path', 'buffer', 'process'],
      }),
      reactRouter(),
      UnoCSS(),
      config.mode === 'production' && optimizeCssModules({ apply: 'build' }),
      {
        name: 'replaceReactDomServerImport',
        enforce: 'pre',
        transform(code, id) {
          if (id.endsWith('entry.server.tsx')) {
            /*
             * Hack: fix the issue with react-dom/server not being found in electron
             * Replace the import from 'react-dom/server' with 'react-dom/server.browser', only for electron build
             */
            return code.replace(/from 'react-dom\/server';?/g, "from 'react-dom/server.browser';");
          }

          return undefined;
        },
      },
    ],
    envPrefix: [
      'VITE_',
      'OPENAI_LIKE_API_BASE_URL',
      'OPENAI_LIKE_API_MODELS',
      'OLLAMA_API_BASE_URL',
      'LMSTUDIO_API_BASE_URL',
      'TOGETHER_API_BASE_URL',
    ],
  };
});
