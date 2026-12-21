import { useStore } from '@nanostores/react';
import tailwindReset from '@unocss/reset/tailwind-compat.css?url';
import { useEffect } from 'react';
import {
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  isRouteErrorResponse,
  useRouteError,
  type LinksFunction,
} from 'react-router';
import { cssTransition, ToastContainer } from 'react-toastify';

import reactToastifyStyles from 'react-toastify/dist/ReactToastify.css?url';

import 'virtual:uno.css';

const toastAnimation = cssTransition({
  enter: 'animated fadeInRight',
  exit: 'animated fadeOutRight',
});

const fontStylesheet =
  'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap';

export const links: LinksFunction = () => [
  {
    rel: 'icon',
    href: '/favicon.svg',
    type: 'image/svg+xml',
  },
  {
    rel: 'icon',
    href: '/favicon.ico',
    sizes: 'any',
  },
  {
    rel: 'apple-touch-icon',
    href: '/apple-touch-icon.png',
  },

  // Preload critical styles for faster FCP
  { rel: 'preload', href: tailwindReset, as: 'style' },
  { rel: 'preload', href: globalStyles, as: 'style' },
  { rel: 'stylesheet', href: reactToastifyStyles },
  { rel: 'stylesheet', href: tailwindReset },
  { rel: 'stylesheet', href: globalStyles },
  {
    rel: 'preconnect',
    href: 'https://fonts.googleapis.com',
  },
  {
    rel: 'preconnect',
    href: 'https://fonts.gstatic.com',
    crossOrigin: 'anonymous',
  },
  {
    rel: 'preload',
    href: fontStylesheet,
    as: 'style',
  },
];

export function Layout({ children }: { children: React.ReactNode }) {
  const theme = useStore(themeStore);

  useEffect(() => {
    // Apply the preloaded font stylesheet without blocking the first render.
    const stylesheet = document.createElement('link');
    stylesheet.rel = 'stylesheet';
    stylesheet.href = fontStylesheet;
    document.head.appendChild(stylesheet);

    return () => {
      stylesheet.remove();
    };
  }, []);

  useEffect(() => {
    const mode = theme === 'dark' || theme.startsWith('dark-') ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', mode);
    document.documentElement.setAttribute('data-color-theme', theme === 'dark' ? 'dark-aurora' : theme);
  }, [theme]);

  // The theme script applies saved browser preferences before hydration.
  return (
    <html
      lang="en"
      suppressHydrationWarning
      data-theme={theme === 'dark' || theme.startsWith('dark-') ? 'dark' : 'light'}
      data-color-theme={theme === 'dark' ? 'dark-aurora' : theme}
      className="w-full h-full"
    >
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
      </head>
      <body className="w-full h-full bg-[#070612]">
        {children}
        <ToastContainer
          closeButton={({ closeToast }) => {
            return (
              <button className="Toastify__close-button" onClick={closeToast}>
                <div className="i-ph:x text-lg" />
              </button>
            );
          }}
          icon={({ type }) => {
            switch (type) {
              case 'success': {
                return <div className="i-ph:check-bold text-bolt-elements-icon-success text-2xl" />;
              }
              case 'error': {
                return <div className="i-ph:warning-circle-bold text-bolt-elements-icon-error text-2xl" />;
              }
            }

            return undefined;
          }}
          position="bottom-right"
          pauseOnFocusLoss
          transition={toastAnimation}
          autoClose={3000}
        />
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

import { ClientOnly } from 'remix-utils/client-only';
import { ProjectCloseGuard } from './components/chat/ProjectCloseGuard.client';
import { PerformanceMonitor } from './components/debug/PerformanceMonitor';
import { journeys, observeWebVitals } from './lib/performance/metrics';
import { prebootWebContainer } from './lib/performance/webcontainer-optimizer';
import { logStore } from './lib/stores/logs';
import { themeStore } from './lib/stores/theme';
import globalStyles from './styles/index.scss?url';

export default function App() {
  const theme = useStore(themeStore);

  useEffect(() => {
    // Mark app launch start
    journeys.appLaunch.start();
    journeys.appLaunch.reactHydrated();

    logStore.logSystem('Application initialized', {
      theme,
      platform: navigator.platform,
      userAgent: navigator.userAgent,
      timestamp: new Date().toISOString(),
    });

    // Start Web Vitals observation
    observeWebVitals();

    // Pre-boot WebContainer in background
    prebootWebContainer();

    const handleGlobalError = (event: ErrorEvent) => {
      logStore.logError('Unhandled runtime error', event.error || new Error(event.message), {
        filename: event.filename,
        lineno: event.lineno,
      });
      window.dispatchEvent(new CustomEvent('novabuilder:flush-recovery'));
    };

    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason instanceof Error ? event.reason : new Error(String(event.reason));
      logStore.logError('Unhandled promise rejection', reason);
      window.dispatchEvent(new CustomEvent('novabuilder:flush-recovery'));
    };

    window.addEventListener('error', handleGlobalError);
    window.addEventListener('unhandledrejection', handleUnhandledRejection);

    return () => {
      window.removeEventListener('error', handleGlobalError);
      window.removeEventListener('unhandledrejection', handleUnhandledRejection);
    };
  }, []);

  /*
   * React Router applies the root route's `Layout` export itself, wrapping this
   * component. Rendering `<Layout>` here as well would nest a second
   * `<html>/<head>/<body>` inside the first, which React reports as invalid DOM
   * nesting and duplicate-element mounts. Remix v2 required the explicit wrap;
   * React Router 8 does not.
   */
  return (
    <>
      <Outlet />
      <ClientOnly>{() => <ProjectCloseGuard />}</ClientOnly>
      <PerformanceMonitor />
    </>
  );
}

export function ErrorBoundary() {
  const error = useRouteError();

  let title = 'Something went wrong';
  let details = 'An unexpected error interrupted the workspace.';

  if (isRouteErrorResponse(error)) {
    title = `${error.status} ${error.statusText || 'Error'}`;
    details = typeof error.data === 'string' ? error.data : details;
  } else if (error instanceof Error) {
    details = error.message || details;
  }

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-[#070612] p-6 text-white">
      <div className="max-w-lg w-full rounded-2xl border border-purple-500/30 bg-[#120e24] p-6 shadow-2xl space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-300 flex items-center justify-center shrink-0">
            <span className="i-ph:warning-circle-bold text-2xl" />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-white">{title}</h1>
            <p className="text-xs text-purple-300/80">
              Your saved projects, active workspace files, and chat history are preserved.
            </p>
          </div>
        </div>
        <p className="rounded-lg bg-black/40 border border-white/10 p-3 text-xs text-gray-300 break-words">{details}</p>
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={() => {
              if (typeof window !== 'undefined') {
                window.location.assign('/');
              }
            }}
            className="px-4 py-2 rounded-xl text-xs font-medium bg-white/10 hover:bg-white/15 text-gray-100 cursor-pointer"
          >
            Go Home
          </button>
          <button
            type="button"
            onClick={() => {
              if (typeof window !== 'undefined') {
                window.location.reload();
              }
            }}
            className="px-4 py-2 rounded-xl text-xs font-medium bg-purple-600 hover:bg-purple-500 text-white cursor-pointer"
          >
            Recover &amp; Reload
          </button>
        </div>
      </div>
    </div>
  );
}
