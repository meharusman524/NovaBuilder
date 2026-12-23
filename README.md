# NovaBuilder

**NovaBuilder** (`v1.0.5`) is an AI-powered full-stack web application builder, browser-based IDE, multi-provider LLM workbench, and SEO publishing suite built with **React Router**, **Vite**, **WebContainers**, **UnoCSS**, and **Electron**.

Use NovaBuilder to generate, edit, preview, debug, and deploy complete web applications directly in your browser or desktop app—and author, illustrate, optimize, and publish full SEO articles to your projects, WordPress, or Google Blogger from the built-in **Blog & Article Studio**.

---

## Table of Contents

1. [Core Capabilities](#core-capabilities)
2. [Supported AI Providers & MCP](#supported-ai-providers--mcp)
3. [Blog & Article Studio Guide](#blog--article-studio-guide)
4. [Offline Self-Contained Image Engine (Electron + Web)](#offline-self-contained-image-engine-electron--web)
5. [Quick Start (Web Development)](#quick-start-web-development)
6. [Environment Variables Guide](#environment-variables-guide)
7. [Electron Desktop App Guide & Auto-Updates](#electron-desktop-app-guide--auto-updates)
8. [Deployment & Docker](#deployment--docker)
9. [Project Architecture](#project-architecture)
10. [Scripts & Testing Reference](#scripts--testing-reference)
11. [Troubleshooting](#troubleshooting)
12. [License](#license)

---

## Core Capabilities

### 1. In-Browser Full-Stack IDE (WebContainers)
- **Code Editor (`CodeMirror 6`)**: Syntax highlighting across JS/TS, JSX/TSX, HTML, CSS/SCSS, Python, C++, Vue, Markdown, JSON, and WASM, with search/replace, diff views, and file locking (`LockManager`).
- **Integrated Terminal (`@xterm/xterm`)**: Run Node.js servers, install npm packages, and inspect build logs inside the browser sandbox without local setup.
- **Live Preview & Inspector**: Side-by-side responsive preview with port switching, DOM element inspection, screenshot selection, and Expo QR mobile preview.
- **Workspace Checkpoints & Git**: Snapshot/restore checkpoints, import GitHub/GitLab repositories or local folders, clone/push via `isomorphic-git`, and export projects as `.zip`.
- **AI Productivity Tools**: Prompt enhancer (`/api/enhancer`), live web search grounding (`/api/web-search`), voice-to-text transcription (`/api/transcribe`), and plugin/connector settings.

### 2. Cloud Deployments & Backend Connectors
Configure and deploy directly from Settings (**Control Panel**):
- **GitHub & GitLab**: Browse branches/repos, import templates, clone, commit, and push.
- **Supabase**: Inspect projects, environment variables, and database queries.
- **Netlify / Vercel / Cloudflare Workers**: One-click project deployment (`/api/netlify-deploy`, `/api/vercel-deploy`, `wrangler deploy`).

---

## Supported AI Providers & MCP

Configure API keys in `.env.local` or inside **Settings → Models & Providers**:

| Category | Providers |
| --- | --- |
| **Cloud Frontier** | Anthropic, OpenAI, Google Gemini, Amazon Bedrock, xAI |
| **Fast Inference / Open Models** | Groq, DeepSeek, Mistral, Fireworks, Cerebras, Together, Cohere, Perplexity, Hyperbolic, Moonshot, HuggingFace, Z.ai |
| **Routers & GitHub** | OpenRouter, GitHub Models |
| **Local & Custom** | Ollama, LM Studio, Custom OpenAI-Compatible endpoints (`OPENAI_LIKE_API_BASE_URL`) |
| **Tool Extensions** | Model Context Protocol (**MCP**) servers via **Settings → MCP** (`/api/mcp-check`) |

---

## Blog & Article Studio Guide

Open **Blog & Article Studio** from the workspace to plan, write, illustrate, audit, and publish complete articles:

### Step 1: Draft & Generate Content
- Choose your **Output Language**, **Tone**, **Target Length**, and active **AI Provider / Model**.
- Enter a topic/working prompt and generate an outline, individual sections, rewrites, or a full article.
- Insert structured **Key Takeaways** and **FAQ** blocks with one click.

### Step 2: Generate Cover & Section Images (Self-Contained)
- Click **AI Image Generator**, **Quick AI Cover**, **Generate All Images**, or any section's **Generate AI** button.
- Choose from **8 visual styles** with color swatch previews (`Editorial Photo`, `Illustration`, `3D Render`, `Visual Concept`, `Cinematic`, `Minimalist`, `Watercolor`, `Neon Tech`).
- Use the 1-click offline **Enhance Prompt** button (with **Undo Enhance**), live elapsed timer, **Stop Generation**, and clickable **Recent variations** strip (last 6 generations).
- Expand **Advanced Options** to customize aspect ratio (`OG Cover` `1200 × 630`, `16:9 Wide` `1024 × 576`, `Square` `1024 × 1024`), quality/speed presets (`Fast`, `Balanced`, `Detailed`), seed lock, and negative prompt.
- Preview full-size with the accessible **Zoom Lightbox**, **Download `.jpg`** directly, or open **Adjust & Title Overlay** to tweak **Brightness**, **Contrast**, **Saturation**, and bake a headline title overlay into the exported `.jpg`.
- Images are automatically exported as `.jpg` and saved into your workspace under `public/images/blog/<slug>-cover.jpg` and `<slug>-sec-<n>.jpg`.
- You can also upload a custom image file or enter a custom Cover Image URL.

### Step 3: Optimize SEO & Preview Cards
- **SERP & Social Preview tab**: Inspect live Google search snippets and OpenGraph social share cards.
- **SEO Score & Density tab**: Run real-time SEO checks (`/100`), readability/structure audits, and track target keyword density.
- **Dashboard tab**: Log and monitor article views, reading times, and keyword rank progression.

### Step 4: Publish Anywhere
- **Inside Your NovaBuilder Project**:
  - Scaffold a `/blog.html` + `src/data/blogPosts.ts` route inside an existing app, or launch a dedicated Editorial Blog site.
- **WordPress (`WordPress & Blogger` tab)**:
  - Publish drafts/posts via WordPress REST API using an **Application Password**, or export a WordPress `.xml` (WXR) file. Includes a built-in step-by-step screenshot guide.
- **Google Blogger (`WordPress & Blogger` tab)**:
  - Connect via **Google OAuth 2.0** (auto-refresh supported) or look up your Blog ID from a public `.blogspot.com` URL, schedule/publish posts with labels, or export Blogger Atom `.xml` / HTML.

---

## Offline Self-Contained Image Engine (Electron + Web)

NovaBuilder uses **zero external image APIs** (no third-party stock/image hosts). Image generation runs in two seamless layers:

1. **Layer 1 — Local SD-Turbo AI Engine (`127.0.0.1:7865`, Electron Desktop):**
   - On Windows Electron startup, `electron/main/utils/imageEngine.ts` detects PC specs (RAM, CPU cores, free disk) and available compute backends (**Vulkan GPU**, **CUDA GPU**, and **CPU** fallback) and provisions `%APPDATA%\NovaBuilder\image-engine\`:
     - Official `stable-diffusion.cpp` Windows x64 binaries (release `master-1260-4aaf34b`): auto-selects **Vulkan** (`sd-master-4aaf34b-bin-win-vulkan-x64.zip`) or **CUDA** (`sd-master-4aaf34b-bin-win-cuda12-x64.zip`) when available, with automatic fallback to the SHA-256 verified **CPU** binary (`20,695,845` bytes).
     - `sd_turbo_q4_0.gguf` model (`1,847,909,248` bytes, SHA-256 verified, HTTP `Range` resume + 15s stall auto-retry), plus support for importing custom `.gguf`, `.safetensors`, or `.ckpt` models and switching acceleration backends directly in the studio.
   - Starts `sd-server.exe` strictly bound to `127.0.0.1:7865` (`shell: false`, `windowsHide: true`).
   - Blog Studio sends optimal SD-Turbo parameters (aspect ratio, quality preset, seed lock, and negative prompt) and exports the processed output to `.jpg`.
   - Use the interactive **Image Engine Status Badge** in the Blog Studio header to verify `127.0.0.1:7865` status (`/sdapi/v1/sd-models` and `/health` fallback) at any time.

2. **Layer 2 — Instant Offline Canvas Fallback (Web Mode & During Setup):**
   - When running in the browser or while the desktop engine is still initializing, NovaBuilder renders high-resolution branded `.jpg` cover and section graphics locally via HTML5 Canvas (`app/lib/blog/blogImageService.ts`).

---

## Quick Start (Web Development)

### Prerequisites
- **Node.js**: `>= 22.12.0`
- **Package Manager**: `pnpm@9.15.0` (recommended) or `npm`

### Installation & Launch
```bash
# 1. Install dependencies
pnpm install

# 2. Copy environment template and add your keys
cp .env.example .env.local

# 3. Start development server on http://localhost:3000
npm run dev
```

Open `http://localhost:3000` in Chrome, Edge, or Firefox.

---

## Environment Variables Guide

Copy `.env.example` to `.env.local` and fill in only the integrations you use (all secrets stay server-side; never commit `.env.local`):

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` / `GOOGLE_GENERATIVE_AI_API_KEY` | Google Gemini models |
| `OPENAI_API_KEY` | OpenAI models |
| `ANTHROPIC_API_KEY` | Anthropic Claude models |
| `GROQ_API_KEY`, `DEEPSEEK_API_KEY`, `MISTRAL_API_KEY`, `OPEN_ROUTER_API_KEY` | Additional cloud LLM providers |
| `OLLAMA_API_BASE_URL`, `LMSTUDIO_API_BASE_URL` | Local LLM servers (e.g. `http://127.0.0.1:11434`) |
| `OPENAI_LIKE_API_BASE_URL`, `OPENAI_LIKE_API_KEY`, `OPENAI_LIKE_API_MODELS` | Custom OpenAI-compatible provider |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google OAuth (e.g., Blogger publishing) |
| `GITHUB_TOKEN` / `VITE_GITHUB_ACCESS_TOKEN` | GitHub repository access & templates |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_SUPABASE_ACCESS_TOKEN` | Supabase integration |
| `NETLIFY_TOKEN` / `VITE_NETLIFY_ACCESS_TOKEN`, `VITE_VERCEL_ACCESS_TOKEN` | Hosting deployments |
| `WHISPER_API_URL`, `WHISPER_MODEL` | Voice transcription endpoint |

---

## Electron Desktop App Guide & Auto-Updates

### Run Electron in Development
```bash
npm run electron:dev
```
This builds the Electron main/preload bundles (`electron:build:deps`), launches the dev server, and opens the NovaBuilder desktop window.

### Package Desktop Installers
```bash
# Build main & preload scripts only
npm run electron:build:deps

# Windows installer (NSIS .exe)
npm run electron:build:win

# macOS (.dmg)
npm run electron:build:mac

# Linux (.AppImage / .deb)
npm run electron:build:linux
```
Output installers are generated in `dist/`.

### In-App Auto-Updater & Release Version Sync
- **In-App Update Modal (`AppUpdateModal`)**: Users running older desktop versions automatically receive an in-app popup integrated with `electron-updater` via the sender-validated `window.appUpdater` IPC bridge. It displays current vs. latest version, plain-text release notes, **Update Now** / **Restart & Install**, live download progress and speed, or **Later** (postpones the reminder for 24 hours).
- **Web Fallback**: In browser mode, the updater checks the latest GitHub release at `meharusman524/NovaBuilder` and links directly to the release page.
- **Automated Version Sync & Release Metadata (`.github/workflows/electron.yml`)**: Pushing a semver tag (e.g. `v1.0.5`) or running the workflow with a `tag` input automatically syncs `package.json` to that version before building, injects `__APP_VERSION` dynamically across the app and API headers, and publishes installers alongside `*.blockmap` and `latest*.yml` files required by `electron-update.yml`.

> **Note for Windows Offline AI Images:** On first launch with internet access, the desktop app downloads the `sd-server.exe` binary (Vulkan/CUDA GPU when available, or ~20.7 MB SHA-256 verified CPU fallback) and ~1.85 GB (`sd_turbo_q4_0.gguf`) into `%APPDATA%\NovaBuilder\image-engine\`. Once complete (`Local AI Ready`), AI blog images work 100% offline.

---

## Deployment & Docker

### Node / Production Preview
```bash
npm run build
npm run start
```

### Cloudflare Workers (`wrangler.jsonc`)
```bash
npm run deploy
```

### Docker
```bash
# Build production image
npm run dockerbuild:prod

# Run container with your .env.local
npm run dockerrun
```
Or start with Docker Compose:
```bash
docker compose up --build
```

---

## Project Architecture

```text
├── app/
│   ├── components/
│   │   ├── @settings/       # Providers, MCP, GitHub, GitLab, Supabase, Netlify, Vercel tabs
│   │   ├── blog/            # BlogStudioModal, SEO Analyzer, Analytics, Publish Guide, studio/BlogImagePickerModal
│   │   ├── chat/            # Chat interface, AppUpdateModal, prompt enhancer, markdown/artifact renderers
│   │   ├── workbench/       # CodeMirror editor, FileTree, DiffView, Preview, Xterm terminal
│   │   └── onboarding/      # First-run onboarding modal
│   ├── lib/
│   │   ├── api/             # Web/Electron update checker helpers (updates.ts)
│   │   ├── blog/            # blogAiService, blogDraftStore, blogImagePrompts, blogImageService, external publish
│   │   ├── modules/llm/     # 20+ AI provider adapters & local model discovery
│   │   ├── runtime/         # WebContainer action runner
│   │   └── stores/          # Nanostores workspace/chat/provider/deploy state
│   ├── routes/              # React Router pages & server API routes (/api/*)
│   └── styles/              # Global SCSS & UnoCSS styles
├── electron/
│   ├── main/
│   │   ├── index.ts         # App lifecycle, IPC registration, auto-updater & image engine boot
│   │   ├── vite.config.ts   # Vite build config for Electron main (all Node built-ins external)
│   │   └── utils/
│   │       ├── auto-update.ts # electron-updater IPC bridge, status broadcasts, native fallback
│   │       └── imageEngine.ts # GPU (Vulkan/CUDA) + CPU verified sd-server.exe & SD-Turbo provisioner
│   └── preload/             # Context-isolated IPC bridge (window.ipc, window.imageEngine, window.appUpdater)
├── .github/workflows/
│   └── electron.yml         # Cross-platform Electron build, semver version sync, and release publish
├── docs/                    # MkDocs project documentation
├── tests/                   # Unit, integration, and performance test suites
├── e2e-tests/               # Playwright browser E2E tests
├── electron-update.yml      # GitHub Releases auto-updater feed configuration (meharusman524/NovaBuilder)
├── vite.config.ts           # Main Vite + React Router + Cloudflare + UnoCSS configuration
└── wrangler.jsonc           # Cloudflare Workers deployment config
```

---

## Scripts & Testing Reference

| Command | Description |
| --- | --- |
| `npm run dev` | Start development server on `http://localhost:3000` |
| `npm run build` | Build production bundle (`client` + `ssr`) |
| `npm run start` | Run Vite preview server on port `3000` |
| `npm run lint` | Run ESLint across `app/` |
| `npm run lint:fix` | Auto-fix ESLint issues and format `app/` with Prettier |
| `npm run typecheck` | Run TypeScript compiler checks (`tsc`) |
| `npm test` | Run Vitest unit & component tests |
| `npm run test:e2e` | Run Playwright end-to-end tests |
| `npm run electron:dev` | Run Electron desktop app in development mode |
| `npm run electron:build:win` | Build Windows NSIS installer |
| `npm run deploy` | Build and deploy to Cloudflare Workers |

---

## Troubleshooting

- **Pre-warming / Cold Dev Server Slow Start**: First boot compiles SSR routes inside `workerd` and optimizes dependencies (`vite.config.ts`). If interrupted during cold start, wait a few seconds for port `3000` or restart the dev server (`npm run dev`).
- **Blog Studio shows `Image Engine: Offline Canvas` in Browser**: `sd-server.exe` only runs inside the **Electron desktop build**. Browser mode automatically uses the instant offline Canvas `.jpg` generator instead.
- **GPU Backend Fallback (`Vulkan` / `CUDA` → `CPU`)**: If a GPU archive download fails or drivers are unavailable, `imageEngine.ts` automatically falls back to the SHA-256 verified CPU binary. You can also force **CPU (Compatible)** or switch backends from the **Acceleration** dropdown inside Blog Image Studio.
- **Auto-Updater Not Detecting a New GitHub Release**: Confirm the release was created from a semver tag (`v1.x.x`) via `.github/workflows/electron.yml` so `package.json`, `latest*.yml`, and `*.blockmap` files are synced and attached to the release.
- **Electron Setup Stuck or Partial `.part` File (`%APPDATA%\NovaBuilder\image-engine\`)**: The downloader uses 15s stall detection with 3 automatic HTTP `Range` resume retries. If an older build left a corrupted `0 KB` `.zip` or `.part` file, delete that file from `%APPDATA%\NovaBuilder\image-engine\`, pull the latest code, and rebuild (`npm run electron:build:deps` / `npm run electron:build:win`).
- **GitHub Sync Skipping Docs**: `.gitignore` ignores general `*.md` scratch files while explicitly keeping `!README.md` and `!docs/mcp-tool-migration.md`.

---

## License

Licensed under the [MIT License](LICENSE).
