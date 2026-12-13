import { memo } from 'react';
import { classNames } from '~/utils/classNames';

interface PanelHeaderProps {
  className?: string;
  children: React.ReactNode;
}

export const PanelHeader = memo(({ className, children }: PanelHeaderProps) => {
  return (
    <div
      className={classNames(
        'flex items-center gap-2 bg-bolt-elements-background-depth-2/85 text-bolt-elements-textSecondary border-b border-bolt-elements-borderColor px-4 py-1.5 min-h-[38px] text-sm',
        className,
      )}
    >
      {children}
    </div>
  );
});
