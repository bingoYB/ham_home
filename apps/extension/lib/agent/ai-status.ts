/**
 * Whether AI features can run on this device. The background keeps it current
 * from the harness (default model, and a key for providers that need one), so
 * pages and content scripts can check it with one storage read, without
 * connecting to the harness.
 */
export interface AIStatus {
  configured: boolean;
  providerId?: string;
  modelId?: string;
  /** The address the harness sends the default model's requests to. */
  endpoint?: string;
}

const aiStatusItem = storage.defineItem<AIStatus>("local:aiStatus", {
  fallback: { configured: false },
});

/**
 * Example:
 * ```ts
 * if (!(await isAIConfigured())) showSetupHint();
 * ```
 */
export async function isAIConfigured(): Promise<boolean> {
  return (await aiStatusItem.getValue()).configured;
}

export function getAIStatus(): Promise<AIStatus> {
  return aiStatusItem.getValue();
}

/** Written by the background only. */
export async function setAIStatus(status: AIStatus): Promise<void> {
  await aiStatusItem.setValue(status);
}

export function watchAIStatus(callback: (status: AIStatus) => void): () => void {
  return aiStatusItem.watch((value) => callback(value ?? { configured: false }));
}
