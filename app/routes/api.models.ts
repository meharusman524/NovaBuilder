import { getApiKeysFromCookie, getProviderSettingsFromCookie } from '~/lib/api/cookies';
import { LLMManager } from '~/lib/modules/llm/manager';
import type { ModelInfo } from '~/lib/modules/llm/types';
import type { ProviderInfo } from '~/types/model';

function getProviderInfo(llmManager: LLMManager) {
  const providers: ProviderInfo[] = llmManager.getAllProviders().map((provider) => ({
    name: provider.name,
    displayName: (provider as any).displayName || provider.name,
    isCustom: (provider as any).isCustom || false,
    staticModels: provider.staticModels || [],
    getApiKeyLink: provider.getApiKeyLink,
    labelForGetApiKey: provider.labelForGetApiKey,
    icon: provider.icon,
  }));

  const defaultProvider = llmManager.getDefaultProvider();

  const defaultProviderInfo: ProviderInfo = {
    name: defaultProvider.name,
    displayName: defaultProvider.name,
    staticModels: defaultProvider.staticModels || [],
    getApiKeyLink: defaultProvider.getApiKeyLink,
    labelForGetApiKey: defaultProvider.labelForGetApiKey,
    icon: defaultProvider.icon,
  };

  return { providers, defaultProvider: defaultProviderInfo };
}

export async function loader({
  request,
  params,
  context,
}: {
  request: Request;
  params: { provider?: string };
  context: {
    cloudflare?: {
      env: Record<string, string>;
    };
  };
}): Promise<Response> {
  const llmManager = LLMManager.getInstance(context.cloudflare?.env);

  // Get client side maintained API keys and provider settings from cookies or headers
  const cookieHeader = request.headers.get('Cookie');

  let apiKeys = getApiKeysFromCookie(cookieHeader);
  let providerSettings = getProviderSettingsFromCookie(cookieHeader);

  const headerKeys = request.headers.get('X-Api-Keys');

  if (headerKeys) {
    try {
      const parsed = JSON.parse(headerKeys);
      apiKeys = { ...apiKeys, ...parsed };
    } catch {
      // ignore
    }
  }

  const headerSettings = request.headers.get('X-Provider-Settings');

  if (headerSettings) {
    try {
      const parsed = JSON.parse(headerSettings);
      providerSettings = { ...providerSettings, ...parsed };
    } catch {
      // ignore
    }
  }

  const enabledProviderNames = new URL(request.url).searchParams.get('providers')?.split(',').filter(Boolean);

  let modelList: ModelInfo[] = [];

  if (params.provider) {
    // Only update models for the specific provider
    const provider = llmManager.getProvider(params.provider, providerSettings);

    if (provider) {
      modelList = await llmManager.getModelListFromProvider(provider, {
        apiKeys,
        providerSettings,
        serverEnv: context.cloudflare?.env,
      });
    }
  } else {
    // Update all models
    modelList = await llmManager.updateModelList({
      apiKeys,
      providerSettings,
      serverEnv: context.cloudflare?.env,
      enabledProviderNames,
    });
  }

  // Read provider info after providers (including custom providers) are registered
  const { providers, defaultProvider } = getProviderInfo(llmManager);

  return Response.json({
    modelList,
    providers,
    defaultProvider,
  });
}
