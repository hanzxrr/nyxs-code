import { invoke } from "@/lib/ipc";
import { hasCommandRules } from "./agentRules";
import { isRemotePath } from "./remote";

/**
 * Codex CLI runs sandboxed commands, and all of them in skip mode, without asking. The user's deny
 * rules reach it through a hook before each command (`--nyxs-command-check`, command_gate.rs),
 * given on its command line: for that run only, nothing is written to the user's ~/.codex.
 *
 * Codex skips a hook until it's trusted, by a fingerprint it works out itself and tells in
 * `hooks/list`. Nyxs trusts its own hook the same way, for the run, and never anyone else's.
 */
interface Trust {
  line: string;
  key: string;
  hash: string;
}

type Json = Record<string, unknown>;
const TRUST_KEY = "nyxs.codexHookTrust.v1";
let known: Trust | null = null;

function savedTrust(line: string): Trust | null {
  if (!known) {
    try {
      known = JSON.parse(localStorage.getItem(TRUST_KEY) ?? "null") as Trust | null;
    } catch {
      known = null;
    }
  }
  return known?.line === line ? known : null;
}

/** The check's command line for a folder whose rules name commands; null when none is needed, or
 *  Codex runs on another machine, where Nyxs' executable isn't. */
export async function codexCheckLine(folder: string | null | undefined): Promise<string | null> {
  if (!folder || isRemotePath(folder) || !hasCommandRules(folder)) return null;
  return (await invoke<string | null>("agent_command_check_line", { workspace: folder }).catch(() => null)) ?? null;
}

/** Codex's arguments for the hook. A JSON string is a TOML one too. */
export function codexHookArgs(line: string): string[] {
  const hook = `hooks.PreToolUse=[{matcher="^Bash$",hooks=[{type="command",command=${JSON.stringify(line)},timeout=30}]}]`;
  const trust = savedTrust(line);
  return ["-c", hook, ...(trust ? ["-c", `hooks.state={${JSON.stringify(trust.key)}={trusted_hash=${JSON.stringify(trust.hash)}}}`] : [])];
}

/** Whether the Codex just started will run the hook. "again" when it only now told how to trust
 *  it: started once more, it will. */
export function codexHookReady(line: string, listed: Json | null): "yes" | "again" | "no" {
  const folders = (Array.isArray(listed?.data) ? listed.data : []) as Json[];
  const hook = folders.flatMap((d) => (Array.isArray(d.hooks) ? (d.hooks as Json[]) : [])).find((h) => h.source === "sessionFlags" && h.command === line);
  if (!hook) return "no";
  if (hook.trustStatus === "trusted") return hook.enabled === false ? "no" : "yes";
  const [key, hash] = [hook.key, hook.currentHash];
  if (typeof key !== "string" || typeof hash !== "string" || savedTrust(line)?.hash === hash) return "no";
  known = { line, key, hash };
  localStorage.setItem(TRUST_KEY, JSON.stringify(known));
  return "again";
}
