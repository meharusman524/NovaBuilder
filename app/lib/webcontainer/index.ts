import { WebContainer } from '@webcontainer/api';
import { createFallbackWebContainer } from './fallback';
import { WORK_DIR_NAME } from '~/utils/constants';
import { cleanStackTrace } from '~/utils/stacktrace';

interface WebContainerContext {
  loaded: boolean;
}

export const webcontainerContext: WebContainerContext = import.meta.hot?.data.webcontainerContext ?? {
  loaded: false,
};

if (import.meta.hot) {
  import.meta.hot.data.webcontainerContext = webcontainerContext;
}

export let webcontainer: Promise<WebContainer> = new Promise(() => {
  // noop for ssr
});

async function initWebContainer(): Promise<WebContainer> {
  if (typeof window !== 'undefined' && !window.crossOriginIsolated) {
    console.warn(
      '[WEBCONTAINER] Cross-origin isolation is unavailable in this embedded frame; using in-memory workspace fallback.',
    );
    webcontainerContext.loaded = true;

    return createFallbackWebContainer();
  }

  let instance: WebContainer;

  try {
    instance = await WebContainer.boot({
      coep: 'credentialless',
      workdirName: WORK_DIR_NAME,
      forwardPreviewErrors: true, // Enable error forwarding from iframes
    });
  } catch (error) {
    console.warn('[WEBCONTAINER] Falling back to in-memory workspace after boot failure:', error);
    webcontainerContext.loaded = true;

    return createFallbackWebContainer();
  }

  const { workbenchStore } = await import('~/lib/stores/workbench');

  const response = await fetch('/inspector-script.js');
  const inspectorScript = await response.text();
  await instance.setPreviewScript(inspectorScript);

  // Listen for preview errors
  instance.on('preview-message', (message) => {
    console.log('WebContainer preview message:', message);

    // Handle both uncaught exceptions and unhandled promise rejections
    if (message.type === 'PREVIEW_UNCAUGHT_EXCEPTION' || message.type === 'PREVIEW_UNHANDLED_REJECTION') {
      const isPromise = message.type === 'PREVIEW_UNHANDLED_REJECTION';
      const title = isPromise ? 'Unhandled Promise Rejection' : 'Uncaught Exception';
      workbenchStore.actionAlert.set({
        type: 'preview',
        title,
        description: 'message' in message ? message.message : 'Unknown error',
        content: `Error occurred at ${message.pathname}${message.search}${message.hash}\nPort: ${message.port}\n\nStack trace:\n${cleanStackTrace(message.stack || '')}`,
        source: 'preview',
      });
    }
  });

  webcontainerContext.loaded = true;

  return instance;
}

if (!import.meta.env.SSR) {
  webcontainer = import.meta.hot?.data.webcontainer ?? initWebContainer();

  if (import.meta.hot) {
    import.meta.hot.data.webcontainer = webcontainer;
  }
}
