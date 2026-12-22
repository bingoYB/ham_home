import { describe, expect, it } from "vitest";
import { planBatches } from "../batch-plan";

const cloud = { provider: "openai" as const, baseUrl: "https://api.openai.com/v1" };
const local = { provider: "ollama" as const, baseUrl: "http://localhost:11434/v1" };
const plan = (changes: Partial<Parameters<typeof planBatches>[0]> = {}) =>
  planBatches({ endpoint: cloud, smallModelMode: false, mode: "all", count: 500, ...changes });

describe("planBatches", () => {
  it("sends several bookmarks per request and several requests at once to a cloud model", () => {
    expect(plan()).toMatchObject({ batchSize: 4, start: 6, concurrency: 8 });
    expect(plan({ mode: "category" }).batchSize).toBe(12);
    // The provider's own limit is enough, and a thinking model may need all of it.
    expect(plan().maxTokens).toBeUndefined();
  });

  it("spreads a short list over the requests that may run at once", () => {
    expect(plan({ count: 1 }).batchSize).toBe(1);
    expect(plan({ count: 10 }).batchSize).toBe(2);
    expect(plan({ mode: "tags", count: 20 }).batchSize).toBe(4);
  });

  it("goes easy on a local server and limits its answers", () => {
    expect(plan({ endpoint: local })).toMatchObject({ batchSize: 2, concurrency: 2, maxTokens: 2_400 });
    expect(plan({ endpoint: { provider: "custom", baseUrl: "http://192.168.1.5:8080/v1" } }).concurrency).toBe(2);
  });

  it("asks a small model about one bookmark at a time", () => {
    expect(plan({ endpoint: local, smallModelMode: true })).toMatchObject({ batchSize: 1, concurrency: 1 });
    expect(plan({ smallModelMode: true })).toMatchObject({ batchSize: 1, concurrency: 8 });
  });
});
