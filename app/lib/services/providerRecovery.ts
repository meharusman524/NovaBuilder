import type { ProviderHealthRecord } from '~/lib/services/providerHealthClient';
import { LOCAL_PROVIDERS } from '~/lib/stores/settings';
import type { LlmErrorAlertType } from '~/types/actions';
import type { ProgressAnnotation } from '~/types/context';
import type { ProviderInfo } from '~/types/model';

export type ProviderReadinessStatus = 'connected' | 'checking' | 'unconfigured' | 'error' | 'configured' | 'unknown';

export interface ProviderReadinessState {
  status: ProviderReadinessStatus;
  dotClass: string;
  badgeLabel: string;
  shortHint: string;
  needsSetup: boolean;
  detailMessage?: string;
}

export interface FallbackProviderOption {
  provider: ProviderInfo;
  model: string;
  reason: string;
}

export interface LlmErrorGuidance {
  summary: string;
  steps: string[];
  primaryAction: 'configure_key' | 'check_connection' | 'switch_provider' | 'retry';
  isLocalProvider: boolean;
  canOpenKeySetup: boolean;
}

export type ChatProgressStage = 'idle' | 'preparing' | 'template' | 'connecting' | 'streaming';

interface ModelCandidate {
  name: string;
  provider: string;
  label?: string;
}

export function getProviderReadinessState(
  providerName: string | undefined,
  healthMap: Record<string, ProviderHealthRecord | undefined>,
  modelList: ModelCandidate[] = [],
  apiKeys: Record<string, string> = {},
): ProviderReadinessState {
  if (!providerName) {
    return {
      status: 'unknown',
      dotClass: 'bg-gray-400',
      badgeLabel: 'Select Provider',
      shortHint: 'Choose a provider and model to begin.',
      needsSetup: false,
    };
  }

  const health = healthMap[providerName];
  const hasSavedKey = Boolean(apiKeys[providerName]?.trim());
  const isLocal = LOCAL_PROVIDERS.includes(providerName);
  const hasDiscoveredModels = modelList.some((m) => m.provider === providerName && Boolean(m.name));

  if (health?.status === 'checking') {
    return {
      status: 'checking',
      dotClass: 'bg-blue-400 animate-pulse',
      badgeLabel: 'Checking...',
      shortHint: health.message || `Verifying ${providerName} connection...`,
      needsSetup: false,
      detailMessage: health.message,
    };
  }

  if (health?.status === 'connected') {
    return {
      status: 'connected',
      dotClass: 'bg-emerald-400 shadow-[0_0_6px_#34d399]',
      badgeLabel: 'Online',
      shortHint: health.message || `${providerName} is connected and ready.`,
      needsSetup: false,
      detailMessage: health.message,
    };
  }

  if (health?.status === 'error') {
    return {
      status: 'error',
      dotClass: 'bg-rose-400 shadow-[0_0_6px_#fb7185]',
      badgeLabel: 'Connection Error',
      shortHint: health.message || `${providerName} failed its connection check.`,
      needsSetup: true,
      detailMessage: health.message,
    };
  }

  if (health?.status === 'unconfigured') {
    if (hasSavedKey) {
      return {
        status: 'configured',
        dotClass: 'bg-purple-400 shadow-[0_0_6px_#a855f7]',
        badgeLabel: 'Key Saved',
        shortHint: `API key saved for ${providerName}. Click Check Connection to verify.`,
        needsSetup: false,
      };
    }

    return {
      status: 'unconfigured',
      dotClass: 'bg-amber-400 shadow-[0_0_6px_#fbbf24]',
      badgeLabel: 'Setup Needed',
      shortHint: health.message || `${providerName} needs an API key or server environment setup.`,
      needsSetup: true,
      detailMessage: health.message,
    };
  }

  if (isLocal && hasDiscoveredModels) {
    return {
      status: 'connected',
      dotClass: 'bg-emerald-400 shadow-[0_0_6px_#34d399]',
      badgeLabel: 'Ready',
      shortHint: `${providerName} models detected locally.`,
      needsSetup: false,
    };
  }

  if (providerName === 'FreeAI') {
    return {
      status: 'configured',
      dotClass: 'bg-emerald-400 shadow-[0_0_6px_#34d399]',
      badgeLabel: 'Free Tier',
      shortHint: 'Built-in FreeAI provider selected.',
      needsSetup: false,
    };
  }

  if (hasSavedKey) {
    return {
      status: 'configured',
      dotClass: 'bg-purple-400 shadow-[0_0_6px_#a855f7]',
      badgeLabel: 'Configured',
      shortHint: `API key present for ${providerName}.`,
      needsSetup: false,
    };
  }

  return {
    status: 'unknown',
    dotClass: 'bg-gray-400',
    badgeLabel: 'Unverified',
    shortHint: `Status for ${providerName} has not been verified yet.`,
    needsSetup: false,
  };
}

function resolveDefaultModelForProvider(provider: ProviderInfo, modelList: ModelCandidate[]): string | undefined {
  const dynamicMatch = modelList.find((item) => item.provider === provider.name && item.name);

  if (dynamicMatch) {
    return dynamicMatch.name;
  }

  const staticMatch = provider.staticModels?.find((item) => item.name);

  return staticMatch?.name;
}

export function findReadyFallbackProvider(options: {
  providerList: ProviderInfo[];
  currentProviderName?: string;
  healthMap: Record<string, ProviderHealthRecord | undefined>;
  apiKeys: Record<string, string>;
  modelList: ModelCandidate[];
}): FallbackProviderOption | null {
  const { providerList, currentProviderName, healthMap, apiKeys, modelList } = options;
  const candidates = providerList.filter((item) => item.name && item.name !== currentProviderName);

  // 1. Prefer an alternative provider that has explicitly passed health checks
  for (const candidate of candidates) {
    if (healthMap[candidate.name]?.status === 'connected') {
      const model = resolveDefaultModelForProvider(candidate, modelList);

      if (model) {
        return {
          provider: candidate,
          model,
          reason: `${candidate.name} is verified online`,
        };
      }
    }
  }

  // 2. Prefer FreeAI if enabled and not currently failing
  const freeAi = candidates.find(
    (candidate) => candidate.name === 'FreeAI' && healthMap[candidate.name]?.status !== 'error',
  );

  if (freeAi) {
    const model = resolveDefaultModelForProvider(freeAi, modelList);

    if (model) {
      return {
        provider: freeAi,
        model,
        reason: 'Free built-in model available without an API key',
      };
    }
  }

  // 3. Prefer another provider with a saved API key (and not in error state)
  for (const candidate of candidates) {
    if (
      !LOCAL_PROVIDERS.includes(candidate.name) &&
      apiKeys[candidate.name]?.trim() &&
      healthMap[candidate.name]?.status !== 'error'
    ) {
      const model = resolveDefaultModelForProvider(candidate, modelList);

      if (model) {
        return {
          provider: candidate,
          model,
          reason: `${candidate.name} has a saved API key`,
        };
      }
    }
  }

  // 4. Prefer a local provider with discovered models (and not in error state)
  for (const candidate of candidates) {
    if (
      LOCAL_PROVIDERS.includes(candidate.name) &&
      healthMap[candidate.name]?.status !== 'error' &&
      modelList.some((m) => m.provider === candidate.name)
    ) {
      const model = resolveDefaultModelForProvider(candidate, modelList);

      if (model) {
        return {
          provider: candidate,
          model,
          reason: `${candidate.name} local runtime has available models`,
        };
      }
    }
  }

  return null;
}

export function diagnoseLlmErrorGuidance(
  alert: LlmErrorAlertType,
  healthRecord?: ProviderHealthRecord,
): LlmErrorGuidance {
  const providerName = alert.provider || 'AI Provider';
  const isLocalProvider = LOCAL_PROVIDERS.includes(providerName);
  const lowerDesc = (alert.description || '').toLowerCase();

  if (alert.errorType === 'authentication') {
    if (isLocalProvider) {
      return {
        summary: `${providerName} rejected the request or requires local endpoint configuration.`,
        steps: [
          `Open Provider & Model setup to verify the ${providerName} base URL or credentials.`,
          'Run Check Connection to confirm the endpoint responds cleanly.',
          'Retry your prompt once verified, or switch to another ready provider.',
        ],
        primaryAction: 'configure_key',
        isLocalProvider,
        canOpenKeySetup: true,
      };
    }

    return {
      summary: `${providerName} needs a valid API key before it can run prompts.`,
      steps: [
        `Open Provider & Model setup and enter or update your ${providerName} API key.`,
        'Verify the connection (automatic on Save) or switch to a ready provider below.',
        'Click Retry Prompt to resend without losing your message.',
      ],
      primaryAction: 'configure_key',
      isLocalProvider,
      canOpenKeySetup: true,
    };
  }

  if (alert.errorType === 'quota') {
    return {
      summary: `${providerName} returned a quota or billing limit error.`,
      steps: [
        `Check billing/credits on your ${providerName} account or enter another key.`,
        'Switch to an available fallback provider in one click to continue right away.',
      ],
      primaryAction: 'switch_provider',
      isLocalProvider,
      canOpenKeySetup: !isLocalProvider,
    };
  }

  if (alert.errorType === 'rate_limit') {
    return {
      summary: `${providerName} temporarily throttled requests due to rate limits.`,
      steps: [
        'Wait a few seconds and click Retry Prompt.',
        'Or switch to a ready fallback provider/model to continue immediately.',
      ],
      primaryAction: 'switch_provider',
      isLocalProvider,
      canOpenKeySetup: false,
    };
  }

  if (alert.errorType === 'network' || lowerDesc.includes('econnrefused') || lowerDesc.includes('connect')) {
    if (isLocalProvider) {
      return {
        summary: `NovaBuilder could not reach local ${providerName}${healthRecord?.browserReachable ? ' from the server' : ''}.`,
        steps: [
          `Ensure ${providerName} is running locally (for example: ollama serve) and listening on the configured URL.`,
          'Click Check Connection to probe reachability and refresh available local models.',
          'Or switch to a cloud provider / FreeAI to keep building now.',
        ],
        primaryAction: 'check_connection',
        isLocalProvider,
        canOpenKeySetup: true,
      };
    }

    return {
      summary: `Network or upstream error communicating with ${providerName}.`,
      steps: [
        'Click Check Connection to test whether the provider API is currently reachable.',
        'Retry your prompt or switch to a ready backup provider.',
      ],
      primaryAction: 'check_connection',
      isLocalProvider,
      canOpenKeySetup: true,
    };
  }

  if (lowerDesc.includes('404') || lowerDesc.includes('invalid model') || lowerDesc.includes('not found')) {
    return {
      summary: `The selected model for ${providerName} was not found or is unavailable.`,
      steps: [
        'Open Provider & Model setup and pick a different model from the list.',
        'Retry your prompt with the updated model.',
      ],
      primaryAction: 'configure_key',
      isLocalProvider,
      canOpenKeySetup: true,
    };
  }

  return {
    summary: alert.description || `Unexpected error from ${providerName}.`,
    steps: [
      'Click Check Connection to confirm provider health.',
      'Retry your prompt or switch to another ready provider.',
    ],
    primaryAction: 'retry',
    isLocalProvider,
    canOpenKeySetup: true,
  };
}

export function buildLiveChatProgressSteps(options: {
  isLoading: boolean;
  fakeLoading: boolean;
  stage: ChatProgressStage;
  providerName?: string;
  modelName?: string;
  serverProgress: ProgressAnnotation[];
}): ProgressAnnotation[] {
  const { isLoading, fakeLoading, stage, providerName, modelName, serverProgress } = options;

  if (!isLoading && !fakeLoading) {
    return serverProgress;
  }

  const targetLabel = modelName ? `${providerName || 'AI'} (${modelName})` : providerName || 'AI provider';

  // If the server is already streaming progress annotations, combine them cleanly with any pre-flight step
  if (serverProgress.length > 0) {
    const merged = new Map<string, ProgressAnnotation>();

    merged.set('__client-connect', {
      type: 'progress',
      label: '__client-connect',
      status: 'complete',
      order: 0,
      message: `Connected to ${targetLabel}`,
    });

    for (const item of serverProgress) {
      merged.set(item.label, item);
    }

    return Array.from(merged.values()).sort((a, b) => a.order - b.order);
  }

  if (stage === 'preparing' || stage === 'template') {
    const steps: ProgressAnnotation[] = [
      {
        type: 'progress',
        label: '__client-prepare',
        status: stage === 'template' ? 'complete' : 'in-progress',
        order: 1,
        message: `Checking ${providerName || 'provider'} setup & prompt context...`,
      },
    ];

    if (stage === 'template') {
      steps.push({
        type: 'progress',
        label: '__client-template',
        status: 'in-progress',
        order: 2,
        message: 'Selecting and importing starter workspace template...',
      });
    }

    return steps;
  }

  return [
    {
      type: 'progress',
      label: '__client-connect',
      status: stage === 'streaming' ? 'complete' : 'in-progress',
      order: 1,
      message: stage === 'streaming' ? `Connected to ${targetLabel}` : `Connecting to ${targetLabel}...`,
    },
    {
      type: 'progress',
      label: '__client-generate',
      status: 'in-progress',
      order: 2,
      message: `Streaming response from ${targetLabel}...`,
    },
  ];
}
