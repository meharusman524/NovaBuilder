import { useStore } from '@nanostores/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSelectorMenu } from './useSelectorMenu';
import type { ModelInfo } from '~/lib/modules/llm/types';
import { checkProviderHealth, providerHealthStore } from '~/lib/services/providerHealthClient';
import { LOCAL_PROVIDERS, providersStore } from '~/lib/stores/settings';
import type { ProviderInfo } from '~/types/model';
import { classNames } from '~/utils/classNames';
import { DEFAULT_MODEL } from '~/utils/constants';

// Fuzzy search utilities
const levenshteinDistance = (str1: string, str2: string): number => {
  const matrix = [];

  for (let i = 0; i <= str2.length; i++) {
    matrix[i] = [i];
  }

  for (let j = 0; j <= str1.length; j++) {
    matrix[0][j] = j;
  }

  for (let i = 1; i <= str2.length; i++) {
    for (let j = 1; j <= str1.length; j++) {
      if (str2.charAt(i - 1) === str1.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(matrix[i - 1][j - 1] + 1, matrix[i][j - 1] + 1, matrix[i - 1][j] + 1);
      }
    }
  }

  return matrix[str2.length][str1.length];
};

const fuzzyMatch = (query: string, text: string): { score: number; matches: boolean } => {
  if (!query) {
    return { score: 0, matches: true };
  }

  if (!text) {
    return { score: 0, matches: false };
  }

  const queryLower = query.toLowerCase();
  const textLower = text.toLowerCase();

  // Exact substring match gets highest score
  if (textLower.includes(queryLower)) {
    return { score: 100 - (textLower.indexOf(queryLower) / textLower.length) * 20, matches: true };
  }

  // Fuzzy match with reasonable threshold
  const distance = levenshteinDistance(queryLower, textLower);
  const maxLen = Math.max(queryLower.length, textLower.length);
  const similarity = 1 - distance / maxLen;

  return {
    score: similarity > 0.6 ? similarity * 80 : 0,
    matches: similarity > 0.6,
  };
};

const highlightText = (text: string, query: string) => {
  if (!query) {
    return text;
  }

  const regex = new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');

  return text.split(regex).map((part, index) =>
    index % 2 === 1 ? (
      <mark className="bg-yellow-200 dark:bg-yellow-800 text-current" key={index}>
        {part}
      </mark>
    ) : (
      part
    ),
  );
};

const formatContextSize = (tokens: number): string => {
  if (tokens >= 1000000) {
    return `${(tokens / 1000000).toFixed(1)}M`;
  }

  if (tokens >= 1000) {
    return `${(tokens / 1000).toFixed(0)}K`;
  }

  return tokens.toString();
};

interface ModelSelectorProps {
  model?: string;
  setModel?: (model: string) => void;
  provider?: ProviderInfo;
  setProvider?: (provider: ProviderInfo) => void;
  modelList: ModelInfo[];
  providerList: ProviderInfo[];
  apiKeys: Record<string, string>;
  modelLoading?: string;
}

// Helper function to determine if a model is likely free
const isModelLikelyFree = (model: ModelInfo, providerName?: string): boolean => {
  if (providerName === 'OpenRouter') {
    return model.isFree ?? (model.name.endsWith(':free') || model.name === 'openrouter/free');
  }

  // Models with "free" in the name or label
  if (model.name.toLowerCase().includes('free') || model.label.toLowerCase().includes('free')) {
    return true;
  }

  return false;
};

export const ModelSelector = ({
  model,
  setModel,
  provider,
  setProvider,
  modelList,
  providerList,
  apiKeys,
  modelLoading,
}: ModelSelectorProps) => {
  const [showFreeModelsOnly, setShowFreeModelsOnly] = useState(false);
  const modelMenu = useSelectorMenu(showFreeModelsOnly);
  const providerMenu = useSelectorMenu();
  const healthMap = useStore(providerHealthStore);
  const allProviderConfigs = useStore(providersStore);
  const checkedFingerprintsRef = useRef<Record<string, string>>({});
  const modelRef = useRef(model);
  modelRef.current = model;

  useEffect(() => {
    if (!provider?.name) {
      return;
    }

    const config = allProviderConfigs[provider.name];
    const baseUrl = config?.settings?.baseUrl || '';
    const customModels = config?.settings?.customModels || '';
    const keyPresent = apiKeys?.[provider.name] || '';
    const fingerprint = `${provider.name}|${baseUrl}|${keyPresent}|${customModels}`;

    if (checkedFingerprintsRef.current[provider.name] === fingerprint) {
      return;
    }

    const existing = providerHealthStore.get()[provider.name];

    if (existing?.status === 'checking') {
      return;
    }

    checkedFingerprintsRef.current[provider.name] = fingerprint;
    void checkProviderHealth({
      provider: provider.name,
      baseUrl: baseUrl || undefined,
      apiKey: keyPresent || undefined,
      model: modelRef.current,
      customModels: customModels || undefined,
    });
  }, [provider?.name, apiKeys, allProviderConfigs]);

  const getProviderIndicator = (providerName: string) => {
    const health = healthMap[providerName];

    if (health) {
      if (health.status === 'connected') {
        return { dotClass: 'bg-green-500', label: health.message || `${providerName} connected` };
      }

      if (health.status === 'error') {
        return { dotClass: 'bg-red-500', label: health.message || `${providerName} connection failed` };
      }

      if (health.status === 'checking') {
        return { dotClass: 'bg-blue-400 animate-pulse', label: `Checking ${providerName}...` };
      }

      return { dotClass: 'bg-bolt-elements-textTertiary', label: health.message || `${providerName} not configured` };
    }

    if (LOCAL_PROVIDERS.includes(providerName) && modelList.some((m) => m.provider === providerName)) {
      return { dotClass: 'bg-green-500', label: `${providerName} models ready` };
    }

    return { dotClass: 'bg-bolt-elements-textTertiary', label: `${providerName} not yet verified` };
  };

  const filteredModels = useMemo(() => {
    const baseModels = [...modelList].filter((e) => e.provider === provider?.name && e.name);

    return baseModels
      .filter((model) => {
        // Apply free models filter
        if (showFreeModelsOnly && !isModelLikelyFree(model, provider?.name)) {
          return false;
        }

        return true;
      })
      .map((model) => {
        // Calculate search scores for fuzzy matching
        const labelMatch = fuzzyMatch(modelMenu.debouncedQuery, model.label);
        const nameMatch = fuzzyMatch(modelMenu.debouncedQuery, model.name);
        const contextMatch = fuzzyMatch(modelMenu.debouncedQuery, formatContextSize(model.maxTokenAllowed));

        const bestScore = Math.max(labelMatch.score, nameMatch.score, contextMatch.score);
        const matches = labelMatch.matches || nameMatch.matches || contextMatch.matches || !modelMenu.debouncedQuery; // Show all if no query

        return {
          ...model,
          searchScore: bestScore,
          searchMatches: matches,
        };
      })
      .filter((model) => model.searchMatches)
      .sort((a, b) => {
        // Sort by search score (highest first), then by label
        if (modelMenu.debouncedQuery) {
          return b.searchScore - a.searchScore;
        }

        return a.label.localeCompare(b.label);
      });
  }, [modelList, provider?.name, showFreeModelsOnly, modelMenu.debouncedQuery]);

  const filteredProviders = useMemo(() => {
    if (!providerMenu.debouncedQuery) {
      return providerList;
    }

    return providerList
      .map((provider) => {
        const match = fuzzyMatch(providerMenu.debouncedQuery, provider.name);
        return {
          ...provider,
          searchScore: match.score,
          searchMatches: match.matches,
        };
      })
      .filter((provider) => provider.searchMatches)
      .sort((a, b) => b.searchScore - a.searchScore);
  }, [providerList, providerMenu.debouncedQuery]);

  // Reset free models filter when provider changes
  useEffect(() => {
    setShowFreeModelsOnly(false);
  }, [provider?.name]);

  const selectModel = (option: ModelInfo) => setModel?.(option.name);

  const selectProvider = (option: ProviderInfo) => {
    if (!setProvider) {
      return;
    }

    setProvider(option);

    const firstModel = modelList.find((candidate) => candidate.provider === option.name);

    if (firstModel) {
      setModel?.(firstModel.name);
    }
  };

  useEffect(() => {
    if (providerList.length === 0) {
      return;
    }

    if (provider && !providerList.some((p) => p.name === provider.name)) {
      const firstEnabledProvider = providerList[0];
      setProvider?.(firstEnabledProvider);

      const firstModel = modelList.find((m) => m.provider === firstEnabledProvider.name);

      if (firstModel) {
        setModel?.(firstModel.name);
      }

      return;
    }

    if (!provider || modelLoading === 'all' || modelLoading === provider.name) {
      return;
    }

    const providerModels = modelList.filter((m) => m.provider === provider.name && m.name);

    if (providerModels.length === 0 || providerModels.some((m) => m.name === model)) {
      return;
    }

    const belongsToOtherProvider = Boolean(
      model && modelList.some((m) => m.name === model && m.provider !== provider.name),
    );

    if (!model || model === DEFAULT_MODEL || belongsToOtherProvider) {
      setModel?.(providerModels[0].name);
    }
  }, [providerList, provider, setProvider, modelList, model, modelLoading, setModel]);

  if (providerList.length === 0) {
    return (
      <div className="mb-2 p-4 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-prompt-background text-bolt-elements-textPrimary">
        <p className="text-center">
          No providers are currently enabled. Please enable at least one provider in the settings to start using the
          chat.
        </p>
      </div>
    );
  }

  return (
    <div className="flex gap-2 flex-col sm:flex-row">
      {/* Provider Combobox */}
      <div
        className="relative flex w-full"
        onKeyDown={(event) => providerMenu.handleKeyDown(event, filteredProviders, selectProvider)}
        ref={providerMenu.menuRef}
      >
        <div
          className={classNames(
            'w-full p-2.5 rounded-xl border border-white/[0.1]',
            'bg-[#120f24] text-white text-sm',
            'focus-within:outline-none focus-within:ring-2 focus-within:ring-purple-500/60',
            'transition-all cursor-pointer hover:border-purple-400/50',
            providerMenu.isOpen ? 'ring-2 ring-purple-500/60 border-purple-400/50' : undefined,
          )}
          onClick={() => providerMenu.setIsOpen(!providerMenu.isOpen)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              providerMenu.setIsOpen(!providerMenu.isOpen);
            }
          }}
          role="combobox"
          aria-expanded={providerMenu.isOpen}
          aria-controls="provider-listbox"
          aria-haspopup="listbox"
          tabIndex={0}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 truncate">
              {provider?.name && (
                <span
                  className={classNames(
                    'inline-block w-2 h-2 rounded-full flex-shrink-0',
                    getProviderIndicator(provider.name).dotClass,
                  )}
                  title={getProviderIndicator(provider.name).label}
                />
              )}
              {(provider as any)?.displayName || provider?.name || 'Select provider'}
            </div>
            <div
              className={classNames(
                'i-ph:caret-down w-4 h-4 text-gray-400 opacity-85 transition-transform',
                providerMenu.isOpen ? 'rotate-180' : undefined,
              )}
            />
          </div>
        </div>

        {providerMenu.isOpen && (
          <div
            className="absolute z-30 w-full mt-1 py-1.5 rounded-xl border border-purple-500/35 bg-[#15112b] shadow-2xl"
            role="listbox"
            id="provider-listbox"
          >
            <div className="px-2 pb-2">
              <div className="relative">
                <input
                  ref={providerMenu.searchInputRef}
                  type="text"
                  value={providerMenu.query}
                  onChange={(e) => providerMenu.setQuery(e.target.value)}
                  placeholder="Search providers... (⌘K to clear)"
                  className={classNames(
                    'w-full pl-8 pr-8 py-1.5 rounded-lg text-sm',
                    'bg-[#0b0918] border border-white/[0.1]',
                    'text-white placeholder:text-gray-400',
                    'focus:outline-none focus:ring-2 focus:ring-purple-500/50',
                    'transition-all',
                  )}
                  onClick={(e) => e.stopPropagation()}
                  role="searchbox"
                  aria-label="Search providers"
                />
                <div className="absolute left-2.5 top-1/2 -translate-y-1/2">
                  <span className="i-ph:magnifying-glass text-gray-400" />
                </div>
                {providerMenu.query && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      providerMenu.clearSearch();
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded hover:bg-white/10 transition-colors"
                    aria-label="Clear search"
                  >
                    <span className="i-ph:x text-gray-400 text-xs" />
                  </button>
                )}
              </div>
            </div>

            <div
              className={classNames(
                'max-h-60 overflow-y-auto',
                'sm:scrollbar-none',
                '[&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar]:h-2',
                '[&::-webkit-scrollbar-thumb]:bg-bolt-elements-borderColor',
                '[&::-webkit-scrollbar-thumb]:hover:bg-bolt-elements-borderColorHover',
                '[&::-webkit-scrollbar-thumb]:rounded-full',
                '[&::-webkit-scrollbar-track]:bg-bolt-elements-background-depth-2',
                '[&::-webkit-scrollbar-track]:rounded-full',
                'sm:[&::-webkit-scrollbar]:w-1.5 sm:[&::-webkit-scrollbar]:h-1.5',
                'sm:hover:[&::-webkit-scrollbar-thumb]:bg-bolt-elements-borderColor/50',
                'sm:hover:[&::-webkit-scrollbar-thumb:hover]:bg-bolt-elements-borderColor',
                'sm:[&::-webkit-scrollbar-track]:bg-transparent',
              )}
            >
              {filteredProviders.length === 0 ? (
                <div className="px-3 py-3 text-sm">
                  <div className="text-bolt-elements-textTertiary mb-1">
                    {providerMenu.debouncedQuery
                      ? `No providers match "${providerMenu.debouncedQuery}"`
                      : 'No providers found'}
                  </div>
                  {providerMenu.debouncedQuery && (
                    <div className="text-xs text-bolt-elements-textTertiary">
                      Try searching for provider names like "OpenAI", "Anthropic", or "Google"
                    </div>
                  )}
                </div>
              ) : (
                filteredProviders.map((providerOption, index) => (
                  <div
                    ref={(el) => {
                      providerMenu.optionsRef.current[index] = el;
                    }}
                    key={providerOption.name}
                    role="option"
                    aria-selected={provider?.name === providerOption.name}
                    className={classNames(
                      'px-3 py-2 text-sm cursor-pointer',
                      'hover:bg-purple-600/20',
                      'text-gray-100',
                      'outline-none',
                      provider?.name === providerOption.name || providerMenu.focusedIndex === index
                        ? 'bg-purple-600/25'
                        : undefined,
                      providerMenu.focusedIndex === index ? 'ring-1 ring-inset ring-purple-500/60' : undefined,
                    )}
                    onClick={(e) => {
                      e.stopPropagation();

                      selectProvider(providerOption);
                      providerMenu.closeAndReset();
                    }}
                    tabIndex={providerMenu.focusedIndex === index ? 0 : -1}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={classNames(
                          'inline-block w-2 h-2 rounded-full flex-shrink-0',
                          getProviderIndicator(providerOption.name).dotClass,
                        )}
                        title={getProviderIndicator(providerOption.name).label}
                      />
                      <span>
                        {highlightText(
                          (providerOption as any)?.displayName || providerOption.name,
                          providerMenu.debouncedQuery,
                        )}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Model Combobox */}
      <div
        className="relative flex w-full min-w-[70%]"
        onKeyDown={(event) => modelMenu.handleKeyDown(event, filteredModels, selectModel)}
        ref={modelMenu.menuRef}
      >
        <div
          className={classNames(
            'w-full p-2.5 rounded-xl border border-white/[0.1]',
            'bg-[#120f24] text-white text-sm',
            'focus-within:outline-none focus-within:ring-2 focus-within:ring-purple-500/60',
            'transition-all cursor-pointer hover:border-purple-400/50',
            modelMenu.isOpen ? 'ring-2 ring-purple-500/60 border-purple-400/50' : undefined,
          )}
          onClick={() => modelMenu.setIsOpen(!modelMenu.isOpen)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              modelMenu.setIsOpen(!modelMenu.isOpen);
            }
          }}
          role="combobox"
          aria-expanded={modelMenu.isOpen}
          aria-controls="model-listbox"
          aria-haspopup="listbox"
          tabIndex={0}
        >
          <div className="flex items-center justify-between">
            <div className="truncate">{modelList.find((m) => m.name === model)?.label || model || 'Select model'}</div>
            <div
              className={classNames(
                'i-ph:caret-down w-4 h-4 text-gray-400 opacity-85 transition-transform',
                modelMenu.isOpen ? 'rotate-180' : undefined,
              )}
            />
          </div>
        </div>

        {modelMenu.isOpen && (
          <div
            className="absolute z-30 w-full mt-1 py-1.5 rounded-xl border border-purple-500/35 bg-[#15112b] shadow-2xl"
            role="listbox"
            id="model-listbox"
          >
            <div className="px-2 pb-2 space-y-2">
              {/* Free Models Filter Toggle - Only show for OpenRouter */}
              {provider?.name === 'OpenRouter' && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowFreeModelsOnly(!showFreeModelsOnly);
                    }}
                    aria-pressed={showFreeModelsOnly}
                    style={{
                      backgroundColor: showFreeModelsOnly ? 'rgba(147, 51, 234, 0.25)' : '#1a1630',
                      color: showFreeModelsOnly ? '#d8b4fe' : '#cbd5e1',
                    }}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-all border border-purple-500/30 cursor-pointer"
                  >
                    <span className="i-ph:gift text-xs" />
                    Free models only
                  </button>
                  {showFreeModelsOnly && (
                    <span className="text-xs text-gray-400">
                      {filteredModels.length} free model{filteredModels.length !== 1 ? 's' : ''}
                    </span>
                  )}
                </div>
              )}

              {/* Search Result Count */}
              {modelMenu.debouncedQuery && filteredModels.length > 0 && (
                <div className="text-xs text-gray-400 px-1">
                  {filteredModels.length} model{filteredModels.length !== 1 ? 's' : ''} found
                  {filteredModels.length > 5 && ' (showing best matches)'}
                </div>
              )}

              {/* Search Input */}
              <div className="relative">
                <input
                  ref={modelMenu.searchInputRef}
                  type="text"
                  value={modelMenu.query}
                  onChange={(e) => modelMenu.setQuery(e.target.value)}
                  placeholder="Search models... (⌘K to clear)"
                  className={classNames(
                    'w-full pl-8 pr-8 py-1.5 rounded-lg text-sm',
                    'bg-[#0b0918] border border-white/[0.1]',
                    'text-white placeholder:text-gray-400',
                    'focus:outline-none focus:ring-2 focus:ring-purple-500/50',
                    'transition-all',
                  )}
                  onClick={(e) => e.stopPropagation()}
                  role="searchbox"
                  aria-label="Search models"
                />
                <div className="absolute left-2.5 top-1/2 -translate-y-1/2">
                  <span className="i-ph:magnifying-glass text-gray-400" />
                </div>
                {modelMenu.query && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      modelMenu.clearSearch();
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded hover:bg-white/10 transition-colors"
                    aria-label="Clear search"
                  >
                    <span className="i-ph:x text-gray-400 text-xs" />
                  </button>
                )}
              </div>
            </div>

            <div
              className={classNames(
                'max-h-60 overflow-y-auto',
                'sm:scrollbar-none',
                '[&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar]:h-2',
                '[&::-webkit-scrollbar-thumb]:bg-bolt-elements-borderColor',
                '[&::-webkit-scrollbar-thumb]:hover:bg-bolt-elements-borderColorHover',
                '[&::-webkit-scrollbar-thumb]:rounded-full',
                '[&::-webkit-scrollbar-track]:bg-bolt-elements-background-depth-2',
                '[&::-webkit-scrollbar-track]:rounded-full',
                'sm:[&::-webkit-scrollbar]:w-1.5 sm:[&::-webkit-scrollbar]:h-1.5',
                'sm:hover:[&::-webkit-scrollbar-thumb]:bg-bolt-elements-borderColor/50',
                'sm:hover:[&::-webkit-scrollbar-thumb:hover]:bg-bolt-elements-borderColor',
                'sm:[&::-webkit-scrollbar-track]:bg-transparent',
              )}
            >
              {modelLoading === 'all' || modelLoading === provider?.name ? (
                <div className="px-3 py-3 text-sm">
                  <div className="flex items-center gap-2 text-bolt-elements-textTertiary">
                    <span className="i-ph:spinner animate-spin" />
                    Loading models...
                  </div>
                </div>
              ) : filteredModels.length === 0 ? (
                <div className="px-3 py-3 text-sm">
                  <div className="text-bolt-elements-textTertiary mb-1">
                    {modelMenu.debouncedQuery
                      ? `No models match "${modelMenu.debouncedQuery}"${showFreeModelsOnly ? ' (free only)' : ''}`
                      : showFreeModelsOnly
                        ? 'No free models available'
                        : provider?.name && LOCAL_PROVIDERS.includes(provider.name)
                          ? `No models found — is ${provider.name} running?`
                          : 'No models available'}
                  </div>
                  {!modelMenu.debouncedQuery && provider?.name && LOCAL_PROVIDERS.includes(provider.name) && (
                    <div className="text-xs text-bolt-elements-textTertiary mt-1">
                      Make sure {provider.name} is running and has at least one model loaded.
                      {provider.name === 'Ollama' && ' Try: ollama pull llama3.2'}
                      {provider.name === 'LMStudio' && ' Load a model in LM Studio first.'}
                    </div>
                  )}
                  {modelMenu.debouncedQuery && (
                    <div className="mt-2 pt-2 border-t border-bolt-elements-borderColor">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();

                          const customModelName = modelMenu.debouncedQuery.trim();

                          if (customModelName && provider) {
                            selectModel({
                              name: customModelName,
                              label: customModelName,
                              provider: provider.name,
                              maxTokenAllowed: 8192,
                            });
                            modelMenu.closeAndReset();
                          }
                        }}
                        className="w-full rounded-md bg-purple-600/20 px-3 py-1.5 text-xs font-medium text-purple-400 hover:bg-purple-600/30 transition-colors flex items-center justify-center gap-1.5"
                      >
                        <span>+ Use &ldquo;{modelMenu.debouncedQuery.trim()}&rdquo; as model</span>
                      </button>
                    </div>
                  )}
                  {showFreeModelsOnly && !modelMenu.debouncedQuery && (
                    <div className="text-xs text-bolt-elements-textTertiary">
                      Try disabling the "Free models only" filter to see all available models
                    </div>
                  )}
                </div>
              ) : (
                filteredModels.map((modelOption, index) => (
                  <div
                    ref={(el) => {
                      modelMenu.optionsRef.current[index] = el;
                    }}
                    key={modelOption.name}
                    role="option"
                    aria-selected={model === modelOption.name}
                    className={classNames(
                      'px-3 py-2 text-sm cursor-pointer',
                      'hover:bg-purple-600/20',
                      'text-gray-100',
                      'outline-none',
                      model === modelOption.name || modelMenu.focusedIndex === index ? 'bg-purple-600/25' : undefined,
                      modelMenu.focusedIndex === index ? 'ring-1 ring-inset ring-purple-500/60' : undefined,
                    )}
                    onClick={(e) => {
                      e.stopPropagation();
                      selectModel(modelOption);
                      modelMenu.closeAndReset();
                    }}
                    tabIndex={modelMenu.focusedIndex === index ? 0 : -1}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex-1 min-w-0">
                        <div className="truncate">
                          <span>{highlightText(modelOption.label, modelMenu.debouncedQuery)}</span>
                        </div>
                        <div className="flex items-center gap-2 mt-0.5">
                          <span className="text-xs text-bolt-elements-textTertiary">
                            {formatContextSize(modelOption.maxTokenAllowed)} tokens
                          </span>
                          {modelMenu.debouncedQuery && (modelOption as any).searchScore > 70 && (
                            <span className="text-xs text-green-500 font-medium">
                              {(modelOption as any).searchScore.toFixed(0)}% match
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 ml-2">
                        {isModelLikelyFree(modelOption, provider?.name) && (
                          <span className="i-ph:gift text-xs text-purple-400" title="Free model" />
                        )}
                        {model === modelOption.name && (
                          <span className="i-ph:check text-xs text-green-500" title="Selected" />
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
