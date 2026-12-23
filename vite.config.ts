import { cloudflare } from '@cloudflare/vite-plugin';
import { reactRouter } from '@react-router/dev/vite';
import * as dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import UnoCSS from 'unocss/vite';
import { defineConfig, type ViteDevServer } from 'vite';
import { optimizeCssModules } from 'vite-plugin-optimize-css-modules';
import { browserPolyfills } from './scripts/vite/browser-polyfills.ts';

const ReactCompilerConfig = {
  target: '19',
};

function clearStaleTypegenLock(rootDir: string) {
  const lockPath = path.join(rootDir, '.react-router', '.typegen.lock');

  if (!fs.existsSync(lockPath)) {
    return;
  }

  try {
    const rawPid = fs.readFileSync(lockPath, 'utf8').trim();
    const pid = Number.parseInt(rawPid, 10);
    let isActiveOwner = false;

    if (Number.isInteger(pid) && pid > 0 && pid !== process.pid) {
      try {
        process.kill(pid, 0);
        const procCmdlinePath = `/proc/${pid}/cmdline`;

        if (fs.existsSync(procCmdlinePath)) {
          const cmdline = fs.readFileSync(procCmdlinePath, 'utf8');
          isActiveOwner = cmdline.includes('react-router') || cmdline.includes('vite');
        } else {
          isActiveOwner = true;
        }
      } catch {
        isActiveOwner = false;
      }
    }

    if (!isActiveOwner) {
      fs.rmSync(lockPath, { force: true });
    }
  } catch {
    fs.rmSync(lockPath, { force: true });
  }
}

/*
 * Prevent miniflare from making an external network request to workers.cloudflare.com
 * for Request.cf during local dev, which causes 3-second TimeoutError warnings.
 */
process.env.CLOUDFLARE_CF_FETCH_ENABLED ??= 'false';

// Load environment variables without duplicate loading or console noise
dotenv.config({ path: ['.env.local', '.env'], quiet: true });

export default defineConfig((config) => {
  if (config.command === 'serve') {
    clearStaleTypegenLock(process.cwd());
  }

  const extraAllowedHosts = (process.env.VITE_ALLOWED_HOSTS || '')
    .split(',')
    .map((host) => host.trim())
    .filter(Boolean);
  const allowedHosts = ['localhost', '127.0.0.1', '[::1]', '.run.app', ...extraAllowedHosts];

  let appVersion = process.env.npm_package_version || '0.0.0';

  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8')) as { version?: string };

    if (pkg.version) {
      appVersion = pkg.version;
    }
  } catch {
    // Keep fallback version
  }

  return {
    define: {
      'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV),
      __APP_VERSION: JSON.stringify(appVersion),

      // Ensure process.cwd is defined as a function for path-browserify compatibility
      'process.cwd': '() => "/"',
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts,
      // Worker scripts need the same embedder policy as the app document.
      headers: {
        'Cross-Origin-Embedder-Policy': 'credentialless',
        'Cross-Origin-Opener-Policy': 'same-origin',
      },
      // Disable HMR error overlay and let safeHmrClientPlugin guard offline WS sends
      hmr: {
        overlay: false,
      },
    },
    preview: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts,
      headers: {
        'Cross-Origin-Embedder-Policy': 'credentialless',
        'Cross-Origin-Opener-Policy': 'same-origin',
      },
    },
    resolve: {
      tsconfigPaths: true,
    },
    build: {
      target: 'esnext',
      sourcemap: false,
      // Optimize chunk splitting for better caching
      rollupOptions: {
        output: {
          manualChunks(id) {
            // Inspect the package path, excluding pnpm's peer dependency suffixes.
            const dependency = id.split('/node_modules/').at(-1);

            if (dependency && dependency !== id) {
              if (/^(react|react-dom|react-router)\//.test(dependency)) {
                return 'react-vendor';
              }

              if (/^(?:@ai-sdk\/|ai\/)/.test(dependency)) {
                return 'ai-vendor';
              }

              if (dependency.startsWith('@radix-ui/') || dependency.startsWith('framer-motion/')) {
                return 'ui-vendor';
              }

              if (dependency.startsWith('@codemirror/')) {
                return 'editor';
              }

              if (dependency.startsWith('@xterm/')) {
                return 'terminal';
              }
            }

            return undefined;
          },
        },
      },
      // Increase chunk size warning limit (these are chunked appropriately)
      chunkSizeWarningLimit: 1000,
      // Enable CSS code splitting
      cssCodeSplit: true,
    },
    optimizeDeps: {
      entries: ['app/entry.client.tsx', 'app/root.tsx', 'app/routes/**/*.tsx'],
      include: [
        'react',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'react-dom',
        'react-dom/client',
        'react-router',
        'react-router/dom',
        'remix-utils/client-only',
        '@nanostores/react',
        'nanostores',
        'zustand',
        'framer-motion',
        'ai',
        '@ai-sdk/react',
        'zod',
        '@radix-ui/react-checkbox',
        '@radix-ui/react-collapsible',
        '@radix-ui/react-context-menu',
        '@radix-ui/react-dialog',
        '@radix-ui/react-dropdown-menu',
        '@radix-ui/react-label',
        '@radix-ui/react-popover',
        '@radix-ui/react-scroll-area',
        '@radix-ui/react-separator',
        '@radix-ui/react-switch',
        '@radix-ui/react-tabs',
        '@radix-ui/react-tooltip',
        'react-toastify',

        /*
         * These imports are added by Vite/React Router transforms or loaded dynamically,
         * so the dependency scanner cannot reliably see them before the browser does.
         * Pre-bundle them up front to avoid invalidating optimized URLs on the
         * first page load (504 "Outdated Optimize Dep").
         */
        '@octokit/rest',
        '@webcontainer/api',
        'shiki/core',
        'shiki/engine/oniguruma',
        'diff',
        'istextorbinary',
        'jszip',
        'file-saver',
        'dompurify',
        'react-markdown',
        'remark-gfm',
        'rehype-raw',
        'rehype-sanitize',
        'react-resizable-panels',
        'react-window',
        'date-fns',
        'ignore',
        'chalk',
        'class-variance-authority',
        'unist-util-visit',
        '@xterm/xterm',
        '@xterm/addon-fit',
        '@xterm/addon-web-links',
        '@uiw/codemirror-theme-vscode',
        '@codemirror/autocomplete',
        '@codemirror/commands',
        '@codemirror/language',
        '@codemirror/search',
        '@codemirror/state',
        '@codemirror/view',
        'vite-plugin-node-polyfills/shims/buffer',
        'vite-plugin-node-polyfills/shims/process',
        'js-cookie',
        'path-browserify',
        'lucide-react',
        'lucide-react/icons/check',
        'isomorphic-git',
      ],
    },
    environments: {
      client: {
        /*
         * React Router reads `build/client/.vite/manifest.json` while bundling the
         * server build. Under `@cloudflare/vite-plugin` the server build runs in
         * parallel with the client build, so the client manifest has to be
         * requested explicitly or React Router fails with ENOENT.
         */
        build: { manifest: true },
      },
      ssr: {
        build: {
          sourcemap: false,
        },
        define: {
          'process.env.APP_URL': JSON.stringify(process.env.APP_URL || ''),
          'process.env.GOOGLE_BLOGGER_CLIENT_ID': JSON.stringify(process.env.GOOGLE_BLOGGER_CLIENT_ID || ''),
          'process.env.GOOGLE_BLOGGER_CLIENT_SECRET': JSON.stringify(process.env.GOOGLE_BLOGGER_CLIENT_SECRET || ''),
          'process.env.GOOGLE_BLOGGER_API_KEY': JSON.stringify(process.env.GOOGLE_BLOGGER_API_KEY || ''),
          'process.env.GOOGLE_CLIENT_ID': JSON.stringify(process.env.GOOGLE_CLIENT_ID || ''),
          'process.env.GOOGLE_CLIENT_SECRET': JSON.stringify(process.env.GOOGLE_CLIENT_SECRET || ''),
        },
      },
    },
    plugins: [
      /*
       * Browser polyfills for `Buffer` / `process` / `global`.
       *
       * This replaces `vite-plugin-node-polyfills`, which cannot be used here: its
       * `config()` hook applies `optimizeDeps` and resolve aliases globally, and
       * under `@cloudflare/vite-plugin` the `ssr` environment is evaluated inside
       * workerd, where the plugin's CommonJS shims fail with
       * `ReferenceError: module is not defined`. Remix v2 never hit this because
       * its (now removed) Cloudflare dev proxy ran the SSR environment in Node.
       *
       * The worker does not need these: `nodejs_compat` in wrangler.jsonc provides
       * the real Node builtins. Only the browser bundle needs shimming, so this is
       * restricted to the client environment.
       *
       * The shims are imported from `vite-plugin-node-polyfills/shims/*` because
       * those are real ESM builds with named exports; the underlying `buffer`
       * package is CommonJS and exposes no named `Buffer` export.
       */
      browserPolyfills(),
      safeHmrClientPlugin(),
      config.mode !== 'test' && cloudflare({ viteEnvironment: { name: 'ssr' } }),
      config.mode !== 'test' && reactRouter(),
      UnoCSS(),
      chrome129IssuePlugin(),
      config.mode === 'production' && optimizeCssModules({ apply: 'build' }),
    ],
    envPrefix: [
      'VITE_',
      'OPENAI_LIKE_API_BASE_URL',
      'OPENAI_LIKE_API_MODELS',
      'OLLAMA_API_BASE_URL',
      'LMSTUDIO_API_BASE_URL',
      'TOGETHER_API_BASE_URL',
    ],

    /*
     * Test configuration lives in vitest.config.ts.
     *
     * It used to live here, which meant the test runner loaded this file and
     * therefore the whole application build - the Cloudflare plugin, the React
     * Router plugin, UnoCSS and the browser-polyfill transform. Those are
     * individually guarded by `config.mode !== 'test'`, but keeping them in one
     * file couples the test environment to the build graph: a plugin added for
     * the app can change how tests behave. Split apart, the runner never reads
     * this file at all.
     */
  };
});

function chrome129IssuePlugin() {
  return {
    name: 'chrome129IssuePlugin',
    configureServer(server: ViteDevServer) {
      server.middlewares.use((req, res, next) => {
        const raw = req.headers['user-agent']?.match(/Chrom(e|ium)\/([0-9]+)\./);

        if (raw) {
          const version = parseInt(raw[2], 10);

          if (version === 129) {
            res.setHeader('content-type', 'text/html');
            res.end(
              '<body><h1>Please use Chrome Canary for testing.</h1><p>Chrome 129 has an issue with JavaScript modules & Vite local development, see <a href="https://github.com/stackblitz/bolt.new/issues/86#issuecomment-2395519258">for more information.</a></p><p><b>Note:</b> This only impacts <u>local development</u>. `pnpm run build` and `pnpm run start` will work fine in this browser.</p></body>',
            );

            return;
          }
        }

        next();
      });
    },
  };
}

function safeHmrClientPlugin() {
  return {
    name: 'safeHmrClientPlugin',
    apply: 'serve' as const,
    enforce: 'post' as const,
    transform(code: string, id: string) {
      if (!id.includes('vite/dist/client/client.mjs')) {
        return null;
      }

      const patched = code.replace(
        'ws.send(JSON.stringify(data));',
        'if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(data));',
      );

      return patched !== code ? { code: patched, map: null } : null;
    },
  };
}
