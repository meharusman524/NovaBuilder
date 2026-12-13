import {
  AlertTriangle,
  Cpu,
  Server,
  BookOpen,
  Activity,
  PackageOpen,
  Monitor,
  Loader2,
  RotateCw,
  ExternalLink,
  Plus,
} from 'lucide-react';
import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import ErrorBoundary from './ErrorBoundary';
import { ModelCardSkeleton } from './LoadingSkeleton';
import ModelCard from './ModelCard';
import ProviderCard from './ProviderCard';
import SetupGuide from './SetupGuide';
import StatusDashboard from './StatusDashboard';
import { OLLAMA_API_URL } from './types';
import type { OllamaModel, LMStudioModel } from './types';
import { AddCustomProviderModal } from '~/components/@settings/tabs/providers/AddCustomProviderModal';
import { OllamaModelSettings } from '~/components/chat/OllamaModelSettings';
import { Button } from '~/components/ui/Button';

import { Card, CardContent, CardHeader } from '~/components/ui/Card';
import { Switch } from '~/components/ui/Switch';
import { useToast } from '~/components/ui/use-toast';
import { useLocalModelHealth } from '~/lib/hooks/useLocalModelHealth';
import { useSettings } from '~/lib/hooks/useSettings';
import { emitLocalModelsUpdated } from '~/lib/modules/llm/local-discovery';
import { checkProviderHealth } from '~/lib/services/providerHealthClient';
import { logStore } from '~/lib/stores/logs';
import { LOCAL_PROVIDERS, deleteCustomProvider } from '~/lib/stores/settings';
import type { IProviderConfig } from '~/types/model';
import { providerBaseUrlEnvKeys } from '~/utils/constants';

// Type definitions
type ViewMode = 'dashboard' | 'guide' | 'status';

export default function LocalProvidersTab() {
  const { providers, updateProviderSettings } = useSettings();
  const [viewMode, setViewMode] = useState<ViewMode>('dashboard');
  const [editingProvider, setEditingProvider] = useState<string | null>(null);
  const [ollamaModels, setOllamaModels] = useState<OllamaModel[]>([]);
  const [lmStudioModels, setLMStudioModels] = useState<LMStudioModel[]>([]);
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [isLoadingLMStudioModels, setIsLoadingLMStudioModels] = useState(false);
  const [ollamaError, setOllamaError] = useState<string | null>(null);
  const [lmStudioError, setLMStudioError] = useState<string | null>(null);
  const [isAddCustomModalOpen, setIsAddCustomModalOpen] = useState(false);
  const { toast } = useToast();
  const { startMonitoring, stopMonitoring } = useLocalModelHealth();
  const activeMonitorsRef = useRef<Map<string, string>>(new Map());

  // Memoized filtered providers to prevent unnecessary re-renders
  const filteredProviders = useMemo(() => {
    return Object.entries(providers || {})
      .filter(
        ([key, value]) =>
          [...LOCAL_PROVIDERS, 'OpenAILike'].includes(key) || Boolean((value as IProviderConfig)?.settings?.isCustom),
      )
      .map(([key, value]) => {
        const provider = value as IProviderConfig;

        const envKey = providerBaseUrlEnvKeys[key]?.baseUrlKey;
        const envUrl = envKey ? (import.meta.env[envKey] as string | undefined) : undefined;

        // Set default base URLs for local providers
        let defaultBaseUrl = provider.settings.baseUrl || envUrl;

        if (!defaultBaseUrl) {
          if (key === 'Ollama') {
            defaultBaseUrl = 'http://127.0.0.1:11434';
          } else if (key === 'LMStudio') {
            defaultBaseUrl = 'http://127.0.0.1:1234';
          }
        }

        return {
          name: key,
          displayName: provider.displayName || provider.settings.displayName || key,
          isCustom: provider.isCustom || provider.settings.isCustom || false,
          settings: {
            ...provider.settings,
            baseUrl: defaultBaseUrl,
          },
          staticModels: provider.staticModels || [],
          getDynamicModels: provider.getDynamicModels,
          getApiKeyLink: provider.getApiKeyLink,
          labelForGetApiKey: provider.labelForGetApiKey,
          icon: provider.icon,
        } as IProviderConfig;
      })
      .sort((a, b) => {
        // Custom sort: Ollama first, then LMStudio, then OpenAILike
        const order = { Ollama: 0, LMStudio: 1, OpenAILike: 2 };
        return (order[a.name as keyof typeof order] || 3) - (order[b.name as keyof typeof order] || 3);
      });
  }, [providers]);

  const categoryEnabled = useMemo(() => {
    return filteredProviders.length > 0 && filteredProviders.every((p) => p.settings.enabled);
  }, [filteredProviders]);

  const normalizeBaseUrl = useCallback((url: string) => url.trim().replace(/\/+$/, ''), []);

  const formatLocalConnectionError = useCallback((providerName: string, baseUrl: string, error: unknown): string => {
    const message = error instanceof Error ? error.message : 'Unable to reach server';

    const isMixedContentRisk =
      typeof window !== 'undefined' &&
      window.location.protocol === 'https:' &&
      /^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(baseUrl);

    if (
      isMixedContentRisk &&
      (message.includes('Failed to fetch') || message.includes('NetworkError') || error instanceof TypeError)
    ) {
      return `Browser blocked HTTP request to ${baseUrl} from an HTTPS page (Mixed Content) or ${providerName} is not running with CORS enabled.`;
    }

    if (message.includes('Failed to fetch') || message.includes('NetworkError') || error instanceof TypeError) {
      return `Could not connect to ${providerName} at ${baseUrl}. Make sure ${providerName} is running and CORS allows this origin.`;
    }

    return message;
  }, []);

  const ollamaBaseUrl = useMemo(() => {
    const ollamaProvider = filteredProviders.find((p) => p.name === 'Ollama');
    return normalizeBaseUrl(ollamaProvider?.settings.baseUrl || OLLAMA_API_URL);
  }, [filteredProviders, normalizeBaseUrl]);

  const lmStudioBaseUrl = useMemo(() => {
    const lmStudioProvider = filteredProviders.find((p) => p.name === 'LMStudio');
    return normalizeBaseUrl(lmStudioProvider?.settings.baseUrl || 'http://127.0.0.1:1234');
  }, [filteredProviders, normalizeBaseUrl]);

  const isOllamaEnabled = useMemo(
    () => Boolean(filteredProviders.find((p) => p.name === 'Ollama')?.settings.enabled),
    [filteredProviders],
  );

  const isLMStudioEnabled = useMemo(
    () => Boolean(filteredProviders.find((p) => p.name === 'LMStudio')?.settings.enabled),
    [filteredProviders],
  );

  // Start/stop health monitoring for enabled providers without restarting unchanged monitors
  useEffect(() => {
    const nextMonitors = new Map<string, string>();

    filteredProviders.forEach((provider) => {
      const rawUrl = provider.settings.baseUrl;
      const baseUrl = rawUrl ? normalizeBaseUrl(rawUrl) : '';

      if (provider.settings.enabled && baseUrl) {
        nextMonitors.set(provider.name, baseUrl);
      }
    });

    for (const [providerName, prevUrl] of activeMonitorsRef.current.entries()) {
      const nextUrl = nextMonitors.get(providerName);

      if (!nextUrl || nextUrl !== prevUrl) {
        stopMonitoring(providerName, prevUrl);
      }
    }

    for (const [providerName, nextUrl] of nextMonitors.entries()) {
      const prevUrl = activeMonitorsRef.current.get(providerName);

      if (prevUrl !== nextUrl) {
        startMonitoring(providerName, nextUrl);
        void checkProviderHealth({ provider: providerName, baseUrl: nextUrl });
      }
    }

    activeMonitorsRef.current = nextMonitors;
  }, [filteredProviders, normalizeBaseUrl, startMonitoring, stopMonitoring]);

  useEffect(() => {
    return () => {
      for (const [providerName, baseUrl] of activeMonitorsRef.current.entries()) {
        stopMonitoring(providerName, baseUrl);
      }

      activeMonitorsRef.current.clear();
    };
  }, [stopMonitoring]);

  const fetchOllamaModels = useCallback(
    async (baseUrl: string = ollamaBaseUrl) => {
      const normalizedUrl = normalizeBaseUrl(baseUrl || OLLAMA_API_URL);

      try {
        setIsLoadingModels(true);
        setOllamaError(null);

        const response = await fetch(`${normalizedUrl}/api/tags`);

        if (!response.ok) {
          throw new Error(`Ollama returned HTTP ${response.status}: ${response.statusText}`);
        }

        const data = (await response.json()) as { models?: OllamaModel[] };

        const loadedModels = (data.models || []).map((model) => ({
          ...model,
          status: 'idle' as const,
        }));
        setOllamaModels(loadedModels);
        emitLocalModelsUpdated(
          'Ollama',
          loadedModels
            .filter((model) => typeof model?.name === 'string' && model.name.length > 0)
            .map((model) => ({
              name: model.name,
              label: model.details?.parameter_size ? `${model.name} (${model.details.parameter_size})` : model.name,
              provider: 'Ollama',
              maxTokenAllowed: 8000,
            })),
        );
      } catch (error) {
        const message = formatLocalConnectionError('Ollama', normalizedUrl, error);
        console.warn('[LocalProvidersTab] Ollama models unavailable:', message);
        setOllamaError(message);
        setOllamaModels([]);
        emitLocalModelsUpdated('Ollama', []);
      } finally {
        setIsLoadingModels(false);
      }
    },
    [formatLocalConnectionError, normalizeBaseUrl, ollamaBaseUrl],
  );

  const fetchLMStudioModels = useCallback(
    async (baseUrl: string = lmStudioBaseUrl) => {
      const normalizedUrl = normalizeBaseUrl(baseUrl || 'http://127.0.0.1:1234');

      const modelsEndpoint = normalizedUrl.endsWith('/v1') ? `${normalizedUrl}/models` : `${normalizedUrl}/v1/models`;

      try {
        setIsLoadingLMStudioModels(true);
        setLMStudioError(null);

        const response = await fetch(modelsEndpoint);

        if (!response.ok) {
          throw new Error(`LM Studio returned HTTP ${response.status}: ${response.statusText}`);
        }

        const data = (await response.json()) as { data?: LMStudioModel[] };
        const loadedModels = data.data || [];
        setLMStudioModels(loadedModels);
        emitLocalModelsUpdated(
          'LMStudio',
          loadedModels
            .filter((model) => typeof model?.id === 'string' && model.id.length > 0)
            .map((model) => ({
              name: model.id,
              label: model.id,
              provider: 'LMStudio',
              maxTokenAllowed: 8000,
            })),
        );
      } catch (error) {
        const message = formatLocalConnectionError('LM Studio', normalizedUrl, error);
        console.warn('[LocalProvidersTab] LM Studio models unavailable:', message);
        setLMStudioError(message);
        setLMStudioModels([]);
        emitLocalModelsUpdated('LMStudio', []);
      } finally {
        setIsLoadingLMStudioModels(false);
      }
    },
    [formatLocalConnectionError, lmStudioBaseUrl, normalizeBaseUrl],
  );

  // Fetch Ollama models when enabled or URL changes
  useEffect(() => {
    if (isOllamaEnabled && ollamaBaseUrl) {
      fetchOllamaModels(ollamaBaseUrl);
    }
  }, [isOllamaEnabled, ollamaBaseUrl, fetchOllamaModels]);

  // Fetch LM Studio models when enabled or URL changes
  useEffect(() => {
    if (isLMStudioEnabled && lmStudioBaseUrl) {
      fetchLMStudioModels(lmStudioBaseUrl);
    }
  }, [isLMStudioEnabled, lmStudioBaseUrl, fetchLMStudioModels]);

  const handleToggleCategory = useCallback(
    async (enabled: boolean) => {
      filteredProviders.forEach((provider) => {
        updateProviderSettings(provider.name, { ...provider.settings, enabled });
      });
      toast(enabled ? 'All local providers enabled' : 'All local providers disabled');
    },
    [filteredProviders, updateProviderSettings, toast],
  );

  const handleToggleProvider = useCallback(
    (provider: IProviderConfig, enabled: boolean) => {
      updateProviderSettings(provider.name, {
        ...provider.settings,
        enabled,
      });

      logStore.logProvider(`Provider ${provider.name} ${enabled ? 'enabled' : 'disabled'}`, {
        provider: provider.name,
      });
      toast(`${provider.name} ${enabled ? 'enabled' : 'disabled'}`);
    },
    [updateProviderSettings, toast],
  );

  const handleUpdateBaseUrl = useCallback(
    (provider: IProviderConfig, newBaseUrl: string) => {
      updateProviderSettings(provider.name, {
        ...provider.settings,
        baseUrl: newBaseUrl,
      });
      toast(`${provider.name} base URL updated`);
    },
    [updateProviderSettings, toast],
  );

  const handleUpdateOllamaModel = async (modelName: string, baseUrl: string = ollamaBaseUrl) => {
    const normalizedUrl = normalizeBaseUrl(baseUrl || OLLAMA_API_URL);

    try {
      setOllamaModels((prev) => prev.map((m) => (m.name === modelName ? { ...m, status: 'updating' } : m)));

      const response = await fetch(`${normalizedUrl}/api/pull`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: modelName }),
      });

      if (!response.ok) {
        throw new Error(`Failed to update ${modelName}`);
      }

      // Handle streaming response
      const reader = response.body?.getReader();

      if (!reader) {
        throw new Error('No response reader available');
      }

      while (true) {
        const { done, value } = await reader.read();

        if (done) {
          break;
        }

        const text = new TextDecoder().decode(value);
        const lines = text.split('\n').filter(Boolean);

        for (const line of lines) {
          try {
            const data = JSON.parse(line);

            if (data.status && data.completed && data.total) {
              setOllamaModels((current) =>
                current.map((m) =>
                  m.name === modelName
                    ? {
                        ...m,
                        progress: {
                          current: data.completed,
                          total: data.total,
                          status: data.status,
                        },
                      }
                    : m,
                ),
              );
            }
          } catch {
            // Ignore parsing errors
          }
        }
      }

      setOllamaModels((prev) =>
        prev.map((m) => (m.name === modelName ? { ...m, status: 'updated', progress: undefined } : m)),
      );
      toast(`Successfully updated ${modelName}`);
    } catch {
      setOllamaModels((prev) =>
        prev.map((m) => (m.name === modelName ? { ...m, status: 'error', progress: undefined } : m)),
      );
      toast(`Failed to update ${modelName}`, { type: 'error' });
    }
  };

  const handleDeleteOllamaModel = async (modelName: string, baseUrl: string = ollamaBaseUrl) => {
    if (!window.confirm(`Are you sure you want to delete ${modelName}?`)) {
      return;
    }

    const normalizedUrl = normalizeBaseUrl(baseUrl || OLLAMA_API_URL);

    try {
      const response = await fetch(`${normalizedUrl}/api/delete`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: modelName }),
      });

      if (!response.ok) {
        throw new Error(`Failed to delete ${modelName}`);
      }

      setOllamaModels((current) => current.filter((m) => m.name !== modelName));
      toast(`Deleted ${modelName}`);
    } catch {
      toast(`Failed to delete ${modelName}`, { type: 'error' });
    }
  };

  // Render different views based on viewMode
  if (viewMode === 'guide') {
    return (
      <ErrorBoundary>
        <SetupGuide onBack={() => setViewMode('dashboard')} />
      </ErrorBoundary>
    );
  }

  if (viewMode === 'status') {
    return (
      <ErrorBoundary>
        <StatusDashboard onBack={() => setViewMode('dashboard')} />
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-8">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-[#7C5CFF]/20 to-[#4F7DFF]/20 flex items-center justify-center ring-1 ring-[#7C5CFF]/35">
              <Cpu className="w-6 h-6 text-[#7C5CFF]" />
            </div>
            <div>
              <h2 className="text-2xl font-semibold text-bolt-elements-textPrimary">Local providers</h2>
              <p className="text-sm text-bolt-elements-textSecondary">
                Set the server URL to use local models in NovaBuilder.
              </p>
            </div>
          </div>
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-bolt-elements-textSecondary">Enable All</span>
              <Switch
                checked={categoryEnabled}
                onCheckedChange={handleToggleCategory}
                aria-label="Toggle all local providers"
              />
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                onClick={() => setIsAddCustomModalOpen(true)}
                className="nova-gradient-btn rounded-xl gap-2 font-medium transition-all duration-200"
              >
                <Plus className="w-4 h-4" />
                Add Custom Provider
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setViewMode('guide')}
                className="rounded-xl bg-bolt-elements-background-depth-2 hover:bg-bolt-elements-background-depth-3 border-bolt-elements-borderColor hover:border-bolt-elements-borderColorActive transition-all duration-200 gap-2"
              >
                <BookOpen className="w-4 h-4" />
                Setup Guide
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setViewMode('status')}
                className="rounded-xl bg-bolt-elements-background-depth-2 hover:bg-bolt-elements-background-depth-3 border-bolt-elements-borderColor hover:border-bolt-elements-borderColorActive transition-all duration-200 gap-2"
              >
                <Activity className="w-4 h-4" />
                Status
              </Button>
            </div>
          </div>
        </div>

        {/* Provider Cards */}
        <div className="grid grid-cols-1 items-start gap-4">
          {filteredProviders.map((provider) => (
            <div key={provider.name} className="space-y-4">
              <ProviderCard
                provider={provider}
                onToggle={(enabled) => handleToggleProvider(provider, enabled)}
                onUpdateBaseUrl={(url) => handleUpdateBaseUrl(provider, url)}
                onUpdateCustomModels={(models) => {
                  updateProviderSettings(provider.name, { ...provider.settings, customModels: models });
                  toast.success(`${provider.displayName || provider.name} models updated`);
                }}
                onDelete={
                  provider.settings.isCustom
                    ? () => {
                        deleteCustomProvider(provider.name);
                        toast.success(`Removed ${provider.displayName || provider.name}`);
                      }
                    : undefined
                }
                isEditing={editingProvider === provider.name}
                onStartEditing={() => setEditingProvider(provider.name)}
                onStopEditing={() => setEditingProvider(null)}
              />

              {/* Ollama Models Section */}
              {provider.name === 'Ollama' && provider.settings.enabled && (
                <>
                  <OllamaModelSettings className="mt-4" />
                  <Card className="mt-4 bg-bolt-elements-background-depth-2">
                    <CardHeader className="pb-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <PackageOpen className="w-5 h-5 text-purple-500" />
                          <h3 className="text-lg font-semibold text-bolt-elements-textPrimary">Installed models</h3>
                        </div>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => fetchOllamaModels(provider.settings.baseUrl || OLLAMA_API_URL)}
                          disabled={isLoadingModels}
                          className="bg-transparent hover:bg-bolt-elements-background-depth-2"
                        >
                          {isLoadingModels ? (
                            <Loader2 className="w-4 h-4 animate-spin mr-2" />
                          ) : (
                            <RotateCw className="w-4 h-4 mr-2" />
                          )}
                          Refresh
                        </Button>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      {ollamaError && (
                        <div className="flex items-start gap-2.5 p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-xs text-red-400">
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>{ollamaError}</span>
                        </div>
                      )}
                      {isLoadingModels ? (
                        <div className="space-y-4">
                          {Array.from({ length: 3 }).map((_, i) => (
                            <ModelCardSkeleton key={i} />
                          ))}
                        </div>
                      ) : ollamaModels.length === 0 ? (
                        <div className="text-center py-8">
                          <PackageOpen className="w-16 h-16 mx-auto text-bolt-elements-textTertiary mb-4" />
                          <h3 className="text-lg font-medium text-bolt-elements-textPrimary mb-2">
                            No models installed
                          </h3>
                          <p className="text-sm text-bolt-elements-textSecondary mb-4">
                            Visit{' '}
                            <a
                              href="https://ollama.com/library"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-purple-500 hover:underline inline-flex items-center gap-1"
                            >
                              ollama.com/library
                              <ExternalLink className="w-3 h-3" />
                            </a>{' '}
                            to browse available models
                          </p>
                          <Button
                            variant="outline"
                            size="sm"
                            className="bg-gradient-to-r from-purple-500/8 to-purple-600/8 hover:from-purple-500/15 hover:to-purple-600/15 border-purple-500/25 hover:border-purple-500/40 transition-all duration-300 gap-2 group shadow-sm hover:shadow-md font-medium"
                            _asChild
                          >
                            <a
                              href="https://ollama.com/library"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center justify-center gap-2"
                            >
                              <ExternalLink className="w-4 h-4 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all duration-300 flex-shrink-0" />
                              <span className="flex-1 text-center font-medium">Browse Models</span>
                            </a>
                          </Button>
                        </div>
                      ) : (
                        <div className="grid gap-4">
                          {ollamaModels.map((model) => (
                            <ModelCard
                              key={model.name}
                              model={model}
                              onUpdate={() =>
                                handleUpdateOllamaModel(model.name, provider.settings.baseUrl || OLLAMA_API_URL)
                              }
                              onDelete={() =>
                                handleDeleteOllamaModel(model.name, provider.settings.baseUrl || OLLAMA_API_URL)
                              }
                            />
                          ))}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </>
              )}

              {/* LM Studio Models Section */}
              {provider.name === 'LMStudio' && provider.settings.enabled && (
                <Card className="mt-4 bg-bolt-elements-background-depth-2">
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Monitor className="w-5 h-5 text-blue-500" />
                        <h3 className="text-lg font-semibold text-bolt-elements-textPrimary">Available models</h3>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => fetchLMStudioModels(provider.settings.baseUrl || 'http://127.0.0.1:1234')}
                        disabled={isLoadingLMStudioModels}
                        className="bg-transparent hover:bg-bolt-elements-background-depth-2"
                      >
                        {isLoadingLMStudioModels ? (
                          <Loader2 className="w-4 h-4 animate-spin mr-2" />
                        ) : (
                          <RotateCw className="w-4 h-4 mr-2" />
                        )}
                        Refresh
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {lmStudioError && (
                      <div className="flex items-start gap-2.5 p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-xs text-red-400">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{lmStudioError}</span>
                      </div>
                    )}
                    {isLoadingLMStudioModels ? (
                      <div className="space-y-4">
                        {Array.from({ length: 3 }).map((_, i) => (
                          <ModelCardSkeleton key={i} />
                        ))}
                      </div>
                    ) : lmStudioModels.length === 0 ? (
                      <div className="text-center py-8">
                        <Monitor className="w-16 h-16 mx-auto text-bolt-elements-textTertiary mb-4" />
                        <h3 className="text-lg font-medium text-bolt-elements-textPrimary mb-2">No models available</h3>
                        <p className="text-sm text-bolt-elements-textSecondary mb-4">
                          Make sure LM Studio is running with the local server started and CORS enabled.
                        </p>
                        <Button
                          variant="outline"
                          size="sm"
                          className="bg-gradient-to-r from-blue-500/8 to-blue-600/8 hover:from-blue-500/15 hover:to-blue-600/15 border-blue-500/25 hover:border-blue-500/40 transition-all duration-300 gap-2 group shadow-sm hover:shadow-md font-medium"
                          _asChild
                        >
                          <a
                            href="https://lmstudio.ai/"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center justify-center gap-2"
                          >
                            <ExternalLink className="w-4 h-4 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all duration-300 flex-shrink-0" />
                            <span className="flex-1 text-center font-medium">Get LM Studio</span>
                          </a>
                        </Button>
                      </div>
                    ) : (
                      <div className="grid gap-4">
                        {lmStudioModels.map((model) => (
                          <Card key={model.id} className="bg-bolt-elements-background-depth-3">
                            <CardContent className="p-4">
                              <div className="space-y-2">
                                <div className="flex items-center gap-2">
                                  <h4 className="text-sm font-medium text-bolt-elements-textPrimary font-mono">
                                    {model.id}
                                  </h4>
                                  <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-blue-500/10 text-blue-500">
                                    Available
                                  </span>
                                </div>
                                <div className="flex items-center gap-4 text-xs text-bolt-elements-textSecondary">
                                  <div className="flex items-center gap-1">
                                    <Server className="w-3 h-3" />
                                    <span>{model.object}</span>
                                  </div>
                                  <div className="flex items-center gap-1">
                                    <Activity className="w-3 h-3" />
                                    <span>Owned by: {model.owned_by}</span>
                                  </div>
                                  {model.created && (
                                    <div className="flex items-center gap-1">
                                      <Activity className="w-3 h-3" />
                                      <span>Created: {new Date(model.created * 1000).toLocaleDateString()}</span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </CardContent>
                          </Card>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}
            </div>
          ))}
        </div>

        {filteredProviders.length === 0 && (
          <Card className="bg-bolt-elements-background-depth-2">
            <CardContent className="p-8 text-center">
              <Server className="w-16 h-16 mx-auto text-bolt-elements-textTertiary mb-4" />
              <h3 className="text-lg font-medium text-bolt-elements-textPrimary mb-2">No local providers available</h3>
              <p className="text-sm text-bolt-elements-textSecondary">
                Connect a local model server to see its models here.
              </p>
            </CardContent>
          </Card>
        )}
      </div>

      <AddCustomProviderModal
        open={isAddCustomModalOpen}
        onClose={() => setIsAddCustomModalOpen(false)}
        onSuccess={(providerName) => {
          void checkProviderHealth({ provider: providerName });
        }}
      />
    </ErrorBoundary>
  );
}
