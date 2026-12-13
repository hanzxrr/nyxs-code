import { invoke } from "@/lib/ipc";
import { connectorCallbackPage } from "@/lib/oauthPage";

const DEFAULT_WAIT_MS = 300_000;

export interface OAuthOptions {
  scopes?: string[];
  clientId?: string;
  clientSecret?: string;
  /** The keychain account of the secret of a client the user registered, instead of `clientSecret`. */
  clientSecretAccount?: string;
  /** The loopback port the service registered as the callback; any free port when not given. */
  callbackPort?: number;
  /** How long to wait for the browser to come back; `DEFAULT_WAIT_MS` when not given. */
  waitMs?: number;
  /** The connector's logo and colour, for the page the browser shows when it comes back. */
  logo?: string;
  color?: string;
  /** Calls the sign-in off: the user cancelled, or started another one. */
  signal?: AbortSignal;
  /** Called once the sign-in page is open in the browser (the button's spinner ends there). */
  onOpened?: () => void;
}

/** The error a sign-in called off with `signal` ends with: nothing to tell the user. */
export class OAuthCancelledError extends Error {
  constructor() {
    super("The sign-in was cancelled");
    this.name = "OAuthCancelledError";
  }
}

/**
 * Signs connector `id` in to the MCP server at `mcpUrl` in the browser. All of it happens in Rust
 * (src-tauri/src/connectors/sign_in.rs), which keeps the tokens: this resolves once they're saved
 * and never sees them.
 */
export async function runMcpOAuth(id: string, mcpUrl: string, connectorName: string, opts: OAuthOptions = {}): Promise<void> {
  const { signal } = opts;
  if (signal?.aborted) throw new OAuthCancelledError();
  const flow = crypto.randomUUID();
  // A closed browser tab never comes back: calling the sign-in off stops the wait at once.
  const cancel = () => void invoke("connector_sign_in_cancel", { flow }).catch(() => undefined);
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    await invoke("connector_sign_in_start", {
      signIn: {
        flow,
        url: mcpUrl,
        name: connectorName,
        scopes: opts.scopes,
        callbackPort: opts.callbackPort,
        clientId: opts.clientId,
        clientSecret: opts.clientSecret,
        clientSecretAccount: opts.clientSecretAccount,
      },
    });
    opts.onOpened?.();
    const page = await connectorCallbackPage(connectorName, { logo: opts.logo, color: opts.color });
    await invoke("connector_sign_in_finish", { flow, id, waitMs: opts.waitMs ?? DEFAULT_WAIT_MS, page });
  } catch (e) {
    throw signal?.aborted ? new OAuthCancelledError() : e;
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
}
