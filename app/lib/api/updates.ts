export interface UpdateCheckResult {
  available: boolean;
  version: string;
  releaseNotes?: string;
  error?: {
    type: 'rate_limit' | 'network' | 'auth' | 'unknown';
    message: string;
  };
}

interface PackageJson {
  version: string;
  name: string;
  [key: string]: unknown;
}

function compareVersions(v1: string, v2: string): number {
  // Remove 'v' prefix if present
  const version1 = v1.replace(/^v/, '');
  const version2 = v2.replace(/^v/, '');

  const parts1 = version1.split('.').map(Number);
  const parts2 = version2.split('.').map(Number);

  for (let i = 0; i < Math.max(parts1.length, parts2.length); i++) {
    const part1 = parts1[i] || 0;
    const part2 = parts2[i] || 0;

    if (part1 !== part2) {
      return part1 - part2;
    }
  }

  return 0;
}

export const checkForUpdates = async (): Promise<UpdateCheckResult> => {
  try {
    let currentVersion = typeof __APP_VERSION === 'string' && __APP_VERSION.trim() ? __APP_VERSION.trim() : '';

    if (!currentVersion) {
      // Get the current version from local package.json
      const packageResponse = await fetch('/package.json');

      if (!packageResponse.ok) {
        throw new Error('Failed to fetch local package.json');
      }

      const packageData = (await packageResponse.json()) as PackageJson;

      if (!packageData.version || typeof packageData.version !== 'string') {
        throw new Error('Invalid package.json format: missing or invalid version');
      }

      currentVersion = packageData.version;
    }

    /*
     * Get the latest version from GitHub's main branch package.json
     * Using raw.githubusercontent.com which doesn't require authentication
     */
    const latestPackageResponse = await fetch(
      'https://raw.githubusercontent.com/meharusman524/NovaBuilder/main/package.json',
    );

    if (!latestPackageResponse.ok) {
      throw new Error(`Failed to fetch latest package.json: ${latestPackageResponse.status}`);
    }

    const latestPackageData = (await latestPackageResponse.json()) as PackageJson;

    if (!latestPackageData.version || typeof latestPackageData.version !== 'string') {
      throw new Error('Invalid remote package.json format: missing or invalid version');
    }

    const latestVersion = latestPackageData.version;

    // Compare versions semantically
    const hasUpdate = compareVersions(latestVersion, currentVersion) > 0;

    return {
      available: hasUpdate,
      version: latestVersion,
      releaseNotes: hasUpdate ? 'Update available. Check GitHub for release notes.' : undefined,
    };
  } catch (error) {
    console.error('Error checking for updates:', error);

    // Determine error type
    const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';

    const isNetworkError =
      errorMessage.toLowerCase().includes('network') || errorMessage.toLowerCase().includes('fetch');

    return {
      available: false,
      version: 'unknown',
      error: {
        type: isNetworkError ? 'network' : 'unknown',
        message: `Failed to check for updates: ${errorMessage}`,
      },
    };
  }
};

export const acknowledgeUpdate = async (version: string): Promise<void> => {
  // Store the acknowledged version in localStorage
  try {
    localStorage.setItem('last_acknowledged_update', version);
  } catch (error) {
    console.error('Failed to store acknowledged version:', error);
  }
};

export type AppUpdaterState =
  'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'not-available' | 'error';

export interface AppUpdaterSnapshot {
  status: AppUpdaterState;
  currentVersion: string;
  latestVersion?: string;
  releaseNotes?: string;
  progress?: number;
  bytesPerSecond?: number;
  transferred?: number;
  total?: number;
  error?: string;
  checkedAt?: string;
}

export interface AppUpdaterBridge {
  getStatus: () => Promise<AppUpdaterSnapshot>;
  checkForUpdates: () => Promise<AppUpdaterSnapshot>;
  downloadUpdate: () => Promise<AppUpdaterSnapshot>;
  quitAndInstall: () => Promise<{ ok: boolean; error?: string }>;
  onStatusChange: (cb: (snapshot: AppUpdaterSnapshot) => void) => () => void;
}

export const GITHUB_RELEASES_LATEST_URL = 'https://github.com/meharusman524/NovaBuilder/releases/latest';

export const UPDATE_POSTPONE_STORAGE_KEY = 'novabuilder.update.postponed';
export const UPDATE_POSTPONE_DURATION_MS = 24 * 60 * 60 * 1000;

interface PostponedRecord {
  version: string;
  until: number;
}

export function getElectronUpdaterBridge(): AppUpdaterBridge | undefined {
  if (typeof window === 'undefined') {
    return undefined;
  }

  return (window as Window & { appUpdater?: AppUpdaterBridge }).appUpdater;
}

export function isUpdatePostponed(version: string, now = Date.now()): boolean {
  if (typeof window === 'undefined' || !version) {
    return false;
  }

  try {
    const raw = window.localStorage.getItem(UPDATE_POSTPONE_STORAGE_KEY);

    if (!raw) {
      return false;
    }

    const parsed = JSON.parse(raw) as Partial<PostponedRecord>;

    return parsed.version === version && typeof parsed.until === 'number' && parsed.until > now;
  } catch {
    return false;
  }
}

export function postponeUpdate(version: string, durationMs = UPDATE_POSTPONE_DURATION_MS, now = Date.now()): void {
  if (typeof window === 'undefined' || !version) {
    return;
  }

  try {
    const record: PostponedRecord = { version, until: now + durationMs };
    window.localStorage.setItem(UPDATE_POSTPONE_STORAGE_KEY, JSON.stringify(record));
    window.localStorage.setItem('last_acknowledged_update', version);
  } catch {
    // Ignore storage quota/access errors.
  }
}

export function clearPostponedUpdate(): void {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    window.localStorage.removeItem(UPDATE_POSTPONE_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}
