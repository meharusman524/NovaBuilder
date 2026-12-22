import { useCallback, useEffect, useRef, useState } from 'react';
import type { LoaderFunctionArgs } from 'react-router';
import { useLoaderData } from 'react-router';

const PREVIEW_CHANNEL = 'preview-updates';
const PREVIEW_ID_RE = /^[A-Za-z0-9-]+$/;

export async function loader({ params }: LoaderFunctionArgs) {
  const previewId = params.id;

  if (!previewId || !PREVIEW_ID_RE.test(previewId)) {
    throw new Response('Valid Preview ID is required', { status: 400 });
  }

  return Response.json({ previewId });
}

export default function WebContainerPreview() {
  const { previewId } = useLoaderData<typeof loader>();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const broadcastChannelRef = useRef<BroadcastChannel>(undefined);
  const previewUrl = `https://${previewId}.local-credentialless.webcontainer-api.io`;
  const [reloadVersion, setReloadVersion] = useState(0);

  const handleRefresh = useCallback(() => {
    setReloadVersion((version) => version + 1);
  }, []);

  const notifyPreviewReady = useCallback(() => {
    broadcastChannelRef.current?.postMessage({
      type: 'preview-ready',
      previewId,
      url: previewUrl,
      timestamp: Date.now(),
    });
  }, [previewId, previewUrl]);

  useEffect(() => {
    const supportsBroadcastChannel = typeof window !== 'undefined' && typeof window.BroadcastChannel === 'function';

    if (supportsBroadcastChannel) {
      const channel = new window.BroadcastChannel(PREVIEW_CHANNEL);
      broadcastChannelRef.current = channel;

      channel.onmessage = (event) => {
        const data = event?.data;

        if (!data || typeof data !== 'object') {
          return;
        }

        if (data.previewId === previewId && (data.type === 'refresh-preview' || data.type === 'file-change')) {
          handleRefresh();
        }
      };

      return () => {
        channel.close();

        if (broadcastChannelRef.current === channel) {
          broadcastChannelRef.current = undefined;
        }
      };
    }

    broadcastChannelRef.current = undefined;

    return undefined;
  }, [previewId, handleRefresh]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!iframeRef.current?.contentWindow || event.source !== iframeRef.current.contentWindow) {
        return;
      }

      const data = event.data;

      if (!data || typeof data !== 'object') {
        return;
      }

      if (data.type === 'PREVIEW_RUNTIME_ERROR' && data.error) {
        broadcastChannelRef.current?.postMessage({
          type: 'preview-error',
          previewId,
          error: data.error,
          timestamp: Date.now(),
        });
      } else if (data.type === 'PREVIEW_ERROR_CLEARED') {
        broadcastChannelRef.current?.postMessage({
          type: 'preview-error-cleared',
          previewId,
          timestamp: Date.now(),
        });
      }
    };

    window.addEventListener('message', handleMessage);

    return () => {
      window.removeEventListener('message', handleMessage);
    };
  }, [previewId]);

  return (
    <div className="w-full h-full">
      <iframe
        key={`${previewId}-${reloadVersion}`}
        ref={iframeRef}
        src={previewUrl}
        title="WebContainer Preview"
        className="w-full h-full border-none"
        sandbox="allow-scripts allow-forms allow-popups allow-modals allow-storage-access-by-user-activation allow-same-origin"
        allow="cross-origin-isolated"
        loading="eager"
        onLoad={notifyPreviewReady}
      />
    </div>
  );
}
