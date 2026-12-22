import {
  startExtensionHost,
  type ExtensionHost,
} from "@pi-web-harness/adapter-webextension/background";
import type { HarnessClient } from "@pi-web-harness/client";
import { createProviderRegistry } from "@pi-web-harness/model-pi-ai";
import { anthropicCompatible } from "@pi-web-harness/model-pi-ai/anthropic-compatible";
import { azureOpenAI } from "@pi-web-harness/model-pi-ai/azure-openai";
import { openAICompatible } from "@pi-web-harness/model-pi-ai/openai-compatible";
import { openAIResponses } from "@pi-web-harness/model-pi-ai/openai-responses";
import type { TaskDefinition } from "@pi-web-harness/runtime-host";
import { createLogger } from "@hamhome/utils";
import { configStorage } from "@/lib/storage";
import { suggestTabGroupTask } from "@/lib/services/tab-group-rule-service";
import type { AIConfig, Language } from "@/types";
import { setAIStatus } from "../ai-status";
import {
  analyzeBookmarkBatchTask,
  analyzeBookmarkFieldTask,
  analyzeBookmarkTask,
} from "../services/bookmark-analysis-tasks";
import { generateCategoriesTask } from "../services/category-generation-service";
import { analyzeHighlightClipTask, analyzeImageClipTask } from "../services/clip-analysis-service";
import { suggestTabTriageTask } from "../services/tab-triage-agent-service";
import { translateTextTask } from "../services/translation-service";
import { createGlobalAgentTools } from "../tools/global-agent-tools";
import { setBackgroundAgentClient } from "./agent-client";
import { applyAISettings, createAIStatusRefresher, migrateAISettings } from "./ai-settings";
import { decideToolCall, describeApproval, TOOL_APPROVAL_TIMEOUT_MS } from "./approvals";
import { toHostTool } from "./host-tools";
import { buildAgentSystemPrompt } from "./system-prompt";
import { createTaskModels, type SettingsSync } from "./task-models";

const logger = createLogger({ namespace: "AgentHarnessHost" });

/** The harness database: sessions, provider profiles and the key vault. */
export const AGENT_DATABASE_NAME = "hamhome-agent";

/** Every single-purpose model call the extension makes. */
export const AGENT_TASKS = [
  analyzeBookmarkTask,
  analyzeBookmarkFieldTask,
  analyzeBookmarkBatchTask,
  analyzeImageClipTask,
  analyzeHighlightClipTask,
  translateTextTask,
  generateCategoriesTask,
  suggestTabTriageTask,
  suggestTabGroupTask,
] as TaskDefinition[];

/** The UI language, kept in memory so tool labels can be read synchronously. */
function createLanguageCache(): () => Language {
  let language: Language = "zh";
  void configStorage.getSettings().then((settings) => {
    language = settings.language || language;
  });
  storage.watch<{ language?: Language }>("sync:settings", (settings) => {
    if (settings?.language) language = settings.language;
  });
  return () => language;
}

/**
 * Bring the harness in line with ham_home's AI settings: move stored keys
 * into the vault once, follow the synced settings from now on, and keep the
 * "AI configured" flag that pages and content scripts read.
 */
function connectAISettings(client: HarnessClient): SettingsSync {
  const refreshStatus = createAIStatusRefresher(client, setAIStatus);
  const refreshAIStatus = () =>
    refreshStatus().catch((error) => logger.warn("Could not read the AI status", { error: String(error) }));

  // Startup first, then each synced change in the order it was written, so
  // the last write wins. Never rejects.
  let applying: Promise<void> = (async () => {
    try {
      await migrateAISettings(client);
    } catch (error) {
      // The message never carries a key: it comes from the harness or storage.
      logger.error("Moving AI settings to the harness failed; it runs again at next start", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
    await applyAndRefresh();
  })();

  async function applyAndRefresh(written?: AIConfig | null): Promise<void> {
    try {
      await applyAISettings(client, written);
    } catch (error) {
      logger.warn("Could not apply the AI settings", { error: String(error) });
    }
    await refreshAIStatus();
  }

  const apply = (written?: AIConfig | null) => (applying = applying.then(() => applyAndRefresh(written)));
  storage.watch<AIConfig>("sync:aiConfig", (config) => void apply(config));
  storage.watch("sync:aiEndpoints", () => void apply());

  client.subscribe((event) => {
    if (event.kind === "providers.changed") void refreshAIStatus();
  });
  return { settled: () => applying, apply: () => apply() };
}

/**
 * Start the agent host in the background. Call it synchronously at the top
 * level of the background script, so the browser can wake it for a port.
 *
 * Example:
 * ```ts
 * // entrypoints/background.ts
 * startAgentHost();
 * ```
 */
export function startAgentHost(): ExtensionHost {
  const language = createLanguageCache();
  // The host takes its tasks and models before its client exists. No task runs before then.
  let settings: SettingsSync | undefined;
  const taskModels = createTaskModels({
    settled: async () => settings?.settled(),
    apply: async () => settings?.apply(),
  });
  const host = startExtensionHost({
    databaseName: AGENT_DATABASE_NAME,
    models: taskModels.wrap(
      createProviderRegistry({
        // A service worker cannot load code on demand: every kind listed is in its bundle.
        kinds: [openAICompatible, anthropicCompatible, openAIResponses, azureOpenAI],
      }),
    ),
    tools: createGlobalAgentTools().map((tool) => toHostTool(tool, language)),
    tasks: taskModels.route(AGENT_TASKS),
    toolPolicy: decideToolCall,
    approvalPrompt: (call) => describeApproval(call, language()),
    approvalTimeoutMs: TOOL_APPROVAL_TIMEOUT_MS,
    systemPrompt: () => buildAgentSystemPrompt(language()),
    temperature: 0.2,
    maxTurns: 10,
    // The in-page bookmark panel shows the chat. Content clients keep the
    // default refusals: providers, keys and the default model stay with the
    // extension's own pages.
    contentClients: true,
  });
  setBackgroundAgentClient(host.client);
  settings = connectAISettings(host.client);
  return host;
}
