import type { ActionFunctionArgs } from 'react-router';
import { withSecurity } from '~/lib/security';

async function supabaseVariablesAction({ request }: ActionFunctionArgs) {
  try {
    const body = (await request.json()) as { projectId?: unknown; token?: unknown };
    const projectId = typeof body.projectId === 'string' ? body.projectId.trim() : '';
    const token = typeof body.token === 'string' ? body.token.trim() : '';

    if (!projectId || !token) {
      return Response.json({ error: 'Project ID and token are required' }, { status: 400 });
    }

    if (!/^[A-Za-z0-9-]+$/.test(projectId)) {
      return Response.json({ error: 'Invalid Project ID' }, { status: 400 });
    }

    const response = await fetch(`https://api.supabase.com/v1/projects/${encodeURIComponent(projectId)}/api-keys`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    });

    if (!response.ok) {
      return Response.json({ error: `Failed to fetch API keys: ${response.statusText}` }, { status: response.status });
    }

    const apiKeys = await response.json();

    return Response.json({ apiKeys });
  } catch (error) {
    console.error('Error fetching project API keys:', error);
    return Response.json({ error: error instanceof Error ? error.message : 'Unknown error occurred' }, { status: 500 });
  }
}

export const action = withSecurity(supabaseVariablesAction, {
  rateLimit: true,
  allowedMethods: ['POST'],
});
