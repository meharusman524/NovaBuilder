import { createBundledHighlighter, type HighlighterGeneric } from 'shiki/core';
import { createOnigurumaEngine } from 'shiki/engine/oniguruma';

export const BUNDLED_LANGS = {
  typescript: () => import('shiki/dist/langs/typescript.mjs'),
  ts: () => import('shiki/dist/langs/typescript.mjs'),
  cts: () => import('shiki/dist/langs/typescript.mjs'),
  mts: () => import('shiki/dist/langs/typescript.mjs'),
  javascript: () => import('shiki/dist/langs/javascript.mjs'),
  js: () => import('shiki/dist/langs/javascript.mjs'),
  cjs: () => import('shiki/dist/langs/javascript.mjs'),
  mjs: () => import('shiki/dist/langs/javascript.mjs'),
  tsx: () => import('shiki/dist/langs/tsx.mjs'),
  jsx: () => import('shiki/dist/langs/jsx.mjs'),
  json: () => import('shiki/dist/langs/json.mjs'),
  jsonc: () => import('shiki/dist/langs/jsonc.mjs'),
  html: () => import('shiki/dist/langs/html.mjs'),
  css: () => import('shiki/dist/langs/css.mjs'),
  scss: () => import('shiki/dist/langs/scss.mjs'),
  sass: () => import('shiki/dist/langs/sass.mjs'),
  less: () => import('shiki/dist/langs/less.mjs'),
  vue: () => import('shiki/dist/langs/vue.mjs'),
  svelte: () => import('shiki/dist/langs/svelte.mjs'),
  astro: () => import('shiki/dist/langs/astro.mjs'),
  graphql: () => import('shiki/dist/langs/graphql.mjs'),
  gql: () => import('shiki/dist/langs/graphql.mjs'),
  xml: () => import('shiki/dist/langs/xml.mjs'),
  svg: () => import('shiki/dist/langs/xml.mjs'),
  yaml: () => import('shiki/dist/langs/yaml.mjs'),
  yml: () => import('shiki/dist/langs/yaml.mjs'),
  toml: () => import('shiki/dist/langs/toml.mjs'),
  markdown: () => import('shiki/dist/langs/markdown.mjs'),
  md: () => import('shiki/dist/langs/markdown.mjs'),
  mdx: () => import('shiki/dist/langs/mdx.mjs'),
  prisma: () => import('shiki/dist/langs/prisma.mjs'),
  sql: () => import('shiki/dist/langs/sql.mjs'),
  regexp: () => import('shiki/dist/langs/regexp.mjs'),
  regex: () => import('shiki/dist/langs/regexp.mjs'),
  shellscript: () => import('shiki/dist/langs/shellscript.mjs'),
  bash: () => import('shiki/dist/langs/shellscript.mjs'),
  sh: () => import('shiki/dist/langs/shellscript.mjs'),
  shell: () => import('shiki/dist/langs/shellscript.mjs'),
  zsh: () => import('shiki/dist/langs/shellscript.mjs'),
  powershell: () => import('shiki/dist/langs/powershell.mjs'),
  ps1: () => import('shiki/dist/langs/powershell.mjs'),
  dockerfile: () => import('shiki/dist/langs/dockerfile.mjs'),
  docker: () => import('shiki/dist/langs/docker.mjs'),
  nginx: () => import('shiki/dist/langs/nginx.mjs'),
  ini: () => import('shiki/dist/langs/ini.mjs'),
  dotenv: () => import('shiki/dist/langs/dotenv.mjs'),
  env: () => import('shiki/dist/langs/dotenv.mjs'),
  python: () => import('shiki/dist/langs/python.mjs'),
  py: () => import('shiki/dist/langs/python.mjs'),
  php: () => import('shiki/dist/langs/php.mjs'),
  java: () => import('shiki/dist/langs/java.mjs'),
  c: () => import('shiki/dist/langs/c.mjs'),
  cpp: () => import('shiki/dist/langs/cpp.mjs'),
  'c++': () => import('shiki/dist/langs/cpp.mjs'),
  csharp: () => import('shiki/dist/langs/csharp.mjs'),
  cs: () => import('shiki/dist/langs/csharp.mjs'),
  'c#': () => import('shiki/dist/langs/csharp.mjs'),
  go: () => import('shiki/dist/langs/go.mjs'),
  rust: () => import('shiki/dist/langs/rust.mjs'),
  rs: () => import('shiki/dist/langs/rust.mjs'),
  ruby: () => import('shiki/dist/langs/ruby.mjs'),
  rb: () => import('shiki/dist/langs/ruby.mjs'),
  swift: () => import('shiki/dist/langs/swift.mjs'),
  kotlin: () => import('shiki/dist/langs/kotlin.mjs'),
  kt: () => import('shiki/dist/langs/kotlin.mjs'),
  dart: () => import('shiki/dist/langs/dart.mjs'),
  lua: () => import('shiki/dist/langs/lua.mjs'),
  perl: () => import('shiki/dist/langs/perl.mjs'),
  r: () => import('shiki/dist/langs/r.mjs'),
  diff: () => import('shiki/dist/langs/diff.mjs'),
  http: () => import('shiki/dist/langs/http.mjs'),
  wasm: () => import('shiki/dist/langs/wasm.mjs'),
} as const;

export const BUNDLED_THEMES = {
  'dark-plus': () => import('shiki/dist/themes/dark-plus.mjs'),
  'light-plus': () => import('shiki/dist/themes/light-plus.mjs'),
  'github-dark': () => import('shiki/dist/themes/github-dark.mjs'),
  'github-light': () => import('shiki/dist/themes/github-light.mjs'),
} as const;

export type AppBundledLanguage = keyof typeof BUNDLED_LANGS;
export type AppBundledTheme = keyof typeof BUNDLED_THEMES;
export type AppHighlighter = HighlighterGeneric<AppBundledLanguage, AppBundledTheme>;

export const createAppHighlighter = createBundledHighlighter<AppBundledLanguage, AppBundledTheme>({
  langs: BUNDLED_LANGS,
  themes: BUNDLED_THEMES,
  engine: () => createOnigurumaEngine(import('shiki/wasm')),
});

export function isSupportedShikiLanguage(language: string): language is AppBundledLanguage {
  return Object.hasOwn(BUNDLED_LANGS, language);
}

export function isSupportedShikiTheme(theme: string): theme is AppBundledTheme {
  return Object.hasOwn(BUNDLED_THEMES, theme);
}
