import { create } from 'zustand';
import type { MCPConfig, MCPServerTools } from '~/lib/services/mcpService';

const MCP_SETTINGS_KEY = 'mcp_settings';
const isBrowser = typeof window !== 'undefined';

export type ConnectorId = 'github' | 'gitlab' | 'vercel' | 'netlify' | 'supabase' | 'browserUseCloud';

type MCPSettings = {
  mcpConfig: MCPConfig;
  maxLLMSteps: number;
  webSearchEnabled: boolean;
  connectorEnabled: {
    [connector in ConnectorId]: boolean;
  };
  toolEnabled: Record<string, boolean>;
};

const defaultSettings = {
  maxLLMSteps: 5,
  webSearchEnabled: true,
  connectorEnabled: {
    github: false,
    gitlab: false,
    vercel: false,
    netlify: false,
    supabase: false,
    browserUseCloud: false,
  },
  mcpConfig: {
    mcpServers: {},
  },
  toolEnabled: {},
} satisfies MCPSettings;

type Store = {
  isInitialized: boolean;
  settings: MCPSettings;
  serverTools: MCPServerTools;
  error: string | null;
  isUpdatingConfig: boolean;
};

type Actions = {
  initialize: () => Promise<void>;
  updateSettings: (settings: MCPSettings) => Promise<void>;
  setWebSearchEnabled: (enabled: boolean) => void;
  setConnectorEnabled: (connector: keyof MCPSettings['connectorEnabled'], enabled: boolean) => void;
  setToolEnabled: (toolName: string, enabled: boolean) => void;
  checkServersAvailabilities: () => Promise<void>;
};

export const useMCPStore = create<Store & Actions>((set, get) => ({
  isInitialized: false,
  settings: defaultSettings,
  serverTools: {},
  error: null,
  isUpdatingConfig: false,
  initialize: async () => {
    if (isBrowser) {
      const savedConfig = localStorage.getItem(MCP_SETTINGS_KEY);

      if (savedConfig) {
        let parsedSettings: MCPSettings | undefined;

        try {
          const savedSettings = JSON.parse(savedConfig) as Partial<MCPSettings>;

          parsedSettings = {
            ...defaultSettings,
            ...savedSettings,
            connectorEnabled: { ...defaultSettings.connectorEnabled, ...savedSettings.connectorEnabled },
            toolEnabled: { ...defaultSettings.toolEnabled, ...savedSettings.toolEnabled },
          };
        } catch (error) {
          console.error('Error parsing saved mcp config:', error);
          set(() => ({
            error: `Error parsing saved mcp config: ${error instanceof Error ? error.message : String(error)}`,
          }));
        }

        if (parsedSettings) {
          const hasConfiguredServers = Object.keys(parsedSettings.mcpConfig?.mcpServers || {}).length > 0;

          if (!hasConfiguredServers) {
            set(() => ({ settings: parsedSettings, serverTools: {} }));
          } else {
            try {
              const serverTools = await updateServerConfig(parsedSettings.mcpConfig);
              set(() => ({ settings: parsedSettings, serverTools }));
            } catch (error) {
              console.warn('Unable to initialize MCP servers:', error);
              set(() => ({ settings: parsedSettings, serverTools: {} }));
            }
          }
        }
      } else {
        localStorage.setItem(MCP_SETTINGS_KEY, JSON.stringify(defaultSettings));
      }
    }

    set(() => ({ isInitialized: true }));
  },
  updateSettings: async (newSettings: MCPSettings) => {
    if (get().isUpdatingConfig) {
      return;
    }

    try {
      set(() => ({ isUpdatingConfig: true }));

      const serverTools = await updateServerConfig(newSettings.mcpConfig);

      if (isBrowser) {
        localStorage.setItem(MCP_SETTINGS_KEY, JSON.stringify(newSettings));
      }

      set(() => ({ settings: newSettings, serverTools }));
    } catch (error) {
      throw error;
    } finally {
      set(() => ({ isUpdatingConfig: false }));
    }
  },
  setWebSearchEnabled: (enabled: boolean) => {
    const settings = { ...get().settings, webSearchEnabled: enabled };

    if (isBrowser) {
      localStorage.setItem(MCP_SETTINGS_KEY, JSON.stringify(settings));
    }

    set({ settings });
  },
  setConnectorEnabled: (connector, enabled) => {
    const settings = {
      ...get().settings,
      connectorEnabled: { ...get().settings.connectorEnabled, [connector]: enabled },
    };

    if (isBrowser) {
      localStorage.setItem(MCP_SETTINGS_KEY, JSON.stringify(settings));
    }

    set({ settings });
  },
  setToolEnabled: (toolName, enabled) => {
    const settings = {
      ...get().settings,
      toolEnabled: { ...get().settings.toolEnabled, [toolName]: enabled },
    };

    if (isBrowser) {
      localStorage.setItem(MCP_SETTINGS_KEY, JSON.stringify(settings));
    }

    set({ settings });
  },
  checkServersAvailabilities: async () => {
    const response = await fetch('/api/mcp-check', {
      method: 'GET',
    });

    if (!response.ok) {
      throw new Error(`Server responded with ${response.status}: ${response.statusText}`);
    }

    const contentType = response.headers.get('content-type') || '';

    if (!contentType.includes('application/json')) {
      throw new Error('Server returned a non-JSON response for MCP check');
    }

    const serverTools = (await response.json()) as MCPServerTools;

    set(() => ({ serverTools }));
  },
}));

async function updateServerConfig(config: MCPConfig): Promise<MCPServerTools> {
  const response = await fetch('/api/mcp-update-config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(config),
  });

  if (!response.ok) {
    throw new Error(`Server responded with ${response.status}: ${response.statusText}`);
  }

  const contentType = response.headers.get('content-type') || '';

  if (!contentType.includes('application/json')) {
    throw new Error('Server returned a non-JSON response when updating MCP config');
  }

  const data = (await response.json()) as MCPServerTools;

  return data;
}
