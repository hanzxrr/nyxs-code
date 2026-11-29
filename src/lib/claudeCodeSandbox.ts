import { invoke } from "@/lib/ipc";
import { isWindows } from "@/lib/plugins/paths";

/** Claude Code's own sandbox for its commands on Windows (`claude sandbox`), as Nyxs runs it:
 *  off (the user's Claude Code settings decide), on, or strict (no command runs outside it). */
export type ClaudeCodeSandboxMode = "off" | "on" | "strict";

export const CLAUDE_CODE_SANDBOX_MODES: ClaudeCodeSandboxMode[] = ["off", "on", "strict"];

/** What `claude sandbox status` says (statusVersion 3); `missing` when the CLI has no such command. */
export interface ClaudeCodeSandboxStatus {
  supported?: boolean;
  installed?: boolean;
  available?: boolean;
  enabled?: boolean;
  strictMode?: boolean;
  reasons?: string[];
  unavailableReason?: string | null;
  missing?: boolean;
}

/** The mode in the settings, for runs on this PC; always off outside Windows. */
export function claudeCodeSandboxMode(settings: unknown): ClaudeCodeSandboxMode {
  if (!isWindows()) return "off";
  const mode = (settings as { claudeCodeSandbox?: unknown } | null)?.claudeCodeSandbox;
  return mode === "on" || mode === "strict" ? mode : "off";
}

export const claudeCodeSandboxStatus = () => invoke<ClaudeCodeSandboxStatus>("claude_code_sandbox_status");

/** Sets up the sandbox's Windows account and network filters; Windows asks for approval once. */
export const installClaudeCodeSandbox = () => invoke<{ status?: string; message?: string }>("claude_code_sandbox_install");

/** Why the sandbox can't be used now, from its status; null when it can. */
export function sandboxUnavailable(s: ClaudeCodeSandboxStatus): string | null {
  if (s.supported && s.installed) return null;
  return s.unavailableReason || s.reasons?.find((r) => r.trim()) || null;
}
