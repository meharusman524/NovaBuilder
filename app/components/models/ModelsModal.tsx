import { useStore } from '@nanostores/react';
import * as RadixDialog from '@radix-ui/react-dialog';
import { Cloud, Cpu, RefreshCw, Server, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import CloudProvidersTab from '~/components/@settings/tabs/providers/cloud/CloudProvidersTab';
import LocalProvidersTab from '~/components/@settings/tabs/providers/local/LocalProvidersTab';
import { getApiKeysFromCookies } from '~/components/chat/APIKeyManager';
import { checkProviderHealth, providerHealthStore } from '~/lib/services/providerHealthClient';
import { LOCAL_PROVIDERS, providersStore } from '~/lib/stores/settings';

interface ModelsModalProps {
  open: boolean;
  onClose: () => void;
  initialSection?: 'local' | 'cloud';
}

export function ModelsModal({ open, onClose, initialSection = 'local' }: ModelsModalProps) {
  const [section, setSection] = useState<'local' | 'cloud'>(initialSection);
  const [isRefreshingHealth, setIsRefreshingHealth] = useState(false);
  const healthMap = useStore(providerHealthStore);
  const allProviders = useStore(providersStore);

  useEffect(() => {
    if (open) {
      setSection(initialSection);
    }
  }, [open, initialSection]);

  if (!open) {
    return null;
  }

  const enabledProviders = Object.values(allProviders).filter((p) => p.settings?.enabled);
  const connectedCount = Object.values(healthMap).filter((h) => h?.status === 'connected').length;

  const handleVerifyProviders = async () => {
    setIsRefreshingHealth(true);

    try {
      const apiKeys = getApiKeysFromCookies();

      const targets = enabledProviders.filter((p) =>
        section === 'local' ? LOCAL_PROVIDERS.includes(p.name) : !LOCAL_PROVIDERS.includes(p.name),
      );

      await Promise.allSettled(
        targets.map((provider) =>
          checkProviderHealth({
            provider: provider.name,
            baseUrl: provider.settings?.baseUrl || undefined,
            apiKey: apiKeys[provider.name] || undefined,
            customModels: provider.settings?.customModels || undefined,
          }),
        ),
      );
    } finally {
      setIsRefreshingHealth(false);
    }
  };

  return (
    <RadixDialog.Root open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <RadixDialog.Portal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <RadixDialog.Overlay className="absolute inset-0 bg-black/75 backdrop-blur-md" />
          <RadixDialog.Content
            aria-describedby={undefined}
            className="relative z-10 flex h-[88vh] w-[min(1200px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-purple-500/35 bg-[#130f28] text-white shadow-[0_25px_75px_rgba(0,0,0,0.75)] outline-none"
          >
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] bg-[#0e0b1f] px-6 py-4">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-purple-600/20 border border-purple-400/35 text-purple-300">
                  <Cpu size={18} />
                </span>
                <div>
                  <RadixDialog.Title className="text-lg font-semibold text-white">
                    AI Models &amp; Providers
                  </RadixDialog.Title>
                  <p className="text-xs text-gray-400">
                    Manage local LLMs (Ollama, LM Studio), API keys, and cloud AI providers
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="hidden sm:flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#1a1630] px-3 py-1.5 text-xs text-gray-300">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_6px_#34d399]" />
                  <span>
                    {enabledProviders.length} enabled · {connectedCount} online
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => void handleVerifyProviders()}
                  disabled={isRefreshingHealth}
                  title="Verify provider connections"
                  style={{ backgroundColor: '#1a1630', color: '#e2e8f0' }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] px-3 py-1.5 text-xs font-medium hover:border-purple-400/50 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw size={13} className={isRefreshingHealth ? 'animate-spin text-purple-400' : ''} />
                  <span>Verify</span>
                </button>

                <div className="inline-flex rounded-xl border border-white/[0.08] bg-[#1a1630] p-1">
                  <button
                    type="button"
                    onClick={() => setSection('local')}
                    style={{
                      backgroundColor: section === 'local' ? '#6d28d9' : 'transparent',
                      color: section === 'local' ? '#ffffff' : '#cbd5e1',
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer"
                  >
                    <Server size={13} />
                    <span>Local Models</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSection('cloud')}
                    style={{
                      backgroundColor: section === 'cloud' ? '#6d28d9' : 'transparent',
                      color: section === 'cloud' ? '#ffffff' : '#cbd5e1',
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer"
                  >
                    <Cloud size={13} />
                    <span>Cloud Providers</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close models"
                  style={{ backgroundColor: '#1a1630', color: '#cbd5e1' }}
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/[0.1] hover:text-white hover:border-purple-400/40 transition-colors cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto modern-scrollbar p-6 md:px-8 bg-[#0b0918]/70">
              <div className="mx-auto max-w-5xl">
                {section === 'local' ? <LocalProvidersTab /> : <CloudProvidersTab />}
              </div>
            </div>
          </RadixDialog.Content>
        </div>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
