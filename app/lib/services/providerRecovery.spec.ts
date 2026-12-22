import { describe, expect, it } from 'vitest';
import type { ProviderHealthRecord } from './providerHealthClient';
import {
  buildLiveChatProgressSteps,
  diagnoseLlmErrorGuidance,
  findReadyFallbackProvider,
  getProviderReadinessState,
} from './providerRecovery';
import type { ProviderInfo } from '~/types/model';

const makeProvider = (name: string, modelName = `${name.toLowerCase()}-model`): ProviderInfo => ({
  name,
  staticModels: [{ name: modelName, label: modelName, provider: name, maxTokenAllowed: 8192 }],
});

const makeHealth = (
  provider: string,
  status: ProviderHealthRecord['status'],
  message = `${provider} ${status}`,
): ProviderHealthRecord => ({
  provider,
  status,
  color: status === 'connected' ? 'green' : status === 'error' ? 'red' : 'neutral',
  badgeStatus: status === 'connected' ? 'healthy' : status === 'error' ? 'unhealthy' : 'unknown',
  message,
});

describe('providerRecovery helpers', () => {
  it('computes accurate readiness states without false-positive green status', () => {
    const unconfigured = getProviderReadinessState('OpenAI', {
      OpenAI: makeHealth('OpenAI', 'unconfigured', 'Missing OPENAI_API_KEY'),
    });
    expect(unconfigured.status).toBe('unconfigured');
    expect(unconfigured.needsSetup).toBe(true);
    expect(unconfigured.badgeLabel).toBe('Setup Needed');
    expect(unconfigured.dotClass).toContain('bg-amber-400');

    const failed = getProviderReadinessState('Anthropic', {
      Anthropic: makeHealth('Anthropic', 'error', '401 Unauthorized'),
    });
    expect(failed.status).toBe('error');
    expect(failed.needsSetup).toBe(true);
    expect(failed.dotClass).toContain('bg-rose-400');

    const keySaved = getProviderReadinessState('OpenAI', { OpenAI: makeHealth('OpenAI', 'unconfigured') }, [], {
      OpenAI: 'sk-test-123',
    });
    expect(keySaved.status).toBe('configured');
    expect(keySaved.needsSetup).toBe(false);

    const online = getProviderReadinessState('OpenAI', {
      OpenAI: makeHealth('OpenAI', 'connected'),
    });
    expect(online.status).toBe('connected');
    expect(online.needsSetup).toBe(false);
    expect(online.dotClass).toContain('bg-emerald-400');
  });

  it('prefers verified connected providers, then FreeAI, then saved keys for fallbacks', () => {
    const openAi = makeProvider('OpenAI', 'gpt-4o');
    const anthropic = makeProvider('Anthropic', 'claude-3-7-sonnet');
    const freeAi = makeProvider('FreeAI', 'free-coder');

    const connectedFallback = findReadyFallbackProvider({
      providerList: [openAi, freeAi, anthropic],
      currentProviderName: 'OpenAI',
      healthMap: { Anthropic: makeHealth('Anthropic', 'connected') },
      apiKeys: {},
      modelList: [],
    });
    expect(connectedFallback?.provider.name).toBe('Anthropic');
    expect(connectedFallback?.model).toBe('claude-3-7-sonnet');

    const freeAiFallback = findReadyFallbackProvider({
      providerList: [openAi, freeAi, anthropic],
      currentProviderName: 'OpenAI',
      healthMap: {},
      apiKeys: { Anthropic: 'sk-ant-1' },
      modelList: [],
    });
    expect(freeAiFallback?.provider.name).toBe('FreeAI');

    const savedKeyFallback = findReadyFallbackProvider({
      providerList: [openAi, anthropic],
      currentProviderName: 'OpenAI',
      healthMap: {},
      apiKeys: { Anthropic: 'sk-ant-1' },
      modelList: [],
    });
    expect(savedKeyFallback?.provider.name).toBe('Anthropic');
  });

  it('produces tailored recovery steps for authentication, local network, and quota errors', () => {
    const authGuidance = diagnoseLlmErrorGuidance({
      type: 'error',
      title: 'Authentication Error',
      description: '401 Unauthorized',
      provider: 'OpenAI',
      errorType: 'authentication',
    });
    expect(authGuidance.primaryAction).toBe('configure_key');
    expect(authGuidance.canOpenKeySetup).toBe(true);
    expect(authGuidance.steps.length).toBeGreaterThanOrEqual(2);

    const localNetGuidance = diagnoseLlmErrorGuidance({
      type: 'error',
      title: 'Connection Error',
      description: 'ECONNREFUSED 127.0.0.1:11434',
      provider: 'Ollama',
      errorType: 'network',
    });
    expect(localNetGuidance.isLocalProvider).toBe(true);
    expect(localNetGuidance.primaryAction).toBe('check_connection');
    expect(localNetGuidance.steps.some((step) => step.includes('ollama serve'))).toBe(true);

    const quotaGuidance = diagnoseLlmErrorGuidance({
      type: 'error',
      title: 'Quota Exceeded',
      description: 'Insufficient credits',
      provider: 'Anthropic',
      errorType: 'quota',
    });
    expect(quotaGuidance.primaryAction).toBe('switch_provider');
  });

  it('builds live client progress steps and merges server data-progress annotations cleanly', () => {
    expect(
      buildLiveChatProgressSteps({
        isLoading: false,
        fakeLoading: false,
        stage: 'idle',
        providerName: 'OpenAI',
        modelName: 'gpt-4o',
        serverProgress: [],
      }),
    ).toEqual([]);

    const prepSteps = buildLiveChatProgressSteps({
      isLoading: false,
      fakeLoading: true,
      stage: 'template',
      providerName: 'OpenAI',
      modelName: 'gpt-4o',
      serverProgress: [],
    });
    expect(prepSteps.map((s) => s.status)).toEqual(['complete', 'in-progress']);

    const merged = buildLiveChatProgressSteps({
      isLoading: true,
      fakeLoading: false,
      stage: 'streaming',
      providerName: 'OpenAI',
      modelName: 'gpt-4o',
      serverProgress: [
        { type: 'progress', label: 'context', status: 'in-progress', order: 1, message: 'Analyzing project files' },
      ],
    });
    expect(merged[0].label).toBe('__client-connect');
    expect(merged[1].label).toBe('context');
  });
});
