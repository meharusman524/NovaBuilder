import * as SwitchPrimitive from '@radix-ui/react-switch';
import { memo } from 'react';
import { classNames } from '~/utils/classNames';

interface SwitchProps {
  className?: string;
  checked?: boolean;
  onCheckedChange?: (event: boolean) => void;
  'aria-label'?: string;
  id?: string;
  disabled?: boolean;
}

export const Switch = memo(
  ({ className, onCheckedChange, checked, 'aria-label': ariaLabel, id, disabled }: SwitchProps) => {
    return (
      <SwitchPrimitive.Root
        className={classNames(
          'relative h-6 w-11 cursor-pointer rounded-full bg-bolt-elements-background-depth-3 border border-bolt-elements-borderColor',
          'transition-colors duration-200 ease-in-out',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bolt-elements-borderColorActive focus-visible:ring-offset-1',
          'disabled:cursor-not-allowed disabled:opacity-50',
          'data-[state=checked]:bg-[#7C5CFF] data-[state=checked]:border-[#7C5CFF]',
          className,
        )}
        checked={checked}
        onCheckedChange={(e) => onCheckedChange?.(e)}
        aria-label={ariaLabel}
        id={id}
        disabled={disabled}
      >
        <SwitchPrimitive.Thumb
          className={classNames(
            'block h-5 w-5 rounded-full bg-white',
            'shadow-lg shadow-black/20',
            'transition-transform duration-200 ease-in-out',
            'translate-x-0.5',
            'data-[state=checked]:translate-x-[1.375rem]',
            'will-change-transform',
          )}
        />
      </SwitchPrimitive.Root>
    );
  },
);
