import { useStore } from '@nanostores/react';
import { Cpu, Download, Play, RefreshCw, Zap } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import {
  OLLAMA_GPU_PRESETS,
  normalizeOllamaNumCtx,
  resolveOllamaSettings,
  type OllamaGpuPreset,
} from '~/lib/common/prompts/local-ollama-prompt';
import { emitProviderSettingsUpdated } from '~/lib/modules/llm/local-discovery';
import {
  checkDesktopOllamaRuntime,
  getDesktopRuntimeCapabilities,
  openDesktopOllamaDownloadPage,
  startDesktopOllamaService,
  type DesktopOllamaCheck,
  type DesktopRuntimeCapabilities,
} from '~/lib/services/desktopRuntimeClient';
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
  const [desktopCaps, setDesktopCaps] = useState<DesktopRuntimeCapabilities>({ isDesktop: false });
  const [desktopOllama, setDesktopOllama] = useState<DesktopOllamaCheck | null>(null);
  const [startingOllama, setStartingOllama] = useState(false);

  useEffect(() => {
    setHasMounted(true);
  }, []);

  const ollamaEntry = hasMounted ? providers.Ollama : undefined;
  const baseUrl = ollamaEntry?.settings?.baseUrl;

  const { numCtx, useLocalSystemPrompt, think, contextTrimming, gpuProfile } = resolveOllamaSettings(
    ollamaEntry?.settings,
  );

  useEffect(() => {
    if (!hasMounted || !isActive) {
      return undefined;
    }

    let cancelled = false;

    const refreshDesktopAndSync = async () => {
      const [caps, desktopCheck] = await Promise.all([
        getDesktopRuntimeCapabilities(),
        checkDesktopOllamaRuntime(baseUrl),
      ]);

      if (cancelled) {
        return;
      }

      setDesktopCaps(caps);

      if (desktopCheck) {
        setDesktopOllama(desktopCheck);
      }
    };

    void syncFromOllama({ model, baseUrl });
    void refreshDesktopAndSync();

    const handleFocus = () => {
      if (document.visibilityState === 'visible') {
        void syncFromOllama({ model, baseUrl });
        void refreshDesktopAndSync();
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
      cancelled = true;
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

  const handleApplyGpuPreset = (preset: OllamaGpuPreset) => {
    updateProviderSettings('Ollama', {
      ...(ollamaEntry?.settings || {}),
      ollamaNumCtx: preset.numCtx,
      ollamaGpuProfile: preset.id,
      ollamaLocalSystemPrompt: preset.useLocalSystemPrompt,
      ollamaThink: preset.think,
      ollamaContextTrimming: preset.contextTrimming,
    });
    void pushContextLengthToOllama(preset.numCtx, { model, baseUrl });
    toast.success(`Applied ${preset.label} preset (${preset.numCtx.toLocaleString()} tokens)`);
  };

  const handleToggleLocalPrompt = () => {
    updateProviderSettings('Ollama', {
      ...(ollamaEntry?.settings || {}),
      ollamaLocalSystemPrompt: !useLocalSystemPrompt,
    });
  };

  const handleToggleContextTrimming = () => {
    updateProviderSettings('Ollama', {
      ...(ollamaEntry?.settings || {}),
      ollamaContextTrimming: !contextTrimming,
    });
  };

  const handleToggleThink = () => {
    updateProviderSettings('Ollama', {
      ...(ollamaEntry?.settings || {}),
      ollamaThink: !think,
    });
  };

  const handleStartDesktopOllama = async () => {
    if (startingOllama) {
      return;
    }

    setStartingOllama(true);

    try {
      const result = await startDesktopOllamaService(baseUrl);

      if (result.ok) {
        toast.success(result.alreadyRunning ? 'Ollama is already running' : 'Ollama service started');
        await syncFromOllama({ model, baseUrl });

        const check = await checkDesktopOllamaRuntime(baseUrl);

        if (check) {
          setDesktopOllama(check);
        }

        emitProviderSettingsUpdated('Ollama', 'models');
      } else {
        toast.warning(result.error || 'Could not start Ollama automatically');
      }
    } finally {
      setStartingOllama(false);
    }
  };

  const isOllamaReachable = syncState.reachable || Boolean(desktopOllama?.reachable);

  const syncSummary = syncState.applying
    ? 'Updating Ollama...'
    : syncState.syncing
      ? 'Syncing...'
      : syncState.runtimeNumCtx
        ? `Ollama live: ${syncState.runtimeNumCtx.toLocaleString()}`
        : syncState.modelfileNumCtx
          ? `Modelfile: ${syncState.modelfileNumCtx.toLocaleString()}`
          : isOllamaReachable
            ? 'temp 0.2'
            : 'Ollama offline';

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
        <span className="text-[11px] font-semibold uppercase tracking-wider text-purple-300/90 flex items-center gap-1.5">
          <Zap size={12} className="text-purple-400" />
          Ollama GPU & Speed
        </span>
        <span className="text-[10px] text-gray-400 truncate" title={syncState.lastError || syncSummary}>
          {syncSummary}
        </span>
      </div>

      {desktopCaps.isDesktop && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-purple-500/20 bg-[#0b0918]/90 px-2.5 py-1.5">
          <div className="min-w-0 flex items-center gap-1.5 text-[11px] text-gray-300">
            <Cpu size={12} className="shrink-0 text-purple-300" />
            <span className="truncate">
              Desktop {desktopCaps.isWindows ? 'Windows' : desktopCaps.platform} • {desktopCaps.totalRamGb ?? '?'} GB
              RAM
              {desktopCaps.recommendedNumCtx ? ` • Rec: ${(desktopCaps.recommendedNumCtx / 1024).toFixed(0)}K` : ''}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {desktopCaps.recommendedNumCtx && desktopCaps.recommendedNumCtx !== numCtx && (
              <button
                type="button"
                onClick={() => handleContextLengthChange(desktopCaps.recommendedNumCtx!)}
                className="rounded-md border border-purple-400/40 bg-purple-600/20 px-2 py-0.5 text-[10px] font-medium text-purple-200 hover:bg-purple-600/35 cursor-pointer"
              >
                Use {(desktopCaps.recommendedNumCtx / 1024).toFixed(0)}K
              </button>
            )}
            {!isOllamaReachable &&
              (desktopOllama?.installedBinaryPath || desktopCaps.isWindows ? (
                <button
                  type="button"
                  onClick={() => void handleStartDesktopOllama()}
                  disabled={startingOllama}
                  className="flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-600/20 px-2 py-0.5 text-[10px] font-medium text-emerald-200 hover:bg-emerald-600/35 cursor-pointer disabled:opacity-50"
                >
                  <Play size={10} />
                  <span>{startingOllama ? 'Starting...' : 'Start Ollama'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void openDesktopOllamaDownloadPage()}
                  className="flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-600/20 px-2 py-0.5 text-[10px] font-medium text-amber-200 hover:bg-amber-600/35 cursor-pointer"
                >
                  <Download size={10} />
                  <span>Get Ollama</span>
                </button>
              ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="GPU Optimization Presets">
        {OLLAMA_GPU_PRESETS.map((preset) => {
          const isSelected = numCtx === preset.numCtx && gpuProfile === preset.id;

          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => handleApplyGpuPreset(preset)}
              aria-pressed={isSelected}
              className={classNames(
                'rounded-lg border px-2 py-1.5 text-left transition-colors cursor-pointer',
                isSelected
                  ? 'border-purple-400/70 bg-purple-600/25 text-white'
                  : 'border-white/10 bg-[#0b0918] text-gray-300 hover:border-purple-400/40 hover:text-white',
              )}
            >
              <div className="text-[11px] font-semibold truncate">{preset.label}</div>
              {!compact && <div className="text-[10px] text-gray-400 truncate">{preset.vramHint}</div>}
            </button>
          );
        })}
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
          <div className="text-xs text-gray-200 font-medium">GPU Context Trimming</div>
          {!compact && (
            <div className="text-[11px] text-gray-400 truncate">
              Compact old file dumps so small GPUs stay inside VRAM
            </div>
          )}
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={contextTrimming}
          aria-label="GPU Context Trimming"
          onClick={handleToggleContextTrimming}
          style={{
            backgroundColor: contextTrimming ? '#7c3aed' : '#262140',
          }}
          className={classNames(
            'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer focus:outline-none',
            contextTrimming ? 'border-purple-400/60' : 'border-white/15',
          )}
        >
          <span
            className={classNames(
              'inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform',
              contextTrimming ? 'translate-x-4' : 'translate-x-1',
            )}
          />
        </button>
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
