export function getAgentErrorMessage(
  error: unknown,
  fallback = "AI 请求失败",
): string {
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string" && error.message.trim()) {
    const status = "statusCode" in error ? error.statusCode : undefined;
    return typeof status === "number" ? `HTTP ${status}: ${error.message}` : error.message;
  }

  if (typeof error === "string" && error.trim()) {
    return error;
  }

  return fallback;
}

/** An error and what caused it, outermost first. */
function causes(error: unknown): unknown[] {
  const chain: unknown[] = [];
  for (let current = error; current && !chain.includes(current); current = (current as { cause?: unknown }).cause) {
    chain.push(current);
  }
  return chain;
}

function describes(error: unknown, pattern: RegExp): boolean {
  return causes(error).some((item) => pattern.test(getAgentErrorMessage(item, "")));
}

/** How a failed model request bears on the ones that follow. */
export type RequestFailure =
  /** The provider has too much to do: the same request may work a little later. */
  | "busy"
  /** The provider cannot be reached: it is off, the address is wrong, or the network is down for a moment. */
  | "unreachable"
  /** The provider refuses this user or this model altogether: no request will work. */
  | "refused"
  /** Only this request is known not to work. */
  | "failed";

/** A quota that fills up again by itself, unlike one that has to be paid for. */
const SHORT_LIMIT = /(retry|try again) (in|after)|per.?(second|minute|day)|\b[rt]pm\b/i;
const REFUSED =
  /\b(401|402|403)\b|api.?key|unauthorized|authentication|permission denied|insufficient.{0,10}(balance|quota)|credit balance|current quota|model.{0,80}(not found|not exist)|余额|欠费|模型不存在/i;
const BUSY =
  /\b(408|429|500|502|503|504|529)\b|rate.?limit|too many requests|overload|temporarily unavailable|限流|繁忙|频繁|并发/i;
const UNREACHABLE = /connection error|network ?error|failed to fetch|fetch failed/i;

/**
 * Sorts the failure of a model request. Providers only say in words what went
 * wrong, and the harness passes those on.
 *
 * Example:
 * ```ts
 * classifyRequestFailure(new Error("429 Rate limit reached")); // "busy"
 * classifyRequestFailure(new Error("401 Incorrect API key provided")); // "refused"
 * ```
 */
export function classifyRequestFailure(error: unknown): RequestFailure {
  // The message quotes the answer, and a page about API keys or "HTTP 403" says nothing about the provider.
  if (isInvalidAnswer(error)) return "failed";
  if (causes(error).some((item) => (item as { name?: unknown }).name === "AINotConfiguredError")) return "refused";
  if (describes(error, REFUSED) && !describes(error, SHORT_LIMIT)) return "refused";
  if (describes(error, BUSY)) return "busy";
  return describes(error, UNREACHABLE) ? "unreachable" : "failed";
}

/** Whether the model did answer, but not in a usable way. Any other failure is the provider's or the network's. */
export function isInvalidAnswer(error: unknown): boolean {
  return causes(error).some((item) => (item as { code?: unknown }).code === "INVALID_TASK_OUTPUT");
}
