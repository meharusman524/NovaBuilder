import { atom } from 'nanostores';
import { toast } from 'react-toastify';
import { logStore } from './logs';
import { fetchNetlify } from '~/lib/services/netlifyApi';
import type { NetlifyConnection, NetlifyConnectionState, NetlifyUser } from '~/types/netlify';

// Initialize with stored connection (server-side env tokens are resolved via /api/netlify-user, never client JS).
const storedConnection = typeof window !== 'undefined' ? localStorage.getItem('netlify_connection') : null;

function loadInitialNetlifyConnection(): NetlifyConnectionState {
  if (storedConnection) {
    try {
      return JSON.parse(storedConnection) as NetlifyConnectionState;
    } catch {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('netlify_connection');
      }
    }
  }

  return {
    user: null,
    token: '',
    stats: undefined,
  };
}

const initialConnection: NetlifyConnectionState = loadInitialNetlifyConnection();

export const netlifyConnection = atom<NetlifyConnectionState>(initialConnection);
export const isConnecting = atom<boolean>(false);
export const isFetchingStats = atom<boolean>(false);

// Function to initialize Netlify connection via server-side API (no secret bundled into client JS)
export async function initializeNetlifyConnection() {
  const currentState = netlifyConnection.get();

  if (currentState.user) {
    return;
  }

  try {
    isConnecting.set(true);

    const response = await fetch('/api/netlify-user');

    if (!response.ok) {
      return;
    }

    const userData = await response.json();

    const connectionData: Partial<NetlifyConnection> = {
      user: userData as NetlifyUser,
      token: '',
    };

    updateNetlifyConnection(connectionData);

    const sitesResponse = await fetch('/api/netlify-user', {
      method: 'POST',
      body: new URLSearchParams({ action: 'get_sites' }),
    });

    if (sitesResponse.ok) {
      const sitesData = (await sitesResponse.json()) as { sites?: any[]; totalSites?: number };
      const sites = sitesData.sites || [];
      updateNetlifyConnection({
        ...netlifyConnection.get(),
        stats: {
          sites,
          totalSites: sitesData.totalSites ?? sites.length,
          lastUpdated: new Date().toISOString(),
        },
      });
    }
  } catch (error) {
    console.error('Error initializing Netlify connection:', error);
    logStore.logError('Failed to initialize Netlify connection', { error });
  } finally {
    isConnecting.set(false);
  }
}

export const updateNetlifyConnection = (updates: Partial<NetlifyConnectionState>) => {
  const currentState = netlifyConnection.get();
  const newState = { ...currentState, ...updates };
  netlifyConnection.set(newState);

  // Persist to localStorage
  if (typeof window !== 'undefined') {
    localStorage.setItem('netlify_connection', JSON.stringify(newState));
  }
};

export async function fetchNetlifyStats(token: string) {
  try {
    isFetchingStats.set(true);

    const sitesResponse = await fetchNetlify(token, '/sites', {
      headers: { 'Content-Type': 'application/json' },
    });

    if (!sitesResponse.ok) {
      throw new Error(`Failed to fetch sites: ${sitesResponse.status}`);
    }

    const sites = (await sitesResponse.json()) as any;

    const currentState = netlifyConnection.get();
    updateNetlifyConnection({
      ...currentState,
      stats: {
        sites,
        totalSites: sites.length,
        lastUpdated: new Date().toISOString(),
      },
    });
  } catch (error) {
    console.error('Netlify API Error:', error);
    logStore.logError('Failed to fetch Netlify stats', { error });
    toast.error('Failed to fetch Netlify statistics');
  } finally {
    isFetchingStats.set(false);
  }
}

// Export alias for consistency with other stores
export const fetchNetlifyStatsViaAPI = fetchNetlifyStats;
