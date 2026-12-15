import type { ActivityEvent } from "@/lib/agentActivity";
import { getAgentDescription } from "@/tools/Agent/prompt";

export interface SubagentDef {
  type: string;
  whenToUse: string;
  readOnly: boolean;
  toolsLabel: string;
  systemPrompt?: string;
  tools?: string[];
  model?: string;
  source?: "builtin" | "project" | "user";
}

export const SUBAGENT_TYPES: SubagentDef[] = [
  {
    type: "general-purpose",
    whenToUse:
      "Researches complex questions, searches code and carries out multi-step tasks. Use it for a search you aren't confident will find the match in the first few tries.",
    readOnly: false,
    // What turnSubagents.ts' fullSubToolsFor and withoutPanelTools leave out of the main agent's tools.
    toolsLabel: "All tools except Agent, AskUserQuestion, Skill, TodoWrite, WritePlan, Preview, the browser and the video editor",
  },
  {
    type: "Explore",
    whenToUse:
      'Fast, read-only codebase explorer: finds files by pattern ("src/**/*.tsx"), searches code ("API endpoints") and answers questions about it ("how do API endpoints work?"). Say how thorough: "quick", "medium" or "very thorough".',
    readOnly: true,
    toolsLabel: "Read, ReadPdf, WatchVideo, Glob, Grep, ListDir, WebFetch, WebSearch",
  },
  {
    type: "verify",
    whenToUse:
      "Checks that the project still builds and its tests pass: finds and runs the typecheck, lint and test commands (saved in .nyxs/environment.json for next time) and reports what failed. It doesn't fix code. Use it after a non-trivial change, before saying the work is done.",
    readOnly: false,
    toolsLabel: "Read, Glob, Grep, ListDir, Bash, BashOutput, KillShell, Write",
    tools: ["Read", "Glob", "Grep", "ListDir", "Bash", "BashOutput", "KillShell", "Write"],
    source: "builtin",
    systemPrompt: `You verify a change. You never edit source code.

1. Read .nyxs/environment.json if it exists. It holds the commands that worked before: {"install"?, "lint"?, "typecheck"?, "test"?, "build"?, "notes"?}.
2. If it is missing or a command no longer exists, work the commands out from the project files (package.json scripts and lockfile, Cargo.toml, pyproject.toml, go.mod, Makefile, CI workflows under .github/workflows). Prefer the project's own scripts. Then write .nyxs/environment.json with what you found. That file is the only one you may write.
3. Run, in this order and only what exists: typecheck, lint, test (the narrowest test command that covers the change if the task names files), build only when asked or when there are no tests. Skip install unless a command fails because dependencies are missing.
4. When a command fails, retry at most once and only for a known transient cause (a missing install, a port in use, a flaky network fetch). Do not try other variations to make it pass.

Report: for each command, the exact command, pass or fail, and for failures the first relevant error lines (file:line and message). End with one line: VERIFIED, FAILED or COULD NOT VERIFY (and why).`,
  },
];

export const DEFAULT_SUBAGENT_TYPE = "general-purpose";

export function resolveSubagentType(
  type: string | undefined,
  extra: SubagentDef[] = [],
): SubagentDef {
  const all = extra.length ? [...SUBAGENT_TYPES, ...extra] : SUBAGENT_TYPES;
  return all.find((a) => a.type === type) ?? SUBAGENT_TYPES[0];
}

export function buildAgentToolDescription(models: string[] = [], extra: SubagentDef[] = []): string {
  const listing = [...SUBAGENT_TYPES, ...extra]
    .map((a) => `- ${a.type}: ${a.whenToUse} (Tools: ${a.toolsLabel})`)
    .join("\n");
  return getAgentDescription(listing, models);
}

export type SubagentRunner = (task: {
  description: string;
  prompt: string;
  subagentType: string;
  model?: string;
  fork?: boolean;
  signal?: AbortSignal;
  /** `signal` is the Agent call's own, which "Send now" may let outlive the call: the sub-agent
   *  still stops with the turn too. */
  detachable?: boolean;
  onUsage?: (usage: { inputTokens: number; outputTokens: number }) => void;
  /** Its text and tool calls as they happen, for the background tasks view. */
  onActivity?: (activity: ActivityEvent) => void;
  reflect?: boolean;
}) => Promise<string>;
