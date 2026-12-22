/** Fields added to the JSON body of a model request. */
export type RequestFields = Record<string, unknown>;

/** The parts of a pi-ai model that decide how thinking is turned off. */
export interface ThinkingTarget {
  id: string;
  api: string;
  baseUrl: string;
}

/**
 * A family of models that think before they answer unless told not to.
 * `efforts` are the reasoning efforts to ask for, the lowest first: which of
 * them a model takes differs within a family. `fields` is the switch of a
 * family that has one, as its maker's own API names it.
 */
interface ThinkingFamily {
  pattern: RegExp;
  efforts?: readonly string[];
  fields?: RequestFields;
}

const THINKING_DISABLED: RequestFields = { thinking: { type: "disabled" } };
const ENABLE_THINKING_OFF: RequestFields = { enable_thinking: false };
/** Chat template variables, for servers that run the model themselves. Templates ignore those they do not use. */
const TEMPLATE_OFF: RequestFields = { chat_template_kwargs: { enable_thinking: false, thinking: false } };

/** Matched against the lower-case model id. The first match wins. */
const FAMILIES: readonly ThinkingFamily[] = [
  { pattern: /gpt-oss|(^|\/)o[1-9]/, efforts: ["low"] },
  { pattern: /gpt-[5-9]/, efforts: ["none", "minimal", "low"] },
  { pattern: /gemini-(2\.5|[3-9]|flash|pro)/, efforts: ["none", "minimal", "low"] },
  { pattern: /magistral|mistral-(small|medium|large)/, efforts: ["none", "low"] },
  { pattern: /kimi-k[3-9]|glm-(5\.[3-9]|[6-9])/, efforts: ["low"] },
  { pattern: /kimi-k2\.[56]|glm-(4\.[5-9]|5)|deepseek-(v[3-9]|flash|pro|reasoner)|doubao-seed|mimo-/, fields: THINKING_DISABLED },
  { pattern: /qwen-?[3-9](?!\d)|qwen-(plus|max|flash|turbo)|hunyuan-a13b/, fields: ENABLE_THINKING_OFF },
];

/** Hosts that name the switch in their own way, whatever the model. */
const HOSTS: ReadonlyArray<{ pattern: RegExp; toFields: (family: ThinkingFamily) => RequestFields[] }> = [
  {
    pattern: /(^|\.)openrouter\.ai$/,
    toFields: ({ efforts = ["none"] }) => efforts.map((effort) => ({ reasoning: { effort } })),
  },
  { pattern: /(^|\.)together\.(xyz|ai)$/, toFields: () => [{ reasoning: { enabled: false } }] },
  { pattern: /(^|\.)groq\.com$/, toFields: ({ efforts = ["none"] }) => toEfforts(efforts) },
  { pattern: /(^|\.)(siliconflow\.(cn|com)|aliyuncs\.com|modelscope\.cn)$/, toFields: () => [ENABLE_THINKING_OFF] },
  { pattern: /(^|\.)nvidia\.com$/, toFields: ({ fields }) => (fields ? [TEMPLATE_OFF] : []) },
  { pattern: /^(localhost|127\.|10\.|192\.168\.|\[::1\])/, toFields: ({ fields, efforts = [] }) => (fields ? [TEMPLATE_OFF] : toEfforts(efforts)) },
];

function toEfforts(efforts: readonly string[]): RequestFields[] {
  return efforts.map((effort) => ({ reasoning_effort: effort }));
}

function parseUrl(baseUrl: string): URL | undefined {
  try {
    return new URL(baseUrl);
  } catch {
    return undefined;
  }
}

/**
 * What to add to a request so that a model that would think first answers at
 * once, best choice first. Empty for models that do not think unless asked.
 * The table is a guess for models and hosts it does not know exactly, so a
 * request that is refused has to be sent again with the next choice, and then
 * without any.
 *
 * Example:
 * ```ts
 * thinkingOffFields({ id: "glm-4.7", api: "openai-completions", baseUrl: "https://open.bigmodel.cn/api/paas/v4" });
 * // [{ thinking: { type: "disabled" } }]
 * ```
 */
export function thinkingOffFields({ id, api, baseUrl }: ThinkingTarget): RequestFields[] {
  const model = id.toLowerCase();
  if (api === "anthropic-messages") {
    // From Claude 5 on models think by default, and most refuse to stop: the lowest effort is what all of them take.
    return /claude-[a-z]+-[5-9]/.test(model) ? [{ output_config: { effort: "low" } }] : [];
  }

  const family = FAMILIES.find(({ pattern }) => pattern.test(model));
  if (api !== "openai-completions") {
    return (family?.efforts ?? []).map((effort) => ({ reasoning: { effort } }));
  }

  const url = parseUrl(baseUrl);
  // Ollama takes "none" for every model but gpt-oss, also for those that never think.
  if (url?.port === "11434") return toEfforts(model.includes("gpt-oss") ? ["low"] : ["none"]);
  if (!family) return [];
  const host = HOSTS.find(({ pattern }) => pattern.test(url?.hostname ?? ""));
  if (host) return host.toFields(family);
  return family.fields ? [family.fields] : toEfforts(family.efforts ?? []);
}
