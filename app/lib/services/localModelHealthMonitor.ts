import { getApiKeysFromCookies } from '~/components/chat/APIKeyManager';
import { providersStore } from '~/lib/stores/settings';

// Simple EventEmitter implementation for browser compatibility
class SimpleEventEmitter {
  private _events: Record<string, ((...args: any[]) => void)[]> = {};

  on(event: string, listener: (...args: any[]) => void): void {
    if (!this._events[event]) {
      this._events[event] = [];
    }

    this._events[event].push(listener);
  }

  off(event: string, listener: (...args: any[]) => void): void {
    if (!this._events[event]) {
      return;
    }

    this._events[event] = this._events[event].filter((l) => l !== listener);
  }

  emit(event: string, ...args: any[]): void {
    if (!this._events[event]) {
      return;
    }

    this._events[event].forEach((listener) => listener(...args));
  }

  removeAllListeners(): void {
    this._events = {};
  }
}

export interface ModelHealthStatus {
  provider: string;
  baseUrl: string;
  status: 'healthy' | 'unhealthy' | 'checking' | 'unknown';
  lastChecked: Date;
  responseTime?: number;
  error?: string;
  availableModels?: string[];
  version?: string;
}

export interface HealthCheckResult {
  isHealthy: boolean;
  responseTime: number;
  error?: string;
  availableModels?: string[];
  version?: string;
}

export class LocalModelHealthMonitor extends SimpleEventEmitter {
  private _healthStatuses = new Map<string, ModelHealthStatus>();
  private _checkIntervals = new Map<string, NodeJS.Timeout>();
  private readonly _defaultCheckInterval = 30000; // 30 seconds
  private readonly _healthCheckTimeout = 10000; // 10 seconds

  constructor() {
    super();
  }

  /**
   * Start monitoring a local provider
   */
  startMonitoring(provider: string, baseUrl: string, checkInterval?: number): void {
    const key = this._getProviderKey(provider, baseUrl);

    // Stop existing monitoring if any
    this.stopMonitoring(provider, baseUrl);

    // Initialize status
    this._healthStatuses.set(key, {
      provider,
      baseUrl,
      status: 'unknown',
      lastChecked: new Date(),
    });

    // Start periodic health checks
    const interval = setInterval(async () => {
      await this.performHealthCheck(provider, baseUrl);
    }, checkInterval || this._defaultCheckInterval);

    this._checkIntervals.set(key, interval);

    // Perform initial health check
    this.performHealthCheck(provider, baseUrl);
  }

  /**
   * Stop monitoring a local provider
   */
  stopMonitoring(provider: string, baseUrl: string): void {
    const key = this._getProviderKey(provider, baseUrl);

    const interval = this._checkIntervals.get(key);

    if (interval) {
      clearInterval(interval);
      this._checkIntervals.delete(key);
    }

    this._healthStatuses.delete(key);
  }

  /**
   * Get current health status for a provider
   */
  getHealthStatus(provider: string, baseUrl: string): ModelHealthStatus | undefined {
    const key = this._getProviderKey(provider, baseUrl);
    return this._healthStatuses.get(key);
  }

  /**
   * Get all health statuses
   */
  getAllHealthStatuses(): ModelHealthStatus[] {
    return Array.from(this._healthStatuses.values());
  }

  /**
   * Perform a manual health check
   */
  async performHealthCheck(provider: string, baseUrl: string): Promise<HealthCheckResult> {
    const key = this._getProviderKey(provider, baseUrl);
    const startTime = Date.now();

    // Update status to checking
    const currentStatus = this._healthStatuses.get(key);

    if (currentStatus) {
      currentStatus.status = 'checking';
      currentStatus.lastChecked = new Date();
      this.emit('statusChanged', currentStatus);
    }

    try {
      const result = await this._checkProviderHealth(provider, baseUrl);
      const responseTime = Date.now() - startTime;

      // Update health status
      const healthStatus: ModelHealthStatus = {
        provider,
        baseUrl,
        status: result.isHealthy ? 'healthy' : 'unhealthy',
        lastChecked: new Date(),
        responseTime,
        error: result.error,
        availableModels: result.availableModels,
        version: result.version,
      };

      this._healthStatuses.set(key, healthStatus);
      this.emit('statusChanged', healthStatus);

      return {
        isHealthy: result.isHealthy,
        responseTime,
        error: result.error,
        availableModels: result.availableModels,
        version: result.version,
      };
    } catch (error) {
      const responseTime = Date.now() - startTime;
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';

      const healthStatus: ModelHealthStatus = {
        provider,
        baseUrl,
        status: 'unhealthy',
        lastChecked: new Date(),
        responseTime,
        error: errorMessage,
      };

      this._healthStatuses.set(key, healthStatus);
      this.emit('statusChanged', healthStatus);

      return {
        isHealthy: false,
        responseTime,
        error: errorMessage,
      };
    }
  }

  /**
   * Check health of a specific provider
   */
  private async _checkProviderHealth(provider: string, baseUrl: string): Promise<HealthCheckResult> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this._healthCheckTimeout);

    try {
      switch (provider) {
        case 'Ollama':
          return await this._checkOllamaHealth(baseUrl, controller.signal);
        case 'LMStudio':
          return await this._checkLMStudioHealth(baseUrl, controller.signal);
        default:
          return await this._checkOpenAILikeHealth(provider, baseUrl, controller.signal);
      }
    } finally {
      clearTimeout(timeoutId);
    }
  }

  private _normalizeBaseUrl(baseUrl: string): string {
    return baseUrl.trim().replace(/\/+$/, '');
  }

  private _formatConnectionError(providerName: string, baseUrl: string, error: unknown): string {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';

    const isMixedContentRisk =
      typeof window !== 'undefined' &&
      window.location.protocol === 'https:' &&
      /^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(baseUrl);

    if (
      errorMessage.includes('CORS') ||
      errorMessage.includes('NetworkError') ||
      errorMessage.includes('Failed to fetch') ||
      error instanceof TypeError
    ) {
      if (isMixedContentRisk) {
        return `Blocked HTTP request to ${baseUrl} from HTTPS page (Mixed Content) or ${providerName} is offline / missing CORS.`;
      }

      return `Could not reach ${providerName} at ${baseUrl}. Ensure the server is running and CORS is enabled.`;
    }

    return errorMessage;
  }

  /**
   * Check Ollama health
   */
  private async _checkOllamaHealth(baseUrl: string, signal: AbortSignal): Promise<HealthCheckResult> {
    const normalizedBaseUrl = this._normalizeBaseUrl(baseUrl);

    try {
      // Check if Ollama is running
      const response = await fetch(`${normalizedBaseUrl}/api/tags`, {
        method: 'GET',
        signal,
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const data = (await response.json()) as { models?: Array<{ name: string }> };
      const models = (data.models ?? []).map((model) => model.name);

      // Try to get version info
      let version: string | undefined;

      try {
        const versionResponse = await fetch(`${normalizedBaseUrl}/api/version`, { signal });

        if (versionResponse.ok) {
          const versionData = (await versionResponse.json()) as { version?: string };
          version = versionData.version;
        }
      } catch {
        // Version endpoint might not be available in older versions
      }

      return {
        isHealthy: true,
        responseTime: 0, // Will be calculated by caller
        availableModels: models,
        version,
      };
    } catch (error) {
      const formatted = this._formatConnectionError('Ollama', normalizedBaseUrl, error);
      console.warn('[Health Check] Ollama unreachable:', formatted);

      return {
        isHealthy: false,
        responseTime: 0,
        error: formatted,
      };
    }
  }

  /**
   * Check LM Studio health
   */
  private async _checkLMStudioHealth(baseUrl: string, signal: AbortSignal): Promise<HealthCheckResult> {
    const cleanUrl = this._normalizeBaseUrl(baseUrl);

    try {
      // Normalize URL to ensure /v1 prefix without duplication
      const normalizedUrl = cleanUrl.endsWith('/v1') ? cleanUrl : `${cleanUrl}/v1`;

      const response = await fetch(`${normalizedUrl}/models`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
        },
        signal,
      });

      if (!response.ok) {
        // Check if this is a CORS error
        if (response.type === 'opaque' || response.status === 0) {
          throw new Error(
            'CORS_ERROR: LM Studio server is not configured to allow requests from this origin. Please configure CORS in LM Studio settings.',
          );
        }

        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const data = (await response.json()) as { data?: Array<{ id: string }> };
      const models = (data.data ?? []).map((model) => model.id);

      return {
        isHealthy: true,
        responseTime: 0,
        availableModels: models,
      };
    } catch (error) {
      const formatted = this._formatConnectionError('LM Studio', cleanUrl, error);
      console.warn('[Health Check] LM Studio unreachable:', formatted);

      return {
        isHealthy: false,
        responseTime: 0,
        error: formatted,
      };
    }
  }

  /**
   * Check OpenAI-like / custom provider health through server endpoint to avoid CORS false negatives
   */
  private async _checkOpenAILikeHealth(
    provider: string,
    baseUrl: string,
    signal: AbortSignal,
  ): Promise<HealthCheckResult> {
    const cleanUrl = this._normalizeBaseUrl(baseUrl);

    try {
      const keys = typeof window !== 'undefined' ? getApiKeysFromCookies() : {};
      const allSettings = providersStore.get();
      const providerSettingMap: Record<string, any> = {};

      for (const [key, value] of Object.entries(allSettings)) {
        providerSettingMap[key] = value.settings;
      }

      const response = await fetch('/api/provider-health', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Api-Keys': JSON.stringify(keys),
          'X-Provider-Settings': JSON.stringify(providerSettingMap),
        },
        body: JSON.stringify({
          provider,
          baseUrl: cleanUrl,
        }),
        signal,
      });

      const data = (await response.json()) as {
        ok?: boolean;
        status?: string;
        message?: string;
        models?: string[];
      };

      if (!response.ok || !data.ok) {
        return {
          isHealthy: false,
          responseTime: 0,
          error: data.message || `HTTP ${response.status}: ${response.statusText}`,
        };
      }

      return {
        isHealthy: true,
        responseTime: 0,
        availableModels: data.models || [],
      };
    } catch (error) {
      const formatted = this._formatConnectionError(provider, cleanUrl, error);

      return {
        isHealthy: false,
        responseTime: 0,
        error: formatted,
      };
    }
  }

  /**
   * Generate a unique key for a provider
   */
  private _getProviderKey(provider: string, baseUrl: string): string {
    return `${provider}:${baseUrl}`;
  }

  /**
   * Clean up all monitoring
   */
  destroy(): void {
    // Clear all intervals
    for (const interval of this._checkIntervals.values()) {
      clearInterval(interval);
    }

    this._checkIntervals.clear();
    this._healthStatuses.clear();
    this.removeAllListeners();
  }
}

// Singleton instance
export const localModelHealthMonitor = new LocalModelHealthMonitor();
