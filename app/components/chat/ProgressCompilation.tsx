import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, ChevronDown, ChevronUp, Loader2 } from 'lucide-react';
import React, { useState } from 'react';
import type { ProgressAnnotation } from '~/types/context';
import { classNames } from '~/utils/classNames';
import { cubicEasingFn } from '~/utils/easings';

export default function ProgressCompilation({ data }: { data?: ProgressAnnotation[] }) {
  const [progressList, setProgressList] = React.useState<ProgressAnnotation[]>([]);
  const [expanded, setExpanded] = useState(false);

  React.useEffect(() => {
    if (!data || data.length === 0) {
      setProgressList((prev) => (prev.length === 0 ? prev : []));
      return;
    }

    const progressMap = new Map<string, ProgressAnnotation>();
    data.forEach((x) => {
      const existingProgress = progressMap.get(x.label);

      if (existingProgress && existingProgress.status === 'complete' && x.status !== 'error') {
        return;
      }

      progressMap.set(x.label, x);
    });

    const newData = Array.from(progressMap.values());
    newData.sort((a, b) => a.order - b.order);
    setProgressList((prev) => {
      if (
        prev.length === newData.length &&
        prev.every(
          (item, index) =>
            item.label === newData[index].label &&
            item.status === newData[index].status &&
            item.message === newData[index].message &&
            item.order === newData[index].order,
        )
      ) {
        return prev;
      }

      return newData;
    });
  }, [data]);

  if (progressList.length === 0) {
    return <></>;
  }

  const totalSteps = progressList.length;
  const completedSteps = progressList.filter((step) => step.status === 'complete').length;
  const activeIndex = progressList.findIndex((step) => step.status === 'in-progress');

  const currentStepNumber = activeIndex >= 0 ? activeIndex + 1 : Math.min(totalSteps, Math.max(1, completedSteps));

  const currentStep = activeIndex >= 0 ? progressList[activeIndex] : progressList[progressList.length - 1];

  const progressPercent = Math.max(
    12,
    Math.min(100, Math.round(((completedSteps + (activeIndex >= 0 ? 0.45 : 0)) / totalSteps) * 100)),
  );

  return (
    <AnimatePresence>
      <div
        className={classNames(
          'bg-bolt-elements-background-depth-2/95',
          'border border-bolt-elements-borderColor',
          'shadow-lg rounded-2xl relative w-full max-w-chat mx-auto z-prompt',
          'p-1.5 overflow-hidden',
        )}
      >
        {/* Slim live step progress bar */}
        <div className="h-1 w-full rounded-full bg-white/[0.06] overflow-hidden mb-1">
          <motion.div
            className="h-full rounded-full bg-gradient-to-r from-indigo-500 via-purple-500 to-emerald-400"
            initial={{ width: '12%' }}
            animate={{ width: `${progressPercent}%` }}
            transition={{ duration: 0.25, ease: cubicEasingFn }}
          />
        </div>

        <div
          className={classNames(
            'bg-bolt-elements-item-backgroundAccent',
            'px-2.5 py-1.5 rounded-xl text-bolt-elements-item-contentAccent',
            'flex items-start gap-2',
          )}
        >
          <div className="flex-1 min-w-0">
            <AnimatePresence>
              {expanded ? (
                <motion.div
                  className="actions space-y-1.5"
                  initial={{ height: 0 }}
                  animate={{ height: 'auto' }}
                  exit={{ height: '0px' }}
                  transition={{ duration: 0.15 }}
                >
                  {progressList.map((x, i) => {
                    return <ProgressItem key={x.label || i} progress={x} />;
                  })}
                </motion.div>
              ) : (
                <ProgressItem progress={currentStep} />
              )}
            </AnimatePresence>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[11px] font-medium text-purple-200/80 tabular-nums">
              Step {currentStepNumber}/{totalSteps}
            </span>
            <motion.button
              type="button"
              aria-label={expanded ? 'Collapse progress steps' : 'Expand progress steps'}
              initial={{ width: 0 }}
              animate={{ width: 'auto' }}
              exit={{ width: 0 }}
              transition={{ duration: 0.15, ease: cubicEasingFn }}
              className="p-1 rounded-lg bg-bolt-elements-item-backgroundAccent hover:bg-bolt-elements-artifacts-backgroundHover cursor-pointer"
              onClick={() => setExpanded((v) => !v)}
            >
              {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </motion.button>
          </div>
        </div>
      </div>
    </AnimatePresence>
  );
}

const ProgressItem = ({ progress }: { progress: ProgressAnnotation }) => {
  return (
    <motion.div
      className={classNames('flex items-center text-sm gap-2.5 min-w-0')}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
    >
      <div className="flex items-center shrink-0">
        {progress.status === 'in-progress' ? (
          <Loader2 size={14} className="animate-spin text-purple-300" />
        ) : progress.status === 'complete' ? (
          <CheckCircle2 size={14} className="text-emerald-400" />
        ) : progress.status === 'error' ? (
          <AlertCircle size={14} className="text-rose-400" />
        ) : null}
      </div>
      <span className="truncate">{progress.message}</span>
    </motion.div>
  );
};
