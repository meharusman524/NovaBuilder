import { useStore } from '@nanostores/react';
import { RefreshCw } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { normalizeOllamaNumCtx, resolveOllamaSettings } from '~/lib/common/prompts/local-ollama-prompt';
import { ollamaSyncStore, pushContextLengthToOllama, syncFromOllama } from '~/lib/services/ollamaSyncClient';
import { providersStore, updateProviderSettings } from '~/lib/stores/settings';
import { OLLAMA_CONTEXT_LENGTHS, type OllamaContextLength } from '~/types/model';
import { classNames } from '~/utils/classNames';

interface OllamaModelSettingsProps {
  compact?: boolean;
  className?: string;
  model?: string;
  isActive?: boolean;
}

export const OllamaModelSettings: React.FC<OllamaModelSettingsProps> = ({
  compact = false,
  className,
  model,
  isActive = true,
}) => {
  const providers = useStore(providersStore);
  const syncState = useStore(ollamaSyncStore);
  const [hasMounted, setHasMounted] = useState(false);

  useEffect(() => {
    setHasMounted(true);
  }, []);

  const ollamaEntry = hasMounted ? providers.Ollama : undefined;
  const baseUrl = ollamaEntry?.settings?.baseUrl;
  const { numCtx, useLocalSystemPrompt, think } = resolveOllamaSettings(ollamaEntry?.settings);

  useEffect(() => {
    if (!hasMounted || !isActive) {
      return undefined;
    }

    void syncFromOllama({ model, baseUrl });

    const handleFocus = () => {
      if (document.visibilityState === 'visible') {
        void syncFromOllama({ model, baseUrl });
      }
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleFocus);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncFromOllama({ model, baseUrl });
      }
    }, 4000);

    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleFocus);
      window.clearInterval(intervalId);
    };
  }, [hasMounted, isActive, model, baseUrl]);

  const contextOptions = useMemo(() => {
    const baseOptions: number[] = [...OLLAMA_CONTEXT_LENGTHS];

    if (!baseOptions.includes(numCtx)) {
      baseOptions.push(numCtx);
    }

    if (syncState.runtimeNumCtx && !baseOptions.includes(syncState.runtimeNumCtx)) {
      baseOptions.push(syncState.runtimeNumCtx);
    }

    return baseOptions.sort((a, b) => a - b);
  }, [numCtx, syncState.runtimeNumCtx]);

  const handleContextLengthChange = (nextValue: OllamaContextLength) => {
    const normalized = normalizeOllamaNumCtx(nextValue);
    void pushContextLengthToOllama(normalized, { model, baseUrl });
  };

  const handleToggleLocalPrompt = () => {
    updateProviderSettings('Ollama', {
      ...(ollamaEntry?.settings || {}),
      ollamaLocalSystemPrompt: !useLocalSystemPrompt,
    });
  };

  const handleToggleThink = () => {
    updateProviderSettings('Ollama', {
      ...(ollamaEntry?.settings || {}),
      ollamaThink: !think,
    });
  };

  const syncSummary = syncState.applying
    ? 'Updating Ollama...'
    : syncState.syncing
      ? 'Syncing...'
      : syncState.runtimeNumCtx
        ? `Ollama live: ${syncState.runtimeNumCtx.toLocaleString()}`
        : syncState.modelfileNumCtx
          ? `Modelfile: ${syncState.modelfileNumCtx.toLocaleString()}`
          : 'temp 0.2';

  return (
    <div
      className={classNames(
        compact
          ? 'border-t border-white/[0.08] bg-[#120e26] px-3 py-2.5 space-y-2'
          : 'rounded-xl border border-purple-500/30 bg-[#120f24]/95 p-3 space-y-2.5',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-purple-300/90">
          Ollama Model Settings
        </span>
        <span className="text-[10px] text-gray-400 truncate" title={syncState.lastError || syncSummary}>
          {syncSummary}
        </span>
      </div>

      <div className="flex items-center justify-between gap-2">
        <label htmlFor="ollama-num-ctx-select" className="text-xs text-gray-200 font-medium">
          Context Length (num_ctx)
        </label>
        <div className="flex items-center gap-1.5">
          <select
            id="ollama-num-ctx-select"
            aria-label="Context Length (num_ctx)"
            value={numCtx}
            onChange={(event) => handleContextLengthChange(Number(event.target.value))}
            style={{ backgroundColor: '#0b0918', color: '#f3f4f6' }}
            className="rounded-lg border border-purple-500/35 px-2.5 py-1 text-xs font-medium text-gray-100 focus:border-purple-400 focus:outline-none cursor-pointer"
          >
            {contextOptions.map((ctxOption) => (
              <option key={ctxOption} value={ctxOption} className="bg-[#0b0918] text-gray-100">
                {ctxOption.toLocaleString()}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void syncFromOllama({ model, baseUrl })}
            disabled={syncState.syncing || syncState.applying}
            title="Sync context length with Ollama"
            aria-label="Sync context length with Ollama"
            style={{ backgroundColor: '#0b0918' }}
            className="p-1.5 rounded-lg border border-purple-500/30 text-purple-300 hover:border-purple-400 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={12} className={syncState.syncing || syncState.applying ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs text-gray-200 font-medium">Local Fast Mode</div>
          {!compact && (
            <div className="text-[11px] text-gray-400 truncate">
              Compact local prompts without extra tool-schema overhead
            </div>
          )}
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={useLocalSystemPrompt}
          aria-label="Local System Prompt"
          onClick={handleToggleLocalPrompt}
          style={{
            backgroundColor: useLocalSystemPrompt ? '#7c3aed' : '#262140',
          }}
          className={classNames(
            'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer focus:outline-none',
            useLocalSystemPrompt ? 'border-purple-400/60' : 'border-white/15',
          )}
        >
          <span
            className={classNames(
              'inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform',
              useLocalSystemPrompt ? 'translate-x-4' : 'translate-x-1',
            )}
          />
        </button>
      </div>

      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs text-gray-200 font-medium">Thinking Mode</div>
          {!compact && (
            <div className="text-[11px] text-gray-400 truncate">
              Enable hidden reasoning tokens (slower replies on Qwen3 / R1)
            </div>
          )}
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={think}
          aria-label="Thinking Mode"
          onClick={handleToggleThink}
          style={{
            backgroundColor: think ? '#7c3aed' : '#262140',
          }}
          className={classNames(
            'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer focus:outline-none',
            think ? 'border-purple-400/60' : 'border-white/15',
          )}
        >
          <span
            className={classNames(
              'inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform',
              think ? 'translate-x-4' : 'translate-x-1',
            )}
          />
        </button>
      </div>
    </div>
  );
};
