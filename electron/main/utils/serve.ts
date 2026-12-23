import { createReadStream, existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createReadableStreamFromReadable } from '@react-router/node';
import { app } from 'electron';
import mime from 'mime';
import type { ServerBuild } from 'react-router';
import { isDev } from './constants';

let lastServerBuildError: string | null = null;

export function getLastServerBuildError(): string | null {
  return lastServerBuildError;
}

function getUnpackedAppRoots(appPath: string, resourcesPath?: string): string[] {
  const candidates: string[] = [];

  if (appPath.includes('.asar') && !appPath.includes('.asar.unpacked')) {
    candidates.push(appPath.replace(/\.asar([\\/]|$)/, '.asar.unpacked$1'));
  }

  if (resourcesPath) {
    candidates.push(path.join(resourcesPath, 'app.asar.unpacked'));
  }

  candidates.push(appPath);

  return Array.from(new Set(candidates));
}

export function resolveServerBuildPath(
  appPath: string = app.getAppPath(),
  resourcesPath: string | undefined = process.resourcesPath,
  pathExists: (candidate: string) => boolean = existsSync,
): string {
  const roots = getUnpackedAppRoots(appPath, resourcesPath);

  for (const root of roots) {
    const candidate = path.join(root, 'build', 'server', 'index.js');

    if (pathExists(candidate)) {
      return candidate;
    }
  }

  return path.join(appPath, 'build', 'server', 'index.js');
}

export function resolveClientAssetsPath(
  appPath: string = app.getAppPath(),
  resourcesPath: string | undefined = process.resourcesPath,
  pathExists: (candidate: string) => boolean = existsSync,
): string {
  const roots = getUnpackedAppRoots(appPath, resourcesPath);

  for (const root of roots) {
    const candidate = path.join(root, 'build', 'client');

    if (pathExists(candidate)) {
      return candidate;
    }
  }

  return path.join(appPath, 'build', 'client');
}

export async function loadServerBuild(): Promise<ServerBuild | undefined> {
  if (isDev) {
    console.log('Dev mode: server build not loaded');
    lastServerBuildError = null;

    return undefined;
  }

  const serverBuildPath = resolveServerBuildPath();
  console.log(`Loading server build... path is ${serverBuildPath}`);

  try {
    const fileUrl = pathToFileURL(serverBuildPath).href;
    const serverBuild = (await import(fileUrl)) as ServerBuild;
    lastServerBuildError = null;
    console.log('Server build loaded successfully');

    return serverBuild;
  } catch (buildError) {
    const message = buildError instanceof Error ? buildError.message : String(buildError);
    lastServerBuildError = `${message} (path: ${serverBuildPath})`;
    console.error('Failed to load server build:', {
      path: serverBuildPath,
      message,
      stack: (buildError as Error)?.stack,
    });

    return undefined;
  }
}

// serve assets built by vite.
export async function serveAsset(req: Request, assetsPath: string): Promise<Response | undefined> {
  const url = new URL(req.url);

  let decodedPath: string;

  try {
    decodedPath = decodeURIComponent(url.pathname);
  } catch {
    return undefined;
  }

  const resolvedAssetsPath = path.resolve(assetsPath);
  const fullPath = path.resolve(resolvedAssetsPath, `.${decodedPath}`);
  const relative = path.relative(resolvedAssetsPath, fullPath);

  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    console.log('Path is outside assets directory');
    return undefined;
  }

  const stat = await fs.stat(fullPath).catch(() => undefined);

  if (!stat?.isFile()) {
    console.log('Not a file:', fullPath);
    return undefined;
  }

  // Match the app document's policy so Chromium can start workers from these assets.
  const headers = new Headers({ 'Cross-Origin-Embedder-Policy': 'credentialless' });
  const mimeType = mime.getType(fullPath);

  if (mimeType) {
    headers.set('Content-Type', mimeType);
  }

  console.log('Serving file with mime type:', mimeType);

  const body = createReadableStreamFromReadable(createReadStream(fullPath));

  return new Response(body, { headers });
}
