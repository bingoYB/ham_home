import type { RequestFields } from "./thinking-off";

type Fetch = typeof globalThis.fetch;
type Body = Record<string, unknown>;

export interface RequestAdaptations {
  /** Fields to add to the body, best choice first. */
  choices?: readonly RequestFields[];
  /**
   * Send the limit on the answer as `max_tokens`. OpenAI has renamed the field
   * to `max_completion_tokens`, which other servers may ignore without a word:
   * with Ollama a model that repeats itself then never stops.
   */
  classicTokenLimit?: boolean;
}

/**
 * What each model turned out to accept, for as long as this background runs:
 * how many of its choices of extra fields were refused, whether it takes a
 * temperature, and whether it takes the token limit under its old name. Saves
 * the refused attempts of every request after the first.
 */
const refusedChoices = new Map<string, number>();
const withoutTemperature = new Set<string>();
const withoutClassicLimit = new Set<string>();

function parseBody(body: BodyInit | null | undefined): Body | undefined {
  if (typeof body !== "string") return undefined;
  try {
    const parsed: unknown = JSON.parse(body);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Body) : undefined;
  } catch {
    return undefined;
  }
}

function renameTokenLimit({ max_completion_tokens: limit, ...body }: Body): Body {
  return limit === undefined ? body : { ...body, max_tokens: limit };
}

/** A provider's answer to a request it cannot take as it is. */
function isRefusal(response: Response): boolean {
  return response.status === 400 || response.status === 422;
}

/**
 * A `fetch` that adapts the body of model requests to the model, and sends a
 * request again when the provider refuses it: with the next of the `choices`,
 * and in the end with none. A model that refuses the temperature gets the
 * request without one. A request that is wrong in another way fails with the
 * provider's own answer to it.
 *
 * `model` names the model and its address. What it accepted is remembered
 * under that name.
 *
 * Example:
 * ```ts
 * const send = createAdaptiveFetch("https://api.openai.com/v1 gpt-5-mini", { choices: [{ reasoning_effort: "minimal" }] });
 * ```
 */
export function createAdaptiveFetch(
  model: string,
  { choices = [], classicTokenLimit = false }: RequestAdaptations = {},
  send: Fetch = (input, init) => fetch(input, init),
): Fetch {
  return async (input, init) => {
    const body = parseBody(init?.body);
    if (!body) return send(input, init);
    const { temperature, ...bare } = body;
    let choice = Math.min(refusedChoices.get(model) ?? 0, choices.length);
    let cool = temperature !== undefined && !withoutTemperature.has(model);
    let classic = classicTokenLimit && !withoutClassicLimit.has(model);

    for (;;) {
      const response = await send(input, {
        ...init,
        body: JSON.stringify({
          ...(classic ? renameTokenLimit(bare) : bare),
          ...(cool ? { temperature } : {}),
          ...choices[choice],
        }),
      });
      if (response.ok) {
        if (choices.length > 0) refusedChoices.set(model, choice);
        if (temperature !== undefined && !cool) withoutTemperature.add(model);
        if (classicTokenLimit && !classic) withoutClassicLimit.add(model);
      }
      if (!isRefusal(response)) return response;

      const reason = await response.clone().text().catch(() => "");
      if (cool && /temperature/i.test(reason)) cool = false;
      else if (classic && /max_(completion_)?tokens/i.test(reason)) classic = false;
      // An answer that does not speak of thinking gives no reason to try another way of turning it off.
      else if (choice < choices.length) choice = /think|reason|effort/i.test(reason) ? choice + 1 : choices.length;
      else return response;
    }
  };
}
