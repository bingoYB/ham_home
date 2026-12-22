import type { RequestFailure } from "./errors";

/** How long to wait each time the provider is too busy. A success starts the list again. */
const PAUSES_MS = [5_000, 15_000, 30_000];
/** Requests that may fail before the first one succeeds. A wrong setting makes every request fail. */
const MAX_EARLY_FAILURES = 5;
/** After the provider was too busy, the limit grows this many times slower than at the start. */
const CAREFUL = 5;

export interface RequestGateOptions {
  /** The most requests at once. */
  concurrency: number;
  /** How many of them to start with. The limit grows while requests succeed. Default: all. */
  start?: number;
  /** What a failure says about later requests. */
  classify: (error: unknown) => RequestFailure;
  signal?: AbortSignal;
  pausesMs?: readonly number[];
}

export interface RequestGate {
  /**
   * Runs `job` once there is room for it, and again after a pause when the
   * provider was too busy. An `urgent` job goes ahead of the waiting ones.
   */
  run<T>(job: () => Promise<T>, options?: { urgent?: boolean }): Promise<T>;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", abort, { once: true });
  });
}

/**
 * Decides when the requests of a batch are sent. When the provider is too
 * busy, everything waits, half as many requests go on, and those that were
 * refused are sent again first. When no request can work any more (a wrong
 * key, or a provider that stays busy through every pause), the jobs that are
 * left fail at once with the same error, without being sent.
 *
 * Example:
 * ```ts
 * const gate = createRequestGate({ concurrency: 4, classify: classifyRequestFailure, signal });
 * const answers = await Promise.all(batches.map((batch) => gate.run(() => ask(batch))));
 * ```
 */
export function createRequestGate(options: RequestGateOptions): RequestGate {
  const { concurrency, classify, signal, pausesMs = PAUSES_MS } = options;
  const waiting: Array<() => void> = [];
  let limit = Math.min(options.start ?? concurrency, concurrency);
  let active = 0;
  let successes = 0;
  let successesToGrow = 1;
  let answered = false;
  let earlyFailures = 0;
  let pausesUsed = 0;
  let resumeAt = 0;
  let givenUp: { error: unknown } | undefined;

  function fill(): void {
    while (active < limit && waiting.length > 0) {
      active++;
      waiting.shift()?.();
    }
  }

  function enter(first: boolean): Promise<void> {
    return new Promise((resolve) => {
      if (first) waiting.unshift(resolve);
      else waiting.push(resolve);
      fill();
    });
  }

  function onSuccess(): void {
    answered = true;
    pausesUsed = 0;
    if (limit < concurrency && ++successes >= limit * successesToGrow) {
      limit++;
      successes = 0;
    }
  }

  /** Starts a pause, or joins the one another request started. False when none is left. */
  function pause(): boolean {
    if (Date.now() < resumeAt) return true;
    if (pausesUsed >= pausesMs.length) return false;
    resumeAt = Date.now() + pausesMs[pausesUsed++];
    limit = Math.max(1, Math.floor(limit / 2));
    successes = 0;
    successesToGrow = CAREFUL;
    return true;
  }

  /** Whether to send the request again. Gives up on all requests when none can work. */
  function onFailure(error: unknown, attempt: number): boolean {
    const failure = classify(error);
    // A provider that has not answered once is more likely off or misspelled than busy.
    if (failure === "busy" || (failure === "unreachable" && answered)) {
      if (!pause()) givenUp ??= { error };
      // One request can fail this way again and again while the others work, for example when it is too large.
      else return attempt < pausesMs.length;
    } else if (failure === "refused" || (!answered && ++earlyFailures >= MAX_EARLY_FAILURES)) {
      givenUp ??= { error };
    }
    return false;
  }

  return {
    async run(job, { urgent = false } = {}) {
      for (let attempt = 0; ; attempt++) {
        await enter(urgent || attempt > 0);
        try {
          signal?.throwIfAborted();
          const rest = resumeAt - Date.now();
          if (rest > 0) await sleep(rest, signal);
          if (givenUp) throw givenUp.error;
          const result = await job();
          onSuccess();
          return result;
        } catch (error) {
          signal?.throwIfAborted();
          if (givenUp || !onFailure(error, attempt)) throw error;
        } finally {
          active--;
          fill();
        }
      }
    },
  };
}
