import type { AgentToolDefinition as AgentTool } from "./tool-types";
import { browser } from "wxt/browser";
import { bookmarkStorage, configStorage } from "@/lib/storage";
import { syncConfigStorage } from "@/lib/sync/sync-config-storage";
import { getExtensionURL } from "@/utils/browser-api";
import { AI_SCENARIOS, endpointNeedsKey, getEndpointModels, listEndpoints } from "../ai-endpoints";
import { getAIStatus, getScenarioStatus } from "../ai-status";
import { getAgentClient } from "../harness/agent-client";
import { getEndpointName } from "../harness/provider-profiles";
import { createChatSearchTools } from "./chat-search-tools";
import { constrainEmbeddingDimensions, sanitizeSafeSettingsUpdate } from "./safe-settings";
import {
  createGetHamHomeFeatureDetailTool,
  createListHamHomeFeaturesTool,
  createReadHamHomeGuideTool,
} from "../skills/hamhome-feature-skill";
import { createRuleManagementTools } from "./rule-management-tools";
import { createBookmarkManagementTools } from "./bookmark-management-tools";
import { createTabLifecycleTools } from "./tab-lifecycle-tools";

const OPENABLE_VIEWS = [
  "all",
  "read-later",
  "health",
  "trash",
  "tabs",
  "settings",
  "privacy",
  "categories",
  "tags",
  "workspaces",
  "tab-groups",
  "import-export",
  "about",
] as const;
const SETTINGS_TABS = ["ai", "general", "storage"] as const;
/** Sub views of the tab center (#tabs?view=...) */
const TAB_CENTER_VIEWS = ["open", "archive", "rules"] as const;

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function hasPatch(value: Record<string, unknown>): boolean {
  return Object.keys(value).length > 0;
}

async function getSafeSettingsSnapshot() {
  const [settings, aiConfig, aiEndpoints, embeddingConfig, webdavConfig, aiStatus] = await Promise.all([
    configStorage.getSettings(),
    configStorage.getAIConfig(),
    configStorage.getAIEndpoints(),
    configStorage.getEmbeddingConfig(),
    syncConfigStorage.getConfig(),
    getAIStatus(),
  ]);

  return {
    settings,
    aiConfig: {
      provider: aiConfig.provider,
      model: aiConfig.model,
      temperature: aiConfig.temperature,
      apiMode: aiConfig.apiMode,
      language: aiConfig.language,
      enableTranslation: aiConfig.enableTranslation,
      enableSmartCategory: aiConfig.enableSmartCategory,
      enableTagSuggestion: aiConfig.enableTagSuggestion,
      presetTags: aiConfig.presetTags || [],
      autoDetectPrivacy: aiConfig.autoDetectPrivacy,
      enableImageAnalysis: aiConfig.enableImageAnalysis,
      // Keys live in the harness vault on this device and never sync.
      ready: aiStatus.configured,
      hasBaseUrl: !!aiConfig.baseUrl?.trim(),
      privacyDomainCount: aiConfig.privacyDomains?.length || 0,
    },
    // The first is the default. Read only: the user manages them in the AI settings page.
    aiEndpoints: listEndpoints(aiConfig, aiEndpoints).map((endpoint) => ({
      name: getEndpointName(endpoint),
      provider: endpoint.provider,
      models: getEndpointModels(endpoint),
    })),
    aiModelByScenario: Object.fromEntries(
      AI_SCENARIOS.map((scenario) => {
        const { name, modelId, configured } = getScenarioStatus(aiStatus, scenario);
        return [scenario, { endpoint: name, model: modelId, ready: configured }];
      }),
    ),
    embeddingConfig: {
      enabled: embeddingConfig.enabled,
      provider: embeddingConfig.provider,
      model: embeddingConfig.model,
      dimensions: embeddingConfig.dimensions,
      batchSize: embeddingConfig.batchSize,
      hasApiKey: !!embeddingConfig.apiKey?.trim(),
      hasBaseUrl: !!embeddingConfig.baseUrl?.trim(),
    },
    webdavConfig: {
      enabled: webdavConfig.enabled,
      // The URL may embed credentials and tells where bookmarks are uploaded; summarize only.
      hasUrl: !!webdavConfig.url?.trim(),
      hasUsername: !!webdavConfig.username?.trim(),
      hasPassword: !!webdavConfig.password?.trim(),
      hasE2EPassword: !!webdavConfig.e2ePassword?.trim(),
    },
  };
}

async function openExtensionView(view: string, tab?: string) {
  const hash =
    view === "settings" && tab
      ? `${view}?tab=${tab}`
      : view === "tabs" && tab && tab !== "open"
        ? `tabs?view=${tab}`
        : view;
  const url = getExtensionURL(`app.html#${hash}`);
  const appUrlPrefix = getExtensionURL("app.html");

  const tabs = await browser.tabs.query({ active: true, currentWindow: true });
  const activeTab = tabs[0];

  if (activeTab && activeTab.url?.startsWith(appUrlPrefix) && activeTab.id) {
    try {
      await browser.tabs.sendMessage(activeTab.id, {
        type: "FORCE_HASH_NAVIGATION",
        view: hash,
      });
    } catch (e) {
      // Message sending failed (e.g., page not fully loaded), fallback to create
      await browser.tabs.create({ url });
    }
  } else {
    await browser.tabs.create({ url });
  }

  return { opened: true, view, tab, url };
}

/**
 * Providers the model may switch to: those that have a key on this device,
 * or need none. Others must be set up by the user in the settings page.
 */
async function rejectUnreadyProvider(
  provider: string | undefined,
): Promise<{ scope: "aiConfig"; key: string; reason: string } | null> {
  if (!provider) return null;
  const [providers, config, endpoints] = await Promise.all([
    getAgentClient().providers.list(),
    configStorage.getAIConfig(),
    configStorage.getAIEndpoints(),
  ]);
  // Switching picks the provider's endpoint from the list when there is one.
  const id = listEndpoints(config, endpoints).find((item) => item.provider === provider)?.id ?? provider;
  const ready = providers.find((item) => item.id === id);
  if (ready && (ready.credential.configured || !endpointNeedsKey(id))) return null;
  return {
    scope: "aiConfig",
    key: "provider",
    reason: "this provider has no API key on this device; the user must set it up in the AI settings page",
  };
}

/**
 * 创建全局助手工具集合，覆盖功能说明、书签查询、数据摘要、页面跳转与安全配置。
 */
export function createGlobalAgentTools(): AgentTool[] {
  const searchTools = createChatSearchTools();
  const ruleTools = createRuleManagementTools();
  const bookmarkTools = createBookmarkManagementTools();
  const tabLifecycleTools = createTabLifecycleTools();

  return [
    createReadHamHomeGuideTool(),
    createListHamHomeFeaturesTool(),
    createGetHamHomeFeatureDetailTool(),
    ...searchTools,
    ...ruleTools,
    ...bookmarkTools,
    ...tabLifecycleTools,
    {
      name: "get_safe_plugin_settings",
      description:
        "Read non-sensitive HamHome settings. Sensitive values are summarized as booleans or counts.",
      parameters: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      metadata: { readOnly: true, riskLevel: "low" },
      execute: getSafeSettingsSnapshot,
    },
    {
      name: "update_safe_plugin_settings",
      description:
        "Update safe HamHome settings by allowlist. aiConfig.provider only switches to a provider that already has an API key on this device. Never accepts apiKey, baseUrl, privacyDomains, sync (WebDAV) settings or credentials, or browser shortcuts.",
      parameters: {
        type: "object",
        properties: {
          settings: {
            type: "object",
            properties: {
              theme: { type: "string", enum: ["light", "dark", "system"] },
              language: { type: "string", enum: ["zh", "en"] },
              autoSaveSnapshot: { type: "boolean" },
              autoSaveScreenshot: { type: "boolean" },
              screenshotPrivatePagePolicy: {
                type: "string",
                enum: ["skip", "ask"],
              },
              bookmarkHealthSchedule: {
                type: "string",
                enum: ["off", "weekly", "monthly"],
              },
              enableOmniboxSearch: { type: "boolean" },
              defaultCategory: { type: "string", nullable: true },
              enableSidePanel: { type: "boolean" },
              usePopupSavePanel: { type: "boolean" },
              panelPosition: { type: "string", enum: ["left", "right"] },
            },
            additionalProperties: false,
          },
          aiConfig: {
            type: "object",
            properties: {
              provider: { type: "string" },
              model: { type: "string" },
              temperature: { type: "number", minimum: 0, maximum: 2 },
              apiMode: { type: "string", enum: ["chat", "responses"] },
              language: { type: "string", enum: ["zh", "en"] },
              enableTranslation: { type: "boolean" },
              enableSmartCategory: { type: "boolean" },
              enableTagSuggestion: { type: "boolean" },
              presetTags: { type: "array", items: { type: "string" } },
              autoDetectPrivacy: { type: "boolean" },
              enableImageAnalysis: { type: "boolean" },
            },
            additionalProperties: false,
          },
          embeddingConfig: {
            type: "object",
            properties: {
              enabled: { type: "boolean" },
              provider: { type: "string" },
              model: { type: "string" },
              dimensions: { type: "integer", minimum: 1 },
              batchSize: { type: "integer", minimum: 1, maximum: 128 },
            },
            additionalProperties: false,
          },
        },
        additionalProperties: false,
      },
      metadata: { readOnly: false, riskLevel: "medium" },
      async execute(input) {
        const sanitized = constrainEmbeddingDimensions(
          sanitizeSafeSettingsUpdate(input),
          await configStorage.getEmbeddingConfig(),
        );
        const providerRejection = await rejectUnreadyProvider(sanitized.aiConfig.provider);
        if (providerRejection) {
          delete sanitized.aiConfig.provider;
          sanitized.rejected.push(providerRejection);
        }

        const [settings, aiConfig, embeddingConfig] = await Promise.all([
          hasPatch(sanitized.settings as Record<string, unknown>)
            ? configStorage.setSettings(sanitized.settings)
            : configStorage.getSettings(),
          hasPatch(sanitized.aiConfig as Record<string, unknown>)
            ? configStorage.setAIConfig(sanitized.aiConfig)
            : configStorage.getAIConfig(),
          hasPatch(sanitized.embeddingConfig as Record<string, unknown>)
            ? configStorage.setEmbeddingConfig(sanitized.embeddingConfig)
            : configStorage.getEmbeddingConfig(),
        ]);

        return {
          updated: {
            settings: sanitized.settings,
            aiConfig: sanitized.aiConfig,
            embeddingConfig: sanitized.embeddingConfig,
          },
          rejected: sanitized.rejected,
          nextStep:
            sanitized.rejected.length > 0
              ? "Open the relevant settings page for rejected sensitive or unsupported fields."
              : undefined,
          current: {
            settings,
            aiConfig: {
              provider: aiConfig.provider,
              model: aiConfig.model,
              temperature: aiConfig.temperature,
              apiMode: aiConfig.apiMode,
              language: aiConfig.language,
              enableTranslation: aiConfig.enableTranslation,
              enableSmartCategory: aiConfig.enableSmartCategory,
              enableTagSuggestion: aiConfig.enableTagSuggestion,
              autoDetectPrivacy: aiConfig.autoDetectPrivacy,
              enableImageAnalysis: aiConfig.enableImageAnalysis,
            },
            embeddingConfig: {
              enabled: embeddingConfig.enabled,
              provider: embeddingConfig.provider,
              model: embeddingConfig.model,
              dimensions: embeddingConfig.dimensions,
              batchSize: embeddingConfig.batchSize,
            },
          },
        };
      },
    },
    {
      name: "open_extension_view",
      description:
        "Open a HamHome extension page such as settings, privacy, bookmarks, read later, the bookmark health center (health), the trash, the tab center (tabs: open / archive / rules), categories, tags, workspaces, tab groups, import/export, or about. Auto archive and the tab budget are configured by the user in the tab center rules.",
      parameters: {
        type: "object",
        properties: {
          view: { type: "string", enum: [...OPENABLE_VIEWS] },
          tab: {
            type: "string",
            enum: [...SETTINGS_TABS, ...TAB_CENTER_VIEWS],
            description:
              "Settings tab (ai / general / storage) when view is settings; tab center view (open / archive / rules) when view is tabs.",
          },
        },
        required: ["view"],
        additionalProperties: false,
      },
      metadata: { readOnly: false, riskLevel: "low" },
      async execute(input) {
        const raw = isObject(input) ? input : {};
        const view = isString(raw.view) && (OPENABLE_VIEWS as readonly string[]).includes(raw.view)
          ? raw.view
          : "settings";
        const allowedTabs: readonly string[] =
          view === "tabs" ? TAB_CENTER_VIEWS : SETTINGS_TABS;
        const tab = isString(raw.tab) && allowedTabs.includes(raw.tab) ? raw.tab : undefined;

        return openExtensionView(view, tab);
      },
    },
    {
      name: "get_plugin_data_summary",
      description:
        "Get a compact summary of local HamHome data: bookmark count, categories, tags, snapshots, and AI/embedding availability.",
      parameters: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      metadata: { readOnly: true, riskLevel: "low" },
      async execute() {
        const [bookmarks, categories, tags, settingsSnapshot] = await Promise.all([
          bookmarkStorage.getBookmarks({ isDeleted: false }),
          bookmarkStorage.getCategories(),
          bookmarkStorage.getAllTags(),
          getSafeSettingsSnapshot(),
        ]);
        const snapshotCount = bookmarks.filter((bookmark) => bookmark.hasSnapshot).length;

        return {
          bookmarkCount: bookmarks.length,
          categoryCount: categories.length,
          tagCount: tags.length,
          snapshotCount,
          recentBookmarks: bookmarks
            .slice()
            .sort((left, right) => right.createdAt - left.createdAt)
            .slice(0, 5)
            .map((bookmark) => ({
              id: bookmark.id,
              title: bookmark.title,
              url: bookmark.url,
              tags: bookmark.tags,
              createdAt: bookmark.createdAt,
            })),
          settings: settingsSnapshot,
        };
      },
    },
    {
      name: "get_active_tab_summary",
      description:
        "Read the active browser tab title and url without extracting page content.",
      parameters: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      metadata: { readOnly: true, riskLevel: "low" },
      async execute() {
        const [tab] = await browser.tabs.query({
          active: true,
          currentWindow: true,
        });

        return tab
          ? {
              title: tab.title || "",
              url: tab.url || "",
              id: tab.id,
            }
          : { error: "No active tab found." };
      },
    },
  ];
}
