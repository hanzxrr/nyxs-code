import { invoke } from "@/lib/ipc";
import {
  describeGatedSettings,
  isConfigTrusted,
  sha256Hex,
  stableStringify,
  trustConfig,
  type ProjectTrustState,
  type TrustFinding,
} from "@/lib/settingsRuntime";

/**
 * Trust in config a program Nyxs starts would load from the project by itself: the files of an
 * agent CLI that has no folder trust of its own (hooks, MCP servers, plugins that are code), and
 * a worktree's Claude Code config when it isn't its project's. Asked when a turn needs it, with
 * the same dialog as the project's settings (useWorkspace shows the first of `trustAsks`).
 */
export interface TrustAsk {
  trust: ProjectTrustState;
  resolve: (ok: boolean) => void;
}

let asks: readonly TrustAsk[] = [];
const listeners = new Set<() => void>();

function setAsks(next: readonly TrustAsk[]): void {
  asks = next;
  for (const fn of [...listeners]) fn();
}

export const trustAsks = (): readonly TrustAsk[] => asks;

export function subscribeTrustAsks(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const asking = new Map<string, Promise<boolean>>();

/** Asks once per config, however many turns wait for it. False when nothing shows the question
 *  (headless), and for a turn stopped while it waited. */
function ask(trust: ProjectTrustState, signal?: AbortSignal): Promise<boolean> {
  if (!listeners.size || signal?.aborted) return Promise.resolve(false);
  const key = `${trust.workspace}\u0000${trust.digest}`;
  let answer = asking.get(key);
  if (!answer) {
    answer = new Promise<boolean>((resolve) => {
      const entry: TrustAsk = {
        trust,
        resolve: (ok) => {
          setAsks(asks.filter((a) => a !== entry));
          resolve(ok);
        },
      };
      setAsks([...asks, entry]);
    })
      .then(async (ok) => {
        if (ok) await trustConfig(trust.workspace, trust.digest);
        return ok;
      })
      .finally(() => asking.delete(key));
    asking.set(key, answer);
  }
  if (!signal) return answer;
  return Promise.race([answer, new Promise<boolean>((resolve) => signal.addEventListener("abort", () => resolve(false), { once: true }))]);
}

interface CliConfigFile {
  path: string;
  text: string;
}

/** A CLI's own names for what the trust question groups by kind (trustKinds.ts). */
const KNOWN_AS: Record<string, string> = { mcp: "mcpServers", permission: "permissions.allow", permissions: "permissions.allow", plugin: "enabledPlugins" };

/** What a CLI's files turn on, for the question: each setting of a JSON one, the start of any
 *  other. The key ends in the setting's name, as Claude Code's do. */
function findingsOf(files: CliConfigFile[]): TrustFinding[] {
  return files.flatMap(({ path, text }) => {
    try {
      const { $schema: _schema, ...value } = JSON.parse(text) as Record<string, unknown>;
      return Object.entries(value).flatMap(([name, v]) => {
        // Cursor's and OpenCode's server maps read as Nyxs' own does.
        const key = `${path} · ${KNOWN_AS[name] ?? name}`;
        if (name === "mcp" || name === "mcpServers") return describeGatedSettings({ project: { mcpServers: v } }).map((f) => ({ key, detail: f.detail }));
        return [{ key, detail: short(`${name}: ${JSON.stringify(v)}`) }];
      });
    } catch {
      return [{ key: /\/plugins?\//.test(path) ? `${path} · enabledPlugins` : path, detail: short(text) }];
    }
  });
}

const short = (text: string) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > 160 ? `${flat.slice(0, 160)}…` : flat;
};

/** CLIs that load a project's config without asking whether the folder is trusted. */
const UNGUARDED_CLIS: readonly string[] = ["cursor", "opencode"];

/**
 * Whether `cli` may start in `workspace`: it has nothing there that runs commands, or the user
 * trusted it as it is now. `quiet`: a background helper's turn, which never asks.
 */
export async function cliConfigTrusted(
  cli: string,
  workspace: string | null | undefined,
  opts: { quiet?: boolean; signal?: AbortSignal } = {},
): Promise<boolean> {
  if (!workspace || !UNGUARDED_CLIS.includes(cli)) return true;
  const files = await invoke<CliConfigFile[]>("agent_cli_project_config", { workspace, cli });
  const findings = findingsOf(files);
  if (!findings.length) return true;
  const digest = await sha256Hex(stableStringify({ cli, files }));
  if (await isConfigTrusted(workspace, digest)) return true;
  if (opts.quiet) return false;
  return ask({ workspace, digest, status: "untrusted", findings }, opts.signal);
}

// A worktree's config the user kept off isn't asked about again until the app restarts.
const keptOff = new Set<string>();

/** Whether a Claude Code turn in a worktree may load the worktree's own config. */
export async function worktreeConfigAccepted(trust: ProjectTrustState, opts: { quiet?: boolean; signal?: AbortSignal } = {}): Promise<boolean> {
  if (opts.quiet || keptOff.has(trust.digest)) return false;
  const ok = await ask(trust, opts.signal);
  if (!ok && !opts.signal?.aborted) keptOff.add(trust.digest);
  return ok;
}
