import { useStore } from '@nanostores/react';
import { ChevronDown, Maximize2, Minimize2, Minus, PanelLeft } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { ClientOnly } from 'remix-utils/client-only';
import { transcriptModule } from '~/components/chat/load-transcript';
import { ChatDescription } from '~/lib/persistence/ChatDescription.client';
import { providerHealthStore } from '~/lib/services/providerHealthClient';
import { chatStore } from '~/lib/stores/chat';
import { DEFAULT_AVATAR, profileStore } from '~/lib/stores/profile';
import { requestCloseProject } from '~/lib/stores/projectExitGuard';
import { providersStore } from '~/lib/stores/settings';
import { initSidebarPreference, sidebarOpenStore, toggleSidebar } from '~/lib/stores/sidebar';
import { classNames } from '~/utils/classNames';

const HeaderActionButtons = lazy(() =>
  import('./HeaderActionButtons.client').then((module) => ({ default: module.HeaderActionButtons })),
);

export function Header() {
  const navigate = useNavigate();
  const chat = useStore(chatStore);
  const profile = useStore(profileStore);
  const healthMap = useStore(providerHealthStore);
  const providerSettings = useStore(providersStore);
  const isSidebarOpen = useStore(sidebarOpenStore);
  const { component: Transcript, failed: transcriptFailed } = useStore(transcriptModule);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hasMounted, setHasMounted] = useState(false);

  useEffect(() => {
    setHasMounted(true);
    initSidebarPreference();

    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };

    document.addEventListener('fullscreenchange', onFullscreenChange);

    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  const effectiveHealthMap = hasMounted ? healthMap : {};
  const effectiveProviderSettings = hasMounted ? providerSettings : {};

  const activeHealthEntry =
    Object.entries(effectiveHealthMap).find(([, health]) => health?.status === 'connected') ||
    Object.entries(effectiveHealthMap).find(
      ([, health]) => health?.status === 'checking' || health?.status === 'error',
    );

  const activeProviderName = activeHealthEntry?.[0];
  const activeHealth = activeHealthEntry?.[1];

  const isLocalEnabled = activeProviderName
    ? activeProviderName === 'Ollama' || activeProviderName === 'LMStudio'
    : Object.values(effectiveProviderSettings).some(
        (p) => (p.name === 'Ollama' || p.name === 'LMStudio') && p.settings.enabled,
      );

  const handleToggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      setIsFullscreen((prev) => !prev);
    }
  };

  return (
    <header className="relative z-logo flex h-12 shrink-0 items-center justify-between border-b border-white/[0.08] bg-[#0b0918] px-4 text-white">
      <div className="flex items-center gap-3 min-w-0">
        <ClientOnly>
          {() => (
            <div className="relative group shrink-0">
              <button
                type="button"
                onClick={toggleSidebar}
                aria-label={isSidebarOpen ? 'Hide sidebar' : 'Open sidebar'}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-transparent bg-transparent text-gray-300 hover:border-white/[0.08] hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer"
              >
                <PanelLeft size={17} />
              </button>
              <div className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute left-0 top-10 px-2.5 py-1 rounded-md bg-[#16132b] border border-white/15 text-[11px] font-medium text-gray-100 whitespace-nowrap shadow-xl z-50">
                {isSidebarOpen ? 'Hide sidebar' : 'Open sidebar'}
              </div>
            </div>
          )}
        </ClientOnly>

        <button
          type="button"
          onClick={() => {
            requestCloseProject(() => {
              chatStore.setKey('started', false);
              navigate('/');
            });
          }}
          className="flex items-center gap-2.5 bg-transparent hover:opacity-95 transition-opacity cursor-pointer"
          aria-label="NovaBuilder Home"
        >
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#4f46e5] via-[#7c3aed] to-[#a855f7] flex items-center justify-center shadow-md shadow-purple-600/30 shrink-0">
            <span className="font-black text-sm tracking-tighter text-white">N</span>
          </div>
          <span className="text-base font-bold tracking-tight text-white">
            Nova<span className="text-[#8b5cf6]">Builder</span>
          </span>
        </button>
      </div>

      {chat.started ? (
        <span className="flex-1 px-4 truncate text-center text-sm font-medium text-gray-100">
          <ClientOnly>{() => <ChatDescription />}</ClientOnly>
        </span>
      ) : (
        <div className="flex-1" />
      )}

      <div className="flex items-center gap-2.5 shrink-0">
        <button
          type="button"
          onClick={() =>
            document.dispatchEvent(
              new CustomEvent('open-models', {
                detail: { section: isLocalEnabled ? 'local' : 'cloud' },
              }),
            )
          }
          title={activeHealth?.message || `${activeProviderName || 'Ollama'} status`}
          className="hidden sm:inline-flex items-center gap-2 rounded-full border border-white/[0.1] bg-white/[0.05] px-3 py-1 text-xs font-medium text-gray-200 hover:bg-white/[0.09] transition-colors cursor-pointer"
        >
          <span
            className={classNames(
              'h-2 w-2 rounded-full',
              !activeHealth || activeHealth.status === 'connected'
                ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]'
                : activeHealth.status === 'checking'
                  ? 'bg-blue-400 animate-pulse'
                  : 'bg-red-400',
            )}
          />
          <span>
            {activeProviderName || 'Ollama'} -{' '}
            {!activeHealth || activeHealth.status === 'connected'
              ? 'Online'
              : activeHealth.status === 'checking'
                ? 'Checking'
                : 'Offline'}
          </span>
          <ChevronDown size={12} className="text-gray-400" />
        </button>

        {chat.started && (Transcript || transcriptFailed) && (
          <ClientOnly>
            {() => (
              <Suspense fallback={null}>
                <HeaderActionButtons chatStarted={chat.started} />
              </Suspense>
            )}
          </ClientOnly>
        )}

        <div className="hidden md:flex items-center gap-1 ml-0.5 border-l border-white/10 pl-2 text-gray-400">
          <button
            type="button"
            onClick={toggleSidebar}
            title={isSidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
            aria-label={isSidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
            className="p-1.5 rounded-lg bg-transparent hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
          >
            <Minus size={14} />
          </button>
          <button
            type="button"
            onClick={() => void handleToggleFullscreen()}
            title={isFullscreen ? 'Exit fullscreen' : 'Toggle fullscreen'}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Toggle fullscreen'}
            className="p-1.5 rounded-lg bg-transparent hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
          >
            {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>
        </div>

        <ClientOnly>
          {() => (
            <button
              type="button"
              onClick={() => document.dispatchEvent(new CustomEvent('open-profile-settings'))}
              title={profile?.username || 'Profile & Settings'}
              aria-label="Open Profile & Settings"
              className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-full bg-gradient-to-tr from-purple-500 to-indigo-400 p-[1.5px] shadow-md hover:opacity-95 transition-opacity cursor-pointer"
            >
              {profile?.avatar && profile.avatar !== DEFAULT_AVATAR ? (
                <img
                  src={profile.avatar}
                  alt={profile?.username || 'User profile'}
                  className="h-full w-full rounded-full object-cover"
                />
              ) : (
                <span className="flex h-full w-full items-center justify-center rounded-full bg-[#161329] text-[11px] font-bold text-purple-200">
                  NB
                </span>
              )}
            </button>
          )}
        </ClientOnly>
      </div>
    </header>
  );
}
