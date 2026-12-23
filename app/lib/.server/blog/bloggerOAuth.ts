import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseCookies } from '~/lib/api/cookies';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 2000;
const CONFIG_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_CUSTOM_CONFIGS = 1000;

export const BLOGGER_OAUTH_SCOPE = 'https://www.googleapis.com/auth/blogger';
export const BLOGGER_STATE_COOKIE_NAME = 'oauth_blogger_state_nonce';
export const BLOGGER_SESSION_COOKIE_NAME = 'oauth_blogger_session';
export const BLOGGER_CONFIG_COOKIE_NAME = 'oauth_blogger_cfg';
export const BLOGGER_CALLBACK_PATH = '/auth/blogger/callback';

export interface BloggerBlogSummary {
  id: string;
  name: string;
  url: string;
  description?: string;
}

interface PendingBloggerStateEntry {
  nonceHash: string;
  expiresAt: number;
  configId?: string;
}

export interface BloggerOAuthSessionEntry {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  sessionExpiresAt: number;
  configId?: string;
}

export interface BloggerOAuthCustomConfigEntry {
  clientId: string;
  clientSecret: string;
  apiKey?: string;
  expiresAt: number;
}

interface PersistedBloggerOAuthStore {
  customConfigs?: Record<string, BloggerOAuthCustomConfigEntry>;
  sessions?: Record<string, BloggerOAuthSessionEntry>;
}

const globalStore = globalThis as typeof globalThis & {
  __bloggerOAuthPendingStates?: Map<string, PendingBloggerStateEntry>;
  __bloggerOAuthSessions?: Map<string, BloggerOAuthSessionEntry>;
  __bloggerOAuthCustomConfigs?: Map<string, BloggerOAuthCustomConfigEntry>;
  __bloggerOAuthHydratedFromPath?: string;
};

const pendingStates = (globalStore.__bloggerOAuthPendingStates ??= new Map());
const sessions = (globalStore.__bloggerOAuthSessions ??= new Map());
const customConfigs = (globalStore.__bloggerOAuthCustomConfigs ??= new Map());

function getStoreFilePath(): string | null {
  if (typeof process === 'undefined') {
    return null;
  }

  const explicitStorePath = process.env.NOVABUILDER_BLOGGER_OAUTH_STORE?.trim();

  if (explicitStorePath) {
    return explicitStorePath;
  }

  if (!process.versions?.node || process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST)) {
    return null;
  }

  try {
    return path.join(os.homedir(), '.novabuilder', 'blogger-oauth.json');
  } catch {
    return null;
  }
}

function hydrateStoreFromDisk(): void {
  const storePath = getStoreFilePath();

  if (!storePath || globalStore.__bloggerOAuthHydratedFromPath === storePath) {
    return;
  }

  globalStore.__bloggerOAuthHydratedFromPath = storePath;

  try {
    if (!fs.existsSync(storePath)) {
      return;
    }

    const raw = fs.readFileSync(storePath, 'utf8');
    const parsed = JSON.parse(raw) as PersistedBloggerOAuthStore | null;
    const now = Date.now();

    if (parsed?.customConfigs && typeof parsed.customConfigs === 'object') {
      for (const [key, entry] of Object.entries(parsed.customConfigs)) {
        if (
          entry &&
          typeof entry.clientId === 'string' &&
          typeof entry.clientSecret === 'string' &&
          typeof entry.expiresAt === 'number' &&
          entry.expiresAt > now &&
          !customConfigs.has(key)
        ) {
          customConfigs.set(key, entry);
        }
      }
    }

    if (parsed?.sessions && typeof parsed.sessions === 'object') {
      for (const [key, entry] of Object.entries(parsed.sessions)) {
        if (
          entry &&
          typeof entry.accessToken === 'string' &&
          typeof entry.expiresAt === 'number' &&
          typeof entry.sessionExpiresAt === 'number' &&
          entry.sessionExpiresAt > now &&
          !sessions.has(key)
        ) {
          sessions.set(key, entry);
        }
      }
    }
  } catch {
    // Ignore unreadable or non-Node storage errors cleanly
  }
}

function persistStoreToDisk(): void {
  const storePath = getStoreFilePath();

  if (!storePath) {
    return;
  }

  try {
    const now = Date.now();
    const persistedConfigs: Record<string, BloggerOAuthCustomConfigEntry> = {};

    for (const [key, entry] of customConfigs.entries()) {
      if (entry.expiresAt > now) {
        persistedConfigs[key] = entry;
      }
    }

    const persistedSessions: Record<string, BloggerOAuthSessionEntry> = {};

    for (const [key, entry] of sessions.entries()) {
      if (entry.sessionExpiresAt > now) {
        persistedSessions[key] = entry;
      }
    }

    fs.mkdirSync(path.dirname(storePath), { recursive: true, mode: 0o700 });
    fs.writeFileSync(
      storePath,
      JSON.stringify({ customConfigs: persistedConfigs, sessions: persistedSessions }, null, 2),
      { encoding: 'utf8', mode: 0o600 },
    );

    try {
      fs.chmodSync(storePath, 0o600);
    } catch {
      // chmod may be unsupported on some Windows filesystems
    }

    globalStore.__bloggerOAuthHydratedFromPath = storePath;
  } catch {
    // Ignore filesystem permission issues and fall back to memory store
  }
}

export function resetBloggerOAuthCacheForTests(): void {
  pendingStates.clear();
  sessions.clear();
  customConfigs.clear();
  globalStore.__bloggerOAuthHydratedFromPath = undefined;
}

export function saveBloggerCustomConfig(
  configId: string,
  creds: { clientId: string; clientSecret: string; apiKey?: string },
): BloggerOAuthCustomConfigEntry {
  hydrateStoreFromDisk();

  const now = Date.now();

  for (const [key, entry] of customConfigs.entries()) {
    if (entry.expiresAt <= now) {
      customConfigs.delete(key);
    }
  }

  while (customConfigs.size >= MAX_CUSTOM_CONFIGS) {
    const oldestKey = customConfigs.keys().next().value;

    if (!oldestKey) {
      break;
    }

    customConfigs.delete(oldestKey);
  }

  const entry: BloggerOAuthCustomConfigEntry = {
    clientId: creds.clientId,
    clientSecret: creds.clientSecret,
    apiKey: creds.apiKey || undefined,
    expiresAt: now + CONFIG_TTL_MS,
  };

  customConfigs.set(configId, entry);
  persistStoreToDisk();

  return entry;
}

export function getBloggerCustomConfig(configId: string | undefined): BloggerOAuthCustomConfigEntry | null {
  hydrateStoreFromDisk();

  if (!configId) {
    return null;
  }

  const entry = customConfigs.get(configId);

  if (!entry) {
    return null;
  }

  if (entry.expiresAt <= Date.now()) {
    customConfigs.delete(configId);
    persistStoreToDisk();

    return null;
  }

  return entry;
}

export function deleteBloggerCustomConfig(configId: string | undefined): void {
  hydrateStoreFromDisk();

  if (configId && customConfigs.delete(configId)) {
    persistStoreToDisk();
  }
}

function resolveRequestOrigin(request?: Request): string {
  if (!request) {
    return '';
  }

  const forwardedHostRaw = request.headers.get('x-forwarded-host') || request.headers.get('host') || '';
  const forwardedHost = forwardedHostRaw.split(',')[0]?.trim();

  if (forwardedHost && !/[/?#@\s]/.test(forwardedHost)) {
    const forwardedProtoRaw = request.headers.get('x-forwarded-proto') || '';
    const forwardedProto = forwardedProtoRaw.split(',')[0]?.trim().toLowerCase();

    const scheme =
      forwardedProto === 'https' || forwardedProto === 'http'
        ? forwardedProto
        : (() => {
            try {
              return new URL(request.url).protocol.replace(/:$/, '') || 'http';
            } catch {
              return 'http';
            }
          })();

    return `${scheme}://${forwardedHost}`;
  }

  try {
    const parsed = new URL(request.url);

    if (parsed.origin && parsed.origin !== 'null') {
      return parsed.origin;
    }
  } catch {
    // Ignore invalid request URL
  }

  return '';
}

export function isBloggerHttpsRequest(appUrl: string, request?: Request): boolean {
  if (appUrl.toLowerCase().startsWith('https://')) {
    return true;
  }

  const forwardedProto = request?.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();

  return forwardedProto === 'https';
}

export function getBloggerEnv(cloudflareEnv?: Record<string, unknown>, request?: Request, overrideConfigId?: string) {
  const staticProcessEnv: Record<string, string | undefined> =
    typeof process !== 'undefined'
      ? {
          APP_URL: process.env.APP_URL,
          VITE_PUBLIC_APP_URL: process.env.VITE_PUBLIC_APP_URL,
          GOOGLE_BLOGGER_CLIENT_ID: process.env.GOOGLE_BLOGGER_CLIENT_ID,
          GOOGLE_BLOGGER_CLIENT_SECRET: process.env.GOOGLE_BLOGGER_CLIENT_SECRET,
          GOOGLE_BLOGGER_API_KEY: process.env.GOOGLE_BLOGGER_API_KEY,
          GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
          GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
        }
      : {};

  const readVar = (name: string): string => {
    const cfValue = cloudflareEnv?.[name];

    if (typeof cfValue === 'string' && cfValue.trim()) {
      return cfValue.trim();
    }

    const procValue = staticProcessEnv[name];

    return typeof procValue === 'string' ? procValue.trim() : '';
  };

  const envBloggerClientId = readVar('GOOGLE_BLOGGER_CLIENT_ID');
  const envBloggerClientSecret = readVar('GOOGLE_BLOGGER_CLIENT_SECRET');
  const envBloggerApiKey = readVar('GOOGLE_BLOGGER_API_KEY');
  const envGoogleClientId = readVar('GOOGLE_CLIENT_ID');
  const envGoogleClientSecret = readVar('GOOGLE_CLIENT_SECRET');

  const requestConfigId = overrideConfigId || (request ? readBloggerCookies(request).configId : undefined);
  const customConfig = getBloggerCustomConfig(requestConfigId);

  let clientId = '';
  let clientSecret = '';
  let usingCustomCredentials = false;

  if (envBloggerClientId && envBloggerClientSecret) {
    clientId = envBloggerClientId;
    clientSecret = envBloggerClientSecret;
  } else if (customConfig?.clientId && customConfig?.clientSecret) {
    clientId = customConfig.clientId;
    clientSecret = customConfig.clientSecret;
    usingCustomCredentials = true;
  } else if (envGoogleClientId && envGoogleClientSecret) {
    clientId = envGoogleClientId;
    clientSecret = envGoogleClientSecret;
  }

  const apiKey = envBloggerApiKey || customConfig?.apiKey || '';

  const rawAppUrl =
    readVar('APP_URL') || readVar('VITE_PUBLIC_APP_URL') || resolveRequestOrigin(request) || 'http://localhost:3000';

  const appUrl = rawAppUrl.replace(/\/+$/, '');

  return {
    clientId,
    clientSecret,
    apiKey,
    appUrl,
    configured: Boolean(clientId && clientSecret),
    usingCustomCredentials,
  };
}

export function getBloggerRedirectUri(appUrl: string): string {
  return `${appUrl.replace(/\/+$/, '')}${BLOGGER_CALLBACK_PATH}`;
}

export function isAllowedBloggerOrigin(originHeader: string | null, appUrl: string): boolean {
  if (!originHeader) {
    return false;
  }

  try {
    return originHeader === new URL(appUrl).origin;
  } catch {
    return false;
  }
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function createBloggerOAuthState(configId?: string): { state: string; nonce: string } {
  const now = Date.now();

  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) {
      pendingStates.delete(key);
    }
  }

  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;

    if (!oldestKey) {
      break;
    }

    pendingStates.delete(oldestKey);
  }

  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    expiresAt: now + STATE_TTL_MS,
    configId,
  });

  return { state, nonce };
}

export function consumeBloggerOAuthStateDetails(
  incomingState: string | undefined,
  cookieNonce: string | undefined,
): { valid: boolean; configId?: string } {
  if (!incomingState || !cookieNonce) {
    return { valid: false };
  }

  const entry = pendingStates.get(incomingState);

  if (!entry) {
    return { valid: false };
  }

  pendingStates.delete(incomingState);

  if (entry.expiresAt <= Date.now()) {
    return { valid: false };
  }

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');

  if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
    return { valid: false };
  }

  return { valid: true, configId: entry.configId };
}

export function consumeBloggerOAuthState(incomingState: string | undefined, cookieNonce: string | undefined): boolean {
  return consumeBloggerOAuthStateDetails(incomingState, cookieNonce).valid;
}

export function saveBloggerSession(
  sessionId: string,
  tokens: { accessToken: string; refreshToken?: string; expiresInSec?: number; configId?: string },
): BloggerOAuthSessionEntry {
  hydrateStoreFromDisk();

  const now = Date.now();

  for (const [key, entry] of sessions.entries()) {
    if (entry.sessionExpiresAt <= now) {
      sessions.delete(key);
    }
  }

  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;

    if (!oldestKey) {
      break;
    }

    sessions.delete(oldestKey);
  }

  const existing = sessions.get(sessionId);
  const expiresInMs = Math.max(60, tokens.expiresInSec || 3600) * 1000;

  const entry: BloggerOAuthSessionEntry = {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken || existing?.refreshToken,
    expiresAt: now + expiresInMs,
    sessionExpiresAt: now + SESSION_TTL_MS,
    configId: tokens.configId || existing?.configId,
  };

  sessions.set(sessionId, entry);
  persistStoreToDisk();

  return entry;
}

export function getBloggerSession(sessionId: string | undefined): BloggerOAuthSessionEntry | null {
  hydrateStoreFromDisk();

  if (!sessionId) {
    return null;
  }

  const entry = sessions.get(sessionId);

  if (!entry) {
    return null;
  }

  if (entry.sessionExpiresAt <= Date.now()) {
    sessions.delete(sessionId);
    persistStoreToDisk();

    return null;
  }

  return entry;
}

export function deleteBloggerSession(sessionId: string | undefined): void {
  hydrateStoreFromDisk();

  if (sessionId && sessions.delete(sessionId)) {
    persistStoreToDisk();
  }
}

export function readBloggerCookies(request: Request): { stateNonce?: string; sessionId?: string; configId?: string } {
  const cookies = parseCookies(request.headers.get('Cookie'));

  return {
    stateNonce: cookies[BLOGGER_STATE_COOKIE_NAME],
    sessionId: cookies[BLOGGER_SESSION_COOKIE_NAME],
    configId: cookies[BLOGGER_CONFIG_COOKIE_NAME],
  };
}

function formatBloggerCookieSecurity(isHttps: boolean): string {
  return isHttps ? 'HttpOnly; Secure; SameSite=None' : 'HttpOnly; SameSite=Lax';
}

export function buildBloggerStateCookieHeader(nonce: string, maxAgeSec = 600, isHttps = true): string {
  return `${BLOGGER_STATE_COOKIE_NAME}=${encodeURIComponent(nonce)}; Path=${BLOGGER_CALLBACK_PATH}; Max-Age=${maxAgeSec}; ${formatBloggerCookieSecurity(isHttps)}`;
}

export function buildBloggerSessionCookieHeader(
  sessionId: string,
  maxAgeSec = 30 * 24 * 60 * 60,
  isHttps = true,
): string {
  return `${BLOGGER_SESSION_COOKIE_NAME}=${encodeURIComponent(sessionId)}; Path=/; Max-Age=${maxAgeSec}; ${formatBloggerCookieSecurity(isHttps)}`;
}

export function buildBloggerConfigCookieHeader(
  configId: string,
  maxAgeSec = 30 * 24 * 60 * 60,
  isHttps = true,
): string {
  return `${BLOGGER_CONFIG_COOKIE_NAME}=${encodeURIComponent(configId)}; Path=/; Max-Age=${maxAgeSec}; ${formatBloggerCookieSecurity(isHttps)}`;
}

export async function refreshBloggerAccessToken(
  sessionId: string,
  env: { clientId: string; clientSecret: string },
): Promise<BloggerOAuthSessionEntry | null> {
  const entry = getBloggerSession(sessionId);

  if (!entry || !entry.refreshToken) {
    return null;
  }

  const fallbackConfig = getBloggerCustomConfig(entry.configId);
  const clientId = env.clientId || fallbackConfig?.clientId || '';
  const clientSecret = env.clientSecret || fallbackConfig?.clientSecret || '';

  if (!clientId || !clientSecret) {
    return null;
  }

  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: entry.refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
    }),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    refresh_token?: string;
    error?: string;
  };

  if (!response.ok || !payload.access_token) {
    if (payload.error === 'invalid_grant') {
      sessions.delete(sessionId);
      persistStoreToDisk();
    }

    return null;
  }

  return saveBloggerSession(sessionId, {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token || entry.refreshToken,
    expiresInSec: payload.expires_in,
    configId: entry.configId,
  });
}

export async function getValidBloggerAccessToken(
  sessionId: string | undefined,
  env: { clientId: string; clientSecret: string },
  forceRefresh = false,
): Promise<{ accessToken: string; session: BloggerOAuthSessionEntry } | null> {
  if (!sessionId) {
    return null;
  }

  const entry = getBloggerSession(sessionId);

  if (!entry) {
    return null;
  }

  const isExpiringSoon = Date.now() >= entry.expiresAt - 60_000;

  if (forceRefresh || isExpiringSoon) {
    const refreshed = await refreshBloggerAccessToken(sessionId, env);

    if (refreshed) {
      return { accessToken: refreshed.accessToken, session: refreshed };
    }

    if (forceRefresh || Date.now() >= entry.expiresAt) {
      return null;
    }
  }

  return { accessToken: entry.accessToken, session: entry };
}

export async function fetchAuthorizedBloggerBlogsWithStatus(
  accessToken: string,
): Promise<{ ok: boolean; status: number; blogs: BloggerBlogSummary[]; errorMessage?: string }> {
  const response = await fetch('https://www.googleapis.com/blogger/v3/users/self/blogs', {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    const errPayload = (await response.json().catch(() => ({}))) as {
      error?: { message?: string };
    };

    return {
      ok: false,
      status: response.status,
      blogs: [],
      errorMessage: errPayload.error?.message || `Blogger API returned HTTP ${response.status}.`,
    };
  }

  const data = (await response.json().catch(() => ({}))) as {
    items?: Array<{ id?: string; name?: string; url?: string; description?: string }>;
  };

  return {
    ok: true,
    status: response.status,
    blogs: (data.items || [])
      .filter((item): item is { id: string; name?: string; url?: string; description?: string } => Boolean(item?.id))
      .map((item) => ({
        id: item.id,
        name: item.name || `Blog ${item.id}`,
        url: item.url || '',
        description: item.description,
      })),
  };
}

export async function fetchAuthorizedBloggerBlogs(accessToken: string): Promise<BloggerBlogSummary[]> {
  const result = await fetchAuthorizedBloggerBlogsWithStatus(accessToken);

  return result.blogs;
}

export function renderBloggerOAuthCallbackHtml(success: boolean, errorMessage?: string): string {
  const payload = success
    ? { type: 'BLOGGER_OAUTH_SUCCESS' }
    : { type: 'BLOGGER_OAUTH_ERROR', error: errorMessage || 'Google Blogger authentication failed.' };

  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');

  const statusText = success
    ? 'Google Blogger connected! This window will close automatically.'
    : 'Google Blogger authentication could not be completed. You can close this window and try again.';

  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>Google Blogger OAuth</title></head>
  <body style="font-family:system-ui,-apple-system,sans-serif;background:#0B0918;color:#F3F4F6;padding:24px;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}
