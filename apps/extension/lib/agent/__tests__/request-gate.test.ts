import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequestGate, type RequestGateOptions } from "../request-gate";

/** The kind of failure is the message of the error. */
const classify: RequestGateOptions["classify"] = (error) => (error as Error).message as ReturnType<RequestGateOptions["classify"]>;
const fail = (kind: ReturnType<RequestGateOptions["classify"]>) => async () => { throw new Error(kind); };

/** Jobs that end when they are told to. */
function createJobs() {
  const open: Array<{ resolve: (value: string) => void; reject: (error: Error) => void }> = [];
  return { open, job: () => new Promise<string>((resolve, reject) => open.push({ resolve, reject })) };
}

describe("createRequestGate", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const settle = () => vi.advanceTimersByTimeAsync(0);

  it("runs no more jobs at once than allowed", async () => {
    const { open, job } = createJobs();
    const gate = createRequestGate({ concurrency: 2, classify });
    const results = Promise.all([gate.run(job), gate.run(job), gate.run(job)]);
    await settle();
    expect(open).toHaveLength(2);

    open[0].resolve("a");
    await settle();
    expect(open).toHaveLength(3);
    open[1].resolve("b");
    open[2].resolve("c");
    await expect(results).resolves.toEqual(["a", "b", "c"]);
  });

  it("starts slowly when asked to, and lets urgent jobs go first", async () => {
    const { open, job } = createJobs();
    const order: string[] = [];
    const named = (name: string) => () => { order.push(name); return job(); };
    const gate = createRequestGate({ concurrency: 3, start: 1, classify });
    void gate.run(named("first"));
    void gate.run(named("second"));
    void gate.run(named("third"));
    void gate.run(named("urgent"), { urgent: true });
    await settle();
    expect(order).toEqual(["first"]);

    open[0].resolve("done");
    await settle();
    expect(order).toEqual(["first", "urgent", "second"]);
  });

  it("waits when the provider is busy, sends the request again and goes on with fewer", async () => {
    const { open, job } = createJobs();
    const gate = createRequestGate({ concurrency: 4, classify, pausesMs: [1_000] });
    const first = gate.run(job);
    const others = Array.from({ length: 5 }, () => gate.run(job));
    await settle();
    expect(open).toHaveLength(4);

    open[0].reject(new Error("busy"));
    open[1].resolve("ok");
    await vi.advanceTimersByTimeAsync(999);
    expect(open).toHaveLength(4);
    open[2].resolve("ok");
    open[3].resolve("ok");
    await vi.advanceTimersByTimeAsync(1);
    expect(open).toHaveLength(6);

    open.slice(4).forEach(({ resolve }) => resolve("ok"));
    await settle();
    open.slice(6).forEach(({ resolve }) => resolve("ok"));
    await expect(Promise.all([first, ...others])).resolves.toEqual(Array(6).fill("ok"));
  });

  it("gives up on all jobs when the provider stays busy", async () => {
    const job = vi.fn(fail("busy"));
    const gate = createRequestGate({ concurrency: 1, classify, pausesMs: [1_000, 2_000] });
    const results = Promise.allSettled([gate.run(job), gate.run(job)]);
    await vi.advanceTimersByTimeAsync(3_000);
    expect((await results).map(({ status }) => status)).toEqual(["rejected", "rejected"]);
    expect(job).toHaveBeenCalledTimes(3);
  });

  it("does not repeat one request for ever while the others succeed", async () => {
    const slow = vi.fn(fail("busy"));
    const gate = createRequestGate({ concurrency: 1, classify, pausesMs: [10, 10] });
    const first = expect(gate.run(slow)).rejects.toThrow("busy");
    for (let n = 0; n < 5; n++) void gate.run(async () => "ok");
    await vi.advanceTimersByTimeAsync(1_000);
    await first;
    expect(slow).toHaveBeenCalledTimes(3);
    await expect(gate.run(async () => "ok")).resolves.toBe("ok");
  });

  it("stops at once when no request can work", async () => {
    const later = vi.fn(async () => "never");
    const gate = createRequestGate({ concurrency: 1, classify });
    const results = await Promise.allSettled([gate.run(fail("refused")), gate.run(later)]);
    expect(results.map(({ status }) => status)).toEqual(["rejected", "rejected"]);
    expect(later).not.toHaveBeenCalled();
  });

  it("stops after a few failures when nothing has worked yet", async () => {
    const job = vi.fn(fail("unreachable"));
    const gate = createRequestGate({ concurrency: 1, classify });
    await Promise.allSettled(Array.from({ length: 20 }, () => gate.run(job)));
    expect(job).toHaveBeenCalledTimes(5);
  });

  it("goes on after single failures once a request has worked", async () => {
    const gate = createRequestGate({ concurrency: 1, classify });
    await gate.run(async () => "ok");
    await Promise.allSettled(Array.from({ length: 8 }, () => gate.run(fail("failed"))));
    await expect(gate.run(async () => "ok")).resolves.toBe("ok");
  });

  it("stops waiting when it is cancelled", async () => {
    const controller = new AbortController();
    const gate = createRequestGate({ concurrency: 1, classify, signal: controller.signal, pausesMs: [60_000] });
    const waiting = expect(gate.run(fail("busy"))).rejects.toMatchObject({ name: "AbortError" });
    await settle();
    controller.abort();
    await waiting;
    await expect(gate.run(async () => "never")).rejects.toMatchObject({ name: "AbortError" });
  });
});
