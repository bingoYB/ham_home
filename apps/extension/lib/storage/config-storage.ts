/**
 * 配置存储模块
 * 基于 WXT Storage 存储 AI 配置和用户设置
 */
import type {
  AIConfig,
  AIEndpoint,
  AIEndpointSettings,
  AIModelChoice,
  AIScenario,
  LocalSettings,
  CustomFilter,
  EmbeddingConfig,
} from '@/types';
import {
  assignScenario,
  EMPTY_ENDPOINT_SETTINGS,
  patchEndpoint,
  promoteEndpoint,
  putEndpoint,
  removeEndpoint,
  switchDefaultProvider,
  type AIEndpointState,
  type AIProviderConnections,
} from '@/lib/agent/ai-endpoints';

// 默认 AI 配置
const DEFAULT_AI_CONFIG: AIConfig = {
  provider: 'openai',
  baseUrl: '',
  model: 'gpt-3.5-turbo',
  temperature: 0.3,
  smallModelMode: false, // 默认使用单次结构化输出
  enableTranslation: false, // 默认关闭翻译
  enableSmartCategory: true, // 默认开启智能分类
  enableTagSuggestion: true, // 默认开启标签推荐
  privacyDomains: [], // 隐私域名列表
  autoDetectPrivacy: true, // 默认开启自动隐私检测
  enableImageAnalysis: true, // 默认允许将图片剪藏发送给 AI 分析
};

// 默认 Embedding 配置
const DEFAULT_EMBEDDING_CONFIG: EmbeddingConfig = {
  enabled: false, // 默认关闭语义搜索
  provider: 'openai',
  model: 'text-embedding-3-small',
  batchSize: 16,
};

// 默认设置
const DEFAULT_SETTINGS: LocalSettings = {
  autoSaveSnapshot: true,
  autoSaveScreenshot: false,
  screenshotPrivatePagePolicy: 'skip',
  bookmarkHealthSchedule: 'off',
  enableOmniboxSearch: true,
  defaultCategory: null,
  theme: 'system',
  language: 'zh',
  shortcut: 'Ctrl+Shift+E',
  enableSidePanel: true,
  usePopupSavePanel: false,
  panelPosition: 'left',
  panelShortcut: 'Ctrl+Shift+B',
  updatedAt: 0,
};

// 定义存储项（使用 sync 实现跨设备同步）
const aiConfigItem = storage.defineItem<AIConfig>('sync:aiConfig', {
  fallback: DEFAULT_AI_CONFIG,
});

// The other endpoints, and the model each feature runs on. The default endpoint
// is aiConfigItem itself, so versions without endpoints keep working from it.
const aiEndpointsItem = storage.defineItem<AIEndpointSettings>('sync:aiEndpoints', {
  fallback: EMPTY_ENDPOINT_SETTINGS,
});

// Inactive provider connections stay on this device. API keys live in the
// agent harness vault (see lib/agent/harness/ai-settings.ts), never here.
const aiProviderConnectionsItem = storage.defineItem<AIProviderConnections>('local:aiProviderConnections', {
  fallback: {},
});

const settingsItem = storage.defineItem<LocalSettings>('sync:settings', {
  fallback: DEFAULT_SETTINGS,
});

const customFiltersItem = storage.defineItem<CustomFilter[]>('sync:customFilters', {
  fallback: [],
});

// Embedding 配置（使用 sync 实现跨设备同步）
const embeddingConfigItem = storage.defineItem<EmbeddingConfig>('sync:embeddingConfig', {
  fallback: DEFAULT_EMBEDDING_CONFIG,
});

function normalizeSettings(settings?: Partial<LocalSettings> | null): LocalSettings {
  return { ...DEFAULT_SETTINGS, ...(settings ?? {}) };
}

function normalizeEndpointSettings(settings?: Partial<AIEndpointSettings> | null): AIEndpointSettings {
  return { endpoints: settings?.endpoints ?? [], scenarios: settings?.scenarios ?? {} };
}

class ConfigStorage {
  private aiWriteQueue: Promise<void> = Promise.resolve();

  private enqueueAIWrite<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.aiWriteQueue.then(operation);
    this.aiWriteQueue = result.then(() => undefined, () => undefined);
    return result;
  }

  /**
   * 获取 AI 配置
   */
  async getAIConfig(): Promise<AIConfig> {
    return aiConfigItem.getValue();
  }

  /** Read and write what makes up the endpoints as one state, one change at a time. */
  private updateAIState(change: (state: AIEndpointState) => AIEndpointState): Promise<AIEndpointState> {
    return this.enqueueAIWrite(async () => {
      const [config, settings, connections] = await Promise.all([
        aiConfigItem.getValue(),
        this.getAIEndpoints(),
        aiProviderConnectionsItem.getValue(),
      ]);
      const next = change({ config, settings, connections });

      // Save the old connection before replacing the active one.
      if (next.connections !== connections) await aiProviderConnectionsItem.setValue(next.connections);
      const configChanged = next.config !== config;
      const settingsChanged = next.settings !== settings;
      if (configChanged && settingsChanged) {
        // One write, so no reader sees an endpoint both as the default and in the list, or in neither.
        await storage.setItems([
          { item: aiConfigItem, value: next.config },
          { item: aiEndpointsItem, value: next.settings },
        ]);
      } else if (configChanged) {
        await aiConfigItem.setValue(next.config);
      } else if (settingsChanged) {
        await aiEndpointsItem.setValue(next.settings);
      }
      return next;
    });
  }

  /**
   * 设置 AI 配置
   */
  async setAIConfig(config: Partial<AIConfig>): Promise<AIConfig> {
    const { config: updated } = await this.updateAIState((state) => {
      const next = switchDefaultProvider(state, config.provider ?? state.config.provider);
      return { ...next, config: { ...next.config, ...config } };
    });
    return updated;
  }

  /** The endpoints besides the default one, and the model chosen for each feature. */
  async getAIEndpoints(): Promise<AIEndpointSettings> {
    return normalizeEndpointSettings(await aiEndpointsItem.getValue());
  }

  /** Add an endpoint, or replace the one with its id. */
  async saveAIEndpoint(endpoint: AIEndpoint): Promise<void> {
    await this.updateAIState((state) => putEndpoint(state, endpoint));
  }

  /** Change some fields of an endpoint, the default one included. Does nothing for one that is gone. */
  async updateAIEndpoint(id: string, patch: Partial<Omit<AIEndpoint, "id" | "provider">>): Promise<void> {
    await this.updateAIState((state) => patchEndpoint(state, id, patch));
  }

  /** Delete an endpoint other than the default one. Its key is the harness's to delete. */
  async deleteAIEndpoint(id: string): Promise<void> {
    await this.updateAIState((state) => removeEndpoint(state, id));
  }

  async setDefaultAIEndpoint(id: string): Promise<void> {
    await this.updateAIState((state) => promoteEndpoint(state, id));
  }

  /** Choose the model a feature runs on; null returns it to the default endpoint. */
  async setAIScenario(scenario: AIScenario, choice: AIModelChoice | null): Promise<void> {
    await this.updateAIState((state) => ({
      ...state,
      settings: assignScenario(state.settings, scenario, choice),
    }));
  }

  /**
   * 获取用户设置
   */
  async getSettings(): Promise<LocalSettings> {
    const settings = await settingsItem.getValue();
    return normalizeSettings(settings);
  }

  /**
   * 设置用户设置
   */
  async setSettings(settings: Partial<LocalSettings>): Promise<LocalSettings> {
    const current = await this.getSettings();
    const updated = { ...current, ...settings, updatedAt: Date.now() };
    await settingsItem.setValue(updated);
    return updated;
  }

  async importRawSettings(settings: LocalSettings): Promise<LocalSettings> {
    const updated = normalizeSettings(settings);
    await settingsItem.setValue(updated);
    return updated;
  }

  /**
   * 重置 AI 配置为默认值
   */
  async resetAIConfig(): Promise<AIConfig> {
    return this.enqueueAIWrite(async () => {
      await aiProviderConnectionsItem.setValue({});
      await aiEndpointsItem.setValue(EMPTY_ENDPOINT_SETTINGS);
      await aiConfigItem.setValue(DEFAULT_AI_CONFIG);
      return DEFAULT_AI_CONFIG;
    });
  }

  /**
   * 重置用户设置为默认值
   */
  async resetSettings(): Promise<LocalSettings> {
    const resetSettings = { ...DEFAULT_SETTINGS, updatedAt: Date.now() };
    await settingsItem.setValue(resetSettings);
    return resetSettings;
  }

  /**
   * 获取自定义筛选器列表
   */
  async getCustomFilters(): Promise<CustomFilter[]> {
    return customFiltersItem.getValue();
  }

  /**
   * 保存自定义筛选器列表
   */
  async setCustomFilters(filters: CustomFilter[]): Promise<void> {
    await customFiltersItem.setValue(filters);
  }

  /**
   * 添加自定义筛选器
   */
  async addCustomFilter(filter: CustomFilter): Promise<void> {
    // getValue() returns the defineItem fallback array by reference when storage is
    // empty, so mutating it in place (push/index-assign) corrupts any other holder of
    // that same reference (e.g. a component's state loaded from the same fallback).
    // Always build a new array before writing back.
    const filters = await customFiltersItem.getValue();
    await customFiltersItem.setValue([...filters, filter]);
  }

  /**
   * 更新自定义筛选器
   */
  async updateCustomFilter(filterId: string, updates: Partial<CustomFilter>): Promise<void> {
    const filters: CustomFilter[] = await customFiltersItem.getValue();
    const index = filters.findIndex((f: CustomFilter) => f.id === filterId);
    if (index !== -1) {
      const nextFilters = filters.map((f, i) =>
        i === index ? { ...f, ...updates, updatedAt: Date.now() } : f,
      );
      await customFiltersItem.setValue(nextFilters);
    }
  }

  /**
   * 删除自定义筛选器
   */
  async deleteCustomFilter(filterId: string): Promise<void> {
    const filters: CustomFilter[] = await customFiltersItem.getValue();
    const filtered = filters.filter((f: CustomFilter) => f.id !== filterId);
    await customFiltersItem.setValue(filtered);
  }

  // ============ Embedding 配置 ============

  /**
   * 获取 Embedding 配置
   */
  async getEmbeddingConfig(): Promise<EmbeddingConfig> {
    return embeddingConfigItem.getValue();
  }

  /**
   * 设置 Embedding 配置
   */
  async setEmbeddingConfig(config: Partial<EmbeddingConfig>): Promise<EmbeddingConfig> {
    const current = await embeddingConfigItem.getValue();
    const updated = { ...current, ...config };
    await embeddingConfigItem.setValue(updated);
    return updated;
  }

  /**
   * 重置 Embedding 配置为默认值
   */
  async resetEmbeddingConfig(): Promise<EmbeddingConfig> {
    await embeddingConfigItem.setValue(DEFAULT_EMBEDDING_CONFIG);
    return DEFAULT_EMBEDDING_CONFIG;
  }

  // ============ 监听变化 ============

  /**
   * 监听 AI 配置变化
   */
  watchAIConfig(callback: (config: AIConfig) => void): () => void {
    return aiConfigItem.watch((newValue: AIConfig | null) => {
      callback(newValue ?? DEFAULT_AI_CONFIG);
    });
  }

  /** Follow the endpoints besides the default one, and the model chosen for each feature. */
  watchAIEndpoints(callback: (settings: AIEndpointSettings) => void): () => void {
    return aiEndpointsItem.watch((newValue: AIEndpointSettings | null) => {
      callback(normalizeEndpointSettings(newValue));
    });
  }

  /**
   * 监听用户设置变化
   */
  watchSettings(callback: (settings: LocalSettings) => void): () => void {
    return settingsItem.watch((newValue: LocalSettings | null) => {
      callback(normalizeSettings(newValue));
    });
  }

  /**
   * 监听自定义筛选器变化
   */
  watchCustomFilters(callback: (filters: CustomFilter[]) => void): () => void {
    return customFiltersItem.watch((newValue: CustomFilter[] | null) => {
      callback(newValue ?? []);
    });
  }

  /**
   * 监听 Embedding 配置变化
   */
  watchEmbeddingConfig(callback: (config: EmbeddingConfig) => void): () => void {
    return embeddingConfigItem.watch((newValue: EmbeddingConfig | null) => {
      callback(newValue ?? DEFAULT_EMBEDDING_CONFIG);
    });
  }
}

export const configStorage = new ConfigStorage();
export { DEFAULT_AI_CONFIG, DEFAULT_SETTINGS, DEFAULT_EMBEDDING_CONFIG };
