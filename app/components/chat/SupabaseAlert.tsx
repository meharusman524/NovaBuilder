import { useStore } from '@nanostores/react';
import { AnimatePresence, motion } from 'framer-motion';
import { useMemo, useState } from 'react';
import { ConfirmationDialog } from '~/components/ui/Dialog';
import { analyzeSupabaseSql } from '~/lib/database/assistants';
import { supabaseConnection } from '~/lib/stores/supabase';
import type { SupabaseAlert } from '~/types/actions';
import { classNames } from '~/utils/classNames';

interface Props {
  alert: SupabaseAlert;
  clearAlert: () => void;
  postMessage: (message: string) => void;
}

export function SupabaseChatAlert({ alert, clearAlert, postMessage }: Props) {
  const { content } = alert;
  const connection = useStore(supabaseConnection);
  const [isExecuting, setIsExecuting] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(true);
  const [confirmDestructiveOpen, setConfirmDestructiveOpen] = useState(false);

  const sqlAnalysis = useMemo(() => analyzeSupabaseSql(content || ''), [content]);

  // Determine connection state
  const isConnected = !!(connection.token && connection.selectedProjectId);

  // Set title and description based on connection state
  const title = isConnected ? 'Supabase Query' : 'Supabase Connection Required';
  const description = isConnected ? 'Execute database query' : 'Supabase connection required';

  const message = isConnected
    ? 'Review the SQL analysis and proposed statements before applying them to your database.'
    : 'Please connect to Supabase to continue with this operation.';

  const handleConnectClick = () => {
    // Dispatch an event to open the Supabase connection dialog
    document.dispatchEvent(new CustomEvent('open-supabase-connection'));
  };

  // Determine if we should show the Connect button or Apply Changes button
  const showConnectButton = !isConnected;

  const executeSupabaseAction = async (sql: string) => {
    if (!connection.token || !connection.selectedProjectId) {
      console.error('No Supabase token or project selected');
      return;
    }

    setIsExecuting(true);

    try {
      const response = await fetch('/api/supabase/query', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${connection.token}`,
        },
        body: JSON.stringify({
          projectId: connection.selectedProjectId,
          query: sql,
        }),
      });

      if (!response.ok) {
        const errorData = (await response.json()) as { error?: { message?: string } };
        throw new Error(`Supabase query failed: ${errorData.error?.message || response.statusText}`);
      }

      await response.json();
      clearAlert();
    } catch (error) {
      console.error('Failed to execute Supabase action:', error);
      postMessage(
        `*Error executing Supabase query please fix and return the query again*\n\`\`\`\n${error instanceof Error ? error.message : String(error)}\n\`\`\`\n`,
      );
    } finally {
      setIsExecuting(false);
    }
  };

  const handleApplyClick = () => {
    if (sqlAnalysis.hasDestructiveStatements) {
      setConfirmDestructiveOpen(true);
      return;
    }

    void executeSupabaseAction(content);
  };

  const cleanSqlContent = (rawSql: string) => {
    if (!rawSql) {
      return '';
    }

    let cleaned = rawSql.replace(/\/\*[\s\S]*?\*\//g, '');
    cleaned = cleaned.replace(/(--).*$/gm, '').replace(/(#).*$/gm, '');

    return cleaned
      .split(';')
      .map((stmt) => stmt.trim())
      .filter((stmt) => stmt.length > 0)
      .join(';\n\n');
  };

  return (
    <>
      <AnimatePresence>
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -20 }}
          transition={{ duration: 0.3 }}
          className="max-w-chat rounded-lg border-l-2 border-l-[#098F5F] border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2"
        >
          {/* Header */}
          <div className="p-4 pb-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <img height="10" width="18" crossOrigin="anonymous" src="https://cdn.simpleicons.org/supabase" />
                <h3 className="text-sm font-medium text-[#3DCB8F]">{title}</h3>
              </div>
              {sqlAnalysis.statementCount > 0 && (
                <span className="rounded bg-bolt-elements-background-depth-3 px-2 py-0.5 text-[11px] text-bolt-elements-textSecondary">
                  {sqlAnalysis.statementCount} {sqlAnalysis.statementCount === 1 ? 'statement' : 'statements'} ·{' '}
                  {sqlAnalysis.operations.join(', ')}
                </span>
              )}
            </div>
          </div>

          {/* SQL Content */}
          <div className="px-4">
            {!isConnected ? (
              <div className="p-3 rounded-md bg-bolt-elements-background-depth-3">
                <span className="text-sm text-bolt-elements-textPrimary">
                  You must first connect to Supabase and select a project.
                </span>
              </div>
            ) : (
              <>
                <div
                  className="flex items-center p-2 rounded-md bg-bolt-elements-background-depth-3 cursor-pointer"
                  onClick={() => setIsCollapsed(!isCollapsed)}
                >
                  <div className="i-ph:database text-bolt-elements-textPrimary mr-2"></div>
                  <span className="text-sm text-bolt-elements-textPrimary flex-grow">
                    {description || 'Create table and setup auth'}
                  </span>
                  <div
                    className={`i-ph:caret-up text-bolt-elements-textPrimary transition-transform ${isCollapsed ? 'rotate-180' : ''}`}
                  ></div>
                </div>

                {!isCollapsed && content && (
                  <div className="mt-2 p-3 bg-bolt-elements-background-depth-4 rounded-md overflow-auto max-h-60 font-mono text-xs text-bolt-elements-textSecondary">
                    <pre>{cleanSqlContent(content)}</pre>
                  </div>
                )}

                {sqlAnalysis.hasDestructiveStatements && (
                  <div className="mt-2 rounded-md border border-red-500/40 bg-red-500/10 p-2 text-xs text-red-400">
                    Destructive SQL detected: {sqlAnalysis.destructiveWarnings.join(' ')}
                  </div>
                )}

                {sqlAnalysis.missingRlsTables.length > 0 && (
                  <div className="mt-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-amber-400">
                    Tables created without Row Level Security: {sqlAnalysis.missingRlsTables.join(', ')}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Message and Actions */}
          <div className="p-4">
            <p className="text-sm text-bolt-elements-textSecondary mb-4">{message}</p>

            <div className="flex gap-2">
              {showConnectButton ? (
                <button
                  onClick={handleConnectClick}
                  className={classNames(
                    `px-3 py-2 rounded-md text-sm font-medium`,
                    'bg-[#098F5F]',
                    'hover:bg-[#0aa06c]',
                    'focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-green-500',
                    'text-white',
                    'flex items-center gap-1.5',
                  )}
                >
                  Connect to Supabase
                </button>
              ) : (
                <button
                  onClick={handleApplyClick}
                  disabled={isExecuting}
                  className={classNames(
                    `px-3 py-2 rounded-md text-sm font-medium`,
                    'bg-[#098F5F]',
                    'hover:bg-[#0aa06c]',
                    'focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-green-500',
                    'text-white',
                    'flex items-center gap-1.5',
                    isExecuting ? 'opacity-70 cursor-not-allowed' : '',
                  )}
                >
                  {isExecuting ? 'Applying...' : 'Apply Changes'}
                </button>
              )}
              <button
                onClick={clearAlert}
                disabled={isExecuting}
                className={classNames(
                  `px-3 py-2 rounded-md text-sm font-medium`,
                  'bg-[#503B26]',
                  'hover:bg-[#774f28]',
                  'focus:outline-none',
                  'text-[#F79007]',
                  isExecuting ? 'opacity-70 cursor-not-allowed' : '',
                )}
              >
                Dismiss
              </button>
            </div>
          </div>
        </motion.div>
      </AnimatePresence>

      <ConfirmationDialog
        isOpen={confirmDestructiveOpen}
        onClose={() => setConfirmDestructiveOpen(false)}
        onConfirm={() => {
          setConfirmDestructiveOpen(false);
          void executeSupabaseAction(content);
        }}
        title="Confirm destructive SQL execution?"
        description={`This query contains destructive operations (${sqlAnalysis.destructiveWarnings.join('; ')}). Confirm that you want to run it against project "${connection.selectedProjectId}".`}
        confirmLabel="Execute SQL"
        cancelLabel="Cancel"
        variant="destructive"
      />
    </>
  );
}
