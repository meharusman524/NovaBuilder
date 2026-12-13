import { useStore } from '@nanostores/react';
import { Link, Server, Monitor, Globe, Key, Trash2, RefreshCw, Cpu, Activity } from 'lucide-react';
import React, { useState, useEffect } from 'react';
import HealthStatusBadge from './HealthStatusBadge';
import { PROVIDER_DESCRIPTIONS } from './types';
import { getApiKeysFromCookies } from '~/components/chat/APIKeyManager';
import { Card } from '~/components/ui/Card';
import { Switch } from '~/components/ui/Switch';
import { API_KEYS_UPDATED_EVENT, type ApiKeysUpdatedDetail } from '~/lib/api/apiKeys';
import { setSecureCookie } from '~/lib/api/secure-cookies';
import { emitLocalModelsUpdated, probeLocalProviderReachable } from '~/lib/modules/llm/local-discovery';
import { checkProviderHealth, clearProviderHealth, providerHealthStore } from '~/lib/services/providerHealthClient';
import { providersStore } from '~/lib/stores/settings';
import type { IProviderConfig } from '~/types/model';
import { classNames } from '~/utils/classNames';

interface ProviderCardProps {
  provider: IProviderConfig;
  onToggle: (enabled: boolean) => void;
  onUpdateBaseUrl: (url: string) => void;
  onUpdateCustomModels?: (models: string) => void;
  onDelete?: () => void;
  isEditing: boolean;
  onStartEditing: () => void;
  onStopEditing: () => void;
}

function ProviderCard({
  provider,
  onToggle,
  onUpdateBaseUrl,
  onUpdateCustomModels,
  onDelete,
  isEditing,
  onStartEditing,
  onStopEditing,
}: ProviderCardProps) {
  const [apiKey, setApiKey] = useState('');
  const [isEditingKey, setIsEditingKey] = useState(false);
  const [tempKey, setTempKey] = useState('');

  const [tempBaseUrl, setTempBaseUrl] = useState(provider.settings.baseUrl || '');

  const [customModels, setCustomModels] = useState(provider.settings.customModels || '');
  const [isEditingModels, setIsEditingModels] = useState(false);
  const [tempModels, setTempModels] = useState(provider.settings.customModels || '');

  const [isTesting, setIsTesting] = useState(false);

  const [localActionNote, setLocalActionNote] = useState<{ tone: 'green' | 'red' | 'neutral'; text: string } | null>(
    null,
  );

  const healthMap = useStore(providerHealthStore);
  const health = healthMap[provider.name];

  const isCustomOrOpenAI = provider.name === 'OpenAILike' || Boolean(provider.settings.isCustom);

  useEffect(() => {
    setTempBaseUrl(provider.settings.baseUrl || '');
  }, [provider.settings.baseUrl]);

  useEffect(() => {
    if (isCustomOrOpenAI) {
      const keys = getApiKeysFromCookies();
      const currentKey = keys[provider.name] || '';
      setApiKey(currentKey);
      setTempKey(currentKey);
    }
  }, [provider.name, isCustomOrOpenAI]);

  useEffect(() => {
    setCustomModels(provider.settings.customModels || '');
    setTempModels(provider.settings.customModels || '');
  }, [provider.settings.customModels]);

  const handleSaveBaseUrl = () => {
    const trimmed = tempBaseUrl.trim();
    onUpdateBaseUrl(trimmed);
    onStopEditing();
    clearProviderHealth(provider.name);
    setLocalActionNote(null);

    if (provider.settings.enabled && trimmed) {
      void checkProviderHealth({
        provider: provider.name,
        baseUrl: trimmed,
        apiKey: isCustomOrOpenAI ? apiKey : undefined,
        customModels,
      });
    }
  };

  const handleSaveApiKey = () => {
    const cleanKey = tempKey.trim();
    setApiKey(cleanKey);

    const keys = getApiKeysFromCookies();
    const newKeys = { ...keys, [provider.name]: cleanKey };
    setSecureCookie('apiKeys', JSON.stringify(newKeys));
    window.dispatchEvent(
      new CustomEvent<ApiKeysUpdatedDetail>(API_KEYS_UPDATED_EVENT, {
        detail: { apiKeys: newKeys, providerName: provider.name },
      }),
    );
    setIsEditingKey(false);
    clearProviderHealth(provider.name);
    setLocalActionNote(null);

    if (provider.settings.enabled && provider.settings.baseUrl) {
      void checkProviderHealth({
        provider: provider.name,
        baseUrl: provider.settings.baseUrl,
        apiKey: cleanKey,
        customModels,
      });
    }
  };

  const handleSaveModels = () => {
    setCustomModels(tempModels);
    onUpdateCustomModels?.(tempModels);
    setIsEditingModels(false);
    clearProviderHealth(provider.name);
    setLocalActionNote(null);
  };

  const handleTestConnection = async () => {
    setIsTesting(true);
    setLocalActionNote(null);

    try {
      const result = await checkProviderHealth({
        provider: provider.name,
        baseUrl: provider.settings.baseUrl,
        apiKey: isCustomOrOpenAI ? apiKey : undefined,
        customModels,
      });

      setLocalActionNote({
        tone: result.color,
        text: result.message,
      });
    } finally {
      setIsTesting(false);
    }
  };

  const handleTestFetchModels = async () => {
    setIsTesting(true);
    setLocalActionNote({ tone: 'neutral', text: 'Fetching models and verifying connection...' });

    try {
      const keys = getApiKeysFromCookies();
      const allSettings = providersStore.get();
      const providerSettingMap: Record<string, any> = {};
      Object.keys(allSettings).forEach((k) => {
        providerSettingMap[k] = allSettings[k].settings;
      });

      const [healthResult, modelsRes] = await Promise.all([
        checkProviderHealth({
          provider: provider.name,
          baseUrl: provider.settings.baseUrl,
          apiKey: isCustomOrOpenAI ? apiKey : undefined,
          customModels,
        }),
        fetch(`/api/models/${encodeURIComponent(provider.name)}`, {
          headers: {
            'X-Api-Keys': JSON.stringify(keys),
            'X-Provider-Settings': JSON.stringify(providerSettingMap),
          },
        }),
      ]);

      let count = healthResult.modelsCount || 0;

      const modelsContentType = modelsRes.headers.get('content-type') || '';

      if (modelsRes.ok && modelsContentType.includes('application/json')) {
        const data = (await modelsRes.json()) as { modelList?: any[] };
        count = Math.max(count, data.modelList?.length || 0);
      }

      if ((provider.name === 'Ollama' || provider.name === 'LMStudio') && count === 0) {
        const browserProbe = await probeLocalProviderReachable(provider.name, provider.settings.baseUrl);

        if (browserProbe.reachable) {
          emitLocalModelsUpdated(provider.name, browserProbe.models);
          count = browserProbe.models.length;
        }
      }

      if (healthResult.status === 'connected') {
        setLocalActionNote({
          tone: 'green',
          text:
            count > 0
              ? `Connected (${count} model${count === 1 ? '' : 's'} ready${healthResult.latencyMs !== undefined ? `, ${healthResult.latencyMs}ms` : ''}).`
              : healthResult.message,
        });
      } else {
        setLocalActionNote({
          tone: healthResult.color,
          text: healthResult.message,
        });
      }
    } catch (error) {
      setLocalActionNote({
        tone: 'red',
        text: error instanceof Error ? error.message : `Failed to verify ${provider.name}.`,
      });
    } finally {
      setIsTesting(false);
    }
  };

  const getIcon = (providerName: string) => {
    switch (providerName) {
      case 'Ollama':
        return Server;
      case 'LMStudio':
        return Monitor;
      default:
        return Globe;
    }
  };

  const Icon = getIcon(provider.name);
  const title = provider.displayName || provider.name;
  const badgeStatus = isTesting ? 'checking' : health?.badgeStatus || 'unknown';
  const statusTone = health?.color || localActionNote?.tone || 'neutral';
  const statusText = localActionNote?.text || health?.message || null;

  return (
    <Card className="rounded-2xl border-bolt-elements-borderColor bg-bolt-elements-background-depth-2/90 transition-colors hover:border-bolt-elements-borderColorActive hover:bg-bolt-elements-background-depth-3">
      <div className="flex items-start justify-between gap-4 px-5 py-4">
        <div className="flex flex-1 items-start gap-4">
          <div
            className={classNames(
              'flex h-12 w-12 shrink-0 items-center justify-center rounded-xl transition-colors mt-0.5',
              provider.settings.enabled
                ? 'bg-[#7C5CFF]/15 ring-1 ring-[#7C5CFF]/35'
                : 'bg-bolt-elements-background-depth-3',
            )}
          >
            <Icon
              className={classNames(
                'h-5 w-5 transition-colors',
                provider.settings.enabled ? 'text-[#7C5CFF]' : 'text-bolt-elements-textSecondary',
              )}
            />
          </div>
          <div className="flex-1 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-bolt-elements-textPrimary">{title}</h3>
                  <span className="rounded-full bg-bolt-elements-background-depth-3 px-2 py-0.5 text-[11px] text-bolt-elements-textSecondary">
                    {provider.settings.isCustom
                      ? 'Custom Provider'
                      : provider.name === 'OpenAILike'
                        ? 'Custom API'
                        : 'Local'}
                  </span>
                  {provider.settings.enabled && (
                    <HealthStatusBadge status={badgeStatus} responseTime={health?.latencyMs} className="py-0.5 px-2" />
                  )}
                </div>
                <p className="text-sm text-bolt-elements-textSecondary">
                  {PROVIDER_DESCRIPTIONS[provider.name as keyof typeof PROVIDER_DESCRIPTIONS] ||
                    'Custom OpenAI-compatible API provider endpoint'}
                </p>
              </div>

              {provider.settings.isCustom && onDelete && (
                <button
                  type="button"
                  onClick={() => {
                    clearProviderHealth(provider.name);
                    onDelete();
                  }}
                  title="Delete Custom Provider"
                  className="rounded-lg p-1.5 text-red-400 hover:bg-red-500/10 hover:text-red-300 transition-colors"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>

            {provider.settings.enabled && (
              <div className="space-y-3 pt-1">
                {/* Base URL */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-medium text-bolt-elements-textPrimary">API Endpoint</label>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={handleTestConnection}
                        disabled={isTesting}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 hover:text-emerald-300 transition-colors disabled:opacity-50"
                      >
                        <Activity className={classNames('w-3 h-3', isTesting && 'animate-pulse')} />
                        Test Connection
                      </button>
                      <button
                        type="button"
                        onClick={handleTestFetchModels}
                        disabled={isTesting}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-purple-400 hover:text-purple-300 transition-colors disabled:opacity-50"
                      >
                        <RefreshCw className={classNames('w-3 h-3', isTesting && 'animate-spin')} />
                        Fetch Models
                      </button>
                    </div>
                  </div>

                  {isEditing ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={tempBaseUrl}
                        placeholder={`Enter ${title} base URL`}
                        className="flex-1 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 px-3 py-2 text-sm text-bolt-elements-textPrimary placeholder:text-bolt-elements-textTertiary focus:border-bolt-elements-borderColorActive focus:outline-none focus:ring-1 focus:ring-bolt-elements-borderColorActive"
                        onChange={(e) => setTempBaseUrl(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            handleSaveBaseUrl();
                          } else if (e.key === 'Escape') {
                            setTempBaseUrl(provider.settings.baseUrl || '');
                            onStopEditing();
                          }
                        }}
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={handleSaveBaseUrl}
                        className="rounded-lg bg-green-500/20 px-3 py-2 text-xs font-medium text-green-400 hover:bg-green-500/30 transition-colors"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTempBaseUrl(provider.settings.baseUrl || '');
                          onStopEditing();
                        }}
                        className="rounded-lg bg-red-500/20 px-3 py-2 text-xs font-medium text-red-400 hover:bg-red-500/30 transition-colors"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setTempBaseUrl(provider.settings.baseUrl || '');
                        onStartEditing();
                      }}
                      className="group w-full rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 px-3 py-2 text-left text-sm transition-colors hover:border-bolt-elements-borderColorActive hover:bg-bolt-elements-background-depth-3"
                    >
                      <div className="flex items-center gap-3 text-bolt-elements-textSecondary group-hover:text-bolt-elements-textPrimary">
                        <Link className="w-4 h-4 group-hover:text-purple-500 transition-colors shrink-0" />
                        <span className="break-all font-mono text-xs">
                          {provider.settings.baseUrl || 'Click to set base URL'}
                        </span>
                      </div>
                    </button>
                  )}

                  {statusText && (
                    <p
                      className={classNames(
                        'text-[11px] font-medium',
                        statusTone === 'green'
                          ? 'text-green-400'
                          : statusTone === 'red'
                            ? 'text-red-400'
                            : 'text-bolt-elements-textSecondary',
                      )}
                    >
                      {statusText}
                    </p>
                  )}
                </div>

                {/* API Key */}
                {isCustomOrOpenAI && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-bolt-elements-textPrimary">API Key</label>
                    {isEditingKey ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="password"
                          value={tempKey}
                          placeholder="Enter API Key"
                          className="flex-1 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 px-3 py-2 text-sm text-bolt-elements-textPrimary placeholder:text-bolt-elements-textTertiary focus:border-bolt-elements-borderColorActive focus:outline-none focus:ring-1 focus:ring-bolt-elements-borderColorActive"
                          onChange={(e) => setTempKey(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              handleSaveApiKey();
                            } else if (e.key === 'Escape') {
                              setIsEditingKey(false);
                            }
                          }}
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={handleSaveApiKey}
                          className="rounded-lg bg-green-500/20 px-3 py-2 text-xs font-medium text-green-400 hover:bg-green-500/30 transition-colors"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsEditingKey(false)}
                          className="rounded-lg bg-red-500/20 px-3 py-2 text-xs font-medium text-red-400 hover:bg-red-500/30 transition-colors"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setTempKey(apiKey);
                          setIsEditingKey(true);
                        }}
                        className="group w-full rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 px-3 py-2 text-left text-sm transition-colors hover:border-bolt-elements-borderColorActive hover:bg-bolt-elements-background-depth-3"
                      >
                        <div className="flex items-center gap-3 text-bolt-elements-textSecondary group-hover:text-bolt-elements-textPrimary">
                          <Key className="w-4 h-4 group-hover:text-purple-500 transition-colors shrink-0" />
                          <span className="font-mono text-xs">
                            {apiKey ? '••••••••••••••••' : 'Click to set API Key (optional for open local endpoints)'}
                          </span>
                        </div>
                      </button>
                    )}
                  </div>
                )}

                {/* Custom Models */}
                {isCustomOrOpenAI && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-bolt-elements-textPrimary">
                      Custom Models (Optional Fallback)
                    </label>
                    {isEditingModels ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={tempModels}
                          placeholder="E.g. gpt-4o, claude-3-5-sonnet, deepseek-chat"
                          className="flex-1 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 px-3 py-2 text-sm text-bolt-elements-textPrimary placeholder:text-bolt-elements-textTertiary focus:border-bolt-elements-borderColorActive focus:outline-none focus:ring-1 focus:ring-bolt-elements-borderColorActive"
                          onChange={(e) => setTempModels(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              handleSaveModels();
                            } else if (e.key === 'Escape') {
                              setIsEditingModels(false);
                            }
                          }}
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={handleSaveModels}
                          className="rounded-lg bg-green-500/20 px-3 py-2 text-xs font-medium text-green-400 hover:bg-green-500/30 transition-colors"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsEditingModels(false)}
                          className="rounded-lg bg-red-500/20 px-3 py-2 text-xs font-medium text-red-400 hover:bg-red-500/30 transition-colors"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setTempModels(customModels);
                          setIsEditingModels(true);
                        }}
                        className="group w-full rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 px-3 py-2 text-left text-sm transition-colors hover:border-bolt-elements-borderColorActive hover:bg-bolt-elements-background-depth-3"
                      >
                        <div className="flex items-center gap-3 text-bolt-elements-textSecondary group-hover:text-bolt-elements-textPrimary">
                          <Cpu className="w-4 h-4 group-hover:text-purple-500 transition-colors shrink-0" />
                          <span className="font-mono text-xs truncate">
                            {customModels || 'Click to specify custom model names (e.g. gpt-4o, deepseek-chat)'}
                          </span>
                        </div>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="shrink-0 pt-0.5">
          <Switch
            checked={provider.settings.enabled}
            onCheckedChange={onToggle}
            aria-label={`Toggle ${title} provider`}
          />
        </div>
      </div>
    </Card>
  );
}

export default ProviderCard;
