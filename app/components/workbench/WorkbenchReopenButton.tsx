import type { MouseEventHandler } from 'react';

export function WorkbenchReopenButton({ onClick }: { onClick: MouseEventHandler<HTMLButtonElement> }) {
  return (
    <button
      type="button"
      aria-label="Open workbench"
      title="Open workbench"
      onClick={onClick}
      className="fixed top-[calc(var(--header-height)+1.2rem)] right-6 z-workbench flex items-center gap-2 rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2/95 backdrop-blur-md px-3.5 py-2 text-sm font-medium text-bolt-elements-textPrimary shadow-lg transition-colors hover:bg-bolt-elements-background-depth-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#7C5CFF]"
    >
      <span className="i-ph:sidebar-simple text-base" aria-hidden="true" />
      Open workbench
    </button>
  );
}
