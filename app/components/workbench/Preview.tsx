import { useStore } from '@nanostores/react';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import type { ElementInfo } from './Inspector';
import { InspectorPanel } from './InspectorPanel';
import { PortDropdown } from './PortDropdown';
import { PreviewErrorBanner } from './PreviewErrorBanner';
import { ScreenshotSelector } from './ScreenshotSelector';
import { ResizeHandle, usePreviewResize } from './preview-resize';
import { openPreviewWindow, WINDOW_SIZES, type WindowSize } from './preview-window';
import { usePreviewInspector } from './usePreviewInspector';
import { IconButton } from '~/components/ui/IconButton';
import { ExpoQrModal } from '~/components/workbench/ExpoQrModal';
import { findAndApplyVisualEdits, type VisualEditApplyResult } from '~/lib/inspector/applyVisualEdits';
import { resolveActivePreviewIndex } from '~/lib/stores/previews';
import { expoUrlAtom } from '~/lib/stores/qrCodeStore';
import { workbenchStore } from '~/lib/stores/workbench';

interface PreviewProps {
  selectedElement?: ElementInfo | null;
  setSelectedElement?: (element: ElementInfo | null) => void;
}

export const Preview = memo(({ selectedElement, setSelectedElement }: PreviewProps) => {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [activePreviewIndex, setActivePreviewIndex] = useState(0);
  const [isPortDropdownOpen, setIsPortDropdownOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const hasSelectedPreview = useRef(false);
  const selectedPortRef = useRef<number | null>(null);
  const lastBaseUrlRef = useRef<string | undefined>(undefined);
  const previews = useStore(workbenchStore.previews);
  const safeActiveIndex = resolveActivePreviewIndex(previews, activePreviewIndex, selectedPortRef.current);
  const activePreview = previews[safeActiveIndex];
  const [displayPath, setDisplayPath] = useState('/');
  const [iframeUrl, setIframeUrl] = useState<string | undefined>();
  const [reloadNonce, setReloadNonce] = useState(0);
  const [isIframeLoading, setIsIframeLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [isPreviewPaused, setIsPreviewPaused] = useState(false);
  const [isDeviceModeOn, setIsDeviceModeOn] = useState(false);
  const { widthPercent, currentWidth, isResizing, startResizing } = usePreviewResize(containerRef, isDeviceModeOn);

  const [isWindowSizeDropdownOpen, setIsWindowSizeDropdownOpen] = useState(false);
  const [selectedWindowSize, setSelectedWindowSize] = useState<WindowSize>(WINDOW_SIZES[0]);
  const [isLandscape, setIsLandscape] = useState(false);
  const [showDeviceFrame, setShowDeviceFrame] = useState(true);
  const [showDeviceFrameInPreview, setShowDeviceFrameInPreview] = useState(false);
  const expoUrl = useStore(expoUrlAtom);
  const actionAlert = useStore(workbenchStore.actionAlert);
  const [isExpoQrModalOpen, setIsExpoQrModalOpen] = useState(false);
  const lastIframeErrorAtRef = useRef(0);
  const cleanLoadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const iframeKey = `${activePreview?.port ?? 'none'}:${activePreview?.refreshVersion ?? 0}:${reloadNonce}`;

  useEffect(() => {
    if (safeActiveIndex !== activePreviewIndex) {
      setActivePreviewIndex(safeActiveIndex);
    }
  }, [safeActiveIndex, activePreviewIndex]);

  useEffect(() => {
    if (!activePreview) {
      lastBaseUrlRef.current = undefined;
      selectedPortRef.current = null;
      setIframeUrl(undefined);
      setDisplayPath('/');
      setIsIframeLoading(false);
      setPreviewError(null);

      return;
    }

    selectedPortRef.current = activePreview.port;

    const { baseUrl } = activePreview;

    if (lastBaseUrlRef.current !== baseUrl) {
      lastBaseUrlRef.current = baseUrl;
      setIframeUrl(baseUrl);
      setDisplayPath('/');
      setPreviewError(null);
      setIsIframeLoading(activePreview.ready);
    } else if (activePreview.ready) {
      setPreviewError(null);
    }
  }, [activePreview]);

  useEffect(() => {
    if (!activePreview || !isIframeLoading) {
      return undefined;
    }

    // Never leave the loading indicator stuck indefinitely for cross-origin iframes.
    const timeout = setTimeout(() => {
      setIsIframeLoading(false);
    }, 10_000);

    return () => {
      clearTimeout(timeout);
    };
  }, [activePreview, isIframeLoading, iframeKey]);

  const findMinPortIndex = useCallback(
    (minIndex: number, preview: { port: number }, index: number, array: { port: number }[]) => {
      return preview.port < array[minIndex].port ? index : minIndex;
    },
    [],
  );

  useEffect(() => {
    if (previews.length > 1 && !hasSelectedPreview.current) {
      const minPortIndex = previews.reduce(findMinPortIndex, 0);
      setActivePreviewIndex(minPortIndex);
      selectedPortRef.current = previews[minPortIndex]?.port ?? null;
    }
  }, [previews, findMinPortIndex]);

  const reloadPreview = useCallback(() => {
    if (!activePreview) {
      return;
    }

    setPreviewError(null);
    setIsIframeLoading(true);
    setReloadNonce((nonce) => nonce + 1);
  }, [activePreview]);

  const handleSelectPreviewIndex = useCallback(
    (index: number) => {
      const clampedIndex = resolveActivePreviewIndex(previews, index, null);
      setActivePreviewIndex(clampedIndex);
      selectedPortRef.current = previews[clampedIndex]?.port ?? null;
      setPreviewError(null);
    },
    [previews],
  );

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
        lastIframeErrorAtRef.current = Date.now();

        if (cleanLoadTimerRef.current) {
          clearTimeout(cleanLoadTimerRef.current);
          cleanLoadTimerRef.current = null;
        }

        workbenchStore.reportPreviewError({
          ...data.error,
          port: activePreview?.port,
        });
      } else if (data.type === 'PREVIEW_ERROR_CLEARED') {
        workbenchStore.clearResolvedPreviewAlert();
      }
    };

    window.addEventListener('message', handleMessage);

    return () => {
      window.removeEventListener('message', handleMessage);

      if (cleanLoadTimerRef.current) {
        clearTimeout(cleanLoadTimerRef.current);
        cleanLoadTimerRef.current = null;
      }
    };
  }, [activePreview?.port]);

  const handleIframeLoad = useCallback(() => {
    const loadedAt = Date.now();
    setIsIframeLoading(false);
    setPreviewError(null);

    if (cleanLoadTimerRef.current) {
      clearTimeout(cleanLoadTimerRef.current);
    }

    cleanLoadTimerRef.current = setTimeout(() => {
      cleanLoadTimerRef.current = null;

      if (lastIframeErrorAtRef.current < loadedAt && workbenchStore.lastPreviewErrorTimestamp < loadedAt) {
        workbenchStore.clearResolvedPreviewAlert();
      }
    }, 1200);
  }, []);

  const handleIframeError = useCallback(() => {
    lastIframeErrorAtRef.current = Date.now();

    if (cleanLoadTimerRef.current) {
      clearTimeout(cleanLoadTimerRef.current);
      cleanLoadTimerRef.current = null;
    }

    setIsIframeLoading(false);

    const errorMessage = 'Preview failed to load. Confirm the dev server is running and try refreshing.';
    setPreviewError(errorMessage);
    workbenchStore.reportPreviewError({
      kind: 'iframe-error',
      title: 'Preview Load Error',
      message: errorMessage,
      url: iframeUrl,
      port: activePreview?.port,
    });
  }, [activePreview?.port, iframeUrl]);

  const handleFixUnavailableWithAi = useCallback(async () => {
    const fallbackAlert = actionAlert ?? {
      type: 'preview',
      title: 'Preview Unavailable',
      description: previewError || 'Preview failed to load.',
      content: `Preview URL: ${iframeUrl || 'unknown'}\nPort: ${activePreview?.port ?? 'unknown'}\nError: ${previewError || 'Preview failed to load.'}`,
      source: 'preview' as const,
    };

    const result = await workbenchStore.requestAiErrorFix(fallbackAlert);

    if (!result.started && result.reason) {
      toast.warning(result.reason);
    }
  }, [actionAlert, activePreview?.port, iframeUrl, previewError]);

  const toggleFullscreen = async () => {
    if (!isFullscreen && containerRef.current) {
      await containerRef.current.requestFullscreen();
    } else if (document.fullscreenElement) {
      await document.exitFullscreen();
    }
  };

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, []);

  const toggleDeviceMode = () => {
    setIsDeviceModeOn((prev) => !prev);
  };

  const openInNewWindow = (size: WindowSize) =>
    openPreviewWindow(activePreview?.baseUrl, size, isLandscape, showDeviceFrame, getFrameColor);

  const openInNewTab = () => {
    if (activePreview?.baseUrl) {
      window.open(activePreview.baseUrl, '_blank', 'noopener,noreferrer');
    }
  };

  // Function to get the correct frame padding based on orientation
  const getFramePadding = useCallback(() => {
    if (!selectedWindowSize) {
      return '40px 20px';
    }

    const isMobile = selectedWindowSize.frameType === 'mobile';

    if (isLandscape) {
      // Increase horizontal padding in landscape mode to ensure full device frame is visible
      return isMobile ? '40px 60px' : '30px 50px';
    }

    return isMobile ? '40px 20px' : '50px 30px';
  }, [isLandscape, selectedWindowSize]);

  // Function to get the scale factor for the device frame
  const getDeviceScale = useCallback(() => {
    // Always return 1 to ensure the device frame is shown at its exact size
    return 1;
  }, [isLandscape, selectedWindowSize, widthPercent]);

  // Update the device scale when needed
  useEffect(() => {
    /*
     * Intentionally disabled - we want to maintain scale of 1
     * No dynamic scaling to ensure device frame matches external window exactly
     */
    // Intentionally empty cleanup function - no cleanup needed
    return () => {
      // No cleanup needed
    };
  }, [isDeviceModeOn, showDeviceFrameInPreview, getDeviceScale, isLandscape, selectedWindowSize]);

  // Function to get the frame color based on dark mode
  const getFrameColor = useCallback(() => {
    // Check if the document has a dark class or data-theme="dark"
    const isDarkMode =
      document.documentElement.classList.contains('dark') ||
      document.documentElement.getAttribute('data-theme') === 'dark' ||
      window.matchMedia('(prefers-color-scheme: dark)').matches;

    // Return a darker color for light mode, lighter color for dark mode
    return isDarkMode ? '#555' : '#111';
  }, []);

  // Effect to handle color scheme changes
  useEffect(() => {
    const darkModeMediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

    const handleColorSchemeChange = () => {
      // Force a re-render when color scheme changes
      if (showDeviceFrameInPreview) {
        setShowDeviceFrameInPreview(true);
      }
    };

    darkModeMediaQuery.addEventListener('change', handleColorSchemeChange);

    return () => {
      darkModeMediaQuery.removeEventListener('change', handleColorSchemeChange);
    };
  }, [showDeviceFrameInPreview]);

  const {
    isInspectorMode,
    selectedInspectorElement,
    canUndoInspectorEdit,
    updateInspectorEdit,
    undoInspectorEdit,
    resetInspectorEdits,
    closeInspectorPanel,
    toggleInspectorMode,
  } = usePreviewInspector(iframeRef, selectedElement, setSelectedElement);

  const handlePreviewSourceEdits = useCallback((): VisualEditApplyResult | null => {
    if (!selectedInspectorElement) {
      return null;
    }

    return findAndApplyVisualEdits(workbenchStore.files.get(), selectedInspectorElement);
  }, [selectedInspectorElement]);

  const handleConfirmApplyToCode = useCallback(
    async (result: VisualEditApplyResult) => {
      if (!result.matched || !result.filePath || result.updatedContent === undefined) {
        return;
      }

      const { relativePath } = await workbenchStore.applyCodeBlockWithCheckpoint(
        result.filePath,
        result.updatedContent,
      );
      closeInspectorPanel();
      toast.success(`Saved visual edits to ${relativePath}`);
    },
    [closeInspectorPanel],
  );

  const handleAskAiToApply = useCallback(
    (element: ElementInfo) => {
      setSelectedElement?.(element);
      workbenchStore.requestVisualEditWithAi(element);
      closeInspectorPanel();
    },
    [closeInspectorPanel, setSelectedElement],
  );

  return (
    <div ref={containerRef} className={`w-full h-full flex flex-col relative`}>
      {isPortDropdownOpen && (
        <div className="z-iframe-overlay w-full h-full absolute" onClick={() => setIsPortDropdownOpen(false)} />
      )}
      <div className="bg-bolt-elements-background-depth-2/90 p-2.5 flex items-center gap-2">
        <div className="flex items-center gap-1.5">
          <IconButton icon="i-ph:arrow-clockwise" onClick={reloadPreview} />
          <IconButton
            icon={isPreviewPaused ? 'i-ph:play' : 'i-ph:pause'}
            onClick={() => setIsPreviewPaused((prev) => !prev)}
            title={isPreviewPaused ? 'Resume Preview' : 'Pause Preview'}
          />
          <IconButton
            icon="i-ph:selection"
            onClick={() => setIsSelectionMode(!isSelectionMode)}
            className={isSelectionMode ? 'bg-bolt-elements-background-depth-3 text-accent-500' : ''}
          />
        </div>

        <div className="flex-grow flex items-center gap-1.5 bg-bolt-elements-preview-addressBar-background border border-bolt-elements-borderColor text-bolt-elements-preview-addressBar-text rounded-xl px-2 py-1 text-sm hover:bg-bolt-elements-preview-addressBar-backgroundHover hover:focus-within:bg-bolt-elements-preview-addressBar-backgroundActive focus-within:bg-bolt-elements-preview-addressBar-backgroundActive focus-within:border-bolt-elements-borderColorActive focus-within:text-bolt-elements-preview-addressBar-textActive transition-colors">
          <PortDropdown
            activePreviewIndex={safeActiveIndex}
            setActivePreviewIndex={handleSelectPreviewIndex}
            isDropdownOpen={isPortDropdownOpen}
            setHasSelectedPreview={(value) => (hasSelectedPreview.current = value)}
            setIsDropdownOpen={setIsPortDropdownOpen}
            previews={previews}
          />
          <input
            title="URL Path"
            ref={inputRef}
            className="w-full bg-transparent outline-none"
            type="text"
            value={displayPath}
            onChange={(event) => {
              setDisplayPath(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && activePreview) {
                let targetPath = displayPath.trim();

                if (!targetPath.startsWith('/')) {
                  targetPath = '/' + targetPath;
                }

                try {
                  const fullUrl = new URL(targetPath, activePreview.baseUrl).href;
                  setPreviewError(null);
                  setIsIframeLoading(true);
                  setIframeUrl(fullUrl);
                  setDisplayPath(targetPath);
                } catch {
                  setPreviewError('Invalid preview URL path.');
                }

                if (inputRef.current) {
                  inputRef.current.blur();
                }
              }
            }}
            disabled={!activePreview}
          />
        </div>

        <div className="flex items-center gap-2">
          <IconButton
            icon="i-ph:devices"
            onClick={toggleDeviceMode}
            title={isDeviceModeOn ? 'Switch to Responsive Mode' : 'Switch to Device Mode'}
          />

          {expoUrl && <IconButton icon="i-ph:qr-code" onClick={() => setIsExpoQrModalOpen(true)} title="Show QR" />}

          <ExpoQrModal open={isExpoQrModalOpen} onClose={() => setIsExpoQrModalOpen(false)} />

          {isDeviceModeOn && (
            <>
              <IconButton
                icon="i-ph:device-rotate"
                onClick={() => setIsLandscape(!isLandscape)}
                title={isLandscape ? 'Switch to Portrait' : 'Switch to Landscape'}
              />
              <IconButton
                icon={showDeviceFrameInPreview ? 'i-ph:device-mobile' : 'i-ph:device-mobile-slash'}
                onClick={() => setShowDeviceFrameInPreview(!showDeviceFrameInPreview)}
                title={showDeviceFrameInPreview ? 'Hide Device Frame' : 'Show Device Frame'}
              />
            </>
          )}
          <IconButton
            icon="i-ph:cursor-click"
            onClick={toggleInspectorMode}
            className={
              isInspectorMode ? 'bg-bolt-elements-background-depth-3 !text-bolt-elements-item-contentAccent' : ''
            }
            title={isInspectorMode ? 'Disable Element Inspector' : 'Enable Element Inspector'}
          />
          <IconButton
            icon={isFullscreen ? 'i-ph:arrows-in' : 'i-ph:arrows-out'}
            onClick={toggleFullscreen}
            title={isFullscreen ? 'Exit Full Screen' : 'Full Screen'}
          />

          <div className="flex items-center relative">
            <IconButton
              icon="i-ph:list"
              onClick={() => setIsWindowSizeDropdownOpen(!isWindowSizeDropdownOpen)}
              title="New Window Options"
            />

            {isWindowSizeDropdownOpen && (
              <>
                <div className="fixed inset-0 z-50" onClick={() => setIsWindowSizeDropdownOpen(false)} />
                <div className="absolute right-0 top-full mt-2 z-50 min-w-[248px] max-h-[400px] overflow-y-auto bg-bolt-elements-background-depth-2 rounded-2xl shadow-2xl border border-bolt-elements-borderColor overflow-hidden">
                  <div className="p-3 border-b border-bolt-elements-borderColor">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm font-semibold text-bolt-elements-textPrimary">Window Options</span>
                    </div>
                    <div className="flex flex-col gap-2">
                      <button
                        className={`flex w-full justify-between items-center text-start bg-transparent text-xs text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary transition-colors`}
                        onClick={() => {
                          openInNewTab();
                        }}
                      >
                        <span>Open in new tab</span>
                        <div className="i-ph:arrow-square-out h-5 w-4" />
                      </button>
                      <button
                        className={`flex w-full justify-between items-center text-start bg-transparent text-xs text-bolt-elements-textSecondary hover:text-bolt-elements-textPrimary transition-colors`}
                        onClick={() => {
                          if (!activePreview?.baseUrl) {
                            console.warn('[Preview] No active preview available');
                            return;
                          }

                          const match = activePreview.baseUrl.match(
                            /^https?:\/\/([A-Za-z0-9-]+)\.local(?:-credentialless|-corp)?\.webcontainer-api\.io/,
                          );

                          if (!match) {
                            console.warn('[Preview] Invalid WebContainer URL:', activePreview.baseUrl);
                            return;
                          }

                          const previewId = match[1];
                          const previewUrl = `/webcontainer/preview/${previewId}`;

                          // Open in a new window with simple parameters
                          window.open(
                            previewUrl,
                            `preview-${previewId}`,
                            'width=1280,height=720,menubar=no,toolbar=no,location=no,status=no,resizable=yes,noopener,noreferrer',
                          );
                        }}
                      >
                        <span>Open in new window</span>
                        <div className="i-ph:browser h-5 w-4" />
                      </button>
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-bolt-elements-textSecondary">Show Device Frame</span>
                        <button
                          className={`w-10 h-5 rounded-full transition-colors duration-200 ${
                            showDeviceFrame ? 'bg-[#7C5CFF]' : 'bg-bolt-elements-background-depth-4'
                          } relative`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setShowDeviceFrame(!showDeviceFrame);
                          }}
                        >
                          <span
                            className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform duration-200 ${
                              showDeviceFrame ? 'transform translate-x-5' : ''
                            }`}
                          />
                        </button>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-bolt-elements-textSecondary">Landscape Mode</span>
                        <button
                          className={`w-10 h-5 rounded-full transition-colors duration-200 ${
                            isLandscape ? 'bg-[#7C5CFF]' : 'bg-bolt-elements-background-depth-4'
                          } relative`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setIsLandscape(!isLandscape);
                          }}
                        >
                          <span
                            className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform duration-200 ${
                              isLandscape ? 'transform translate-x-5' : ''
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                  </div>
                  {WINDOW_SIZES.map((size) => (
                    <button
                      key={size.name}
                      className="w-full px-4 py-3 text-left text-bolt-elements-textPrimary text-sm whitespace-nowrap flex items-center gap-3 group hover:bg-[#7C5CFF]/10 bg-transparent transition-colors"
                      onClick={() => {
                        setSelectedWindowSize(size);
                        setIsWindowSizeDropdownOpen(false);
                        openInNewWindow(size);
                      }}
                    >
                      <div
                        className={`${size.icon} w-5 h-5 text-bolt-elements-textTertiary group-hover:text-accent-500 transition-colors duration-200`}
                      />
                      <div className="flex-grow flex flex-col">
                        <span className="font-medium group-hover:text-accent-500 transition-colors duration-200">
                          {size.name}
                        </span>
                        <span className="text-xs text-bolt-elements-textTertiary group-hover:text-accent-500 transition-colors duration-200">
                          {isLandscape && (size.frameType === 'mobile' || size.frameType === 'tablet')
                            ? `${size.height} × ${size.width}`
                            : `${size.width} × ${size.height}`}
                          {size.hasFrame && showDeviceFrame ? ' (with frame)' : ''}
                        </span>
                      </div>
                      {selectedWindowSize.name === size.name && (
                        <div className="text-accent-500">
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <polyline points="20 6 9 17 4 12"></polyline>
                          </svg>
                        </div>
                      )}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {actionAlert && <PreviewErrorBanner alert={actionAlert} onReloadPreview={reloadPreview} />}

      <div className="flex-1 border-t border-bolt-elements-borderColor flex justify-center items-center overflow-auto">
        <div
          style={{
            width: isDeviceModeOn ? (showDeviceFrameInPreview ? '100%' : `${widthPercent}%`) : '100%',
            height: '100%',
            overflow: 'auto',
            background: 'var(--bolt-elements-background-depth-1)',
            position: 'relative',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
          }}
        >
          {activePreview ? (
            <>
              {isPreviewPaused ? (
                <div className="flex h-full w-full items-center justify-center text-sm text-bolt-elements-textSecondary">
                  Preview paused. Click the play icon to resume.
                </div>
              ) : isDeviceModeOn && showDeviceFrameInPreview ? (
                <div
                  className="device-wrapper"
                  style={{
                    display: 'flex',
                    justifyContent: 'center',
                    alignItems: 'center',
                    width: '100%',
                    height: '100%',
                    padding: '0',
                    overflow: 'auto',
                    transition: 'all 0.3s ease',
                    position: 'relative',
                  }}
                >
                  <div
                    className="device-frame-container"
                    style={{
                      position: 'relative',
                      borderRadius: selectedWindowSize.frameType === 'mobile' ? '36px' : '20px',
                      background: getFrameColor(),
                      padding: getFramePadding(),
                      boxShadow: '0 10px 30px rgba(0,0,0,0.2)',
                      overflow: 'hidden',
                      transform: 'scale(1)',
                      transformOrigin: 'center center',
                      transition: 'all 0.3s ease',
                      margin: '40px',
                      width: isLandscape
                        ? `${selectedWindowSize.height + (selectedWindowSize.frameType === 'mobile' ? 120 : 60)}px`
                        : `${selectedWindowSize.width + (selectedWindowSize.frameType === 'mobile' ? 40 : 60)}px`,
                      height: isLandscape
                        ? `${selectedWindowSize.width + (selectedWindowSize.frameType === 'mobile' ? 80 : 60)}px`
                        : `${selectedWindowSize.height + (selectedWindowSize.frameType === 'mobile' ? 80 : 100)}px`,
                    }}
                  >
                    {/* Notch - positioned based on orientation */}
                    <div
                      style={{
                        position: 'absolute',
                        top: isLandscape ? '50%' : '20px',
                        left: isLandscape ? '30px' : '50%',
                        transform: isLandscape ? 'translateY(-50%)' : 'translateX(-50%)',
                        width: isLandscape ? '8px' : selectedWindowSize.frameType === 'mobile' ? '60px' : '80px',
                        height: isLandscape ? (selectedWindowSize.frameType === 'mobile' ? '60px' : '80px') : '8px',
                        background: '#333',
                        borderRadius: '4px',
                        zIndex: 2,
                      }}
                    />

                    {/* Home button - positioned based on orientation */}
                    <div
                      style={{
                        position: 'absolute',
                        bottom: isLandscape ? '50%' : '15px',
                        right: isLandscape ? '30px' : '50%',
                        transform: isLandscape ? 'translateY(50%)' : 'translateX(50%)',
                        width: isLandscape ? '4px' : '40px',
                        height: isLandscape ? '40px' : '4px',
                        background: '#333',
                        borderRadius: '50%',
                        zIndex: 2,
                      }}
                    />

                    <iframe
                      key={iframeKey}
                      ref={iframeRef}
                      title="preview"
                      style={{
                        border: 'none',
                        width: isLandscape ? `${selectedWindowSize.height}px` : `${selectedWindowSize.width}px`,
                        height: isLandscape ? `${selectedWindowSize.width}px` : `${selectedWindowSize.height}px`,
                        background: 'white',
                        display: 'block',
                      }}
                      src={iframeUrl}
                      sandbox="allow-scripts allow-forms allow-popups allow-modals allow-storage-access-by-user-activation allow-same-origin"
                      allow="cross-origin-isolated"
                      onLoad={handleIframeLoad}
                      onError={handleIframeError}
                    />
                  </div>
                </div>
              ) : (
                <iframe
                  key={iframeKey}
                  ref={iframeRef}
                  title="preview"
                  className="border-none w-full h-full bg-bolt-elements-background-depth-1"
                  src={iframeUrl}
                  sandbox="allow-scripts allow-forms allow-popups allow-modals allow-storage-access-by-user-activation allow-same-origin"
                  allow="geolocation; ch-ua-full-version-list; cross-origin-isolated; screen-wake-lock; publickey-credentials-get; shared-storage-select-url; ch-ua-arch; bluetooth; compute-pressure; ch-prefers-reduced-transparency; deferred-fetch; usb; ch-save-data; publickey-credentials-create; shared-storage; deferred-fetch-minimal; run-ad-auction; ch-ua-form-factors; ch-downlink; otp-credentials; payment; ch-ua; ch-ua-model; ch-ect; autoplay; camera; private-state-token-issuance; accelerometer; ch-ua-platform-version; idle-detection; private-aggregation; interest-cohort; ch-viewport-height; local-fonts; ch-ua-platform; midi; ch-ua-full-version; xr-spatial-tracking; clipboard-read; gamepad; display-capture; keyboard-map; join-ad-interest-group; ch-width; ch-prefers-reduced-motion; browsing-topics; encrypted-media; gyroscope; serial; ch-rtt; ch-ua-mobile; window-management; unload; ch-dpr; ch-prefers-color-scheme; ch-ua-wow64; attribution-reporting; fullscreen; identity-credentials-get; private-state-token-redemption; hid; ch-ua-bitness; storage-access; sync-xhr; ch-device-memory; ch-viewport-width; picture-in-picture; magnetometer; clipboard-write; microphone"
                  onLoad={handleIframeLoad}
                  onError={handleIframeError}
                />
              )}
              {!isPreviewPaused && (!activePreview.ready || isIframeLoading) && !previewError && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-bolt-elements-background-depth-1/75 backdrop-blur-[1px]">
                  <div className="flex items-center gap-2 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 px-3 py-2 text-xs text-bolt-elements-textSecondary shadow-sm">
                    <div className="i-ph:spinner-gap animate-spin text-sm text-[#7C5CFF]" />
                    <span>
                      {activePreview.ready ? 'Loading preview…' : `Starting server on port ${activePreview.port}…`}
                    </span>
                  </div>
                </div>
              )}
              {!isPreviewPaused && previewError && (
                <div className="absolute inset-0 flex items-center justify-center bg-bolt-elements-background-depth-1/95 p-6 text-center">
                  <div className="max-w-sm space-y-3 rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-5 shadow-sm">
                    <p className="text-sm font-semibold text-bolt-elements-textPrimary">Preview unavailable</p>
                    <p className="text-xs text-bolt-elements-textSecondary">{previewError}</p>
                    <div className="flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleFixUnavailableWithAi()}
                        className="nova-gradient-btn rounded-lg px-3 py-1.5 text-xs font-medium"
                      >
                        Fix with AI
                      </button>
                      <button
                        type="button"
                        onClick={reloadPreview}
                        className="rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-3 px-3 py-1.5 text-xs font-medium text-bolt-elements-textPrimary hover:bg-bolt-elements-background-depth-1"
                      >
                        Retry Preview
                      </button>
                    </div>
                  </div>
                </div>
              )}
              {!isPreviewPaused && (
                <ScreenshotSelector
                  isSelectionMode={isSelectionMode}
                  setIsSelectionMode={setIsSelectionMode}
                  containerRef={iframeRef}
                />
              )}
            </>
          ) : (
            <div className="flex flex-col w-full h-full justify-center items-center bg-bolt-elements-background-depth-1 text-bolt-elements-textPrimary p-6 text-center">
              <div className="w-12 h-12 rounded-2xl bg-bolt-elements-background-depth-2 border border-bolt-elements-borderColor flex items-center justify-center mb-3">
                <div className="i-ph:browser text-2xl text-[#7C5CFF]" />
              </div>
              <p className="font-semibold text-sm mb-1">No preview server running yet</p>
              <p className="text-xs text-bolt-elements-textSecondary max-w-sm leading-relaxed">
                Your application preview will appear here automatically once the dev server starts (e.g. after running{' '}
                <code className="bg-bolt-elements-background-depth-2 border border-bolt-elements-borderColor px-1.5 py-0.5 rounded-md font-mono text-bolt-elements-textPrimary">
                  npm run dev
                </code>
                ).
              </p>
            </div>
          )}

          {isDeviceModeOn && !showDeviceFrameInPreview && (
            <>
              {/* Width indicator */}
              <div
                style={{
                  position: 'absolute',
                  top: '-25px',
                  left: '50%',
                  transform: 'translateX(-50%)',
                  background: 'var(--bolt-elements-background-depth-3, rgba(0,0,0,0.7))',
                  color: 'var(--bolt-elements-textPrimary, white)',
                  padding: '2px 8px',
                  borderRadius: '4px',
                  fontSize: '12px',
                  pointerEvents: 'none',
                  opacity: isResizing ? 1 : 0,
                  transition: 'opacity 0.3s',
                }}
              >
                {currentWidth}px
              </div>

              <ResizeHandle side="left" startResizing={startResizing} />
              <ResizeHandle side="right" startResizing={startResizing} />
            </>
          )}
        </div>
      </div>
      <InspectorPanel
        selectedElement={selectedInspectorElement}
        onStyleChange={updateInspectorEdit}
        onTextChange={(value) => updateInspectorEdit('textContent', value)}
        onUndo={undoInspectorEdit}
        onReset={resetInspectorEdits}
        canUndo={canUndoInspectorEdit}
        onClose={closeInspectorPanel}
        onPreviewSourceEdits={handlePreviewSourceEdits}
        onConfirmApplyToCode={handleConfirmApplyToCode}
        onAskAiToApply={handleAskAiToApply}
      />
    </div>
  );
});
