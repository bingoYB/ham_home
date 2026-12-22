/**
 * HamHome 浏览器插件本地类型定义
 * 适配本地存储的数据结构（时间戳为 number）
 */

// AI 对话式搜索类型
export * from "./ai-search";
import type { ChatMessage, Suggestion, SuggestionActionType } from "./ai-search";

// ============ 书签相关 ============

/**
 * 本地书签数据结构
 */
export interface LocalBookmark {
  id: string;
  url: string;
  title: string;
  description: string; // AI 生成的摘要
  content?: string; // 提取的正文 (Markdown)
  categoryId: string | null;
  tags: string[];
  favicon?: string;
  hasSnapshot: boolean; // 是否有本地快照
  createdAt: number; // 时间戳
  updatedAt: number; // 时间戳
  isDeleted?: boolean; // 软删除标记（在回收站中）
  deletedAt?: number; // 进入回收站的时间戳，用于计算保留期
}

/**
 * 删除墓碑
 *
 * 书签被彻底删除后只保留这条轻量记录，用于把删除结果同步到其他设备；
 * 超过保留期后墓碑本身也会被清理。
 */
export interface BookmarkTombstone {
  id: string;
  deletedAt: number;
}

/**
 * 创建书签的输入数据
 */
export type CreateBookmarkInput = Omit<
  LocalBookmark,
  "id" | "createdAt" | "updatedAt"
>;

/**
 * 更新书签的输入数据
 */
export type UpdateBookmarkInput = Partial<
  Omit<LocalBookmark, "id" | "createdAt" | "updatedAt">
>;

// ============ 分类相关 ============

/**
 * 本地分类数据结构
 */
export interface LocalCategory {
  id: string;
  name: string;
  icon?: string; // emoji icon
  parentId: string | null;
  order: number;
  createdAt: number; // 时间戳
  /** Last modification time, used to resolve sync conflicts; older data falls back to createdAt. */
  updatedAt?: number;
}

// ============ AI 配置相关 ============

/**
 * AI 服务提供商
 * - openai: OpenAI
 * - anthropic: Anthropic Claude
 * - google: Google Gemini
 * - azure: Azure OpenAI
 * - deepseek: DeepSeek
 * - groq: Groq
 * - mistral: Mistral AI
 * - moonshot: Moonshot/Kimi (月之暗面)
 * - zhipu: 智谱AI/GLM
 * - hunyuan: 腾讯混元
 * - nvidia: NVIDIA NIM
 * - siliconflow: SiliconFlow (硅基流动)
 * - ollama: Ollama (本地)
 * - custom: 自定义 OpenAI 兼容 API
 */
export type AIProvider =
  | "openai"
  | "anthropic"
  | "google"
  | "azure"
  | "deepseek"
  | "groq"
  | "mistral"
  | "moonshot"
  | "zhipu"
  | "hunyuan"
  | "nvidia"
  | "siliconflow"
  | "ollama"
  | "custom";

/**
 * AI 配置
 */
export interface AIConfig {
  provider: AIProvider;
  // API keys are not part of AIConfig: they live in the agent harness vault on
  // this device only (see lib/agent/harness/ai-settings.ts).
  baseUrl?: string; // 自定义端点
  model?: string;
  temperature?: number;
  apiMode?: "chat" | "responses"; // 请求模式，主要用于 OpenAI 兼容的 provider
  smallModelMode?: boolean; // 整页书签分析逐字段请求，兼容结构化输出能力较弱的模型
  enableTranslation: boolean; // 是否启用翻译
  enableSmartCategory: boolean; // 是否启用智能分类
  enableTagSuggestion: boolean; // 是否启用标签推荐
  presetTags?: string[]; // 预设标签列表（用于自动匹配书签）
  privacyDomains?: string[]; // 隐私域名列表（不分析这些域名的页面内容）
  autoDetectPrivacy?: boolean; // 是否自动检测隐私页面（默认开启）
  enableImageAnalysis?: boolean; // 是否允许将图片剪藏发送给 AI 分析（默认开启）
  language?: Language; // AI 提示词语言
  /**
   * Who the default endpoint is; its connection is the fields above. Absent for
   * a config saved before endpoints existed: the id is then the provider's.
   */
  endpoint?: Pick<AIEndpoint, "id" | "name" | "models">;
}

/**
 * One AI service the user set up. API keys are never part of it: they live in
 * the agent harness vault on this device only, under the endpoint's id.
 */
export interface AIEndpoint {
  /** `<provider>` or `<provider>-<suffix>`; also the id of its harness profile. */
  id: string;
  /** The user's own name for it. Absent: the provider's name is shown. */
  name?: string;
  provider: AIProvider;
  baseUrl?: string;
  /** The model it answers with unless another one is chosen. */
  model?: string;
  /** More models of the same service that features and the chat can choose. */
  models?: string[];
  apiMode?: AIConfig["apiMode"];
  /** See `AIConfig.smallModelMode`, which is this setting for the default endpoint. */
  smallModelMode?: boolean;
}

/** What organizing bookmarks with AI fills in. */
export type BookmarkOrganizeMode = "all" | "category" | "tags";

/** A group of AI features that can run on a model of its own. */
export type AIScenario =
  | "assistant" // Chat with the assistant
  | "save" // Analysis of a page or a text clip while saving it, and its translation
  | "batch" // Import with AI, and organizing many bookmarks
  | "vision" // Analysis of image clips
  | "tabs"; // Tab triage and tab group suggestions

/** The model a scenario runs on. Without `model` it follows the endpoint's own. */
export interface AIModelChoice {
  endpointId: string;
  model?: string;
}

/** What the user set up besides the default endpoint, which is in `AIConfig`. */
export interface AIEndpointSettings {
  endpoints: AIEndpoint[];
  /** A scenario that is not listed runs on the default endpoint. */
  scenarios: Partial<Record<AIScenario, AIModelChoice>>;
}

/**
 * Embedding 服务配置（独立于文本生成模型）
 * 用于语义搜索的向量生成服务
 */
export interface EmbeddingConfig {
  /** 是否启用语义检索 */
  enabled: boolean;
  /** 服务提供商 */
  provider: AIProvider;
  /** OpenAI-compatible base url */
  baseUrl?: string;
  /** API Key（云端 provider 需要；ollama 可为空） */
  apiKey?: string;
  /** Embedding 模型名（例如 text-embedding-3-small / bge-m3） */
  model: string;
  /** 向量维度（部分 provider 支持指定；不支持则由返回值确定） */
  dimensions?: number;
  /** 批量 embedding 大小（默认 16） */
  batchSize?: number;
}

// ============ 用户设置相关 ============

/**
 * 主题模式
 */
export type ThemeMode = "light" | "dark" | "system";

/**
 * 语言设置
 */
export type Language = "zh" | "en";

/**
 * 书签面板位置
 */
export type PanelPosition = "left" | "right";

/**
 * 用户设置
 */
export interface LocalSettings {
  autoSaveSnapshot: boolean; // 自动保存快照
  autoSaveScreenshot: boolean; // 保存书签时自动截取当前可见页面
  screenshotPrivatePagePolicy: "skip" | "ask"; // 隐私页面截图策略
  bookmarkHealthSchedule: "off" | "weekly" | "monthly"; // 自动书签体检周期
  enableOmniboxSearch: boolean; // 是否启用地址栏搜索支持
  defaultCategory: string | null;
  theme: ThemeMode;
  language: Language;
  shortcut: string; // 快捷键配置
  enableSidePanel: boolean; // 是否在网页内启用书签侧边栏
  usePopupSavePanel: boolean; // 保存书签时使用扩展弹窗内的表单（默认在页面内保存）
  panelPosition: PanelPosition; // 书签面板位置
  panelShortcut: string; // 面板快捷键
  updatedAt: number; // 配置更新时间，用于 WebDAV 冲突合并
}

// ============ 快照相关 ============

export type SnapshotSaveMode = "auto" | "markdown" | "html" | "none";

export type SnapshotContentType = "text/html" | "text/markdown;charset=utf-8";

export interface SaveSnapshotBackgroundOptions {
  markdown?: string;
  mode?: SnapshotSaveMode;
}

export interface SnapshotSaveResult {
  ok: boolean;
  skipped?: boolean;
  type?: SnapshotContentType;
  error?: string;
}

export type ObsidianSyncStatus =
  | "not_synced"
  | "pending"
  | "syncing"
  | "synced"
  | "failed";

export interface ObsidianBookmarkSyncState {
  bookmarkId: string;
  status: ObsidianSyncStatus;
  lastSyncedAt?: number;
  sourceUpdatedAt?: number;
  contentHash?: string;
  error?: string;
}

export interface ObsidianSyncBookmarkOptions {
  skipUnchanged?: boolean;
  markdown?: string;
  sourceUpdatedAt?: number;
}

export interface ObsidianSyncResult {
  bookmarkId: string;
  status: "success" | "failed" | "skipped";
  filePath?: string;
  error?: string;
}

export interface ObsidianBatchSyncResult {
  total: number;
  success: number;
  failed: number;
  skipped: number;
  results: ObsidianSyncResult[];
}

export type PinnedTargetType = "category" | "bookmark";

export interface PinnedItem {
  id: string;
  type: PinnedTargetType;
  targetId: string;
  pinnedAt: number;
  order: number;
}

// ============ 工作空间相关 ============

export interface WorkspaceTabPage {
  id: string;
  title: string;
  url: string;
  domain: string;
  favicon?: string;
  pinned?: boolean;
  windowId?: number;
  index: number;
  aiCategory?: string;
  bookmarkId?: string;
  convertedToBookmarkAt?: number;
  bookmarkConversionStatus?: WorkspacePageBookmarkStatus;
  bookmarkConversionError?: string;
  purpose?: string;
  duplicateGroupId?: string;
  isDuplicate?: boolean;
  tabId?: number;
  tabGroupId?: number;
  bookmarkRecommendation?: "recommended" | "excluded";
}

export type WorkspaceTabGroupColor =
  | "grey"
  | "blue"
  | "red"
  | "yellow"
  | "green"
  | "pink"
  | "purple"
  | "cyan"
  | "orange";

export interface WorkspaceTabGroup {
  id: number;
  title: string;
  color: WorkspaceTabGroupColor;
  collapsed?: boolean;
  windowId?: number;
}

export interface WorkspaceCategory {
  id: string;
  name: string;
  icon?: string;
  parentId: string | null;
  order: number;
  createdAt: number;
  /** Last modification time, used to resolve sync conflicts; older data falls back to createdAt. */
  updatedAt?: number;
}

export type WorkspacePageBookmarkStatus =
  | "not_bookmarked"
  | "converted"
  | "existing"
  | "failed";

export interface Workspace {
  id: string;
  name: string;
  description: string;
  categoryId: string | null;
  tags: string[];
  pages: WorkspaceTabPage[];
  tabGroups?: WorkspaceTabGroup[];
  analysis?: WorkspaceAnalysis;
  isRestored: boolean;
  restoredAt?: number;
  convertedToBookmarks: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface WorkspaceDuplicateGroup {
  id: string;
  url: string;
  pageIds: string[];
  preferredPageId: string;
}

export interface WorkspaceCategoryDistribution {
  category: string;
  count: number;
}

export interface WorkspaceAnalysis {
  analyzedAt: number;
  recommendedName: string;
  recommendedTags: string[];
  categoryDistribution: WorkspaceCategoryDistribution[];
  totalPageCount: number;
  dedupedPageCount: number;
  duplicateGroups: WorkspaceDuplicateGroup[];
  bookmarkRecommendedPageIds: string[];
  excludedPageIds: string[];
  aiEnabled: boolean;
}

export type CreateWorkspaceInput = Omit<
  Workspace,
  | "id"
  | "createdAt"
  | "updatedAt"
  | "isRestored"
  | "restoredAt"
  | "convertedToBookmarks"
>;

export type UpdateWorkspaceInput = Partial<
  Omit<Workspace, "id" | "createdAt" | "updatedAt">
>;

export interface WorkspaceQuery {
  categoryId?: string | null;
  tags?: string[];
  search?: string;
  sortBy?: "createdAt" | "updatedAt" | "restoredAt" | "name";
  sortOrder?: "asc" | "desc";
  limit?: number;
  offset?: number;
}

export type WorkspaceRestoreMode = "newWindow" | "currentWindow";

export interface WorkspaceRestoreOptions {
  mode: WorkspaceRestoreMode;
  pageIds?: string[];
  skipDuplicateUrls?: boolean;
}

export interface WorkspaceRestoreResult {
  restoredCount: number;
  skippedDuplicateCount: number;
}

export interface WorkspaceBookmarkConversionOptions {
  workspaceId: string;
  pageIds: string[];
  categoryId: string | null;
  tags: string[];
}

export interface WorkspaceBookmarkConversionResult {
  total: number;
  created: number;
  skippedExisting: number;
  failed: number;
}

export interface WorkspaceBookmarkRecommendation {
  pageIds: string[];
  recommendedCategoryId: string | null;
  recommendedTags: string[];
  reasons: Record<string, string>;
  excludedReasons: Record<string, string>;
}

// ============ Tab 分组规则相关 ============

export type TabGroupRuleMatchType =
  | "domain"
  | "urlContains"
  | "title"
  | "titleIgnoreCase"
  | "regex";

export type TabGroupRuleMatchCondition =
  | "contains"
  | "equals"
  | "startsWith"
  | "endsWith"
  | "regex";

export type TabGroupRuleColor =
  | "grey"
  | "blue"
  | "red"
  | "yellow"
  | "green"
  | "pink"
  | "purple"
  | "cyan"
  | "orange";

export interface TabGroupRule {
  id: string;
  name: string;
  enabled: boolean;
  matchType: TabGroupRuleMatchType;
  matchCondition?: TabGroupRuleMatchCondition;
  pattern: string;
  groupTitle: string;
  color: TabGroupRuleColor;
  collapsed: boolean;
  /** Tabs in this rule's group are never closed by auto archive or making room */
  protectTabs?: boolean;
  order: number;
  createdAt: number;
  updatedAt: number;
}

export type CreateTabGroupRuleInput = Omit<
  TabGroupRule,
  "id" | "createdAt" | "updatedAt"
>;

export type UpdateTabGroupRuleInput = Partial<
  Omit<TabGroupRule, "id" | "createdAt" | "updatedAt">
>;

export interface TabGroupRuleMatchResult {
  rule: TabGroupRule;
  normalizedUrl: string;
}

export interface TabGroupAutoGroupSettings {
  aiAutoGroupEnabled: boolean;
  aiAutoGroupInstructions: string;
  domainAutoGroupEnabled: boolean;
  updatedAt: number;
}

export interface TabGroupPageMetadata {
  pageTitle?: string;
  metaDescription?: string;
  keywords?: string;
  openGraphTitle?: string;
  openGraphDescription?: string;
  openGraphSiteName?: string;
  openGraphType?: string;
  twitterTitle?: string;
  twitterDescription?: string;
  canonicalUrl?: string;
  language?: string;
  headings?: string[];
}

/**
 * AI 域名分组结论的置信状态。
 * - pending: 仅有单个页面样本支撑，证据较弱
 * - confirmed: 至少两个不同栏目的页面样本得出一致结论
 * - multiPurpose: 同域名不同页面得出互相矛盾的结论，域名缓存已停用
 */
export type TabGroupAICacheStatus = "pending" | "confirmed" | "multiPurpose";

export interface TabGroupAICacheEntry {
  url: string;
  groupTitle: string;
  color: TabGroupRuleColor;
  updatedAt: number;
  /** 缺省视为 confirmed，用于兼容旧版本写入的缓存 */
  status?: TabGroupAICacheStatus;
  /** 产生该结论的页面路径特征，用于判断新页面是否属于同一栏目 */
  samplePath?: string;
  /** 已达成一致的独立样本数 */
  agreeCount?: number;
}

/**
 * 网页快照数据结构 (IndexedDB)
 */
export interface Snapshot {
  id: string;
  bookmarkId: string;
  html: Blob;
  type: SnapshotContentType;
  size: number;
  createdAt: number; // 时间戳
}

// ============ 富剪藏与页面截图 ============

export type BookmarkClipType = "highlight" | "note" | "link" | "image";

/** 文本定位采用 quote selector，DOM 变化后仍可通过上下文回退匹配。 */
export interface TextQuoteSelector {
  exact: string;
  prefix?: string;
  suffix?: string;
  domPath?: string;
}

/** 图片剪藏的可持久化视觉与文件信息。旧数据可能只包含其中一部分。 */
export interface ImageClipMetadata {
  /** 按画面占比从高到低排列的主色，使用 #RRGGBB。 */
  colors?: string[];
  width?: number;
  height?: number;
  /** 原图字节数。 */
  size?: number;
  /** 面向用户展示的格式，如 JPG / PNG / WEBP。 */
  format?: string;
  mimeType?: string;
}

export interface BookmarkClip {
  id: string;
  bookmarkId: string;
  type: BookmarkClipType;
  text?: string;
  note?: string;
  targetUrl?: string;
  imageSourceUrl?: string;
  sourceUrl: string;
  sourceTitle?: string;
  selector?: TextQuoteSelector;
  imageMetadata?: ImageClipMetadata;
  createdAt: number;
  updatedAt: number;
  isDeleted?: boolean;
}

export type CreateBookmarkClipInput = Omit<
  BookmarkClip,
  "id" | "bookmarkId" | "createdAt" | "updatedAt"
>;

/** 右键菜单传给保存流程的待保存剪藏上下文。 */
export interface SaveFlowClipContext {
  type: BookmarkClipType;
  text?: string;
  targetUrl?: string;
  imageSourceUrl?: string;
  sourceUrl?: string;
  sourceTitle?: string;
  selector?: TextQuoteSelector;
  /** 图片的 alt 文本，随图片一并提供给 AI 作为辅助描述 */
  imageAlt?: string;
  /** 图片的 title 属性 */
  imageTitle?: string;
  /** 图片的 figcaption / 相邻说明文字 */
  caption?: string;
  /** 图片的渲染尺寸，用于识别装饰性小图 */
  imageWidth?: number;
  imageHeight?: number;
}

export interface BookmarkScreenshotAsset {
  id: string;
  bookmarkId: string;
  sourceUrl: string;
  image: Blob;
  thumbnail: Blob;
  mimeType: string;
  width: number;
  height: number;
  size: number;
  capturedAt: number;
  updatedAt: number;
}

export type BookmarkScreenshotMetadata = Omit<
  BookmarkScreenshotAsset,
  "image" | "thumbnail"
> & {
  thumbnailSize: number;
};

export interface SaveScreenshotBackgroundOptions {
  expectedUrl?: string;
}

export interface ScreenshotCaptureResult {
  ok: boolean;
  skipped?: boolean;
  metadata?: BookmarkScreenshotMetadata;
  error?: string;
}

// ============ 书签健康中心 ============

export type BookmarkHealthStatus =
  | "unchecked"
  | "healthy"
  | "redirected"
  | "broken"
  | "auth_required"
  | "rate_limited"
  | "server_error"
  | "network_error"
  | "unsupported";

export interface BookmarkHealthRecord {
  bookmarkId: string;
  sourceUrl: string;
  checkedAt: number;
  status: BookmarkHealthStatus;
  httpStatus?: number;
  finalUrl?: string;
  issueCodes: string[];
  ignoredIssueCodes?: string[];
  responseTimeMs?: number;
  error?: string;
}

// ============ 页面内容提取 ============

/**
 * 页面元数据
 */
export interface PageMetadata {
  description?: string; // meta description
  keywords?: string; // meta keywords
  author?: string; // 作者
  siteName?: string; // 网站名称
  publishDate?: string; // 发布日期
  ogTitle?: string; // Open Graph 标题
  ogDescription?: string; // Open Graph 描述
  ogImage?: string; // Open Graph 图片
}

/**
 * 提取的页面内容
 */
export interface PageContent {
  url: string;
  title: string;
  content: string;
  htmlContent: string;
  textContent: string; // 纯文本
  excerpt: string; // 摘要
  favicon: string;
  metadata?: PageMetadata; // 页面元数据
  isReaderable?: boolean; // 是否可读（Readability 判断）
  isPrivate?: boolean; // 是否为隐私页面
  privacyReason?: string; // 隐私原因
}

// ============ 查询相关 ============

/**
 * 书签查询参数
 */
export interface BookmarkQuery {
  categoryId?: string;
  tags?: string[];
  isDeleted?: boolean;
  search?: string;
  limit?: number;
  offset?: number;
  sortBy?: "createdAt" | "updatedAt" | "title";
  sortOrder?: "asc" | "desc";
}

// ============ AI 分析结果 ============

/**
 * AI 分析结果
 */
export interface AnalysisResult {
  title: string;
  summary: string;
  category: string;
  tags: string[];
  /** 仅图片剪藏分析返回，用于随剪藏一并保存。 */
  imageMetadata?: ImageClipMetadata;
}

/**
 * 标签推荐结果
 */
export interface TagSuggestion {
  tag: string;
  confidence: number; // 0-1 置信度
  reason?: string; // 推荐原因
}

/**
 * 智能分类结果
 */
export interface CategorySuggestion {
  categoryId: string;
  categoryName: string;
  confidence: number; // 0-1 置信度
  reason?: string; // 推荐原因
}

// ============ 消息通信 ============

/**
 * 批量操作类型
 */
export type BatchOperationType =
  | "delete"
  | "addTags"
  | "removeTags"
  | "changeCategory"
  | "restore";

/**
 * 批量操作参数
 */
export interface BatchOperationParams {
  operation: BatchOperationType;
  bookmarkIds: string[];
  tags?: string[]; // 用于 addTags/removeTags
  categoryId?: string | null; // 用于 changeCategory
  permanent?: boolean; // 用于 delete
}

/**
 * 批量操作结果
 */
export interface BatchOperationResult {
  success: number;
  failed: number;
  errors?: string[];
}

// ============ 预设分类系统 ============

/**
 * 预设分类
 */
export interface PresetCategory {
  id: string;
  name: string;
  icon: string;
  description?: string;
  keywords: string[]; // 用于智能匹配的关键词
}

/**
 * 层级分类结构（用于预设分类方案）
 */
export interface HierarchicalCategory {
  id: string;
  name: string;
  icon?: string;
  children?: HierarchicalCategory[];
}

/**
 * AI 生成分类结果
 */
export interface AIGeneratedCategory {
  name: string;
  icon?: string; // emoji icon
  children?: AIGeneratedCategory[];
}

// ============ 自定义筛选器相关 ============

/**
 * 筛选字段类型
 */
export type FilterField =
  | "title"
  | "url"
  | "description"
  | "tags"
  | "createdAt";

/**
 * 筛选操作符类型
 */
export type FilterOperator =
  | "equals"
  | "contains"
  | "notEquals"
  | "notContains"
  | "startsWith"
  | "endsWith"
  | "greaterThan"
  | "lessThan";

/**
 * 筛选条件
 */
export interface FilterCondition {
  field: FilterField;
  operator: FilterOperator;
  value: string;
}

/**
 * 自定义筛选器
 */
export interface CustomFilter {
  id: string;
  name: string;
  conditions: FilterCondition[];
  createdAt: number;
  updatedAt: number;
}

// ============ 语义搜索相关 ============

/**
 * 书签向量存储记录
 */
export interface BookmarkEmbedding {
  /** 书签 ID */
  bookmarkId: string;
  /** 模型标识：provider:model:dimensions:version */
  modelKey: string;
  /** 向量维度 */
  dim: number;
  /** 向量数据（Float32Array 序列化） */
  vector: ArrayBuffer;
  /** embedding 输入文本的 hash（用于检测是否需要重新生成） */
  checksum: string;
  /** 创建时间 */
  createdAt: number;
  /** 更新时间 */
  updatedAt: number;
}

/**
 * 对话意图类型
 * - query: 查询书签（包含各种筛选条件）
 * - statistics: 统计查询（如"昨天收藏了多少"）
 * - help: 帮助查询（如"快捷键是什么"）
 */
export type ConversationIntent = "query" | "statistics" | "help";

/**
 * 查询子类型（用于 query 意图的细分）
 * - time: 按时间查询
 * - category: 按分类查询
 * - tag: 按标签查询
 * - semantic: 语义化查询
 * - compound: 复合查询（包含多个条件）
 */
export type QuerySubtype =
  | "time"
  | "category"
  | "tag"
  | "semantic"
  | "compound";

/**
 * 检索模式
 * - hybrid: 关键词 + 语义混合检索
 * - semantic: 仅语义检索
 * - keyword: 仅关键词检索
 */
export type RetrievalMode = "hybrid" | "semantic" | "keyword";

/**
 * 检索过滤条件
 */
export interface SearchFilters {
  /** 分类 ID */
  categoryId?: string | null;
  /** 标签（任一匹配） */
  tagsAny?: string[];
  /** 域名过滤 */
  domain?: string | null;
  /** 时间范围（天数） */
  timeRangeDays?: number | null;
  /** 是否允许加载全文片段 */
  includeContent?: boolean;
  /** 检索模式 */
  retrievalMode?: RetrievalMode;
  /** 是否启用语义检索 */
  semantic?: boolean;
}

/**
 * 对话回合输入
 */
export interface ConversationalSearchTurnInput {
  type: "message" | "suggestion";
  text?: string;
  suggestion?: {
    label: string;
    action: SuggestionActionType;
    payload?: Record<string, unknown>;
  };
}

/**
 * 持久化对话会话状态
 */
export interface ConversationalSearchSession {
  /** 持续生效的结构化过滤条件 */
  filters: SearchFilters;
  /** 已展示过的书签 ID */
  seenBookmarkIds: string[];
  /** 最近一轮选中的书签 ID */
  lastSelectedBookmarkIds: string[];
  /** 最近一轮意图 */
  lastIntent?: ConversationIntent;
  /** 最近一轮查询 */
  lastQuery?: string;
  /** 最近多轮对话历史 */
  history: Array<{ role: "user" | "assistant"; text: string }>;
  /** Skills the agent activated in earlier turns, kept active in the next turn */
  pinnedSkillIds?: string[];
}

/**
 * 对话式搜索 session 摘要，用于 session 列表与切换。
 */
export interface ChatSearchSessionSummary {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
}

/**
 * 对话式搜索 session 快照，包含可展示消息与结构化检索状态。
 */
export interface ChatSearchSessionSnapshot extends ChatSearchSessionSummary {
  state: ConversationalSearchSession;
  messages: ChatMessage[];
}

/**
 * 对话状态（结构化检索状态机）
 */
export interface ConversationState {
  /** 当前意图 */
  intent: ConversationIntent;
  /** 查询子类型 */
  querySubtype?: QuerySubtype;
  /** 当前主查询 */
  query: string;
  /** 提炼后的语义查询关键词 */
  refinedQuery?: string;
  /** 筛选条件 */
  filters: SearchFilters;
  /** 已展示过的结果 ID（用于去重与"继续找"） */
  seenBookmarkIds: string[];
  /** 最近 N 轮对话（短期记忆） */
  shortMemory: Array<{ role: "user" | "assistant"; text: string }>;
  /** 早期对话压缩摘要（长期记忆） */
  longMemorySummary?: string;
}

/**
 * 结构化检索请求（Planner 输出）
 */
export interface SearchRequest {
  /** 意图 */
  intent: ConversationIntent;
  /** 查询子类型（仅 query 意图时有效） */
  querySubtype?: QuerySubtype;
  /** 原始查询文本 */
  query: string;
  /** 提炼后的语义查询关键词 */
  refinedQuery: string;
  /** 筛选条件 */
  filters: SearchFilters;
  /** 返回数量 */
  topK: number;
}

/**
 * 检索结果项（带评分）
 */
export interface SearchResultItem {
  /** 书签 ID */
  bookmarkId: string;
  /** 相关性评分 */
  score: number;
  /** 关键词评分 */
  keywordScore?: number;
  /** 语义相似度评分 */
  semanticScore?: number;
  /** 命中原因说明 */
  matchReason?: string;
}

/**
 * 检索结果
 */
export interface SearchResult {
  /** 结果列表 */
  items: SearchResultItem[];
  /** 总匹配数 */
  total: number;
  /** 是否使用了语义检索 */
  usedSemantic: boolean;
  /** 是否使用了关键词检索 */
  usedKeyword: boolean;
}

/**
 * 对话回复（RAG 输出）
 */
export interface ChatSearchResponse {
  /** 回答文本（1-5 句） */
  answer: string;
  /** 结果 bookmarkId 列表（带引用编号） */
  sources: string[];
  /** 建议的下一步操作（2-4 个 chip） */
  nextSuggestions: Suggestion[];
}

// Re-export Suggestion from ai-search
export type { Suggestion, SuggestionActionType } from "./ai-search";

/**
 * Embedding 任务状态
 */
export type EmbeddingJobStatus =
  | "pending"
  | "processing"
  | "completed"
  | "failed";

/**
 * Embedding 任务
 */
export interface EmbeddingJob {
  /** 书签 ID */
  bookmarkId: string;
  /** 任务状态 */
  status: EmbeddingJobStatus;
  /** 重试次数 */
  retryCount: number;
  /** 错误信息 */
  error?: string;
  /** 创建时间 */
  createdAt: number;
  /** 更新时间 */
  updatedAt: number;
}

/**
 * 保存书签流程的触发来源
 */
export type SaveFlowSource = "shortcut" | "contextMenu" | "popup" | "unknown";

export interface SaveFlowTrigger {
  source: SaveFlowSource;
  clip?: SaveFlowClipContext;
}

// ============ WebDAV 同步相关 ============
export * from "./sync";

// ============ Tab lifecycle & read later ============
export * from "./tab-lifecycle";
export * from "./read-later";
