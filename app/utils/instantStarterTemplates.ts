export interface StarterTemplateFile {
  name: string;
  path: string;
  content: string;
}

const COMMON_INDEX_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>NovaBuilder App</title>
  </head>
  <body class="bg-slate-950 text-slate-100 antialiased">
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`;

const COMMON_VITE_CONFIG = `import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
});
`;

const COMMON_TSCONFIG = `{
  "compilerOptions": {
    "target": "ES2020",
    "useDefineForClassFields": true,
    "lib": ["ES2020", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "skipLibCheck": true,
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "isolatedModules": true,
    "moduleDetection": "force",
    "noEmit": true,
    "jsx": "react-jsx",
    "strict": true
  },
  "include": ["src"]
}
`;

const COMMON_TAILWIND_CONFIG = `/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {},
  },
  plugins: [],
};
`;

const COMMON_POSTCSS_CONFIG = `export default {
  plugins: {
    tailwindcss: {},
    autoprefixer: {},
  },
};
`;

const COMMON_INDEX_CSS = `@tailwind base;
@tailwind components;
@tailwind utilities;

:root {
  color-scheme: dark;
}

body {
  margin: 0;
  font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
}
`;

const VITE_REACT_PACKAGE_JSON = `{
  "name": "novabuilder-react-app",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build",
    "preview": "vite preview"
  },
  "dependencies": {
    "lucide-react": "^0.468.0",
    "react": "^18.3.1",
    "react-dom": "^18.3.1"
  },
  "devDependencies": {
    "@types/react": "^18.3.12",
    "@types/react-dom": "^18.3.5",
    "@vitejs/plugin-react": "^4.3.4",
    "autoprefixer": "^10.4.20",
    "postcss": "^8.4.49",
    "tailwindcss": "^3.4.16",
    "typescript": "^5.6.3",
    "vite": "^5.4.11"
  }
}
`;

const VITE_SHADCN_PACKAGE_JSON = `{
  "name": "novabuilder-shadcn-app",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build",
    "preview": "vite preview"
  },
  "dependencies": {
    "clsx": "^2.1.1",
    "lucide-react": "^0.468.0",
    "react": "^18.3.1",
    "react-dom": "^18.3.1",
    "tailwind-merge": "^2.5.5"
  },
  "devDependencies": {
    "@types/react": "^18.3.12",
    "@types/react-dom": "^18.3.5",
    "@vitejs/plugin-react": "^4.3.4",
    "autoprefixer": "^10.4.20",
    "postcss": "^8.4.49",
    "tailwindcss": "^3.4.16",
    "typescript": "^5.6.3",
    "vite": "^5.4.11"
  }
}
`;

const REACT_MAIN_TSX = `import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
`;

const REACT_APP_TSX = `export function App() {
  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
      <div className="max-w-lg rounded-2xl border border-slate-800 bg-slate-900/70 p-8 text-center shadow-xl">
        <h1 className="text-2xl font-semibold tracking-tight text-white">Ready to build</h1>
        <p className="mt-2 text-sm text-slate-400">Starter workspace initialized.</p>
      </div>
    </main>
  );
}

export default App;
`;

function toFiles(entries: Array<[string, string]>): StarterTemplateFile[] {
  return entries.map(([filePath, content]) => ({
    name: filePath.split('/').pop() || filePath,
    path: filePath,
    content,
  }));
}

const INSTANT_STARTER_BUILDERS: Record<string, () => StarterTemplateFile[]> = {
  'Vite React': () =>
    toFiles([
      ['package.json', VITE_REACT_PACKAGE_JSON],
      ['index.html', COMMON_INDEX_HTML],
      ['vite.config.ts', COMMON_VITE_CONFIG],
      ['tsconfig.json', COMMON_TSCONFIG],
      ['tailwind.config.js', COMMON_TAILWIND_CONFIG],
      ['postcss.config.js', COMMON_POSTCSS_CONFIG],
      ['src/index.css', COMMON_INDEX_CSS],
      ['src/main.tsx', REACT_MAIN_TSX],
      ['src/App.tsx', REACT_APP_TSX],
    ]),
  'Vite Shadcn': () =>
    toFiles([
      ['package.json', VITE_SHADCN_PACKAGE_JSON],
      ['index.html', COMMON_INDEX_HTML],
      ['vite.config.ts', COMMON_VITE_CONFIG],
      ['tsconfig.json', COMMON_TSCONFIG],
      ['tailwind.config.js', COMMON_TAILWIND_CONFIG],
      ['postcss.config.js', COMMON_POSTCSS_CONFIG],
      [
        'src/lib/utils.ts',
        `import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
`,
      ],
      ['src/index.css', COMMON_INDEX_CSS],
      ['src/main.tsx', REACT_MAIN_TSX],
      ['src/App.tsx', REACT_APP_TSX],
    ]),
  'Vite Typescript': () =>
    toFiles([
      [
        'package.json',
        `{
  "name": "novabuilder-vite-ts",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc && vite build",
    "preview": "vite preview"
  },
  "devDependencies": {
    "typescript": "^5.6.3",
    "vite": "^5.4.11"
  }
}
`,
      ],
      [
        'index.html',
        `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>NovaBuilder App</title>
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
`,
      ],
      ['tsconfig.json', COMMON_TSCONFIG],
      [
        'src/main.ts',
        `const root = document.querySelector<HTMLDivElement>('#app');
if (root) {
  root.innerHTML = '<main style="padding:2rem;font-family:system-ui"><h1>Ready to build</h1></main>';
}
`,
      ],
    ]),
  'Vanilla Vite': () =>
    toFiles([
      [
        'package.json',
        `{
  "name": "novabuilder-vanilla-vite",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "preview": "vite preview"
  },
  "devDependencies": {
    "vite": "^5.4.11"
  }
}
`,
      ],
      [
        'index.html',
        `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>NovaBuilder App</title>
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/main.js"></script>
  </body>
</html>
`,
      ],
      [
        'main.js',
        `const app = document.querySelector('#app');
if (app) {
  app.innerHTML = '<main style="padding:2rem;font-family:system-ui"><h1>Ready to build</h1></main>';
}
`,
      ],
    ]),
};

export function hasInstantStarterTemplate(templateName: string): boolean {
  return Object.prototype.hasOwnProperty.call(INSTANT_STARTER_BUILDERS, templateName);
}

export function getInstantStarterFiles(templateName: string): StarterTemplateFile[] | null {
  const builder = INSTANT_STARTER_BUILDERS[templateName];
  return builder ? builder() : null;
}

const SKIPPED_MANIFEST_FILES = /^(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?)$/i;

export function buildStarterManifestSummary(files: StarterTemplateFile[]): string {
  const visiblePaths = files
    .map((file) => file.path)
    .filter((filePath) => !SKIPPED_MANIFEST_FILES.test(filePath))
    .slice(0, 24);

  const packageJsonFile = files.find((file) => file.path === 'package.json');

  let dependencySummary = '';

  if (packageJsonFile) {
    try {
      const parsed = JSON.parse(packageJsonFile.content) as {
        scripts?: Record<string, string>;
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };

      const deps = Object.keys(parsed.dependencies ?? {});
      const devDeps = Object.keys(parsed.devDependencies ?? {});
      const scripts = Object.keys(parsed.scripts ?? {});

      const parts = [
        deps.length > 0 ? `dependencies: ${deps.join(', ')}` : '',
        devDeps.length > 0 ? `devDependencies: ${devDeps.join(', ')}` : '',
        scripts.length > 0 ? `scripts: ${scripts.join(', ')}` : '',
      ].filter(Boolean);

      if (parts.length > 0) {
        dependencySummary = `\nPackage setup: ${parts.join(' | ')}`;
      }
    } catch {
      // Ignore malformed starter package.json cleanly
    }
  }

  return [
    'STARTER WORKSPACE SUMMARY (already imported):',
    visiblePaths.length > 0 ? `Files: ${visiblePaths.join(', ')}` : '',
    dependencySummary.trim(),
    'You already know the workspace layout above — skip redundant directory listing unless inspecting unfamiliar files, and begin implementing the requested UI and functionality directly.',
  ]
    .filter(Boolean)
    .join('\n');
}
