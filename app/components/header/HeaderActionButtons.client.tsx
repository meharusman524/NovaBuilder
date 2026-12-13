import { useStore } from '@nanostores/react';
import { useState } from 'react';
import { DeployButton } from '~/components/deploy/DeployButton';
import { ReportBugPanel } from '~/components/header/ReportBugPanel';
import { workbenchStore } from '~/lib/stores/workbench';

interface HeaderActionButtonsProps {
  chatStarted: boolean;
}

export function HeaderActionButtons({ chatStarted: _chatStarted }: HeaderActionButtonsProps) {
  const [activePreviewIndex] = useState(0);
  const [isReportBugOpen, setIsReportBugOpen] = useState(false);
  const previews = useStore(workbenchStore.previews);
  const activePreview = previews[activePreviewIndex];

  const shouldShowButtons = activePreview;

  return (
    <div className="flex items-center gap-1.5">
      {/* Deploy Button */}
      {shouldShowButtons && <DeployButton />}

      {/* Project Actions */}
      {shouldShowButtons && (
        <button
          onClick={() => setIsReportBugOpen(true)}
          className="rounded-xl items-center justify-center [&:is(:disabled,.disabled)]:cursor-not-allowed [&:is(:disabled,.disabled)]:opacity-60 px-3 py-1.5 text-xs font-medium bg-bolt-elements-background-depth-2 border border-bolt-elements-borderColor text-bolt-elements-textPrimary hover:bg-bolt-elements-background-depth-3 transition-colors flex gap-1.5"
          title="Report Bug"
        >
          <div className="i-ph:bug" />
          <span>Report Bug</span>
        </button>
      )}
      <ReportBugPanel open={isReportBugOpen} onClose={() => setIsReportBugOpen(false)} />
    </div>
  );
}
