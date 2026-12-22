import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  KeyRound,
  Loader2,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  WifiOff,
  X,
} from 'lucide-react';
import { useState } from 'react';
import type { ProviderHealthRecord } from '~/lib/services/providerHealthClient';
import { diagnoseLlmErrorGuidance, type FallbackProviderOption } from '~/lib/services/providerRecovery';
import type { LlmErrorAlertType } from '~/types/actions';
import type { ProviderInfo } from '~/types/model';
import { classNames } from '~/utils/classNames';

interface Props {
  alert: LlmErrorAlertType;
  clearAlert: () => void;
  onOpenModelSettings?: () => void;
  onRetry?: () => void;
  canRetry?: boolean;
  fallbackOption?: FallbackProviderOption | null;
  onSwitchProvider?: (provider: ProviderInfo, model: string) => void;
  onCheckConnection?: (providerName: string) => Promise<ProviderHealthRecord | void>;
  healthRecord?: ProviderHealthRecord;
}

export default function LlmErrorAlert({
  alert,
  clearAlert,
  onOpenModelSettings,
  onRetry,
  canRetry = false,
  fallbackOption,
  onSwitchProvider,
  onCheckConnection,
  healthRecord,
}: Props) {
  const { title, description, provider, errorType } = alert;
  const [isChecking, setIsChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<ProviderHealthRecord | null>(null);

  const effectiveHealth = checkResult || healthRecord;
  const guidance = diagnoseLlmErrorGuidance(alert, effectiveHealth);
  const targetProvider = provider || 'AI Provider';

  const renderErrorIcon = () => {
    switch (errorType) {
      case 'authentication':
        return <KeyRound size={20} className="text-amber-400" />;
      case 'rate_limit':
        return <Clock size={20} className="text-amber-400" />;
      case 'network':
        return <WifiOff size={20} className="text-rose-400" />;
      default:
        return <AlertTriangle size={20} className="text-rose-400" />;
    }
  };

  const handleCheckConnection = async () => {
    if (!onCheckConnection || !provider || isChecking) {
      return;
    }

    setIsChecking(true);

    try {
      const result = await onCheckConnection(provider);

      if (result) {
        setCheckResult(result);
      }
    } finally {
      setIsChecking(false);
    }
  };

  const handleSwitchToFallback = () => {
    if (!fallbackOption || !onSwitchProvider) {
      return;
    }

    onSwitchProvider(fallbackOption.provider, fallbackOption.model);
  };

  return (
    <AnimatePresence>
      <motion.div
        role="alert"
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -12 }}
        transition={{ duration: 0.25 }}
        className="rounded-2xl border border-rose-500/35 bg-[#151128]/95 p-4 mb-2 shadow-xl backdrop-blur-md"
      >
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] border border-white/10">
            {renderErrorIcon()}
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-white">{title}</h3>
                <p className="mt-1 text-xs text-gray-300 leading-relaxed">{guidance.summary}</p>
              </div>
              <button
                type="button"
                onClick={clearAlert}
                aria-label="Dismiss error alert"
                style={{ backgroundColor: 'transparent' }}
                className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-white/[0.07] transition cursor-pointer shrink-0"
              >
                <X size={15} />
              </button>
            </div>

            {guidance.steps.length > 0 && (
              <ol className="mt-2.5 space-y-1 rounded-xl border border-white/[0.08] bg-[#0e0b1d] px-3 py-2.5 text-xs text-gray-300">
                {guidance.steps.map((step, index) => (
                  <li key={index} className="flex items-start gap-2">
                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-purple-500/20 text-[10px] font-semibold text-purple-300">
                      {index + 1}
                    </span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            )}

            {checkResult && (
              <div
                className={classNames(
                  'mt-2.5 flex items-center gap-2 rounded-xl border px-3 py-2 text-xs',
                  checkResult.status === 'connected'
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                    : 'border-amber-500/35 bg-amber-500/10 text-amber-200',
                )}
              >
                {checkResult.status === 'connected' ? (
                  <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />
                ) : (
                  <AlertTriangle size={14} className="text-amber-400 shrink-0" />
                )}
                <span className="flex-1 min-w-0">
                  {checkResult.status === 'connected'
                    ? `${targetProvider} verified online${checkResult.latencyMs ? ` (${checkResult.latencyMs}ms)` : ''}. Ready to retry.`
                    : checkResult.message}
                </span>
              </div>
            )}

            {description && description !== guidance.summary && (
              <div className="text-[11px] font-mono text-gray-400 p-2.5 bg-[#0b0918] border border-white/[0.07] rounded-xl mt-2.5 break-words">
                Error Details: {description}
              </div>
            )}

            <div className="mt-3.5 flex flex-wrap items-center gap-2">
              {canRetry && onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  style={{ background: 'linear-gradient(90deg, #6d28d9 0%, #7c3aed 100%)' }}
                  className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:opacity-95 transition cursor-pointer"
                >
                  <RotateCcw size={13} />
                  <span>Retry Prompt</span>
                </button>
              )}

              {onOpenModelSettings && guidance.canOpenKeySetup && (
                <button
                  type="button"
                  onClick={onOpenModelSettings}
                  style={{ backgroundColor: '#241c44' }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-purple-400/35 px-3 py-1.5 text-xs font-medium text-purple-100 hover:bg-[#2f2558] transition cursor-pointer"
                >
                  <SlidersHorizontal size={13} />
                  <span>{guidance.isLocalProvider ? `Configure ${targetProvider}` : `Add / Check Key`}</span>
                </button>
              )}

              {onCheckConnection && provider && (
                <button
                  type="button"
                  onClick={handleCheckConnection}
                  disabled={isChecking}
                  style={{ backgroundColor: '#191432' }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 px-3 py-1.5 text-xs font-medium text-gray-200 hover:border-purple-400/35 hover:text-white transition cursor-pointer disabled:opacity-60"
                >
                  {isChecking ? <Loader2 size={13} className="animate-spin text-blue-400" /> : <RefreshCw size={13} />}
                  <span>{isChecking ? `Checking ${targetProvider}...` : 'Check Connection'}</span>
                </button>
              )}

              {fallbackOption && onSwitchProvider && (
                <button
                  type="button"
                  onClick={handleSwitchToFallback}
                  style={{ backgroundColor: 'rgba(16, 185, 129, 0.14)' }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/35 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20 transition cursor-pointer"
                  title={fallbackOption.reason}
                >
                  <ArrowRightLeft size={13} />
                  <span>Switch to {fallbackOption.provider.name}</span>
                </button>
              )}

              <button
                type="button"
                onClick={clearAlert}
                style={{ backgroundColor: 'transparent' }}
                className={classNames(
                  'px-3 py-1.5 rounded-xl text-xs font-medium border border-white/10 text-gray-300',
                  'hover:bg-white/[0.06] hover:text-white focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]/60 cursor-pointer',
                )}
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
