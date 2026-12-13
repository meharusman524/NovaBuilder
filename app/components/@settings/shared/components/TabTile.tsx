import * as Tooltip from '@radix-ui/react-tooltip';
import { TAB_LABELS, TAB_ICONS } from '~/components/@settings/core/constants';
import type { TabVisibilityConfig } from '~/components/@settings/core/types';
import { classNames } from '~/utils/classNames';

interface TabTileProps {
  tab: TabVisibilityConfig;
  onClick?: () => void;
  isActive?: boolean;
  hasUpdate?: boolean;
  statusMessage?: string;
  description?: string;
  isLoading?: boolean;
  className?: string;
  children?: React.ReactNode;
}

export const TabTile: React.FC<TabTileProps> = ({
  tab,
  onClick,
  isActive,
  hasUpdate,
  statusMessage,
  description,
  isLoading,
  className,
  children,
}: TabTileProps) => {
  const Icon = TAB_ICONS[tab.id];

  const tile = (
    <button
      type="button"
      onClick={onClick}
      disabled={isLoading}
      className={classNames(
        'relative flex min-h-[160px] w-full flex-col items-center justify-center rounded-2xl border border-novabuilder-elements-borderColor p-4',
        'bg-novabuilder-elements-background-depth-2/90',
        'group cursor-pointer',
        'hover:border-novabuilder-elements-borderColorActive hover:bg-novabuilder-elements-background-depth-3',
        'transition-colors duration-150 ease-out',
        isActive && 'bg-[#7C5CFF]/10 border-[#7C5CFF]/40',
        isLoading && 'cursor-wait opacity-70',
        className,
      )}
    >
      <span
        className={classNames(
          'flex h-14 w-14 items-center justify-center rounded-xl',
          'bg-novabuilder-elements-background-depth-3 ring-1 ring-novabuilder-elements-borderColor',
          'group-hover:bg-[#7C5CFF]/15 group-hover:ring-[#7C5CFF]/35',
          'transition-all duration-150 ease-out',
          isActive && 'bg-[#7C5CFF]/15 ring-[#7C5CFF]/40',
        )}
      >
        <Icon
          className={classNames(
            'h-7 w-7 text-novabuilder-elements-textSecondary',
            'group-hover:text-accent-500',
            'transition-colors duration-150 ease-out',
            isActive && 'text-accent-500',
          )}
        />
      </span>

      <span
        className={classNames(
          'mb-1.5 mt-4 text-[15px] font-semibold leading-snug text-novabuilder-elements-textPrimary',
          'group-hover:text-accent-500',
          'transition-colors duration-150 ease-out',
          isActive && 'text-accent-500',
        )}
      >
        {TAB_LABELS[tab.id]}
      </span>
      {description && (
        <span
          className={classNames(
            'max-w-[85%] text-center text-[13px] leading-relaxed text-novabuilder-elements-textSecondary',
            'transition-colors duration-150 ease-out',
          )}
        >
          {description}
        </span>
      )}

      {hasUpdate && <span className="absolute top-4 right-4 h-2 w-2 animate-pulse rounded-full bg-[#7C5CFF]" />}
      {children}
    </button>
  );

  if (!statusMessage && !hasUpdate) {
    return tile;
  }

  return (
    <Tooltip.Provider delayDuration={0}>
      <Tooltip.Root>
        <Tooltip.Trigger asChild>{tile}</Tooltip.Trigger>
        {hasUpdate && (
          <Tooltip.Portal>
            <Tooltip.Content
              className="z-[102] select-none rounded-lg bg-[#18181B] px-3 py-1.5 text-sm font-medium text-white"
              side="top"
              sideOffset={5}
            >
              {statusMessage}
              <Tooltip.Arrow className="fill-[#18181B]" />
            </Tooltip.Content>
          </Tooltip.Portal>
        )}
      </Tooltip.Root>
    </Tooltip.Provider>
  );
};
