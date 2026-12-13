import { useStore } from '@nanostores/react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { motion } from 'framer-motion';
import type { TabType, Profile } from './types';
import { DEFAULT_AVATAR, profileStore } from '~/lib/stores/profile';
import { classNames } from '~/utils/classNames';

interface AvatarDropdownProps {
  onSelectTab: (tab: TabType) => void;
}

export const AvatarDropdown = ({ onSelectTab }: AvatarDropdownProps) => {
  const profile = useStore(profileStore) as Profile;

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <motion.button
          type="button"
          aria-label={`Open profile menu for ${profile?.username || 'Guest User'}`}
          className="flex h-12 w-full min-w-0 items-center justify-start gap-3 rounded-xl bg-transparent px-2 text-left transition-colors hover:bg-novabuilder-elements-background-depth-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C5CFF]/60"
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.98 }}
        >
          <span className="h-9 w-9 shrink-0 overflow-hidden rounded-full bg-novabuilder-elements-background-depth-4 text-novabuilder-elements-textSecondary ring-1 ring-novabuilder-elements-borderColor">
            <img
              src={profile?.avatar || DEFAULT_AVATAR}
              alt=""
              className="h-full w-full object-cover"
              decoding="async"
            />
          </span>
          <span className="min-w-0 truncate text-sm font-medium text-novabuilder-elements-textPrimary">
            {profile?.username?.trim() || 'Guest User'}
          </span>
        </motion.button>
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className={classNames(
            'min-w-[240px] z-[250]',
            'bg-novabuilder-elements-background-depth-2',
            'rounded-xl shadow-2xl',
            'border border-novabuilder-elements-borderColor',
            'animate-in fade-in-0 zoom-in-95',
            'py-1',
          )}
          sideOffset={5}
          align="end"
        >
          <div className="px-4 py-3 flex items-center gap-3 border-b border-novabuilder-elements-borderColor">
            <div className="w-10 h-10 rounded-full overflow-hidden flex-shrink-0 bg-novabuilder-elements-background-depth-3 shadow-sm">
              <img
                src={profile?.avatar || DEFAULT_AVATAR}
                alt={profile?.username || 'Profile'}
                className={classNames('w-full h-full', 'object-cover', 'transform-gpu', 'image-rendering-crisp')}
                loading="eager"
                decoding="sync"
              />
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-medium text-sm text-novabuilder-elements-textPrimary truncate">
                {profile?.username || 'Guest User'}
              </div>
              {profile?.bio && (
                <div className="text-xs text-novabuilder-elements-textSecondary truncate">{profile.bio}</div>
              )}
            </div>
          </div>

          <DropdownMenu.Item
            className={classNames(
              'flex items-center gap-2 px-4 py-2.5',
              'text-sm text-novabuilder-elements-textPrimary',
              'hover:bg-[#7C5CFF]/10 hover:text-accent-500',
              'cursor-pointer transition-all duration-200',
              'outline-none',
              'group',
            )}
            onClick={() => onSelectTab('profile')}
          >
            <div className="i-ph:user-circle w-4 h-4 text-novabuilder-elements-textTertiary group-hover:text-accent-500 transition-colors" />
            Edit profile
          </DropdownMenu.Item>

          <DropdownMenu.Item
            className={classNames(
              'flex items-center gap-2 px-4 py-2.5',
              'text-sm text-novabuilder-elements-textPrimary',
              'hover:bg-[#7C5CFF]/10 hover:text-accent-500',
              'cursor-pointer transition-all duration-200',
              'outline-none',
              'group',
            )}
            onClick={() => onSelectTab('settings')}
          >
            <div className="i-ph:gear-six w-4 h-4 text-novabuilder-elements-textTertiary group-hover:text-accent-500 transition-colors" />
            Preferences
          </DropdownMenu.Item>

          <div className="my-1 border-t border-novabuilder-elements-borderColor" />

          <DropdownMenu.Item
            className={classNames(
              'flex items-center gap-2 px-4 py-2.5',
              'text-sm text-novabuilder-elements-textPrimary',
              'hover:bg-[#7C5CFF]/10 hover:text-accent-500',
              'cursor-pointer transition-all duration-200',
              'outline-none',
              'group',
            )}
            onClick={() =>
              window.open('https://github.com/novabuilder/novabuilder/issues/new?template=bug_report.yml', '_blank')
            }
          >
            <div className="i-ph:bug w-4 h-4 text-novabuilder-elements-textTertiary group-hover:text-accent-500 transition-colors" />
            Report a bug
          </DropdownMenu.Item>

          <DropdownMenu.Item
            className={classNames(
              'flex items-center gap-2 px-4 py-2.5',
              'text-sm text-novabuilder-elements-textPrimary',
              'hover:bg-[#7C5CFF]/10 hover:text-accent-500',
              'cursor-pointer transition-all duration-200',
              'outline-none',
              'group',
            )}
            onClick={async () => {
              try {
                const { downloadDebugLog } = await import('~/utils/debugLogger');
                await downloadDebugLog();
              } catch (error) {
                console.error('Failed to download debug log:', error);
              }
            }}
          >
            <div className="i-ph:download w-4 h-4 text-novabuilder-elements-textTertiary group-hover:text-accent-500 transition-colors" />
            Download debug log
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
};
