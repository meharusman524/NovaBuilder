import { ipcRenderer, contextBridge, type IpcRendererEvent } from 'electron';

const ALLOWED_RECEIVE_CHANNELS = new Set(['ping', 'image-engine:status-changed']);

const ipc = {
  invoke(...args: unknown[]) {
    if (args.length > 8) {
      return Promise.reject(new Error('Too many IPC arguments'));
    }

    return ipcRenderer.invoke('ipcTest', ...args);
  },
  on(channel: string, func: (...args: unknown[]) => void) {
    if (!ALLOWED_RECEIVE_CHANNELS.has(channel)) {
      throw new Error(`IPC channel is not allowed: ${channel}`);
    }

    if (typeof func !== 'function') {
      throw new TypeError('IPC listener must be a function');
    }

    const listener = (_event: IpcRendererEvent, ...args: unknown[]) => {
      func(...args);
    };

    ipcRenderer.on(channel, listener);

    return () => {
      ipcRenderer.removeListener(channel, listener);
    };
  },
};

contextBridge.exposeInMainWorld('ipc', ipc);

contextBridge.exposeInMainWorld('imageEngine', {
  getStatus: () => ipcRenderer.invoke('image-engine:status'),
  listModels: () => ipcRenderer.invoke('image-engine:list-models'),
  selectModel: (filename: string) => ipcRenderer.invoke('image-engine:select-model', filename),
  downloadModel: (modelId: string) => ipcRenderer.invoke('image-engine:download-model', modelId),
  importModel: () => ipcRenderer.invoke('image-engine:import-model'),
  openModelsFolder: () => ipcRenderer.invoke('image-engine:open-folder'),
  restartEngine: () => ipcRenderer.invoke('image-engine:restart'),
  onStatusChange: (
    callback: (info: {
      status: 'ready' | 'optimizing' | 'standard';
      progress?: number;
      port?: number;
      activeModel?: string;
      lastError?: string;
      recommendedModelId?: string;
      recommendedModelFilename?: string;
      downloadingModelId?: string;
      hardwareSpecs?: {
        totalRamGb: number;
        freeRamGb: number;
        cpuCores: number;
        freeDiskGb: number;
        platform: string;
        arch: string;
      };
    }) => void,
  ) => {
    if (typeof callback !== 'function') {
      throw new TypeError('Status callback must be a function');
    }

    const listener = (
      _event: IpcRendererEvent,
      info: {
        status: 'ready' | 'optimizing' | 'standard';
        progress?: number;
        port?: number;
        activeModel?: string;
        lastError?: string;
        recommendedModelId?: string;
        recommendedModelFilename?: string;
        downloadingModelId?: string;
        hardwareSpecs?: {
          totalRamGb: number;
          freeRamGb: number;
          cpuCores: number;
          freeDiskGb: number;
          platform: string;
          arch: string;
        };
      },
    ) => {
      callback(info);
    };
    ipcRenderer.on('image-engine:status-changed', listener);

    return () => {
      ipcRenderer.removeListener('image-engine:status-changed', listener);
    };
  },
});

contextBridge.exposeInMainWorld('desktopRuntime', {
  getCapabilities: () => ipcRenderer.invoke('desktop-runtime:get-capabilities'),
  checkOllama: (baseUrl?: string) => ipcRenderer.invoke('desktop-runtime:check-ollama', baseUrl),
  startOllama: (baseUrl?: string) => ipcRenderer.invoke('desktop-runtime:start-ollama', baseUrl),
  openOllamaDownload: () => ipcRenderer.invoke('desktop-runtime:open-ollama-download'),
});
