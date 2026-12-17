import { isAutoApprovableReadOnly } from "./bashSafety";
import { keepsShellChange, shadowDiff, shadowSnapshot, type ShadowDiff, type ShadowSnapshot, type ShellChange } from "./shellChanges";

/** Tools that run a command, by the name a CLI agent gives them (Claude Code's own, or the Nyxs
 *  name `agentCli` maps another CLI's tool to). */
const SHELL_TOOLS = new Set(["Bash", "PowerShell"]);

export interface CliShellWatchDeps {
  snapshot: ShadowSnapshot;
  diff: ShadowDiff;
  now: () => number;
}

export interface CliShellWatch {
  /** A tool call began; `input` may still be empty (Claude Code names the tool before writing its
   *  input), so the snapshot before it is taken as early as possible. */
  start: (id: string, name: string, input?: Record<string, unknown>) => void;
  /** The call's whole input is known: a read-only or background command records nothing. */
  input: (id: string, input: Record<string, unknown>) => void;
  /** The CLI asks permission for the call: until it is allowed, what changes isn't the command's
   *  (the user may be editing in another program), so the snapshot taken so far is dropped. With
   *  `mayHaveRun` (Codex asks again for a command its sandbox stopped halfway), what changed up
   *  to now is recorded first. */
  asking: (id: string, name: string, mayHaveRun?: boolean) => void;
  /** The permission was granted: resolves once the snapshot before the command is taken, which
   *  the CLI is answered after. One that is denied never gets here and records nothing. */
  allowed: (id: string, input: Record<string, unknown>) => Promise<void>;
  /** The call ended: what changed since its snapshot is recorded. */
  end: (id: string) => void;
  /** The turn ended: calls still open are settled as they are, and their changes recorded. */
  finish: () => Promise<void>;
}

/** Records the files a CLI agent's commands change (Claude Code, Codex, ACP agents…), the way
 *  `trackShellChanges` does for Nyxs' own Bash tool: a shadow snapshot before each command and one
 *  after, so a rewind can put back what a script wrote, not only what the edit tools did.
 *  Background commands are left out: the CLI answers at once and their changes come later. */
export function createCliShellWatch(
  workspace: string,
  record: (change: ShellChange) => void,
  deps: Partial<CliShellWatchDeps> = {},
): CliShellWatch {
  const { snapshot = shadowSnapshot, diff = shadowDiff, now = Date.now } = deps;
  const open = new Map<string, Promise<{ tree: string; startedAt: number } | undefined>>();
  // Ids already settled or dropped, so a late start (a permission asked after the result) or a
  // second tool_use line of the same call doesn't open it again.
  const closed = new Set<string>();
  // Ids whose permission was asked and not granted (yet).
  const waiting = new Set<string>();
  const settling = new Set<Promise<void>>();

  const skip = (input: Record<string, unknown>) =>
    input.run_in_background === true || (typeof input.command === "string" && isAutoApprovableReadOnly(input.command));

  const settle = async (launched: Promise<{ tree: string; startedAt: number } | undefined>) => {
    const launch = await launched;
    if (!launch) return;
    const after = await snapshot(workspace);
    const endedAt = now();
    if (!after || after === launch.tree) return;
    const files = await diff(workspace, launch.tree, after);
    if (keepsShellChange(files)) record({ before: launch.tree, after, files, startedAt: launch.startedAt, endedAt });
  };

  const take = (id: string) => {
    const startedAt = now();
    const launched = snapshot(workspace)
      .then((tree) => (tree ? { tree, startedAt } : undefined))
      .catch(() => undefined);
    open.set(id, launched);
    return launched;
  };
  const close = (launched: Promise<{ tree: string; startedAt: number } | undefined>) => {
    const p: Promise<void> = settle(launched)
      .catch(() => {})
      .finally(() => settling.delete(p));
    settling.add(p);
  };

  return {
    start(id, name, input = {}) {
      if (!id || !SHELL_TOOLS.has(name) || open.has(id) || closed.has(id) || waiting.has(id) || skip(input)) return;
      void take(id);
    },
    input(id, input) {
      if (!open.has(id) || !skip(input)) return;
      open.delete(id);
      closed.add(id);
    },
    asking(id, name, mayHaveRun = false) {
      const launched = open.get(id);
      if (!id || closed.has(id) || (!launched && !SHELL_TOOLS.has(name))) return;
      open.delete(id);
      waiting.add(id);
      if (launched && mayHaveRun) close(launched);
    },
    async allowed(id, input) {
      if (!waiting.delete(id) || closed.has(id)) return;
      if (skip(input)) closed.add(id);
      else await take(id);
    },
    end(id) {
      const launched = open.get(id);
      if (!launched) return;
      open.delete(id);
      closed.add(id);
      close(launched);
    },
    async finish() {
      for (const id of [...open.keys()]) this.end(id);
      await Promise.all([...settling]);
    },
  };
}
