import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { getAgentCliStatus } from "./agentCli";
import { claudeCodeNeedsUpdate } from "./claudeCodeCli";
import { invoke } from "./ipc";

// Codex only learns of new models (GPT-6.2, 6.3…) from a newer CLI, and it never updated itself
// in the processes Nyxs starts: the model list stayed on whatever version was installed.

const CODEX_REGISTRY_URL = "https://registry.npmjs.org/@openai/codex/latest";
const UPDATE_CHECK_MS = 3 * 60 * 60 * 1000;
const RETRY_UPDATE_MS = 10 * 60 * 1000;
const FIRST_CHECK_MS = 15_000;

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const httpFetch: typeof fetch = (input, init) => (isTauri ? (tauriFetch as unknown as typeof fetch) : fetch)(input, init);

/** The newest Codex CLI published: npm's version is the one its official installer installs too. */
export async function fetchCodexLatestVersion(): Promise<string> {
  const res = await httpFetch(CODEX_REGISTRY_URL);
  if (!res.ok) throw new Error(`npm respondió ${res.status}`);
  const body = (await res.json()) as { version?: string };
  if (!body.version) throw new Error("npm no devolvió una versión");
  return body.version;
}

let updateRun: Promise<boolean> | null = null;
/** The last check found an update but held it back for a running turn. */
let updateDeferred = false;

/** Updates Codex when a newer version is out. Skipped while a turn runs, since the update
 *  replaces the binary that turn is using; it is tried again later. */
export function autoUpdateCodex(): Promise<boolean> {
  updateRun ??= (async () => {
    updateDeferred = false;
    try {
      const status = await getAgentCliStatus("codex");
      if (!status.installed) return false;
      const latest = await fetchCodexLatestVersion();
      if (!claudeCodeNeedsUpdate(status.version, latest)) return false;
      // Loaded on demand, as agentCli does: the driver is only needed once there is an update.
      const { codexTurnsRunning } = await import("./codexCli");
      if (codexTurnsRunning() > 0) {
        updateDeferred = true;
        return false;
      }
      await invoke<string>("agent_cli_update", { cli: "codex" });
      const after = await getAgentCliStatus("codex");
      return after.version !== status.version;
    } catch {
      return false;
    } finally {
      updateRun = null;
    }
  })();
  return updateRun;
}

/** While Codex is connected: keeps the CLI current and calls `onUpdated` after each update,
 *  so its model list is read again. */
export function startCodexMaintenance(onUpdated: () => void): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const schedule = (ms: number) => {
    timer = setTimeout(() => {
      void autoUpdateCodex().then((updated) => {
        if (stopped) return;
        if (updated) onUpdated();
        schedule(updateDeferred ? RETRY_UPDATE_MS : UPDATE_CHECK_MS);
      });
    }, ms);
  };
  schedule(FIRST_CHECK_MS);
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}
