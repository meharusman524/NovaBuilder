import { useStore } from '@nanostores/react';
import { motion } from 'framer-motion';
import React, { useState, useEffect, useMemo } from 'react';
import { toast } from 'react-toastify';
import { ServiceConnectionCard } from '~/components/@settings/shared/ServiceConnectionCard';
import { ServiceResourceList } from '~/components/@settings/shared/ServiceResourceList';
import { ServiceStatsPanel } from '~/components/@settings/shared/ServiceStatsPanel';
import { Badge } from '~/components/ui/Badge';
import { Button } from '~/components/ui/Button';
import {
  generateFirestoreIndexesJson,
  generateFirestoreSecurityRules,
  generateSupabaseSchemaSql,
  type FirestoreCollectionSpec,
  type SupabaseColumnSpec,
} from '~/lib/database/assistants';
import { useConnectionTest } from '~/lib/hooks/useConnectionTest';
import {
  supabaseConnection,
  updateSupabaseConnection,
  initializeSupabaseConnection,
  isConnecting as supabaseConnecting,
  isFetchingStats,
  fetchSupabaseStats,
  fetchProjectApiKeys,
  type SupabaseProject,
} from '~/lib/stores/supabase';
import { workbenchStore } from '~/lib/stores/workbench';

// Supabase logo SVG component
const SupabaseLogo = () => (
  <svg viewBox="0 0 109 113" className="w-5 h-5">
    <path
      fill="currentColor"
      d="M63.7076 110.284C60.8481 113.885 55.0502 111.912 54.9813 107.314L53.9738 40.0627L99.1935 40.0627C107.384 40.0627 111.952 49.5228 106.859 55.9374L63.7076 110.284Z"
    />
    <path
      fillOpacity="0.2"
      fill="currentColor"
      d="M63.7076 110.284C60.8481 113.885 55.0502 111.912 54.9813 107.314L53.9738 40.0627L99.1935 40.0627C107.384 40.0627 111.952 49.5228 106.859 55.9374L63.7076 110.284Z"
    />
    <path
      fill="currentColor"
      d="M45.317 2.07103C48.1765 -1.53037 53.9745 0.442937 54.0434 5.041L54.4849 72.2922H9.83113C1.64038 72.2922 -2.92775 62.8321 2.1655 56.4175L45.317 2.07103Z"
    />
  </svg>
);

function requestSupabaseAccount(token: string) {
  return fetch('/api/supabase', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ token }),
  });
}

export default function SupabaseTab() {
  const connection = useStore(supabaseConnection);
  const isConnecting = useStore(supabaseConnecting);
  const isLoadingStats = useStore(isFetchingStats);

  // Local state for UI
  const [isStatsExpanded, setIsStatsExpanded] = useState(true);
  const [isProjectsExpanded, setIsProjectsExpanded] = useState(true);
  const [tokenInput, setTokenInput] = useState('');
  const [assistantTab, setAssistantTab] = useState<'supabase' | 'firebase'>('supabase');
  const [tableName, setTableName] = useState('projects');
  const [ownerColumn, setOwnerColumn] = useState('user_id');
  const [enableRls, setEnableRls] = useState(true);
  const [allowPublicRead, setAllowPublicRead] = useState(false);
  const [columnsInput, setColumnsInput] = useState('title:text, description:text, is_published:boolean');
  const [firestoreCollection, setFirestoreCollection] = useState('projects');

  const [firestoreAccessMode, setFirestoreAccessMode] = useState<FirestoreCollectionSpec['accessMode']>('owner-only');

  const [firestoreOwnerField, setFirestoreOwnerField] = useState('userId');
  const [isApplyingAssistant, setIsApplyingAssistant] = useState(false);

  const generatedSql = useMemo(() => {
    const parsedColumns: SupabaseColumnSpec[] = columnsInput
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean)
      .map((entry) => {
        const [rawName, rawType] = entry.split(':').map((s) => s.trim());
        const validTypes: SupabaseColumnSpec['type'][] = ['uuid', 'text', 'integer', 'boolean', 'timestamptz', 'jsonb'];

        const colType = validTypes.includes(rawType as SupabaseColumnSpec['type'])
          ? (rawType as SupabaseColumnSpec['type'])
          : 'text';

        return { name: rawName || 'field', type: colType };
      });

    return generateSupabaseSchemaSql({
      tableName,
      ownerColumn,
      enableRls,
      allowPublicRead,
      columns: parsedColumns,
    });
  }, [tableName, ownerColumn, enableRls, allowPublicRead, columnsInput]);

  const generatedFirestoreRules = useMemo(
    () =>
      generateFirestoreSecurityRules([
        {
          collectionName: firestoreCollection,
          accessMode: firestoreAccessMode,
          ownerField: firestoreOwnerField,
        },
      ]),
    [firestoreCollection, firestoreAccessMode, firestoreOwnerField],
  );

  const handleWriteSupabaseMigrationToWorkspace = async () => {
    setIsApplyingAssistant(true);

    try {
      const cleanName =
        tableName
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9_]/g, '_') || 'schema';

      const targetPath = `/home/project/supabase/migrations/${Date.now()}_${cleanName}.sql`;
      await workbenchStore.createCheckpoint(`Before Supabase migration (${cleanName})`, 'manual');
      await workbenchStore.saveFileContent(targetPath, generatedSql);
      toast.success(`Wrote migration to supabase/migrations/${cleanName}.sql`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to write migration file');
    } finally {
      setIsApplyingAssistant(false);
    }
  };

  const handleRunSupabaseMigration = async () => {
    if (!connection.token || !connection.selectedProjectId) {
      toast.error('Connect to Supabase and select a project first');
      return;
    }

    setIsApplyingAssistant(true);

    try {
      const response = await fetch('/api/supabase/query', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${connection.token}`,
        },
        body: JSON.stringify({
          projectId: connection.selectedProjectId,
          query: generatedSql,
        }),
      });

      if (!response.ok) {
        const data = (await response.json()) as { error?: { message?: string } };
        throw new Error(data.error?.message || `Failed (${response.status})`);
      }

      toast.success(`Applied migration to Supabase project "${connection.selectedProjectId}"`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to execute Supabase migration');
    } finally {
      setIsApplyingAssistant(false);
    }
  };

  const handleWriteFirebaseRulesToWorkspace = async () => {
    setIsApplyingAssistant(true);

    try {
      await workbenchStore.createCheckpoint('Before Firebase rules update', 'manual');
      await workbenchStore.saveFileContent('/home/project/firestore.rules', generatedFirestoreRules);
      await workbenchStore.saveFileContent('/home/project/firestore.indexes.json', generateFirestoreIndexesJson());
      toast.success('Wrote firestore.rules and firestore.indexes.json to workspace');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to write Firebase rules');
    } finally {
      setIsApplyingAssistant(false);
    }
  };

  // Service-specific connection logic
  const handleConnect = async (): Promise<void> => {
    if (!tokenInput.trim()) {
      toast.error('Please provide a valid Supabase token');
      return;
    }

    try {
      // Fetch user and stats via API
      const response = await requestSupabaseAccount(tokenInput);

      if (!response.ok) {
        throw new Error(`Connection failed: ${response.status}`);
      }

      const data = (await response.json()) as any;

      // Update connection
      updateSupabaseConnection({
        user: data.user,
        token: tokenInput,
        stats: data.stats,
      });

      toast.success(`Connected to Supabase as ${data.user.email}`);
      setTokenInput(''); // Clear input after successful connection
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to connect to Supabase';
      toast.error(errorMessage);
      throw error;
    }
  };

  const handleDisconnect = async (): Promise<void> => {
    updateSupabaseConnection({
      user: null,
      token: '',
      stats: undefined,
      selectedProjectId: '',
      project: undefined,
      credentials: undefined,
    });

    // Clear localStorage
    if (typeof window !== 'undefined') {
      localStorage.removeItem('supabase_connection');
      localStorage.removeItem('supabaseCredentials');
    }

    toast.success('Disconnected from Supabase');
  };

  const handleRefreshStats = async (): Promise<void> => {
    if (!connection.token) {
      throw new Error('No connection available');
    }

    await fetchSupabaseStats(connection.token);
    toast.success('Supabase stats refreshed');
  };

  const { testResult: connectionTest, testConnection: handleTestConnection } = useConnectionTest({
    canTest: !!connection.token,
    request: () => requestSupabaseAccount(connection.token),
  });

  const handleProjectSelect = async (projectId: string) => {
    if (!connection.token) {
      toast.error('Not connected to Supabase');
      return;
    }

    try {
      // Fetch API keys for the project
      const result = await fetchProjectApiKeys(projectId, connection.token);

      if (result) {
        updateSupabaseConnection({
          selectedProjectId: projectId,
          credentials: {
            anonKey: result.anonKey,
            supabaseUrl: result.supabaseUrl,
          },
        });
        toast.success('Project credentials fetched successfully');
      }
    } catch {
      toast.error('Failed to fetch project credentials');
    }
  };

  // Initialize on mount
  useEffect(() => {
    initializeSupabaseConnection();
  }, []);

  // Prepare stats for display
  const stats = useMemo(() => {
    if (!connection.stats) {
      return [];
    }

    return [
      {
        label: 'Total Projects',
        value: connection.stats.totalProjects || 0,
        icon: 'i-ph:database',
      },
      {
        label: 'Selected Project',
        value: connection.selectedProjectId ? '1' : '0',
        icon: 'i-ph:check-circle',
      },
    ];
  }, [connection.stats, connection.selectedProjectId]);

  // Prepare projects for resource list
  const projectResources = useMemo(() => {
    if (!connection.stats?.projects) {
      return [];
    }

    return connection.stats.projects.map((project: SupabaseProject) => ({
      id: project.id,
      name: project.name,
      description: `Region: ${project.region} • Status: ${project.status}`,
      status: project.status,
      statusVariant: (project.status === 'active' ? 'success' : 'default') as 'default' | 'success',
      updatedAt: project.created_at,
      metadata: project,
    }));
  }, [connection.stats?.projects]);

  // Define actions for projects
  const projectActions = useMemo(
    () => [
      {
        name: 'Select Project',
        icon: 'i-ph:check-circle',
        permissionId: 'select_project',
        action: async (resource: (typeof projectResources)[0]) => {
          await handleProjectSelect(resource.id);
        },
      },
      {
        name: 'View Dashboard',
        icon: 'i-ph:eye',
        permissionId: 'view_dashboard',
        action: async (resource: (typeof projectResources)[0]) => {
          window.open(`https://supabase.com/dashboard/project/${resource.id}`, '_blank');
        },
      },
    ],
    [connection.token],
  );

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <motion.div
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex items-center justify-between"
      >
        <div>
          <h2 className="text-lg font-medium text-bolt-elements-textPrimary">Supabase Integration</h2>
        </div>
        <div className="flex items-center gap-2">
          <SupabaseLogo />
        </div>
      </motion.div>

      <p className="text-sm text-bolt-elements-textSecondary">
        Connect your Supabase account to manage your projects and databases directly from NovaBuilder
      </p>

      {/* Connection Card */}
      <ServiceConnectionCard
        serviceName="Supabase"
        serviceIcon={<SupabaseLogo />}
        user={
          connection.user
            ? {
                email: connection.user.email,
              }
            : undefined
        }
        isConnected={!!connection.user}
        isConnecting={isConnecting}
        tokenValue={tokenInput}
        onTokenChange={setTokenInput}
        onConnect={handleConnect}
        onDisconnect={handleDisconnect}
        onTestConnection={handleTestConnection}
        connectionTest={connectionTest}
        tokenPlaceholder="Enter your Supabase Access Token"
        description="Generate a token from your Supabase account settings"
      />

      {/* Selected Project Credentials */}
      {connection.user && connection.credentials && connection.selectedProjectId && (
        <div className="border border-bolt-elements-borderColor rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium text-bolt-elements-textPrimary">Project Credentials</h3>
            <Badge variant="success">Connected</Badge>
          </div>

          <div className="space-y-2 text-sm">
            <div>
              <label className="text-bolt-elements-textSecondary">Project ID:</label>
              <p className="text-bolt-elements-textPrimary font-mono">{connection.selectedProjectId}</p>
            </div>
            {connection.credentials.supabaseUrl && (
              <div>
                <label className="text-bolt-elements-textSecondary">Supabase URL:</label>
                <p className="text-bolt-elements-textPrimary font-mono text-xs break-all">
                  {connection.credentials.supabaseUrl}
                </p>
              </div>
            )}
            {connection.credentials.anonKey && (
              <div>
                <label className="text-bolt-elements-textSecondary">Anon Key:</label>
                <p className="text-bolt-elements-textPrimary font-mono text-xs break-all">
                  {connection.credentials.anonKey.substring(0, 20)}...
                </p>
              </div>
            )}
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              updateSupabaseConnection({
                selectedProjectId: '',
                credentials: undefined,
              });
              toast.success('Project deselected');
            }}
          >
            Deselect Project
          </Button>
        </div>
      )}

      {/* Stats Panel */}
      {connection.user && connection.stats && (
        <ServiceStatsPanel
          title="Statistics"
          stats={stats}
          lastUpdated={connection.stats.lastUpdated}
          isExpanded={isStatsExpanded}
          onToggle={() => setIsStatsExpanded(!isStatsExpanded)}
          isLoading={isLoadingStats}
        />
      )}

      {/* Projects List */}
      {connection.user && projectResources.length > 0 && (
        <ServiceResourceList
          title="Projects"
          resources={projectResources}
          actions={projectActions}
          isExpanded={isProjectsExpanded}
          onToggle={() => setIsProjectsExpanded(!isProjectsExpanded)}
          emptyMessage="No projects found"
          permissionEnabled={() => true}
        />
      )}

      {/* Empty State */}
      {connection.user && (!connection.stats || projectResources.length === 0) && !isLoadingStats && (
        <div className="text-center py-12">
          <div className="i-ph:database w-12 h-12 mx-auto mb-4 text-bolt-elements-textTertiary" />
          <p className="text-bolt-elements-textSecondary">No projects found in your Supabase account</p>
          <Button variant="secondary" onClick={handleRefreshStats} className="mt-4">
            Refresh Stats
          </Button>
        </div>
      )}

      {/* Guided Database & Security Rules Assistant */}
      <div className="border border-bolt-elements-borderColor rounded-lg p-4 space-y-4 bg-bolt-elements-background-depth-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-medium text-bolt-elements-textPrimary">
              Guided Schema &amp; Security Rules Assistant
            </h3>
            <p className="text-xs text-bolt-elements-textSecondary">
              Generate RLS-protected Supabase SQL migrations or owner-scoped Firebase Firestore rules and save directly
              to your workspace.
            </p>
          </div>
          <div className="flex gap-1.5">
            <Button
              variant={assistantTab === 'supabase' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setAssistantTab('supabase')}
            >
              Supabase SQL &amp; RLS
            </Button>
            <Button
              variant={assistantTab === 'firebase' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setAssistantTab('firebase')}
            >
              Firebase Firestore Rules
            </Button>
          </div>
        </div>

        {assistantTab === 'supabase' ? (
          <div className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="text-xs text-bolt-elements-textSecondary space-y-1 block">
                <span>Table Name</span>
                <input
                  value={tableName}
                  onChange={(e) => setTableName(e.target.value)}
                  className="w-full rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-2.5 py-1.5 text-sm text-bolt-elements-textPrimary"
                />
              </label>
              <label className="text-xs text-bolt-elements-textSecondary space-y-1 block">
                <span>Owner Auth Column</span>
                <input
                  value={ownerColumn}
                  onChange={(e) => setOwnerColumn(e.target.value)}
                  className="w-full rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-2.5 py-1.5 text-sm text-bolt-elements-textPrimary"
                />
              </label>
            </div>
            <label className="text-xs text-bolt-elements-textSecondary space-y-1 block">
              <span>Columns (name:type comma-separated — uuid, text, integer, boolean, timestamptz, jsonb)</span>
              <input
                value={columnsInput}
                onChange={(e) => setColumnsInput(e.target.value)}
                className="w-full rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-2.5 py-1.5 text-sm font-mono text-bolt-elements-textPrimary"
              />
            </label>
            <div className="flex flex-wrap gap-4 text-xs text-bolt-elements-textPrimary">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={enableRls} onChange={(e) => setEnableRls(e.target.checked)} />
                <span>Enable Row Level Security (RLS)</span>
              </label>
              {enableRls && (
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowPublicRead}
                    onChange={(e) => setAllowPublicRead(e.target.checked)}
                  />
                  <span>Allow public SELECT access</span>
                </label>
              )}
            </div>
            <pre className="max-h-48 overflow-auto rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-3 font-mono text-xs text-bolt-elements-textSecondary">
              {generatedSql}
            </pre>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={isApplyingAssistant}
                onClick={() => void handleWriteSupabaseMigrationToWorkspace()}
              >
                Write Migration to Workspace
              </Button>
              <Button
                variant="default"
                size="sm"
                disabled={isApplyingAssistant || !connection.token || !connection.selectedProjectId}
                onClick={() => void handleRunSupabaseMigration()}
              >
                Apply to Selected Supabase Project
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <label className="text-xs text-bolt-elements-textSecondary space-y-1 block">
                <span>Collection Name</span>
                <input
                  value={firestoreCollection}
                  onChange={(e) => setFirestoreCollection(e.target.value)}
                  className="w-full rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-2.5 py-1.5 text-sm text-bolt-elements-textPrimary"
                />
              </label>
              <label className="text-xs text-bolt-elements-textSecondary space-y-1 block">
                <span>Owner UID Field</span>
                <input
                  value={firestoreOwnerField}
                  onChange={(e) => setFirestoreOwnerField(e.target.value)}
                  className="w-full rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-2.5 py-1.5 text-sm text-bolt-elements-textPrimary"
                />
              </label>
              <label className="text-xs text-bolt-elements-textSecondary space-y-1 block">
                <span>Access Policy</span>
                <select
                  value={firestoreAccessMode}
                  onChange={(e) => setFirestoreAccessMode(e.target.value as FirestoreCollectionSpec['accessMode'])}
                  className="w-full rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-2.5 py-1.5 text-sm text-bolt-elements-textPrimary"
                >
                  <option value="owner-only">Owner read/write only</option>
                  <option value="authenticated-read-owner-write">Authenticated read, owner write</option>
                  <option value="public-read-owner-write">Public read, owner write</option>
                </select>
              </label>
            </div>
            <pre className="max-h-48 overflow-auto rounded-md border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-3 font-mono text-xs text-bolt-elements-textSecondary">
              {generatedFirestoreRules}
            </pre>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={isApplyingAssistant}
                onClick={() => void handleWriteFirebaseRulesToWorkspace()}
              >
                Write firestore.rules &amp; Indexes to Workspace
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
