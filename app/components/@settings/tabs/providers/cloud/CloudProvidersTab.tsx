import { useStore } from '@nanostores/react';
import { motion } from 'framer-motion';
import { Activity, Cpu, Key, Link, Plus, Trash2 } from 'lucide-react';
import React, { useEffect, useState, useCallback } from 'react';
import type { IconType } from 'react-icons';
import { BiCodeBlock, BiChip } from 'react-icons/bi';
import { BsRobot, BsCloud } from 'react-icons/bs';
import { FaCloud, FaBrain } from 'react-icons/fa';
import { SiGoogle, SiGithub, SiHuggingface, SiPerplexity } from 'react-icons/si';
import { TbBrain, TbCloudComputing } from 'react-icons/tb';
import { toast } from 'react-toastify';
import { AddCustomProviderModal } from '~/components/@settings/tabs/providers/AddCustomProviderModal';
import HealthStatusBadge from '~/components/@settings/tabs/providers/local/HealthStatusBadge';
import { getApiKeysFromCookies } from '~/components/chat/APIKeyManager';
import { Button } from '~/components/ui/Button';
import { Switch } from '~/components/ui/Switch';
import { API_KEYS_UPDATED_EVENT, type ApiKeysUpdatedDetail } from '~/lib/api/apiKeys';
import { setSecureCookie } from '~/lib/api/secure-cookies';
import { useSettings } from '~/lib/hooks/useSettings';
import { checkProviderHealth, clearProviderHealth, providerHealthStore } from '~/lib/services/providerHealthClient';
import { logStore } from '~/lib/stores/logs';
import { URL_CONFIGURABLE_PROVIDERS, deleteCustomProvider } from '~/lib/stores/settings';
import type { IProviderConfig } from '~/types/model';
import { classNames } from '~/utils/classNames';
import { providerBaseUrlEnvKeys } from '~/utils/constants';

// Add type for provider names to ensure type safety
type ProviderName =
  | 'AmazonBedrock'
  | 'Anthropic'
  | 'Cerebras'
  | 'Cohere'
  | 'Deepseek'
  | 'Fireworks'
  | 'Github'
  | 'Google'
  | 'Groq'
  | 'HuggingFace'
  | 'Hyperbolic'
  | 'Mistral'
  | 'Moonshot'
  | 'OpenAI'
  | 'OpenRouter'
  | 'Perplexity'
  | 'Together'
  | 'XAI'
  | 'xAI'
  | 'Z.ai';

// Update the PROVIDER_ICONS type to use the ProviderName type
const PROVIDER_ICONS: Partial<Record<ProviderName, IconType>> = {
  AmazonBedrock: FaCloud,
  Anthropic: FaBrain,
  Cerebras: BiChip,
  Cohere: BiChip,
  Deepseek: BiCodeBlock,
  Fireworks: FaCloud,
  Github: SiGithub,
  Google: SiGoogle,
  Groq: BsCloud,
  HuggingFace: SiHuggingface,
  Hyperbolic: TbCloudComputing,
  Mistral: TbBrain,
  Moonshot: BsCloud,
  OpenAI: BsRobot,
  OpenRouter: FaCloud,
  Perplexity: SiPerplexity,
  Together: BsCloud,
  XAI: BsRobot,
  xAI: BsRobot,
  'Z.ai': BsRobot,
};

// Update PROVIDER_DESCRIPTIONS to use the same type
const PROVIDER_DESCRIPTIONS: Partial<Record<ProviderName, string>> = {
  Anthropic: 'Access Claude and other Anthropic models',
  Deepseek: 'Access DeepSeek reasoning and coding models',
  Github: 'Use models hosted through GitHub Models',
  Google: 'Access Gemini models through Google AI',
  Mistral: 'Use Mistral and Codestral models',
  OpenAI: 'Use GPT-4o, o-series, and other OpenAI models',
  OpenRouter: 'Unified API gateway for hundreds of models',
  Together: 'Run open models via Together AI',
  xAI: 'Access Grok models from xAI',
};

const CloudProvidersTab = () => {
  const settings = useSettings();
  const healthMap = useStore(providerHealthStore);
  const [editingProvider, setEditingProvider] = useState<string | null>(null);
  const [tempBaseUrl, setTempBaseUrl] = useState('');
  const [editingKeyFor, setEditingKeyFor] = useState<string | null>(null);
  const [tempApiKey, setTempApiKey] = useState('');
  const [editingModelsFor, setEditingModelsFor] = useState<string | null>(null);
  const [tempCustomModels, setTempCustomModels] = useState('');
  const [testingProvider, setTestingProvider] = useState<string | null>(null);
  const [apiKeys, setApiKeys] = useState<Record<string, string>>(() => getApiKeysFromCookies());
  const [filteredProviders, setFilteredProviders] = useState<IProviderConfig[]>([]);
  const [categoryEnabled, setCategoryEnabled] = useState<boolean>(false);
  const [isAddCustomModalOpen, setIsAddCustomModalOpen] = useState(false);

  useEffect(() => {
    setApiKeys(getApiKeysFromCookies());

    const handleApiKeysUpdated = (event: Event) => {
      const detail = (event as CustomEvent<ApiKeysUpdatedDetail>).detail;

      if (detail?.apiKeys) {
        setApiKeys(detail.apiKeys);
      } else {
        setApiKeys(getApiKeysFromCookies());
      }
    };

    window.addEventListener(API_KEYS_UPDATED_EVENT, handleApiKeysUpdated);

    return () => window.removeEventListener(API_KEYS_UPDATED_EVENT, handleApiKeysUpdated);
  }, []);

  // Load and filter providers
  useEffect(() => {
    const newFilteredProviders = Object.entries(settings.providers || {})
      .filter(([key]) => !['Ollama', 'LMStudio', 'OpenAILike'].includes(key))
      .map(([key, value]) => ({
        name: key,
        displayName: value.displayName || value.settings.displayName || key,
        isCustom: value.isCustom || value.settings.isCustom || false,
        settings: value.settings,
        staticModels: value.staticModels || [],
        getDynamicModels: value.getDynamicModels,
        getApiKeyLink: value.getApiKeyLink,
        labelForGetApiKey: value.labelForGetApiKey,
        icon: value.icon,
      }));

    const sorted = newFilteredProviders.sort((a, b) =>
      (a.displayName || a.name).localeCompare(b.displayName || b.name),
    );
    setFilteredProviders(sorted);

    // Update category enabled state
    const allEnabled = newFilteredProviders.every((p) => p.settings.enabled);
    setCategoryEnabled(allEnabled);
  }, [settings.providers]);

  const handleToggleCategory = useCallback(
    (enabled: boolean) => {
      filteredProviders.forEach((provider) => {
        settings.updateProviderSettings(provider.name, { ...provider.settings, enabled });
      });

      setCategoryEnabled(enabled);
      toast.success(enabled ? 'All cloud providers enabled' : 'All cloud providers disabled');
    },
    [filteredProviders, settings],
  );

  const handleToggleProvider = useCallback(
    (provider: IProviderConfig, enabled: boolean) => {
      settings.updateProviderSettings(provider.name, { ...provider.settings, enabled });

      if (enabled) {
        logStore.logProvider(`Provider ${provider.name} enabled`, { provider: provider.name });
        toast.success(`${provider.displayName || provider.name} enabled`);

        if (apiKeys[provider.name] || provider.settings.isCustom) {
          void checkProviderHealth({
            provider: provider.name,
            baseUrl: provider.settings.baseUrl,
            apiKey: apiKeys[provider.name],
            customModels: provider.settings.customModels,
          });
        }
      } else {
        logStore.logProvider(`Provider ${provider.name} disabled`, { provider: provider.name });
        toast.success(`${provider.displayName || provider.name} disabled`);
      }
    },
    [apiKeys, settings],
  );

  const handleUpdateBaseUrl = useCallback(
    (provider: IProviderConfig, baseUrl: string) => {
      const newBaseUrl: string | undefined = baseUrl.trim() || undefined;

      settings.updateProviderSettings(provider.name, { ...provider.settings, baseUrl: newBaseUrl });
      clearProviderHealth(provider.name);

      logStore.logProvider(`Base URL updated for ${provider.name}`, {
        provider: provider.name,
        baseUrl: newBaseUrl,
      });
      toast.success(`${provider.displayName || provider.name} base URL updated`);
      setEditingProvider(null);

      if (provider.settings.enabled && newBaseUrl) {
        void checkProviderHealth({
          provider: provider.name,
          baseUrl: newBaseUrl,
          apiKey: apiKeys[provider.name],
          customModels: provider.settings.customModels,
        });
      }
    },
    [apiKeys, settings],
  );

  const handleSaveApiKey = useCallback((provider: IProviderConfig, keyValue: string) => {
    const cleanKey = keyValue.trim();
    const updatedKeys = { ...getApiKeysFromCookies(), [provider.name]: cleanKey };
    setApiKeys(updatedKeys);
    setSecureCookie('apiKeys', JSON.stringify(updatedKeys));

    window.dispatchEvent(
      new CustomEvent<ApiKeysUpdatedDetail>(API_KEYS_UPDATED_EVENT, {
        detail: { apiKeys: updatedKeys, providerName: provider.name },
      }),
    );

    clearProviderHealth(provider.name);
    setEditingKeyFor(null);
    toast.success(`${provider.displayName || provider.name} API key updated`);

    if (provider.settings.enabled) {
      void checkProviderHealth({
        provider: provider.name,
        baseUrl: provider.settings.baseUrl,
        apiKey: cleanKey,
        customModels: provider.settings.customModels,
      });
    }
  }, []);

  const handleSaveCustomModels = useCallback(
    (provider: IProviderConfig, modelsText: string) => {
      const cleanModels = modelsText.trim();
      settings.updateProviderSettings(provider.name, {
        ...provider.settings,
        customModels: cleanModels,
      });
      clearProviderHealth(provider.name);
      setEditingModelsFor(null);
      toast.success(`${provider.displayName || provider.name} custom models updated`);
    },
    [settings],
  );

  const handleTestConnection = useCallback(
    async (provider: IProviderConfig) => {
      setTestingProvider(provider.name);

      try {
        await checkProviderHealth({
          provider: provider.name,
          baseUrl: provider.settings.baseUrl,
          apiKey: apiKeys[provider.name],
          customModels: provider.settings.customModels,
        });
      } finally {
        setTestingProvider(null);
      }
    },
    [apiKeys],
  );

  return (
    <div className="space-y-6">
      <motion.div
        className="space-y-4"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
      >
        <div className="flex items-center justify-between gap-4 mt-8 mb-4">
          <div className="flex items-center gap-2">
            <div
              className={classNames(
                'w-8 h-8 flex items-center justify-center rounded-lg',
                'bg-bolt-elements-background-depth-3',
                'text-purple-500',
              )}
            >
              <TbCloudComputing className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-md font-medium text-bolt-elements-textPrimary">Cloud providers</h4>
              <p className="text-sm text-bolt-elements-textSecondary">
                Choose which providers appear in the model picker and verify their connections.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Button
              size="sm"
              onClick={() => setIsAddCustomModalOpen(true)}
              className="nova-gradient-btn rounded-xl gap-2 font-medium transition-all duration-200"
            >
              <Plus className="w-4 h-4" />
              Add Custom Provider
            </Button>
            <div className="flex items-center gap-2">
              <span className="text-sm text-bolt-elements-textSecondary">Enable all cloud providers</span>
              <Switch checked={categoryEnabled} onCheckedChange={handleToggleCategory} />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredProviders.map((provider, index) => {
            const isCustom = Boolean(provider.isCustom || provider.settings.isCustom);

            const isUrlConfigurable =
              URL_CONFIGURABLE_PROVIDERS.includes(provider.name) ||
              isCustom ||
              Boolean(providerBaseUrlEnvKeys[provider.name]?.baseUrlKey);

            const title = provider.displayName || provider.name;
            const health = healthMap[provider.name];
            const isTesting = testingProvider === provider.name;
            const badgeStatus = isTesting ? 'checking' : health?.badgeStatus || 'unknown';
            const hasKey = Boolean(apiKeys[provider.name]);

            return (
              <motion.div
                key={provider.name}
                className={classNames(
                  'rounded-2xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2/90 text-bolt-elements-textPrimary',
                  'transition-colors hover:border-bolt-elements-borderColorActive hover:bg-bolt-elements-background-depth-3',
                  'relative overflow-hidden group',
                  'flex flex-col',
                )}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(index * 0.03, 0.3) }}
              >
                <div className="flex items-start gap-4 p-4">
                  <div
                    className={classNames(
                      'w-10 h-10 shrink-0 flex items-center justify-center rounded-xl',
                      'bg-bolt-elements-background-depth-3 group-hover:bg-bolt-elements-background-depth-4',
                      'transition-all duration-200',
                      provider.settings.enabled ? 'text-purple-500' : 'text-bolt-elements-textSecondary',
                    )}
                  >
                    <div className="w-6 h-6">
                      {React.createElement(PROVIDER_ICONS[provider.name as ProviderName] || BsRobot, {
                        className: 'w-full h-full',
                        'aria-label': `${title} logo`,
                      })}
                    </div>
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-3 mb-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-medium text-bolt-elements-textPrimary group-hover:text-purple-500 transition-colors">
                            {title}
                          </h4>
                          {isCustom && (
                            <span className="px-2 py-0.5 text-[11px] rounded-full bg-purple-500/10 text-purple-400 font-medium">
                              Custom API
                            </span>
                          )}
                          {provider.settings.enabled && (
                            <HealthStatusBadge
                              status={badgeStatus}
                              responseTime={health?.latencyMs}
                              className="py-0.5 px-2"
                            />
                          )}
                        </div>
                        <p className="text-xs text-bolt-elements-textSecondary mt-0.5">
                          {PROVIDER_DESCRIPTIONS[provider.name as keyof typeof PROVIDER_DESCRIPTIONS] ||
                            (isCustom
                              ? 'Custom OpenAI-compatible API endpoint'
                              : isUrlConfigurable
                                ? 'Configure custom endpoint for this provider'
                                : 'Standard AI provider integration')}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {isCustom && (
                          <button
                            type="button"
                            onClick={() => {
                              clearProviderHealth(provider.name);
                              deleteCustomProvider(provider.name);
                              toast.success(`Removed ${title}`);
                            }}
                            title={`Delete ${title}`}
                            className="rounded-lg p-1 text-red-400 hover:bg-red-500/10 hover:text-red-300 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                        <Switch
                          checked={provider.settings.enabled}
                          onCheckedChange={(checked) => handleToggleProvider(provider, checked)}
                        />
                      </div>
                    </div>

                    {provider.settings.enabled && (
                      <div className="mt-3 space-y-2.5 border-t border-bolt-elements-borderColor/60 pt-3">
                        {/* API Key + Test Connection */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-medium text-bolt-elements-textSecondary">API Key</span>
                            <button
                              type="button"
                              onClick={() => void handleTestConnection(provider)}
                              disabled={isTesting}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 hover:text-emerald-300 transition-colors disabled:opacity-50"
                            >
                              <Activity className={classNames('w-3 h-3', isTesting && 'animate-pulse')} />
                              {isTesting ? 'Checking...' : 'Test Connection'}
                            </button>
                          </div>

                          {editingKeyFor === provider.name ? (
                            <div className="flex items-center gap-2">
                              <input
                                type="password"
                                value={tempApiKey}
                                placeholder={`Enter ${title} API key`}
                                className="flex-1 px-3 py-1.5 rounded-lg text-xs bg-bolt-elements-background-depth-1 border border-bolt-elements-borderColor text-bolt-elements-textPrimary placeholder-bolt-elements-textTertiary focus:outline-none focus:ring-1 focus:ring-purple-500/40"
                                onChange={(e) => setTempApiKey(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    handleSaveApiKey(provider, tempApiKey);
                                  } else if (e.key === 'Escape') {
                                    setEditingKeyFor(null);
                                  }
                                }}
                                autoFocus
                              />
                              <button
                                type="button"
                                onClick={() => handleSaveApiKey(provider, tempApiKey)}
                                className="rounded-lg bg-green-500/20 px-2.5 py-1.5 text-xs font-medium text-green-400 hover:bg-green-500/30 transition-colors"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingKeyFor(null)}
                                className="rounded-lg bg-red-500/20 px-2.5 py-1.5 text-xs font-medium text-red-400 hover:bg-red-500/30 transition-colors"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setTempApiKey(apiKeys[provider.name] || '');
                                setEditingKeyFor(provider.name);
                              }}
                              className="w-full px-3 py-1.5 rounded-lg text-left text-xs bg-bolt-elements-background-depth-1 border border-bolt-elements-borderColor hover:border-bolt-elements-borderColorActive transition-colors flex items-center gap-2 text-bolt-elements-textSecondary"
                            >
                              <Key className="w-3.5 h-3.5 shrink-0" />
                              <span className="font-mono truncate">
                                {hasKey ? '••••••••••••••••' : 'Click to set API Key (or uses server env)'}
                              </span>
                            </button>
                          )}
                        </div>

                        {/* Base URL */}
                        {isUrlConfigurable && (
                          <div className="space-y-1">
                            <span className="text-[11px] font-medium text-bolt-elements-textSecondary">
                              API Base URL
                            </span>
                            {editingProvider === provider.name ? (
                              <div className="flex items-center gap-2">
                                <input
                                  type="text"
                                  value={tempBaseUrl}
                                  placeholder={`Enter ${title} base URL`}
                                  className="flex-1 px-3 py-1.5 rounded-lg text-xs bg-bolt-elements-background-depth-1 border border-bolt-elements-borderColor text-bolt-elements-textPrimary placeholder-bolt-elements-textTertiary focus:outline-none focus:ring-1 focus:ring-purple-500/40"
                                  onChange={(e) => setTempBaseUrl(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      handleUpdateBaseUrl(provider, tempBaseUrl);
                                    } else if (e.key === 'Escape') {
                                      setEditingProvider(null);
                                    }
                                  }}
                                  autoFocus
                                />
                                <button
                                  type="button"
                                  onClick={() => handleUpdateBaseUrl(provider, tempBaseUrl)}
                                  className="rounded-lg bg-green-500/20 px-2.5 py-1.5 text-xs font-medium text-green-400 hover:bg-green-500/30 transition-colors"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingProvider(null)}
                                  className="rounded-lg bg-red-500/20 px-2.5 py-1.5 text-xs font-medium text-red-400 hover:bg-red-500/30 transition-colors"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                className="w-full px-3 py-1.5 rounded-lg text-left text-xs bg-bolt-elements-background-depth-1 border border-bolt-elements-borderColor hover:border-bolt-elements-borderColorActive transition-colors flex items-center gap-2 text-bolt-elements-textSecondary"
                                onClick={() => {
                                  setTempBaseUrl(provider.settings.baseUrl || '');
                                  setEditingProvider(provider.name);
                                }}
                              >
                                <Link className="w-3.5 h-3.5 shrink-0" />
                                <span className="font-mono break-all">
                                  {provider.settings.baseUrl || 'Click to set base URL'}
                                </span>
                              </button>
                            )}

                            {providerBaseUrlEnvKeys[provider.name]?.baseUrlKey && (
                              <div className="mt-1 text-[11px] text-green-500 flex items-center gap-1">
                                <div className="i-ph:info" />
                                <span>Environment URL configurable via .env</span>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Custom Models */}
                        {isCustom && (
                          <div className="space-y-1">
                            <span className="text-[11px] font-medium text-bolt-elements-textSecondary">
                              Custom Models (Comma-separated)
                            </span>
                            {editingModelsFor === provider.name ? (
                              <div className="flex items-center gap-2">
                                <input
                                  type="text"
                                  value={tempCustomModels}
                                  placeholder="E.g., gpt-4o, deepseek-chat"
                                  className="flex-1 px-3 py-1.5 rounded-lg text-xs bg-bolt-elements-background-depth-1 border border-bolt-elements-borderColor text-bolt-elements-textPrimary placeholder-bolt-elements-textTertiary focus:outline-none focus:ring-1 focus:ring-purple-500/40"
                                  onChange={(e) => setTempCustomModels(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      handleSaveCustomModels(provider, tempCustomModels);
                                    } else if (e.key === 'Escape') {
                                      setEditingModelsFor(null);
                                    }
                                  }}
                                  autoFocus
                                />
                                <button
                                  type="button"
                                  onClick={() => handleSaveCustomModels(provider, tempCustomModels)}
                                  className="rounded-lg bg-green-500/20 px-2.5 py-1.5 text-xs font-medium text-green-400 hover:bg-green-500/30 transition-colors"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingModelsFor(null)}
                                  className="rounded-lg bg-red-500/20 px-2.5 py-1.5 text-xs font-medium text-red-400 hover:bg-red-500/30 transition-colors"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                className="w-full px-3 py-1.5 rounded-lg text-left text-xs bg-bolt-elements-background-depth-1 border border-bolt-elements-borderColor hover:border-bolt-elements-borderColorActive transition-colors flex items-center gap-2 text-bolt-elements-textSecondary"
                                onClick={() => {
                                  setTempCustomModels(provider.settings.customModels || '');
                                  setEditingModelsFor(provider.name);
                                }}
                              >
                                <Cpu className="w-3.5 h-3.5 shrink-0" />
                                <span className="font-mono truncate">
                                  {provider.settings.customModels || 'Click to add custom models (e.g., gpt-4o)'}
                                </span>
                              </button>
                            )}
                          </div>
                        )}

                        {health?.message && (
                          <p
                            className={classNames(
                              'text-[11px] font-medium pt-0.5',
                              health.color === 'green'
                                ? 'text-green-400'
                                : health.color === 'red'
                                  ? 'text-red-400'
                                  : 'text-bolt-elements-textSecondary',
                            )}
                          >
                            {health.message}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <motion.div
                  className="absolute inset-0 border-2 border-[#7C5CFF]/0 rounded-2xl pointer-events-none"
                  animate={{
                    borderColor: provider.settings.enabled ? 'rgba(124, 92, 255, 0.28)' : 'rgba(124, 92, 255, 0)',
                    scale: provider.settings.enabled ? 1 : 0.98,
                  }}
                  transition={{ duration: 0.2 }}
                />
              </motion.div>
            );
          })}
        </div>
      </motion.div>

      <AddCustomProviderModal
        open={isAddCustomModalOpen}
        onClose={() => setIsAddCustomModalOpen(false)}
        onSuccess={(providerName) => {
          void checkProviderHealth({ provider: providerName });
        }}
      />
    </div>
  );
};

export default CloudProvidersTab;
