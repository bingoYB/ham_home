import type { AIEndpoint, BookmarkOrganizeMode } from "@/types";
import { isLocalEndpoint } from "./ai-endpoints";

/** How a list of bookmarks is cut into requests. */
export interface BatchPlan {
  /** Bookmarks in one request. */
  batchSize: number;
  /** The most requests at once. */
  concurrency: number;
  /** How many of them to start with. */
  start: number;
  /** Characters of page text sent along with a bookmark. */
  excerptLength: number;
  /** The most categories and tags of the library offered with a request. */
  categoryLimit: number;
  tagLimit: number;
  /** The most tokens of an answer. Not set where the provider's own limit will do. */
  maxTokens?: number;
  requestTimeoutMs: number;
}

export interface BatchPlanInput {
  endpoint: Pick<AIEndpoint, "provider" | "baseUrl">;
  smallModelMode: boolean;
  mode: BookmarkOrganizeMode;
  /** How many bookmarks there are in all. */
  count: number;
}

/**
 * Writing the answers takes most of the time, so what makes a batch fast is
 * several requests at once. Asking about several bookmarks per request adds a
 * little to that, and saves the tokens of the list of categories and requests
 * at providers that count those. More than a few bookmarks per request would
 * only make the first results late, and a short list is spread over all the
 * requests that may run at once.
 *
 * A local server answers one request after the other and often has a short
 * context window: it gets fewer and smaller requests, and a limit on the
 * answer, because nothing else stops a model that repeats itself. Small models
 * do best with one short question at a time.
 *
 * Example:
 * ```ts
 * planBatches({ endpoint, smallModelMode: false, mode: "all", count: 200 }).batchSize; // 4
 * ```
 */
export function planBatches({ endpoint, smallModelMode, mode, count }: BatchPlanInput): BatchPlan {
  const local = isLocalEndpoint(endpoint);
  const spread = (batchSize: number, requests: number) => Math.max(1, Math.min(batchSize, Math.ceil(count / requests)));
  const cloudRequests = { start: 6, concurrency: 8 };
  if (smallModelMode) {
    return {
      batchSize: 1,
      ...(local ? { start: 1, concurrency: 1 } : cloudRequests),
      excerptLength: 800,
      categoryLimit: 20,
      tagLimit: 12,
      requestTimeoutMs: 120_000,
    };
  }
  // Somebody who has a single bookmark analyzed again wants a better answer, and more text costs one request little.
  const excerptLength = count === 1 ? 4_000 : mode === "all" ? 1_200 : 400;
  return local
    ? {
        batchSize: spread(mode === "all" ? 2 : 6, 2),
        start: 2,
        concurrency: 2,
        excerptLength: count === 1 ? 2_000 : Math.min(excerptLength, 800),
        categoryLimit: 80,
        tagLimit: 30,
        maxTokens: 2_400,
        requestTimeoutMs: 300_000,
      }
    : {
        batchSize: spread(mode === "all" ? 4 : 12, cloudRequests.start),
        ...cloudRequests,
        excerptLength,
        categoryLimit: 150,
        tagLimit: 40,
        requestTimeoutMs: 120_000,
      };
}
