import path from 'node:path';
import { app, BrowserWindow, shell } from 'electron';
import { isDev } from '../utils/constants';
import { store } from '../utils/store';

function getOrigin(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

function isAllowedExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

export function createWindow(rendererURL: string) {
  const allowedOrigin = getOrigin(rendererURL);
  console.log('Creating window with URL:', rendererURL);

  const bounds = store.get('bounds');
  console.log('restored bounds:', bounds);

  // preload path
  const preloadPath = path.join(isDev ? process.cwd() : app.getAppPath(), 'build', 'electron', 'preload', 'index.cjs');

  const iconPath = path.join(
    isDev ? process.cwd() : app.getAppPath(),
    'assets',
    'icons',
    process.platform === 'win32' ? 'icon.ico' : 'icon.png',
  );

  const isMac = process.platform === 'darwin';

  const win = new BrowserWindow({
    title: 'NovaBuilder',
    icon: iconPath,
    backgroundColor: '#0b0918',
    ...{
      width: 1200,
      height: 800,
      ...bounds,
    },
    ...(isMac
      ? {
          vibrancy: 'under-window' as const,
          visualEffectState: 'active' as const,
        }
      : {}),
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  // Prevent untrusted popups; open safe external HTTP(S)/mailto links in the system browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    const targetOrigin = getOrigin(url);

    if (allowedOrigin && targetOrigin === allowedOrigin) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          webPreferences: {
            preload: preloadPath,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            webSecurity: true,
            allowRunningInsecureContent: false,
          },
        },
      };
    }

    if (isAllowedExternalUrl(url)) {
      void shell.openExternal(url).catch((err) => {
        console.warn('Failed to open external URL:', err instanceof Error ? err.message : String(err));
      });
    }

    return { action: 'deny' };
  });

  // Prevent top-level navigation away from the trusted application origin.
  win.webContents.on('will-navigate', (event, targetUrl) => {
    const targetOrigin = getOrigin(targetUrl);

    if (!allowedOrigin || targetOrigin !== allowedOrigin) {
      event.preventDefault();

      if (isAllowedExternalUrl(targetUrl)) {
        void shell.openExternal(targetUrl).catch((err) => {
          console.warn('Failed to open external URL:', err instanceof Error ? err.message : String(err));
        });
      }
    }
  });

  console.log('Window created, loading URL...');
  win.loadURL(rendererURL).catch((err) => {
    console.log('Failed to load URL:', err);
  });

  win.webContents.on('did-fail-load', (_, errorCode, errorDescription) => {
    console.log('Failed to load:', errorCode, errorDescription);
  });

  win.webContents.on('did-finish-load', () => {
    console.log('Window finished loading');
  });

  // Open devtools in development
  if (isDev) {
    win.webContents.openDevTools();
  }

  const boundsListener = () => {
    if (win.isDestroyed()) {
      return;
    }

    const nextBounds = win.getBounds();
    store.set('bounds', nextBounds);
  };
  win.on('moved', boundsListener);
  win.on('resized', boundsListener);
  win.on('closed', () => {
    win.removeListener('moved', boundsListener);
    win.removeListener('resized', boundsListener);
  });

  return win;
}
