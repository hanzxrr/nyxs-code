import { analyzeCommand, classifyCommand, isAutoApprovableReadOnly } from "./bashSafety";

/**
 * Who a command is from, for `agent_run` and `agent_run_background`. Rust holds back the agent's
 * when the user's deny rules forbid them (command_gate.rs), and takes one that doesn't say for the
 * agent's.
 */
export interface CommandOrigin {
  app?: boolean;
  workspace?: string;
  judged?: { risk: string; runsCode: boolean; onlyReads: boolean };
}

/** The app's own command (a formatter, the user's hooks, the preview's server): rules don't apply. */
export const APP_COMMAND: CommandOrigin = { app: true };

/** The agent's, with how it was judged here: Rust judges it too and logs where they differ. */
export function agentCommand(command: string, workspace: string): CommandOrigin {
  return {
    workspace,
    judged: {
      risk: analyzeCommand(command).risk,
      runsCode: classifyCommand(command).risk !== "safe",
      onlyReads: isAutoApprovableReadOnly(command),
    },
  };
}
