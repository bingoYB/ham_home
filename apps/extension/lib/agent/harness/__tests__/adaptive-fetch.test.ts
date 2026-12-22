import { describe, expect, it, vi } from "vitest";
import { createAdaptiveFetch } from "../adaptive-fetch";

type Body = Record<string, unknown>;

/** A provider that refuses bodies for which `refuse` returns a reason. */
function createProvider(refuse: (body: Body) => string | undefined) {
  const bodies: Body[] = [];
  const send = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(init?.body as string) as Body;
    bodies.push(body);
    const reason = refuse(body);
    return new Response(JSON.stringify(reason ? { error: { message: reason } } : { ok: true }), {
      status: reason ? 400 : 200,
    });
  });
  return { bodies, send };
}

const post = (body: Body): RequestInit => ({ method: "POST", body: JSON.stringify(body) });
let models = 0;
/** A model no other test has taught anything about. */
const newModel = () => `https://provider.test model-${++models}`;

describe("createAdaptiveFetch", () => {
  it("adds the first choice and leaves the rest of the request alone", async () => {
    const { bodies, send } = createProvider(() => undefined);
    const adaptive = createAdaptiveFetch(newModel(), { choices: [{ thinking: { type: "disabled" } }] }, send);

    const response = await adaptive("https://provider.test", post({ model: "m", temperature: 0.3 }));

    expect(response.status).toBe(200);
    expect(bodies).toEqual([{ model: "m", temperature: 0.3, thinking: { type: "disabled" } }]);
  });

  it("goes through the efforts until one is taken, and starts there next time", async () => {
    const { bodies, send } = createProvider((body) =>
      body.reasoning_effort === "low" ? undefined : "Unsupported value for 'reasoning_effort'",
    );
    const model = newModel();
    const efforts = ["none", "minimal", "low"].map((effort) => ({ reasoning_effort: effort }));

    await createAdaptiveFetch(model, { choices: efforts }, send)("https://provider.test", post({ model: "m" }));
    expect(bodies.map((body) => body.reasoning_effort)).toEqual(["none", "minimal", "low"]);

    await createAdaptiveFetch(model, { choices: efforts }, send)("https://provider.test", post({ model: "m" }));
    expect(bodies.map((body) => body.reasoning_effort)).toEqual(["none", "minimal", "low", "low"]);
  });

  it("drops the temperature for a model that refuses it, also for requests without choices", async () => {
    const { bodies, send } = createProvider((body) =>
      "temperature" in body ? "`temperature` is not supported for this model" : undefined,
    );
    const model = newModel();

    const first = await createAdaptiveFetch(model, { choices: [{ reasoning_effort: "low" }] }, send)(
      "https://provider.test",
      post({ model: "m", temperature: 0.3 }),
    );
    const second = await createAdaptiveFetch(model, {}, send)("https://provider.test", post({ model: "m", temperature: 0.2 }));

    expect([first.status, second.status]).toEqual([200, 200]);
    expect(bodies).toEqual([
      { model: "m", temperature: 0.3, reasoning_effort: "low" },
      { model: "m", reasoning_effort: "low" },
      { model: "m" },
    ]);
  });

  it("returns the provider's answer to a request that is wrong in another way", async () => {
    const { bodies, send } = createProvider(() => "The prompt is too long");
    const model = newModel();
    const adaptive = createAdaptiveFetch(model, { choices: [{ reasoning_effort: "none" }, { reasoning_effort: "low" }] }, send);

    const response = await adaptive("https://provider.test", post({ model: "m" }));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: { message: "The prompt is too long" } });
    expect(bodies).toEqual([{ model: "m", reasoning_effort: "none" }, { model: "m" }]);

    // Nothing was learned about the model from it.
    await adaptive("https://provider.test", post({ model: "m" }));
    expect(bodies[2]).toEqual({ model: "m", reasoning_effort: "none" });
  });

  it("does not repeat a request that failed for another reason than its content", async () => {
    const send = vi.fn(async () => new Response("busy", { status: 429 }));
    const response = await createAdaptiveFetch(newModel(), { choices: [{ reasoning_effort: "none" }] }, send)(
      "https://provider.test",
      post({ model: "m" }),
    );
    expect(response.status).toBe(429);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("sends the token limit under the name other servers than OpenAI's know", async () => {
    const { bodies, send } = createProvider(() => undefined);

    await createAdaptiveFetch(newModel(), { classicTokenLimit: true }, send)(
      "https://provider.test",
      post({ model: "m", max_completion_tokens: 96 }),
    );
    await createAdaptiveFetch(newModel(), {}, send)("https://provider.test", post({ model: "m", max_completion_tokens: 4096 }));

    expect(bodies).toEqual([{ model: "m", max_tokens: 96 }, { model: "m", max_completion_tokens: 4096 }]);
  });

  it("goes back to the new name for a model that insists on it", async () => {
    const { bodies, send } = createProvider((body) =>
      "max_tokens" in body ? "Unsupported parameter: 'max_tokens'. Use 'max_completion_tokens' instead." : undefined,
    );
    const adaptive = createAdaptiveFetch(newModel(), { classicTokenLimit: true }, send);

    await adaptive("https://provider.test", post({ model: "m", max_completion_tokens: 96 }));
    await adaptive("https://provider.test", post({ model: "m", max_completion_tokens: 96 }));

    expect(bodies).toEqual([
      { model: "m", max_tokens: 96 },
      { model: "m", max_completion_tokens: 96 },
      { model: "m", max_completion_tokens: 96 },
    ]);
  });
});
