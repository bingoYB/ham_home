import type { HarnessClient } from "@pi-web-harness/client";
import { connectExtensionClient } from "@pi-web-harness/adapter-webextension/client";
import { connectContentClient } from "@pi-web-harness/adapter-webextension/content";
import { isContentScriptContext } from "@/utils/browser-api";

let backgroundClient: HarnessClient | undefined;
let connectedClient: (HarnessClient & { disconnect(): void }) | undefined;

/**
 * Called once in the background with the host's own client, so code running
 * there talks to the host without a port.
 */
export function setBackgroundAgentClient(client: HarnessClient): void {
  backgroundClient = client;
}

/**
 * The harness client for the current context: the host's own client in the
 * background, a port client in an extension page, and a content-script
 * client in a web page (which the background refuses provider and key
 * changes). One client per page, connected on first use.
 *
 * Example:
 * ```ts
 * const { output } = await getAgentClient().tasks.run(translateTask, { text, targetLang: "en" });
 * ```
 */
export function getAgentClient(): HarnessClient {
  if (backgroundClient) return backgroundClient;
  connectedClient ??= isContentScriptContext()
    ? connectContentClient()
    : connectExtensionClient();
  return connectedClient;
}
