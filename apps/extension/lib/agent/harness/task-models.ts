import { getDomain } from "@hamhome/utils";
import type { ModelRef } from "@pi-web-harness/protocol";
import type { ProviderRegistry, TaskDefinition } from "@pi-web-harness/runtime-host";
import type { AIScenario } from "@/types";
import { endpointNeedsKey, getEndpointModels, listEndpoints, resolveScenarioModel } from "../ai-endpoints";
import { getTaskScenario } from "../task-scenarios";
import { createAdaptiveFetch } from "./adaptive-fetch";
import { readAISettings } from "./ai-settings";
import { thinkingOffFields } from "./thinking-off";

/** How often a task's request is sent again when the provider is busy or the network fails. */
const TASK_MAX_RETRIES = 2;

/** The harness's copy of the AI settings, which follows storage with a delay. */
export interface SettingsSync {
  /** Resolves once every change seen so far is applied. */
  settled(): Promise<void>;
  /** Applies the settings as stored now. */
  apply(): Promise<void>;
}

export interface TaskModels {
  /** The tasks, each on the model the user chose for its scenario. */
  route(tasks: readonly TaskDefinition[]): TaskDefinition[];
  /** The registry, with what HamHome adds to its requests and its model list. */
  wrap(registry: ProviderRegistry): ProviderRegistry;
}

function isMissingModel(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === "MODEL_NOT_FOUND" || code === "PROVIDER_NOT_FOUND";
}

const modelKey = (providerId: string, modelId: string) => `${providerId}\n${modelId}`;

/** Whether a model is behind another server than OpenAI's that speaks its chat completions API. */
function isForeignChatApi({ api, baseUrl }: { api: string; baseUrl: string }): boolean {
  return api === "openai-completions" && !/(^|\.)(openai|azure)\.com$/.test(getDomain(baseUrl));
}

/**
 * Runs every task on the model its scenario is set to, without thinking
 * first, and offers the chat the models of the user's endpoints.
 *
 * Example:
 * ```ts
 * const taskModels = createTaskModels(sync);
 * startExtensionHost({ models: taskModels.wrap(createProviderRegistry()), tasks: taskModels.route(AGENT_TASKS) });
 * ```
 */
export function createTaskModels(sync: SettingsSync): TaskModels {
  /** References handed out for tasks: the resolver gets the same object back. */
  const taskRefs = new WeakSet<ModelRef>();

  async function chooseModel(scenario: AIScenario | undefined): Promise<ModelRef | undefined> {
    await sync.settled();
    const stored = await readAISettings();
    if (!stored) return undefined;
    const { endpoint, model } = resolveScenarioModel(scenario, stored.config, stored.settings);
    const ref = { providerId: endpoint.id, modelId: model };
    taskRefs.add(ref);
    return ref;
  }

  return {
    route: (tasks) =>
      tasks.map((task) => ({
        ...task,
        async prepare(input, context) {
          const request = await task.prepare(input, context);
          const model = request.model ?? (await chooseModel(getTaskScenario(task.name, input)));
          return model ? { ...request, model } : request;
        },
      })),

    wrap: (registry) => ({
      ...registry,
      async resolve(ref, signal) {
        const isTask = ref !== undefined && taskRefs.has(ref);
        const binding = await registry.resolve(ref, signal).catch(async (error: unknown) => {
          // The task can be faster than the event that tells the background about a new endpoint.
          if (!isTask || !isMissingModel(error)) throw error;
          await sync.apply();
          return registry.resolve(ref, signal);
        });
        const { model } = binding;
        const choices = isTask ? thinkingOffFields(model) : [];
        return {
          ...binding,
          streamFn: (target, context, options) =>
            binding.streamFn(target, context, {
              ...options,
              fetch: createAdaptiveFetch(`${model.baseUrl} ${model.id}`, {
                choices,
                // Only a limit the task asked for: without one, long answers of a local model stay as they were.
                classicTokenLimit: isTask && options?.maxTokens !== undefined && isForeignChatApi(model),
              }),
              ...(isTask ? { maxRetries: TASK_MAX_RETRIES } : {}),
            }),
        };
      },

      /** The chat's list holds the models chosen in the settings, at the endpoints that can answer here. */
      async listModels(providerId, refresh, signal) {
        const listed = await registry.listModels(providerId, refresh, signal);
        if (providerId || refresh) return listed;
        const stored = await readAISettings();
        if (!stored) return [];
        const withKey = new Set(
          (await registry.listProviders()).filter((item) => item.credential.configured).map((item) => item.id),
        );
        const offered = new Set(
          listEndpoints(stored.config, stored.settings)
            .filter((endpoint) => withKey.has(endpoint.id) || !endpointNeedsKey(endpoint.id))
            .flatMap((endpoint) => getEndpointModels(endpoint).map((model) => modelKey(endpoint.id, model))),
        );
        return listed.filter((model) => offered.has(modelKey(model.providerId, model.id)));
      },
    }),
  };
}
