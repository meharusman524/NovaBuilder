import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import ElectronStore from 'electron-store';

function getOrCreateEncryptionKey(): string | undefined {
  try {
    const userDataDir = app.getPath('userData');
    fs.mkdirSync(userDataDir, { recursive: true });

    const keyPath = path.join(userDataDir, '.novabuilder-store-key');

    if (fs.existsSync(keyPath)) {
      const existing = fs.readFileSync(keyPath, 'utf8').trim();

      if (/^[a-f0-9]{64}$/.test(existing)) {
        return existing;
      }
    }

    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(keyPath, generated, { mode: 0o600, encoding: 'utf8' });

    return generated;
  } catch {
    return undefined;
  }
}

const encryptionKey = getOrCreateEncryptionKey();

function createStore(): ElectronStore<any> {
  try {
    return new ElectronStore<any>(encryptionKey ? { encryptionKey } : {});
  } catch {
    // Handle upgrades from legacy stores encrypted with a previous key without crashing startup.
    return new ElectronStore<any>(
      encryptionKey ? { encryptionKey, clearInvalidConfig: true } : { clearInvalidConfig: true },
    );
  }
}

export const store = createStore();
