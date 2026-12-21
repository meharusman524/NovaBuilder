import { atom } from 'nanostores';
import { toast } from 'react-toastify';
import { logStore } from './logs';
import type { VercelConnectionState } from '~/types/vercel';

// Server-side Vercel credentials are resolved via /api/vercel-user and never bundled into client JS.
const storedConnection = typeof window !== 'undefined' ? localStorage.getItem('vercel_connection') : null;

let initialConnection: VercelConnectionState;

if (storedConnection) {
  try {
    initialConnection = JSON.parse(storedConnection) as VercelConnectionState;
  } catch (error) {
    console.error('Error parsing saved Vercel connection:', error);
    initialConnection = {
      user: null,
      token: '',
      stats: undefined,
    };
  }
} else {
  initialConnection = {
    user: null,
    token: '',
    stats: undefined,
  };
}

export const vercelConnection = atom<VercelConnectionState>(initialConnection);
export const isConnecting = atom<boolean>(false);
export const isFetchingStats = atom<boolean>(false);

export const updateVercelConnection = (updates: Partial<VercelConnectionState>) => {
  const currentState = vercelConnection.get();
  const newState = { ...currentState, ...updates };
  vercelConnection.set(newState);

  // Persist to localStorage
  if (typeof window !== 'undefined') {
    localStorage.setItem('vercel_connection', JSON.stringify(newState));
  }
};

// Auto-connect using server-side credentials via /api/vercel-user (never exposes env token to client JS)
export async function autoConnectVercel() {
  try {
    isConnecting.set(true);

    const response = await fetch('/api/vercel-user');

    if (!response.ok) {
      if (response.status === 401) {
        return { success: false, error: 'No Vercel token configured on server' };
      }

      throw new Error(`Vercel API error: ${response.status}`);
    }

    const userData = (await response.json()) as any;

    updateVercelConnection({
      user: userData.user || userData,
      token: '',
    });

    logStore.logInfo('Auto-connected to Vercel', {
      type: 'system',
      message: `Auto-connected to Vercel as ${userData.user?.username || userData.username}`,
    });

    const projectsResponse = await fetch('/api/vercel-user', {
      method: 'POST',
      body: new URLSearchParams({ action: 'get_projects' }),
    });

    if (projectsResponse.ok) {
      const projectsData = (await projectsResponse.json()) as { projects?: any[]; totalProjects?: number };
      const projects = projectsData.projects || [];
      updateVercelConnection({
        ...vercelConnection.get(),
        stats: {
          projects,
          totalProjects: projectsData.totalProjects ?? projects.length,
          lastUpdated: new Date().toISOString(),
        },
      });
    }

    return { success: true };
  } catch (error) {
    console.error('Failed to auto-connect to Vercel:', error instanceof Error ? error.message : 'Unknown error');
    logStore.logError(`Vercel auto-connection failed: ${error instanceof Error ? error.message : 'Unknown error'}`, {
      type: 'system',
      message: 'Vercel auto-connection failed',
    });

    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  } finally {
    isConnecting.set(false);
  }
}

export function initializeVercelConnection() {
  if (!vercelConnection.get().user && !vercelConnection.get().token) {
    void autoConnectVercel();
  }
}

export const fetchVercelStatsViaAPI = fetchVercelStats;

export async function fetchVercelStats(token: string) {
  try {
    isFetchingStats.set(true);

    const projectsResponse = await fetch('https://api.vercel.com/v9/projects', {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    });

    if (!projectsResponse.ok) {
      throw new Error(`Failed to fetch projects: ${projectsResponse.status}`);
    }

    const projectsData = (await projectsResponse.json()) as any;
    const projects = projectsData.projects || [];

    // Fetch latest deployment for each project
    const projectsWithDeployments = await Promise.all(
      projects.map(async (project: any) => {
        try {
          const deploymentsResponse = await fetch(
            `https://api.vercel.com/v6/deployments?projectId=${project.id}&limit=1`,
            {
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
              },
            },
          );

          if (deploymentsResponse.ok) {
            const deploymentsData = (await deploymentsResponse.json()) as any;
            return {
              ...project,
              latestDeployments: deploymentsData.deployments || [],
            };
          }

          return project;
        } catch (error) {
          console.error(`Error fetching deployments for project ${project.id}:`, error);
          return project;
        }
      }),
    );

    const currentState = vercelConnection.get();
    updateVercelConnection({
      ...currentState,
      stats: {
        projects: projectsWithDeployments,
        totalProjects: projectsWithDeployments.length,
        lastUpdated: new Date().toISOString(),
      },
    });
  } catch (error) {
    console.error('Vercel API Error:', error);
    logStore.logError('Failed to fetch Vercel stats', { error });
    toast.error('Failed to fetch Vercel statistics');
  } finally {
    isFetchingStats.set(false);
  }
}
