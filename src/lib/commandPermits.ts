import { invoke } from "@/lib/ipc";
import { isCommandTool, letThroughBy, permissionKey, type PermissionRule } from "./permissions";
import type { PermissionMode } from "@/components/ui/claude-style-chat-input";

/**
 * The permit an agent's command needs to run (src-tauri/src/agent/command_gate.rs). The interface
 * says what lets the command through; Rust checks it against the user's rules and what the command
 * does, and gives a permit for one run of that very text, or answers that the user must be asked.
 */
export type LetThrough = { by: "mode"; mode: string } | { by: "rule"; rule: string } | { by: "user" };
type PermitAnswer = { answer: "granted" } | { answer: "ask" } | { answer: "denied"; message: string };

const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** Why Rust refused a command, until the tool that asked takes it to tell the model. */
const refusals = new Map<string, string>();

/** The reason a call was refused when it was a rule's and not the user's answer. */
export function takeCommandRefusal(toolName: string, input: unknown): string | null {
  if (!isCommandTool(toolName)) return null;
  const command = permissionKey(toolName, input);
  const why = refusals.get(command) ?? null;
  refusals.delete(command);
  return why;
}

/** Asks Rust for a command's permit. Anything else than a command needs none. */
export async function permitCommand(toolName: string, input: unknown, workspace: string | null | undefined, how: LetThrough): Promise<"granted" | "ask" | "denied"> {
  if (!isCommandTool(toolName) || !isTauri()) return "granted";
  const command = permissionKey(toolName, input);
  const answer = await invoke<PermitAnswer | null>("agent_command_permit", { command, workspace: workspace ?? null, how });
  if (answer?.answer === "denied") refusals.set(command, answer.message);
  // No answer at all isn't a yes: nothing runs without the permit anyway, so the user is asked.
  return answer?.answer ?? "ask";
}

/** For a command the user is about to be asked about: Rust gives no permit for it, only says when a
 *  rule forbids it. */
export const ASK_FIRST: LetThrough = { by: "mode", mode: "ask" };

/** What `checkPermission` let a command through by. */
export function commandLetThrough(toolName: string, input: unknown, mode: PermissionMode, rules: PermissionRule[]): LetThrough {
  const rule = mode === "skip" ? null : letThroughBy(toolName, input, rules);
  return rule ? { by: "rule", rule } : { by: "mode", mode };
}
