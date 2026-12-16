// What the app needs of the model clients before the agent has loaded (src/lib/agentLoader.ts):
// the fetch they use, the missing-key error the composer shows, and warming the model list.
// modelClient.ts re-exports these, so the agent's code finds them where it always did.
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import type { ProviderId } from "./models";
import { modelFetch } from "./modelFetch";
import { ensureModelRegistry } from "./modelRegistry";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
export const httpFetch = isTauri ? (tauriFetch as unknown as typeof fetch) : undefined;
/** The fetch of model calls: one HTTP client kept open in Rust, so a turn's steps reuse its
 *  connection instead of paying DNS, TCP and TLS each time. */
export const modelHttpFetch = isTauri ? modelFetch : undefined;

export class MissingKeyError extends Error {
  providerName: string;
  providerId?: ProviderId;
  /** What the provider itself said (a CLI not signed in), shown instead of "missing API key". */
  detail?: string;
  constructor(providerName: string, opts: { providerId?: ProviderId; detail?: string } = {}) {
    super(opts.detail ?? `Missing API key for ${providerName}`);
    this.name = "MissingKeyError";
    this.providerName = providerName;
    this.providerId = opts.providerId;
    this.detail = opts.detail;
  }
}

export function warmModelRegistry(): Promise<void> {
  return ensureModelRegistry((httpFetch ?? globalThis.fetch) as typeof fetch);
}
