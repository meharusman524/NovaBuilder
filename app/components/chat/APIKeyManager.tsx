import { useStore } from '@nanostores/react';
import Cookies from 'js-cookie';
import { Check, CheckCircle2, KeyRound, Loader2, Pencil, RefreshCw, X, XCircle } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { IconButton } from '~/components/ui/IconButton';
import { API_KEYS_UPDATED_EVENT, type ApiKeysUpdatedDetail } from '~/lib/api/apiKeys';
import { setSecureCookie } from '~/lib/api/secure-cookies';
import { checkProviderHealth, providerHealthStore } from '~/lib/services/providerHealthClient';
import type { ProviderInfo } from '~/types/model';

interface APIKeyManagerProps {
  provider: ProviderInfo;
  apiKey: string;
  setApiKey: (key: string) => void;
  getApiKeyLink?: string;
  labelForGetApiKey?: string;
}

// cache which stores whether the provider's API key is set via environment variable
const providerEnvKeyStatusCache: Record<string, boolean> = {};

const apiKeyMemoizeCache: { [k: string]: Record<string, string> } = {};

export function getApiKeysFromCookies() {
  let storedApiKeys = Cookies.get('apiKeys');

  if (!storedApiKeys && typeof window !== 'undefined') {
    try {
      storedApiKeys = localStorage.getItem('novabuilder_apiKeys') || undefined;
    } catch {
      // ignore
    }
  }

  let parsedKeys: Record<string, string> = {};

  if (storedApiKeys) {
    parsedKeys = apiKeyMemoizeCache[storedApiKeys];

    if (!parsedKeys) {
      try {
        parsedKeys = apiKeyMemoizeCache[storedApiKeys] = JSON.parse(storedApiKeys);
      } catch {
        parsedKeys = {};
      }
    }
  }

  return parsedKeys;
}

// eslint-disable-next-line @typescript-eslint/naming-convention
export const APIKeyManager: React.FC<APIKeyManagerProps> = ({ provider, apiKey, setApiKey }) => {
  const [isEditing, setIsEditing] = useState(false);
  const [tempKey, setTempKey] = useState(apiKey);
  const [isEnvKeySet, setIsEnvKeySet] = useState(false);
  const healthMap = useStore(providerHealthStore);
  const providerHealth = provider?.name ? healthMap[provider.name] : undefined;
  const isChecking = providerHealth?.status === 'checking';

  // Reset states and load saved key when provider changes
  useEffect(() => {
    const savedKeys = getApiKeysFromCookies();
    const savedKey = savedKeys[provider.name] || '';

    setTempKey(savedKey);
    setIsEditing(false);
  }, [provider.name]);

  const checkEnvApiKey = useCallback(async () => {
    // Check cache first
    if (providerEnvKeyStatusCache[provider.name] !== undefined) {
      setIsEnvKeySet(providerEnvKeyStatusCache[provider.name]);
      return;
    }

    try {
      const response = await fetch(`/api/check-env-key?provider=${encodeURIComponent(provider.name)}`);
      const data = await response.json();
      const isSet = (data as { isSet: boolean }).isSet;

      // Cache the result
      providerEnvKeyStatusCache[provider.name] = isSet;
      setIsEnvKeySet(isSet);
    } catch (error) {
      console.error('Failed to check environment API key:', error);
      setIsEnvKeySet(false);
    }
  }, [provider.name]);

  useEffect(() => {
    checkEnvApiKey();
  }, [checkEnvApiKey]);

  const handleVerifyConnection = (overrideKey?: string) => {
    if (!provider?.name) {
      return;
    }

    void checkProviderHealth({
      provider: provider.name,
      apiKey: overrideKey !== undefined ? overrideKey : apiKey || undefined,
    });
  };

  const handleSave = () => {
    const trimmedKey = tempKey.trim();

    // Save to parent state
    setApiKey(trimmedKey);

    // Save to cookies and storage
    const currentKeys = getApiKeysFromCookies();
    const newKeys = { ...currentKeys, [provider.name]: trimmedKey };
    setSecureCookie('apiKeys', JSON.stringify(newKeys));

    window.dispatchEvent(
      new CustomEvent<ApiKeysUpdatedDetail>(API_KEYS_UPDATED_EVENT, {
        detail: { apiKeys: newKeys, providerName: provider.name },
      }),
    );

    setIsEditing(false);
    handleVerifyConnection(trimmedKey);
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 py-2.5 px-1">
      <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
        <span className="text-sm font-medium text-bolt-elements-textSecondary">
          {provider?.displayName || provider?.name} API Key:
        </span>
        {!isEditing && (
          <div className="flex items-center gap-2 flex-wrap">
            {apiKey ? (
              <>
                <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />
                <span className="text-xs text-emerald-400">Set via UI</span>
              </>
            ) : isEnvKeySet ? (
              <>
                <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />
                <span className="text-xs text-emerald-400">Set via environment variable</span>
              </>
            ) : (
              <>
                <XCircle size={15} className="text-amber-400 shrink-0" />
                <span className="text-xs text-amber-300">Not Set (Add key below or set ENV_VAR)</span>
              </>
            )}

            {providerHealth?.status === 'connected' && (
              <span className="text-[11px] rounded-md bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.5 text-emerald-300">
                Verified online
              </span>
            )}
            {providerHealth?.status === 'error' && (
              <span
                className="text-[11px] rounded-md bg-rose-500/15 border border-rose-500/30 px-1.5 py-0.5 text-rose-300 max-w-[260px] truncate"
                title={providerHealth.message}
              >
                {providerHealth.message}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {isEditing ? (
          <div className="flex items-center gap-2">
            <input
              type="password"
              value={tempKey}
              placeholder="Enter API Key"
              onChange={(e) => setTempKey(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSave();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setIsEditing(false);
                }
              }}
              className="w-[260px] sm:w-[300px] px-3 py-1.5 text-sm rounded border border-bolt-elements-borderColor
                        bg-bolt-elements-prompt-background text-bolt-elements-textPrimary
                        focus:outline-none focus:ring-2 focus:ring-bolt-elements-focus"
            />
            <IconButton
              onClick={handleSave}
              title="Save and verify API key"
              className="bg-green-500/10 hover:bg-green-500/20 text-green-500"
            >
              <Check size={16} />
            </IconButton>
            <IconButton
              onClick={() => setIsEditing(false)}
              title="Cancel"
              className="bg-red-500/10 hover:bg-red-500/20 text-red-500"
            >
              <X size={16} />
            </IconButton>
          </div>
        ) : (
          <>
            <IconButton
              onClick={() => handleVerifyConnection()}
              disabled={isChecking}
              title="Verify API key connection"
              className="bg-purple-500/10 hover:bg-purple-500/20 text-purple-300 flex items-center gap-1.5 px-2"
            >
              {isChecking ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
              <span className="text-xs">{isChecking ? 'Checking...' : 'Verify'}</span>
            </IconButton>
            <IconButton
              onClick={() => setIsEditing(true)}
              title="Edit API Key"
              className="bg-blue-500/10 hover:bg-blue-500/20 text-blue-400"
            >
              <Pencil size={15} />
            </IconButton>
            {provider?.getApiKeyLink && !apiKey && (
              <IconButton
                onClick={() => window.open(provider?.getApiKeyLink)}
                title="Get API Key"
                className="bg-purple-500/10 hover:bg-purple-500/20 text-purple-400 flex items-center gap-1.5"
              >
                <span className="text-xs whitespace-nowrap">{provider?.labelForGetApiKey || 'Get API Key'}</span>
                <KeyRound size={14} />
              </IconButton>
            )}
          </>
        )}
      </div>
    </div>
  );
};
