/// <reference types="vite/client" />
import path from 'node:path';
import electron, { app, BrowserWindow, ipcMain, session } from 'electron';
import log from 'electron-log';
import * as pkg from '../../package.json';
import { setupMenu } from './ui/menu';
import { createWindow } from './ui/window';
import { setupAutoUpdater } from './utils/auto-update';
import { isDev, DEFAULT_PORT } from './utils/constants';
import { initCookies } from './utils/cookie';
import { setupDesktopRuntime } from './utils/desktopRuntime';
import { registerHttpProtocol } from './utils/http-protocol';
import { setupImageEngine } from './utils/imageEngine';
import { reloadOnChange } from './utils/reload';
import { loadServerBuild } from './utils/serve';
import { initViteServer, viteServer } from './utils/vite-server';

Object.assign(console, log.functions);
app.setName('NovaBuilder');

if (process.platform === 'win32') {
  app.setAppUserModelId('com.novabuilder.app');
}

console.log('main: isDev:', isDev);
console.log('NODE_ENV:', global.process.env.NODE_ENV);
console.log('isPackaged:', app.isPackaged);

// Log unhandled errors
process.on('uncaughtException', async (error) => {
  console.log('Uncaught Exception:', error);
});

process.on('unhandledRejection', async (error) => {
  console.log('Unhandled Rejection:', error);
});

(() => {
  const root = global.process.env.APP_PATH_ROOT ?? import.meta.env.VITE_APP_PATH_ROOT;

  if (root === undefined) {
    console.log('no given APP_PATH_ROOT or VITE_APP_PATH_ROOT. default path is used.');
    return;
  }

  if (!path.isAbsolute(root)) {
    console.log('APP_PATH_ROOT must be absolute path.');
    global.process.exit(1);
  }

  console.log(`APP_PATH_ROOT: ${root}`);

  const subdirName = pkg.name;

  for (const [key, val] of [
    ['appData', ''],
    ['userData', subdirName],
    ['sessionData', subdirName],
  ] as const) {
    app.setPath(key, path.join(root, val));
  }

  app.setAppLogsPath(path.join(root, subdirName, 'Logs'));
})();

console.log('appPath:', app.getAppPath());

const keys: Parameters<typeof app.getPath>[number][] = ['home', 'appData', 'userData', 'sessionData', 'logs', 'temp'];
keys.forEach((key) => console.log(`${key}:`, app.getPath(key)));
console.log('start whenReady');

function isTrustedOrigin(rawUrl: string | undefined, trustedOrigin: string): boolean {
  if (!rawUrl) {
    return false;
  }

  try {
    return new URL(rawUrl).origin === trustedOrigin;
  } catch {
    return false;
  }
}

declare global {
  // eslint-disable-next-line @typescript-eslint/naming-convention
  var __electron__: typeof electron;
}

(async () => {
  await app.whenReady();
  console.log('App is ready');

  // Load any existing cookies from ElectronStore, set as cookie
  await initCookies();

  const serverBuild = await loadServerBuild();

  registerHttpProtocol(serverBuild);

  const rendererURL = await (isDev
    ? (async () => {
        await initViteServer();

        if (!viteServer) {
          throw new Error('Vite server is not initialized');
        }

        const listen = await viteServer.listen();
        global.__electron__ = electron;
        viteServer.printUrls();

        return `http://localhost:${listen.config.server.port}`;
      })()
    : `http://localhost:${DEFAULT_PORT}`);

  const trustedOrigin = new URL(rendererURL).origin;

  // Restrict microphone/media permissions strictly to the trusted application origin
  session.defaultSession.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
    if (permission !== 'media') {
      return false;
    }

    const originCandidate = requestingOrigin || webContents?.getURL();

    return isTrustedOrigin(originCandidate, trustedOrigin);
  });

  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    if (permission !== 'media') {
      callback(false);
      return;
    }

    const originCandidate = details?.requestingUrl || webContents?.getURL();
    callback(isTrustedOrigin(originCandidate, trustedOrigin));
  });

  console.log('Using renderer URL:', rendererURL);

  const win = await createWindow(rendererURL);

  app.on('activate', async () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      await createWindow(rendererURL);
    }
  });

  console.log('end whenReady');

  return { win, trustedOrigin };
})()
  .then(({ win, trustedOrigin }) => {
    let count = 0;

    const pingTimer = setInterval(() => {
      if (win.isDestroyed() || win.webContents.isDestroyed()) {
        clearInterval(pingTimer);
        return;
      }

      win.webContents.send('ping', `hello from main! ${count++}`);
    }, 60 * 1000);

    win.on('closed', () => {
      clearInterval(pingTimer);
    });

    ipcMain.removeHandler('ipcTest');
    ipcMain.handle('ipcTest', (event, ...args) => {
      const senderUrl = event.senderFrame?.url || event.sender.getURL();

      if (!isTrustedOrigin(senderUrl, trustedOrigin)) {
        throw new Error('Unauthorized IPC sender');
      }

      console.log('ipc: renderer -> main', { argCount: args.length });
    });

    return { win, trustedOrigin };
  })
  .then(({ win, trustedOrigin }) => {
    setupImageEngine(win, trustedOrigin);
    setupDesktopRuntime(win, trustedOrigin);
    void setupAutoUpdater(win, trustedOrigin);

    return setupMenu(win);
  });

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

if (isDev) {
  reloadOnChange();
}
