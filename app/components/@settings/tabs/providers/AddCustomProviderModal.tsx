import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import React, { useState } from 'react';
import { toast } from 'react-toastify';
import { getApiKeysFromCookies } from '~/components/chat/APIKeyManager';
import { API_KEYS_UPDATED_EVENT, type ApiKeysUpdatedDetail } from '~/lib/api/apiKeys';
import { setSecureCookie } from '~/lib/api/secure-cookies';
import { updateProviderSettings } from '~/lib/stores/settings';

interface AddCustomProviderModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess?: (providerName: string) => void;
}

export function AddCustomProviderModal({ open, onClose, onSuccess }: AddCustomProviderModalProps) {
  const [providerId, setProviderId] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKeyOrEnv, setApiKeyOrEnv] = useState('');
  const [customModels, setCustomModels] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanId = providerId.trim().replace(/\s+/g, '-');
    const cleanDisplayName = displayName.trim() || cleanId;
    const cleanBaseUrl = baseUrl.trim();
    const cleanApiKey = apiKeyOrEnv.trim();
    const cleanCustomModels = customModels.trim();

    if (!cleanId) {
      setError('Please provide a Provider ID.');
      return;
    }

    if (!cleanBaseUrl) {
      setError('Please provide the API Base URL.');
      return;
    }

    try {
      new URL(cleanBaseUrl);
    } catch {
      setError('Please enter a valid URL (including http:// or https://).');
      return;
    }

    // Save provider settings
    updateProviderSettings(cleanId, {
      enabled: true,
      baseUrl: cleanBaseUrl,
      displayName: cleanDisplayName,
      isCustom: true,
      customModels: cleanCustomModels,
    });

    // Save API key if provided
    let newKeys = getApiKeysFromCookies();

    if (cleanApiKey) {
      const currentKeys = getApiKeysFromCookies();
      newKeys = { ...currentKeys, [cleanId]: cleanApiKey };
      setSecureCookie('apiKeys', JSON.stringify(newKeys));
      window.dispatchEvent(
        new CustomEvent<ApiKeysUpdatedDetail>(API_KEYS_UPDATED_EVENT, {
          detail: { apiKeys: newKeys, providerName: cleanId },
        }),
      );
    }

    toast.success(`Custom provider "${cleanDisplayName}" added successfully!`);

    // Reset fields
    setProviderId('');
    setDisplayName('');
    setBaseUrl('');
    setApiKeyOrEnv('');
    setCustomModels('');

    onSuccess?.(cleanId);
    onClose();
  };

  return (
    <Dialog.Root open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[200] bg-black/75 backdrop-blur-md transition-opacity" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[200] w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-6 shadow-2xl focus:outline-none max-h-[90vh] overflow-y-auto">
          <div className="flex items-start justify-between mb-4">
            <div>
              <Dialog.Title className="text-lg font-bold text-bolt-elements-textPrimary">
                Add Custom Provider
              </Dialog.Title>
              <Dialog.Description className="text-xs text-bolt-elements-textSecondary mt-1">
                Connect to a custom language model provider API.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-lg p-1 text-bolt-elements-textSecondary hover:bg-bolt-elements-background-depth-2 hover:text-bolt-elements-textPrimary transition-colors"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </Dialog.Close>
          </div>

          {error && (
            <div className="mb-4 rounded-lg bg-red-500/10 border border-red-500/20 px-3 py-2 text-xs text-red-400">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-bolt-elements-textPrimary mb-1">Provider ID</label>
              <input
                type="text"
                value={providerId}
                onChange={(e) => setProviderId(e.target.value.replace(/\s+/g, '-'))}
                placeholder="E.g., my-provider"
                className="w-full rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-3 py-2 text-sm text-bolt-elements-textPrimary placeholder:text-bolt-elements-textTertiary focus:border-bolt-elements-borderColorActive focus:outline-none focus:ring-1 focus:ring-bolt-elements-borderColorActive"
                required
              />
              <p className="mt-1 text-[11px] text-bolt-elements-textTertiary">
                A unique identifier for this provider (no spaces).
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-bolt-elements-textPrimary mb-1">Display Name</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="E.g., My Provider"
                className="w-full rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-3 py-2 text-sm text-bolt-elements-textPrimary placeholder:text-bolt-elements-textTertiary focus:border-bolt-elements-borderColorActive focus:outline-none focus:ring-1 focus:ring-bolt-elements-borderColorActive"
              />
              <p className="mt-1 text-[11px] text-bolt-elements-textTertiary">
                The name that will be displayed in the UI.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-bolt-elements-textPrimary mb-1">API Base URL</label>
              <input
                type="text"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="E.g., https://api.example.com/v1"
                className="w-full rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-3 py-2 text-sm text-bolt-elements-textPrimary placeholder:text-bolt-elements-textTertiary focus:border-bolt-elements-borderColorActive focus:outline-none focus:ring-1 focus:ring-bolt-elements-borderColorActive"
                required
              />
              <p className="mt-1 text-[11px] text-bolt-elements-textTertiary">The base URL for the API endpoint.</p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-bolt-elements-textPrimary mb-1">API Key</label>
              <input
                type="password"
                value={apiKeyOrEnv}
                onChange={(e) => setApiKeyOrEnv(e.target.value)}
                placeholder="E.g., sk-... or leave blank if none required"
                className="w-full rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-3 py-2 text-sm text-bolt-elements-textPrimary placeholder:text-bolt-elements-textTertiary focus:border-bolt-elements-borderColorActive focus:outline-none focus:ring-1 focus:ring-bolt-elements-borderColorActive"
              />
              <p className="mt-1 text-[11px] text-bolt-elements-textTertiary">
                API key or environment variable name for the API key.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-bolt-elements-textPrimary mb-1">
                Custom Models (Optional)
              </label>
              <input
                type="text"
                value={customModels}
                onChange={(e) => setCustomModels(e.target.value)}
                placeholder="E.g., gpt-4o, claude-3-5-sonnet, deepseek-chat"
                className="w-full rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-3 py-2 text-sm text-bolt-elements-textPrimary placeholder:text-bolt-elements-textTertiary focus:border-bolt-elements-borderColorActive focus:outline-none focus:ring-1 focus:ring-bolt-elements-borderColorActive"
              />
              <p className="mt-1 text-[11px] text-bolt-elements-textTertiary">
                Comma-separated models in case the endpoint cannot fetch /models directly.
              </p>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl px-4 py-2 text-sm font-medium text-bolt-elements-textSecondary hover:bg-bolt-elements-background-depth-3 hover:text-bolt-elements-textPrimary transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl nova-gradient-btn px-5 py-2 text-sm font-semibold transition-all shadow-sm"
              >
                Add Provider
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
