/**
 * Embedding 客户端封装
 * 基于 OpenAI-compatible Embedding 能力
 */
import {
  EMBEDDING_PROVIDER_DEFAULTS,
  getDefaultEmbeddingModel,
  getEmbeddingModelKey,
  isEmbeddingSupported as checkSupported,
  resolveEmbeddingDimensions,
} from "@/lib/agent/provider-config";
import {
  EmbeddingHttpError,
  requestEmbeddings,
  type EmbeddingRequestConfig,
} from "./embedding-request";
import type { EmbeddingConfig } from '@/types';
import { configStorage } from '@/lib/storage';
import { createLogger } from '@hamhome/utils';

const logger = createLogger({ namespace: 'ExtensionEmbedding' });

/**
 * 判断 provider 是否支持 embedding
 */
export function isEmbeddingSupported(provider: EmbeddingConfig['provider']): boolean {
  return checkSupported(provider);
}

/**
 * 限流错误
 */
export class EmbeddingRateLimitError extends Error {
  retryAfterSeconds?: number;

  constructor(message: string, retryAfterSeconds?: number) {
    super(message);
    this.name = 'EmbeddingRateLimitError';
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/**
 * The request settings for a stored embedding config.
 */
function toRequestConfig(config: EmbeddingConfig): EmbeddingRequestConfig {
  return {
    provider: config.provider,
    apiKey: config.provider === "ollama" ? undefined : config.apiKey,
    baseUrl: config.baseUrl || EMBEDDING_PROVIDER_DEFAULTS[config.provider]?.baseUrl || "",
    model: config.model || getDefaultEmbeddingModel(config.provider),
    dimensions: resolveEmbeddingDimensions(config),
  };
}

/**
 * Extension Embedding 客户端
 * 封装配置加载和错误处理
 */
class ExtensionEmbeddingClient {
  private config: EmbeddingConfig | null = null;

  /**
   * 加载配置
   */
  async loadConfig(): Promise<EmbeddingConfig> {
    this.config = await configStorage.getEmbeddingConfig();
    return this.config;
  }

  /**
   * 获取当前配置
   */
  getConfig(): EmbeddingConfig | null {
    return this.config;
  }

  /**
   * 检查是否已配置且启用
   */
  isEnabled(): boolean {
    if (!this.config || !this.config.enabled) return false;

    // Ollama 不需要 API Key
    if (this.config.provider === 'ollama') {
      return true;
    }

    return !!this.config.apiKey;
  }

  /**
   * 检查 provider 是否支持 embedding
   */
  isProviderSupported(): boolean {
    if (!this.config) return false;
    return isEmbeddingSupported(this.config.provider);
  }

  private requestConfig(): EmbeddingRequestConfig {
    if (!this.config) throw new Error('EmbeddingClient not configured');
    return toRequestConfig(this.config);
  }

  /**
   * 获取模型标识（用于向量存储）
   */
  getModelKey(): string {
    if (!this.config) throw new Error('EmbeddingClient not configured');
    return getEmbeddingModelKey({
      provider: this.config.provider,
      model: this.config.model,
      dimensions: this.config.dimensions,
    });
  }

  /**
   * 生成单个文本的 embedding
   */
  async embed(text: string): Promise<number[]> {
    if (!this.config) {
      await this.loadConfig();
    }

    if (!this.isEnabled()) {
      throw new Error('Embedding service is not enabled or configured');
    }

    if (!this.isProviderSupported()) {
      throw new Error(`Provider ${this.config?.provider} does not support embedding`);
    }

    try {
      const [vector] = await requestEmbeddings(this.requestConfig(), [text]);
      return vector;
    } catch (error) {
      // 检测限流错误
      if (this.isRateLimitError(error)) {
        throw new EmbeddingRateLimitError('Rate limit exceeded', this.extractRetryAfter(error));
      }
      throw error;
    }
  }

  /**
   * 批量生成 embedding
   */
  async embedBatch(texts: string[]): Promise<number[][]> {
    if (!this.config) {
      await this.loadConfig();
    }

    if (!this.isEnabled()) {
      throw new Error('Embedding service is not enabled or configured');
    }

    if (!this.isProviderSupported()) {
      throw new Error(`Provider ${this.config?.provider} does not support embedding`);
    }

    try {
      return await requestEmbeddings(this.requestConfig(), texts);
    } catch (error) {
      // 检测限流错误
      if (this.isRateLimitError(error)) {
        throw new EmbeddingRateLimitError('Rate limit exceeded', this.extractRetryAfter(error));
      }
      throw error;
    }
  }

  /**
   * 测试连接
   */
  async testConnection(): Promise<{ success: boolean; error?: string; dimensions?: number }> {
    if (!this.config) {
      await this.loadConfig();
    }

    if (!this.isEnabled()) {
      return { success: false, error: 'Embedding service is not enabled or configured' };
    }

    if (!this.isProviderSupported()) {
      return { success: false, error: `Provider ${this.config?.provider} does not support embedding` };
    }

    try {
      const [vector] = await requestEmbeddings(this.requestConfig(), ["connection test"]);
      if (!vector?.length) {
        return { success: false, error: 'Embedding service returned an empty vector.' };
      }
      return { success: true, dimensions: vector.length };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * 检测是否为限流错误
   */
  private isRateLimitError(error: unknown): boolean {
    if (error instanceof EmbeddingHttpError) return error.status === 429;
    if (error instanceof Error) {
      const message = error.message.toLowerCase();
      return message.includes('rate limit') || message.includes('429') || message.includes('too many requests');
    }
    return false;
  }

  /**
   * 从错误中提取重试时间
   */
  private extractRetryAfter(error: unknown): number | undefined {
    if (error instanceof EmbeddingHttpError && error.retryAfterSeconds !== undefined) {
      return error.retryAfterSeconds;
    }
    if (error instanceof Error) {
      const match = error.message.match(/retry after (\d+)/i);
      if (match) {
        return parseInt(match[1], 10);
      }
    }
    return undefined;
  }
}

// 导出单例
export const embeddingClient = new ExtensionEmbeddingClient();
