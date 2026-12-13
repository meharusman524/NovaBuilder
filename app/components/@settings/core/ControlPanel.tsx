import { useStore } from '@nanostores/react';
import * as RadixDialog from '@radix-ui/react-dialog';
import { useEffect, useMemo, useState, type ComponentType } from 'react';
import { AvatarDropdown } from './AvatarDropdown';
import { TAB_LABELS, TAB_ICONS, TAB_DESCRIPTIONS } from './constants';
import type { TabType, Profile } from './types';
import { TabTile } from '~/components/@settings/shared/components/TabTile';
import ConnectorsTab from '~/components/@settings/tabs/connectors/ConnectorsTab';
import { DataTab } from '~/components/@settings/tabs/data/DataTab';

import { EventLogsTab } from '~/components/@settings/tabs/event-logs/EventLogsTab';
import FeaturesTab from '~/components/@settings/tabs/features/FeaturesTab';
import GitHubTab from '~/components/@settings/tabs/github/GitHubTab';
import GitLabTab from '~/components/@settings/tabs/gitlab/GitLabTab';
import McpTab from '~/components/@settings/tabs/mcp/McpTab';
import NetlifyTab from '~/components/@settings/tabs/netlify/NetlifyTab';
import NotificationsTab from '~/components/@settings/tabs/notifications/NotificationsTab';
import PluginTab from '~/components/@settings/tabs/plugins/PluginTab';
import ProfileTab from '~/components/@settings/tabs/profile/ProfileTab';
import CloudProvidersTab from '~/components/@settings/tabs/providers/cloud/CloudProvidersTab';
import LocalProvidersTab from '~/components/@settings/tabs/providers/local/LocalProvidersTab';
import SettingsTab from '~/components/@settings/tabs/settings/SettingsTab';
import SupabaseTab from '~/components/@settings/tabs/supabase/SupabaseTab';
import VercelTab from '~/components/@settings/tabs/vercel/VercelTab';
import { useConnectionStatus } from '~/lib/hooks/useConnectionStatus';
import { useFeatures } from '~/lib/hooks/useFeatures';
import { useNotifications } from '~/lib/hooks/useNotifications';
import { profileStore } from '~/lib/stores/profile';
import { tabConfigurationStore, resetTabConfiguration } from '~/lib/stores/settings';
import { classNames } from '~/utils/classNames';

const TABS_MAP: Record<TabType, ComponentType> = {
  profile: ProfileTab,
  settings: SettingsTab,
  notifications: NotificationsTab,
  features: FeaturesTab,
  data: DataTab,
  'cloud-providers': CloudProvidersTab,
  'local-providers': LocalProvidersTab,
  connectors: ConnectorsTab,
  github: GitHubTab,
  gitlab: GitLabTab,
  supabase: SupabaseTab,
  vercel: VercelTab,
  netlify: NetlifyTab,
  'event-logs': EventLogsTab,
  mcp: McpTab,
  plugins: PluginTab,
};

function TabContent({ tab }: { tab: TabType }) {
  const Tab = TABS_MAP[tab];

  if (Tab) {
    return <Tab />;
  }

  return (
    <p role="alert" className="text-sm text-novabuilder-elements-textSecondary">
      Could not load this section.
    </p>
  );
}

interface ControlPanelProps {
  open: boolean;
  onClose: () => void;
  initialTab?: TabType;
}

// Beta status for experimental features
const BETA_TABS = new Set<TabType>(['local-providers', 'mcp']);

const BetaLabel = () => (
  <div className="absolute top-2.5 right-2.5 px-1.5 py-0.5 rounded-md bg-[#7C5CFF]/15 border border-[#7C5CFF]/25">
    <span className="text-[10px] font-semibold tracking-wider text-accent-500">BETA</span>
  </div>
);

const NAV_GROUPS: { label: string; tabs: TabType[] }[] = [
  { label: 'Preferences', tabs: ['settings'] },
  { label: 'Account', tabs: ['profile', 'notifications'] },
  { label: 'Workspace', tabs: ['features', 'data', 'event-logs'] },
  { label: 'AI providers', tabs: ['cloud-providers', 'local-providers'] },
  { label: 'Integrations', tabs: ['connectors', 'mcp'] },
  { label: 'Extensions', tabs: ['plugins'] },
];

export function ControlPanel({ open, initialTab, ...props }: ControlPanelProps) {
  return open ? <OpenControlPanel key={initialTab} initialTab={initialTab} {...props} /> : null;
}

function OpenControlPanel({ onClose, initialTab }: Omit<ControlPanelProps, 'open'>) {
  const [activeTab, setActiveTab] = useState(initialTab);
  const [hasVisitedCloudProviders, setHasVisitedCloudProviders] = useState(initialTab === 'cloud-providers');

  const tabConfiguration = useStore(tabConfigurationStore);
  const profile = useStore(profileStore) as Profile;
  const notificationsEnabled = profile?.preferences?.notifications !== false;

  // Status hooks
  const { hasNewFeatures, unviewedFeatures, acknowledgeAllFeatures } = useFeatures();
  const { hasUnreadNotifications, unreadNotifications, markAllAsRead } = useNotifications();
  const { hasConnectionIssues, currentIssue, acknowledgeIssue } = useConnectionStatus();

  const userTabs = tabConfiguration?.userTabs;

  useEffect(() => {
    if (!Array.isArray(userTabs)) {
      console.warn('Invalid tab configuration, resetting to defaults');
      resetTabConfiguration();
    }
  }, [userTabs]);

  const visibleTabs = useMemo(() => {
    if (!Array.isArray(userTabs)) {
      return [];
    }

    return userTabs
      .filter(
        (tab) =>
          tab?.id && tab.visible && tab.window === 'user' && (tab.id !== 'notifications' || notificationsEnabled),
      )
      .sort((a, b) => a.order - b.order);
  }, [userTabs, notificationsEnabled]);

  const getTabUpdateStatus = (tabId: TabType): boolean => {
    switch (tabId) {
      case 'features':
        return hasNewFeatures;
      case 'notifications':
        return hasUnreadNotifications;
      case 'connectors':
      case 'github':
      case 'gitlab':
      case 'supabase':
      case 'vercel':
      case 'netlify':
        return hasConnectionIssues;
      default:
        return false;
    }
  };

  const getStatusMessage = (tabId: TabType): string => {
    switch (tabId) {
      case 'features':
        return `${unviewedFeatures.length} new feature${unviewedFeatures.length === 1 ? '' : 's'}`;
      case 'notifications':
        return `${unreadNotifications.length} unread notification${unreadNotifications.length === 1 ? '' : 's'}`;
      case 'connectors':
      case 'github':
      case 'gitlab':
      case 'supabase':
      case 'vercel':
      case 'netlify':
        return currentIssue === 'disconnected'
          ? 'Connection lost'
          : currentIssue === 'high-latency'
            ? 'Slow connection'
            : 'Connection problem';
      default:
        return '';
    }
  };

  const handleTabClick = (tabId: TabType) => {
    setActiveTab(tabId);

    if (tabId === 'cloud-providers') {
      setHasVisitedCloudProviders(true);
    }

    // Acknowledge notifications based on tab
    switch (tabId) {
      case 'features':
        acknowledgeAllFeatures();
        break;
      case 'notifications':
        markAllAsRead();
        break;
      case 'connectors':
      case 'github':
      case 'gitlab':
      case 'supabase':
      case 'vercel':
      case 'netlify':
        acknowledgeIssue();
        break;
    }
  };

  return (
    <RadixDialog.Root open onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <RadixDialog.Portal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center">
          <RadixDialog.Overlay className="absolute inset-0 bg-black/75 backdrop-blur-md" />
          <RadixDialog.Content
            aria-describedby={undefined}
            className="relative h-[90vh] w-[min(1440px,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-novabuilder-elements-borderColor bg-novabuilder-elements-background-depth-1 text-novabuilder-elements-textPrimary shadow-2xl outline-none"
          >
            <div className="relative z-10 flex h-full min-h-0">
              <aside className="flex w-[248px] shrink-0 flex-col border-r border-novabuilder-elements-borderColor bg-novabuilder-elements-background-depth-2/95">
                <button
                  type="button"
                  onClick={onClose}
                  className="mx-4 mt-4 flex appearance-none items-center gap-2 border-0 border-b border-solid border-novabuilder-elements-borderColor bg-transparent px-2 pb-4 pt-2 text-left text-sm font-semibold text-novabuilder-elements-textPrimary hover:text-accent-500 transition-colors"
                >
                  <span className="i-ph:arrow-left w-4 h-4" /> Close settings
                </button>
                <nav className="min-h-0 flex-1 overflow-y-auto modern-scrollbar px-3 py-4">
                  {NAV_GROUPS.map((group) => (
                    <div key={group.label} className="mb-5">
                      <p className="mb-2 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-novabuilder-elements-textTertiary">
                        {group.label}
                      </p>
                      {group.tabs.map((tabId) => {
                        if (tabId === 'notifications' && !notificationsEnabled) {
                          return null;
                        }

                        const Icon = TAB_ICONS[tabId];
                        const selected = activeTab === tabId;

                        return (
                          <button
                            key={tabId}
                            onClick={() => handleTabClick(tabId)}
                            className={classNames(
                              'flex w-full appearance-none items-center gap-3 rounded-xl px-2.5 py-2 text-left text-sm font-medium transition-colors mb-0.5',
                              selected
                                ? 'bg-[#7C5CFF]/15 border border-[#7C5CFF]/35 text-novabuilder-elements-textPrimary'
                                : 'border border-transparent bg-transparent text-novabuilder-elements-textSecondary hover:bg-novabuilder-elements-item-backgroundActive hover:text-novabuilder-elements-textPrimary',
                            )}
                          >
                            <Icon className={classNames('h-4 w-4', selected ? 'text-[#7C5CFF]' : '')} />{' '}
                            {TAB_LABELS[tabId]}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </nav>
                <div className="flex h-16 items-center border-t border-novabuilder-elements-borderColor px-3">
                  <AvatarDropdown onSelectTab={handleTabClick} />
                </div>
              </aside>
              <main className="min-w-0 flex-1 overflow-y-auto modern-scrollbar p-6 md:px-10 md:py-8">
                {activeTab ? (
                  <div className="mx-auto max-w-5xl mb-6 pb-4 border-b border-novabuilder-elements-borderColor flex items-center justify-between gap-4">
                    <div>
                      <RadixDialog.Title className="text-xl font-semibold text-novabuilder-elements-textPrimary">
                        {TAB_LABELS[activeTab]}
                      </RadixDialog.Title>
                      {TAB_DESCRIPTIONS[activeTab] && (
                        <p className="text-xs text-novabuilder-elements-textSecondary mt-1">
                          {TAB_DESCRIPTIONS[activeTab]}
                        </p>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="mx-auto max-w-5xl">
                    <RadixDialog.Title className="mb-6 text-2xl font-semibold text-novabuilder-elements-textPrimary">
                      Settings
                    </RadixDialog.Title>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {visibleTabs.map((tab) => (
                        <div key={tab.id} className="relative min-h-[160px]">
                          <TabTile
                            tab={tab}
                            onClick={() => handleTabClick(tab.id)}
                            hasUpdate={getTabUpdateStatus(tab.id)}
                            statusMessage={getStatusMessage(tab.id)}
                            description={TAB_DESCRIPTIONS[tab.id]}
                            className="h-full relative"
                          />
                          {BETA_TABS.has(tab.id) && <BetaLabel />}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {activeTab && activeTab !== 'cloud-providers' && (
                  <div className="mx-auto max-w-5xl">
                    <TabContent key={activeTab} tab={activeTab} />
                  </div>
                )}
                {hasVisitedCloudProviders && (
                  <div
                    aria-hidden={activeTab !== 'cloud-providers'}
                    className={classNames('mx-auto max-w-5xl', activeTab !== 'cloud-providers' && 'hidden')}
                  >
                    <TabContent tab="cloud-providers" />
                  </div>
                )}
              </main>
            </div>
          </RadixDialog.Content>
        </div>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
