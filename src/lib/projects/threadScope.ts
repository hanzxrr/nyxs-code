import type { PermissionGate } from "@/tools/gate";
import { findThread, type ThreadEntry } from "./projectDirectory";
import { cleanAllowedPath } from "./sessionFields";

/** The tools that create or change a file, by the names every agent's gate call uses (the
 *  built-in tools, ApplyPatch's per-file checks, Claude Code, Codex and the ACP agents). */
export const WRITE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "WritePdf", "NotebookEdit"]);

export interface ThreadScope {
  /** Where the thread's relative folders are read from: its worktree and the project's folder. */
  roots: string[];
  /** Its "Puede tocar" folders, relative to a root. */
  allowed: string[];
}

const isAbsolute = (p: string) => /^[a-z]:\//i.test(p) || p.startsWith("/");

/** `/` separators, no `.` or `..` segments, no trailing slash; lower case for a Windows path. */
function norm(p: string): string {
  const s = p.trim().replace(/\\/g, "/");
  const root = /^[a-z]:\//i.exec(s)?.[0] ?? (s.startsWith("//") ? "//" : s.startsWith("/") ? "/" : "");
  const out: string[] = [];
  for (const seg of s.slice(root.length).split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") out.pop();
    else out.push(seg);
  }
  const joined = root + out.join("/");
  return /^[a-z]:\//i.test(joined) || joined.startsWith("//") ? joined.toLowerCase() : joined;
}

/** The file a write tool works on, absolute: where the tool resolved it, or as the model wrote
 *  it against the first root. */
function targetOf(input: unknown, root: string | undefined): string | null {
  const i = (input ?? {}) as Record<string, unknown>;
  const pick = [i.resolved_path, i.file_path, i.notebook_path, i.path].find((v): v is string => typeof v === "string" && !!v.trim());
  if (!pick) return null;
  const p = pick.replace(/\\/g, "/");
  if (isAbsolute(p)) return norm(p);
  return root ? norm(`${root}/${p}`) : null;
}

/** Why the thread may not make this change, or null when it may: a write outside its "Puede
 *  tocar" folders. Reads, commands and other tools aren't this rule's business. */
export function scopeRefusal(toolName: string, input: unknown, scope: ThreadScope): string | null {
  if (!scope.allowed.length || !WRITE_TOOLS.has(toolName)) return null;
  const roots = scope.roots.filter(Boolean);
  const target = targetOf(input, roots[0]);
  const list = scope.allowed.join(", ");
  if (!target) return `This thread may only change files in: ${list}. The ${toolName} call didn't name a file, so it was refused.`;
  for (const root of roots) {
    for (const folder of scope.allowed) {
      const base = norm(`${root}/${folder}`);
      if (target === base || target.startsWith(`${base}/`)) return null;
    }
  }
  return `This thread may only change files in: ${list} (relative to its worktree). ${target} is outside them, so the ${toolName} was refused. Don't try to get around it with the shell: if the task needs this file, report "needs_input" and ask the user.`;
}

/** Where a thread's relative folders start: its worktree first, then the project's folder. */
export function threadRoots(thread: Pick<ThreadEntry, "location" | "workspace">): string[] {
  const loc = thread.location?.kind === "local" ? thread.location : undefined;
  return [...new Set([loc?.worktree, loc?.workspace, thread.workspace ?? undefined].filter((r): r is string => !!r))];
}

/** A picked folder relative to the first root it is inside, `/` separated; null outside them
 *  (or the root itself, which is the whole project: the empty list already means that). */
export function relativeToRoots(picked: string, roots: string[]): string | null {
  const strip = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "");
  const fold = (p: string) => (/^[a-z]:\//i.test(p) ? p.toLowerCase() : p);
  const target = strip(picked);
  for (const root of roots.map(strip)) {
    if (fold(target).startsWith(`${fold(root)}/`)) return cleanAllowedPath(target.slice(root.length + 1));
  }
  return null;
}

/** The scope of a project thread with "Puede tocar" folders, or null for any other session. */
export function threadScopeOf(chatId: string): ThreadScope | null {
  const thread = findThread(chatId);
  const allowed = thread?.settings?.allowedPaths ?? [];
  if (!thread || !allowed.length) return null;
  return { roots: threadRoots(thread), allowed };
}

/** A chat's permission gate with its thread's "Puede tocar" applied first: a write outside those
 *  folders is refused before any rule or prompt, and the agent is told why. */
export function withThreadScope(chatId: string, gate: PermissionGate): PermissionGate {
  const refusal = (toolName: string, input: unknown) => {
    const scope = threadScopeOf(chatId);
    return scope ? scopeRefusal(toolName, input, scope) : null;
  };
  const scoped: PermissionGate = async (toolName, input) => (refusal(toolName, input) ? false : gate(toolName, input));
  scoped.refusal = refusal;
  return scoped;
}
