// Remove unused imports
import { motion } from 'framer-motion';
import React, { memo, useCallback } from 'react';
import { toast } from 'react-toastify';
import { Switch } from '~/components/ui/Switch';
import { PromptLibrary } from '~/lib/common/prompt-library';
import { useSettings } from '~/lib/hooks/useSettings';
import { classNames } from '~/utils/classNames';

interface FeatureToggle {
  id: string;
  title: string;
  description: string;
  icon: string;
  enabled: boolean;
  beta?: boolean;
  experimental?: boolean;
}

const FeatureCard = memo(
  ({
    feature,
    index,
    onToggle,
  }: {
    feature: FeatureToggle;
    index: number;
    onToggle: (id: string, enabled: boolean) => void;
  }) => (
    <motion.div
      key={feature.id}
      layoutId={feature.id}
      onClick={() => onToggle(feature.id, !feature.enabled)}
      className={classNames(
        'relative group cursor-pointer',
        'bg-novabuilder-elements-background-depth-2/90 border border-novabuilder-elements-borderColor',
        'hover:bg-novabuilder-elements-background-depth-3 hover:border-novabuilder-elements-borderColorActive',
        'transition-colors duration-200',
        'rounded-2xl overflow-hidden',
      )}
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.1 }}
    >
      <div className="p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className={classNames(feature.icon, 'w-5 h-5 text-novabuilder-elements-textSecondary')} />
            <div className="flex items-center gap-2">
              <h4 className="font-medium text-novabuilder-elements-textPrimary">{feature.title}</h4>
              {feature.beta && (
                <span className="px-2 py-0.5 text-xs rounded-full bg-blue-500/10 text-blue-500 font-medium">Beta</span>
              )}
              {feature.experimental && (
                <span className="px-2 py-0.5 text-xs rounded-full bg-orange-500/10 text-orange-500 font-medium">
                  Experimental
                </span>
              )}
            </div>
          </div>
          <div onClick={(e) => e.stopPropagation()}>
            <Switch checked={feature.enabled} onCheckedChange={(checked) => onToggle(feature.id, checked)} />
          </div>
        </div>
        <p className="mt-2 text-sm text-novabuilder-elements-textSecondary">{feature.description}</p>
      </div>
    </motion.div>
  ),
);

const FeatureSection = memo(
  ({
    title,
    features,
    icon,
    description,
    onToggleFeature,
  }: {
    title: string;
    features: FeatureToggle[];
    icon: string;
    description?: string;
    onToggleFeature: (id: string, enabled: boolean) => void;
  }) => (
    <motion.div
      layout
      className="flex flex-col gap-4"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
    >
      <div className="flex items-center gap-3">
        <div className={classNames(icon, 'text-xl text-purple-500')} />
        <div>
          <h3 className="text-lg font-medium text-novabuilder-elements-textPrimary">{title}</h3>
          {description && <p className="text-sm text-novabuilder-elements-textSecondary">{description}</p>}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {features.map((feature, index) => (
          <FeatureCard key={feature.id} feature={feature} index={index} onToggle={onToggleFeature} />
        ))}
      </div>
    </motion.div>
  ),
);

export default function FeaturesTab() {
  const {
    autoSelectTemplate,
    isLatestBranch,
    contextOptimizationEnabled,
    eventLogs,
    setAutoSelectTemplate,
    enableLatestBranch,
    enableContextOptimization,
    setEventLogs,
    setPromptId,
    promptId,
  } = useSettings();

  // Enable features by default on first load
  React.useEffect(() => {
    // Only set defaults if values are undefined
    if (isLatestBranch === undefined) {
      enableLatestBranch(false); // Default: OFF - Don't auto-update from main branch
    }

    if (contextOptimizationEnabled === undefined) {
      enableContextOptimization(true); // Default: ON - Enable context optimization
    }

    if (autoSelectTemplate === undefined) {
      setAutoSelectTemplate(true); // Default: ON - Enable auto-select templates
    }

    if (promptId === undefined || !PromptLibrary.getList().some((entry) => entry.id === promptId)) {
      setPromptId('default'); // Default: 'default'; also repairs ids left over from older releases
    }

    if (eventLogs === undefined) {
      setEventLogs(true); // Default: ON - Enable event logging
    }
  }, []); // Only run once on component mount

  const handleToggleFeature = useCallback(
    (id: string, enabled: boolean) => {
      switch (id) {
        case 'latestBranch': {
          enableLatestBranch(enabled);
          toast.success(`Main branch updates ${enabled ? 'enabled' : 'disabled'}`);
          break;
        }

        case 'autoSelectTemplate': {
          setAutoSelectTemplate(enabled);
          toast.success(`Auto select template ${enabled ? 'enabled' : 'disabled'}`);
          break;
        }

        case 'contextOptimization': {
          enableContextOptimization(enabled);
          toast.success(`Context optimization ${enabled ? 'enabled' : 'disabled'}`);
          break;
        }

        case 'eventLogs': {
          setEventLogs(enabled);
          toast.success(`Event logging ${enabled ? 'enabled' : 'disabled'}`);
          break;
        }

        default:
          break;
      }
    },
    [enableLatestBranch, setAutoSelectTemplate, enableContextOptimization, setEventLogs],
  );

  const features = {
    stable: [
      {
        id: 'latestBranch',
        title: 'Main branch updates',
        description: 'Get updates from the main development branch.',
        icon: 'i-ph:git-branch',
        enabled: isLatestBranch,
      },
      {
        id: 'autoSelectTemplate',
        title: 'Automatic template selection',
        description: 'Let NovaBuilder pick a starter template when you create an app.',
        icon: 'i-ph:selection',
        enabled: autoSelectTemplate,
      },
      {
        id: 'contextOptimization',
        title: 'Context optimization',
        description: 'Summarize chat history and select relevant files before sending a request.',
        icon: 'i-ph:brain',
        enabled: contextOptimizationEnabled,
      },
      {
        id: 'eventLogs',
        title: 'Event logging',
        description: 'Record system events and user actions.',
        icon: 'i-ph:list-bullets',
        enabled: eventLogs,
      },
    ],
    beta: [],
  };

  return (
    <div className="flex flex-col gap-8">
      <FeatureSection
        title="Core features"
        features={features.stable}
        icon="i-ph:check-circle"
        onToggleFeature={handleToggleFeature}
      />

      {features.beta.length > 0 && (
        <FeatureSection
          title="Beta features"
          features={features.beta}
          icon="i-ph:test-tube"
          description="These features may have bugs."
          onToggleFeature={handleToggleFeature}
        />
      )}

      <motion.div
        layout
        className={classNames(
          'bg-novabuilder-elements-background-depth-2/90 border border-novabuilder-elements-borderColor',
          'hover:bg-novabuilder-elements-background-depth-3 hover:border-novabuilder-elements-borderColorActive',
          'transition-all duration-200',
          'rounded-2xl p-5',
          'group',
        )}
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.3 }}
      >
        <div className="flex items-center gap-4">
          <div
            className={classNames(
              'p-2.5 rounded-xl text-xl',
              'bg-novabuilder-elements-background-depth-3 group-hover:bg-[#7C5CFF]/15',
              'transition-colors duration-200',
              'text-[#7C5CFF]',
            )}
          >
            <div className="i-ph:book" />
          </div>
          <div className="flex-1">
            <h4 className="text-sm font-medium text-novabuilder-elements-textPrimary group-hover:text-accent-500 transition-colors">
              Prompt library
            </h4>
            <p className="text-xs text-novabuilder-elements-textSecondary mt-0.5">
              Choose the system prompt NovaBuilder sends with your requests.
            </p>
          </div>
          <select
            value={promptId}
            onChange={(e) => {
              setPromptId(e.target.value);
              toast.success('Prompt template updated');
            }}
            className={classNames(
              'p-2.5 rounded-xl text-sm min-w-[220px]',
              'bg-[#130F28] border border-white/[0.15]',
              'text-white font-medium',
              'focus:outline-none focus:ring-2 focus:ring-purple-500/60',
              'group-hover:border-purple-500/50',
              'transition-all duration-200 cursor-pointer',
            )}
          >
            {PromptLibrary.getList().map((x) => (
              <option key={x.id} value={x.id} className="bg-[#130F28] text-white py-1">
                {x.label}
              </option>
            ))}
          </select>
        </div>
      </motion.div>
    </div>
  );
}
