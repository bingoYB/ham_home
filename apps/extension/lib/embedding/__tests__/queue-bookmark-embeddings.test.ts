import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getBookmarks: vi.fn(),
  getEmbeddingConfig: vi.fn(),
  client: { loadConfig: vi.fn(), isEnabled: vi.fn() },
  queue: { addBookmarks: vi.fn(), getStatus: vi.fn(), start: vi.fn() },
}));
vi.mock("@/lib/storage", () => ({
  bookmarkStorage: { getBookmarks: mocks.getBookmarks },
  configStorage: { getEmbeddingConfig: mocks.getEmbeddingConfig },
}));
vi.mock("../embedding-client", () => ({ embeddingClient: mocks.client }));
vi.mock("../embedding-queue", () => ({ embeddingQueue: mocks.queue }));

import { queueBookmarkEmbeddings } from "../queue-bookmark-embeddings";

describe("queueBookmarkEmbeddings", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getEmbeddingConfig.mockResolvedValue({ enabled: true });
    mocks.client.isEnabled.mockReturnValue(true);
    mocks.queue.getStatus.mockReturnValue({ isProcessing: false });
    mocks.queue.start.mockResolvedValue(undefined);
    mocks.getBookmarks.mockResolvedValue(["a", "b", "c"].map((id) => ({ id })));
  });

  it("reads the library once, however many bookmarks there are to queue", async () => {
    await queueBookmarkEmbeddings(["c", "a", "deleted"], { waitForCompletion: true });
    expect(mocks.getBookmarks).toHaveBeenCalledTimes(1);
    expect(mocks.queue.addBookmarks).toHaveBeenCalledWith([{ id: "a" }, { id: "c" }]);
    expect(mocks.queue.start).toHaveBeenCalledTimes(1);
  });

  it("joins a queue that is running already", async () => {
    mocks.queue.getStatus.mockReturnValue({ isProcessing: true });
    await queueBookmarkEmbeddings(["a"]);
    expect(mocks.queue.addBookmarks).toHaveBeenCalled();
    expect(mocks.queue.start).not.toHaveBeenCalled();
  });

  it("does nothing while semantic search is off", async () => {
    mocks.getEmbeddingConfig.mockResolvedValue({ enabled: false });
    await queueBookmarkEmbeddings(["a"]);
    expect(mocks.getBookmarks).not.toHaveBeenCalled();
  });
});
