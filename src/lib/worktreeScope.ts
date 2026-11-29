import type { PermissionGate } from "@/tools/gate";
import { isInside, joinPath, normalizePath } from "@/tools/paths";
import { violatesReadOnly } from "@/lib/bashSafety";
import { WRITE_TOOLS } from "@/lib/projects/threadScope";

/** A session that works in its own git worktree, and the project's main copy it came from. */
export interface WorktreeScope {
  main: string;
  worktree: string;
  /** Not made yet: it's made on the session's first write (`withWorktreeScope`). */
  pending: boolean;
}

const isAbsolute = (p: string) => /^[a-zA-Z]:[\\/]/.test(p) || p.startsWith("/") || p.startsWith("\\\\");

/** `p` absolute and normalized: as written when absolute, else from `base`. */
function absolute(p: string, base: string): string {
  return normalizePath(isAbsolute(p) ? p : joinPath(base, p));
}

/** The file a write tool works on, absolute: where the tool resolved it, or as the model wrote
 *  it from the turn's folder. */
function writeTarget(input: unknown, turnDir: string): string | null {
  const i = (input ?? {}) as Record<string, unknown>;
  const pick = [i.resolved_path, i.file_path, i.notebook_path, i.path].find((v): v is string => typeof v === "string" && !!v.trim());
  return pick ? absolute(pick, turnDir) : null;
}

/** Where a shell command runs: its `cwd`, or the turn's folder. */
function commandDir(input: unknown, turnDir: string): string {
  const cwd = (input as { cwd?: unknown } | null)?.cwd;
  return typeof cwd === "string" && cwd.trim() ? absolute(cwd, turnDir) : normalizePath(turnDir);
}

/** In the main copy and not in the worktree (which Settings may put inside the project). */
function inMainCopy(path: string, scope: WorktreeScope): boolean {
  const main = normalizePath(scope.main);
  return isInside(path, main) && !isInside(path, normalizePath(scope.worktree));
}

/** The same place in the worktree as `path` in the main copy. */
function inWorktree(path: string, scope: WorktreeScope): string {
  const main = normalizePath(scope.main);
  const rel = path.slice(main.length).replace(/^[\\/]+/, "");
  return rel ? joinPath(scope.worktree, rel) : scope.worktree;
}

/** Whether the call would change the main copy: a write tool on a file there, or a shell
 *  command that may write (not plainly read-only) run there. */
export function writesMainCopy(toolName: string, input: unknown, scope: WorktreeScope, turnDir: string): boolean {
  if (WRITE_TOOLS.has(toolName)) {
    const target = writeTarget(input, turnDir);
    return !!target && inMainCopy(target, scope);
  }
  if (toolName === "Bash") {
    const command = (input as { command?: unknown } | null)?.command;
    return typeof command === "string" && violatesReadOnly(command) && inMainCopy(commandDir(input, turnDir), scope);
  }
  return false;
}

/** Why a session with a worktree may not make this change, or null when it may: it never
 *  writes the project's main copy, and is told where the same change goes in its worktree. */
export function worktreeRefusal(toolName: string, input: unknown, scope: WorktreeScope, turnDir: string): string | null {
  if (scope.pending || !writesMainCopy(toolName, input, scope, turnDir)) return null;
  const lead = `This session works in its own git worktree at ${scope.worktree}, and never changes the project's main copy (${scope.main}).`;
  if (toolName === "Bash") {
    return `${lead} The command was refused because it may change files there. Run it in the worktree instead: pass "cwd": "${scope.worktree}", with paths under it.`;
  }
  const target = writeTarget(input, turnDir)!;
  return `${lead} The ${toolName} was refused: make the same change to ${inWorktree(target, scope)} instead.`;
}

export interface WorktreeScopeHooks {
  /** The session's worktree as it is now, or null for a session without one. */
  scope: () => WorktreeScope | null;
  /** Makes a pending worktree. Resolves with the scope once it's there; rejects with why not. */
  create: () => Promise<WorktreeScope>;
  /** The folder the turn runs in, for relative paths. */
  turnDir: string;
}

/** A chat's permission gate with its worktree applied first. A write to the main copy makes a
 *  pending worktree (the session's first write) and is then refused, with where the change
 *  goes instead, as is any later write to the main copy. */
export function withWorktreeScope(gate: PermissionGate, hooks: WorktreeScopeHooks): PermissionGate {
  let failure: string | null = null;
  const refusal = (toolName: string, input: unknown): string | null => {
    if (failure) {
      const why = failure;
      failure = null;
      return `This session works in its own git worktree, which couldn't be made (${why}), so the ${toolName} was refused rather than changing the project's main copy. Tell the user.`;
    }
    const scope = hooks.scope();
    return (scope && worktreeRefusal(toolName, input, scope, hooks.turnDir)) ?? gate.refusal?.(toolName, input) ?? null;
  };
  const scoped: PermissionGate = async (toolName, input) => {
    let scope = hooks.scope();
    if (scope?.pending && writesMainCopy(toolName, input, scope, hooks.turnDir)) {
      try {
        scope = await hooks.create();
      } catch (e) {
        failure = e instanceof Error ? e.message : String(e);
        return false;
      }
    }
    if (scope && worktreeRefusal(toolName, input, scope, hooks.turnDir)) return false;
    return gate(toolName, input);
  };
  scoped.refusal = refusal;
  return scoped;
}
