import { memo } from 'react';
import { classNames } from '~/utils/classNames';

interface NovaLogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES = {
  sm: 'h-7 w-7 rounded-lg',
  md: 'h-9 w-9 rounded-xl',
  lg: 'h-12 w-12 rounded-2xl',
  xl: 'h-16 w-16 rounded-2xl',
} as const;

export const NovaLogo = memo(({ size = 'sm', className }: NovaLogoProps) => {
  return (
    <span
      className={classNames(
        'relative inline-flex shrink-0 items-center justify-center overflow-hidden border border-white/15 bg-gradient-to-br from-[#1C254B] via-[#131A38] to-[#0B1024] shadow-[0_8px_24px_-6px_rgba(124,92,255,0.55)]',
        SIZE_CLASSES[size],
        className,
      )}
      aria-hidden="true"
    >
      <svg viewBox="0 0 36 36" className="h-[72%] w-[72%]" fill="none">
        <defs>
          <linearGradient id="nova-n-left" x1="6" y1="6" x2="18" y2="30" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#60A5FA" />
            <stop offset="100%" stopColor="#7C5CFF" />
          </linearGradient>
          <linearGradient id="nova-n-diag" x1="9" y1="7" x2="27" y2="29" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#C4B5FD" />
            <stop offset="50%" stopColor="#8B6FFF" />
            <stop offset="100%" stopColor="#4F6BFF" />
          </linearGradient>
          <linearGradient id="nova-n-right" x1="22" y1="6" x2="30" y2="30" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#7C5CFF" />
            <stop offset="100%" stopColor="#3B82F6" />
          </linearGradient>
        </defs>
        <path d="M7 29V7h5.4l11.2 14.8V7H29v22h-5.4L12.4 14.2V29H7Z" fill="url(#nova-n-diag)" />
        <path d="M7 29V7h5.4v22H7Z" fill="url(#nova-n-left)" fillOpacity="0.88" />
        <path d="M23.6 29V7H29v22h-5.4Z" fill="url(#nova-n-right)" fillOpacity="0.92" />
      </svg>
    </span>
  );
});

NovaLogo.displayName = 'NovaLogo';
