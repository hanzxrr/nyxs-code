import { invoke } from "@/lib/ipc";
import { checkPermission, formatRule, isCommandTool, loadFileRules, parseRuleString, permissionKey, toolNameMatches, type PermissionRule } from "./permissions";
import { settingsFor, settingsSnapshotFor } from "./settingsRuntime";

/**
 * The user's `deny` rules for the agents with a CLI of their own, which run their tools themselves.
 * They ask Nyxs before some calls and not before others (reads, sandboxed commands, everything in
 * skip mode), so the rules reach them another way too: Claude Code and Codex through a hook before
 * each call, Grok and Antigravity as rules of their own.
 */

/** The tools a hook looks at: those a rule can name by a command or a file. */
export const RULED_TOOLS = "Bash|PowerShell|Monitor|Read|Write|Edit|MultiEdit|NotebookEdit";

const denyRules = (rules: PermissionRule[]) => rules.filter((r) => r.behavior === "deny");

function within(root: string, path: string): string | null {
  const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "");
  const [r, p] = [norm(root), norm(path)];
  const fold = /^[a-z]:/i.test(r);
  const inside = fold ? p.toLowerCase().startsWith(`${r.toLowerCase()}/`) : p.startsWith(`${r}/`);
  return inside ? p.slice(r.length + 1) : null;
}

/** Why the user's rules forbid a call an agent is about to make, or null when they don't. */
export async function deniedByRules(toolName: string, input: Record<string, unknown>, folder: string | null | undefined, cwd?: string): Promise<string | null> {
  if (isCommandTool(toolName)) {
    return (await invoke<string | null>("agent_command_denied", { command: permissionKey(toolName, input), workspace: folder ?? null, cwd: cwd ?? null })) ?? null;
  }
  const tool = toolName === "NotebookEdit" ? "Edit" : toolName;
  const path = String(input.file_path ?? input.notebook_path ?? "");
  if (!path) return null;
  const rules = denyRules(loadFileRules((await settingsFor(folder ?? null)).merged));
  if (!rules.length) return null;
  const project = folder ? within(folder, path) : null;
  const call = { file_path: path, resolved_path: path, ...(project ? { project_path: project } : {}) };
  if (checkPermission(tool, call, "skip", rules) !== "deny") return null;
  return `The user's settings forbid ${tool === "Read" ? "reading" : "changing"} ${project ?? path}. Don't look for another way to do it; tell the user if the task needs it.`;
}

/** The deny rules of a folder that another agent's engine can take, as `Tool(content)`. */
function rulesFor(folder: string | null | undefined, tools: readonly string[]): PermissionRule[] {
  return denyRules(loadFileRules(settingsSnapshotFor(folder).merged)).filter((r) => tools.includes(r.toolName) && !/[\r\n]/.test(r.ruleContent ?? ""));
}

/** Whether any deny rule of the folder is about commands. */
export function hasCommandRules(folder: string | null | undefined): boolean {
  return denyRules(loadFileRules(settingsSnapshotFor(folder).merged)).some((r) => toolNameMatches(r.toolName, "Bash"));
}

/** Grok's `--deny` flags: it takes the same rules, and won't start with one it can't read. */
export function grokDenyArgs(folder: string | null | undefined): string[] {
  const rules = rulesFor(folder, ["Bash", "Read", "Edit", "Write"]).filter((r) => {
    const back = parseRuleString(formatRule(r), "deny");
    return back.toolName === r.toolName && back.ruleContent === r.ruleContent;
  });
  return rules.flatMap((r) => ["--deny", formatRule(r)]);
}

/** Antigravity's own deny rules: `command(git push)` covers a command by its first words. */
export function antigravityDenyRules(folder: string | null | undefined): string[] {
  return rulesFor(folder, ["Bash", "Read", "Edit", "Write"]).map((r) => {
    const content = r.ruleContent ?? "";
    if (r.toolName !== "Bash") return `${r.toolName === "Read" ? "read_file" : "write_file"}(${content || "*"})`;
    const words = content.replace(/:\*$/, "");
    if (!words || words === "*") return "command(*)";
    if (!words.endsWith("*")) return `command(${words})`;
    // `git push*` covers `git push-x` too: each word as a pattern, the last one open.
    return `command(regex:${words.slice(0, -1).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}.*)`;
  });
}
