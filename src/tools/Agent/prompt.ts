import { GLOB_TOOL_NAME, GREP_TOOL_NAME, READ_TOOL_NAME } from "../toolNames";

export function getAgentDescription(listing: string, models: string[] = []): string {
  const modelNote = `\n- \`model\` runs the agent on another model enabled in Settings, by its id${models.length ? ` (e.g. ${models.join(", ")})` : ""}; omit it to inherit yours. A faster, cheaper one suits broad exploration.`;
  return `Launch a sub-agent for a complex, multi-step task. It works on its own and returns one final report: its file reads, searches and command output stay in ITS context, not yours, so use it to investigate or fan out work without filling your own context.

Agent types (\`subagent_type\`, general-purpose when omitted) and their tools:
${listing}

Not for a known file path (${READ_TOOL_NAME} or ${GLOB_TOOL_NAME}), a specific definition like "class Foo" (${GREP_TOOL_NAME}) or 2-3 files you already know (${READ_TOOL_NAME}): those are faster directly.

Usage notes:
- Several independent investigations, or the user asks for agents "in parallel": issue them in ONE response with several Agent calls; they run concurrently.
- The report is NOT shown to the user: relay a short summary yourself.
- A fresh agent has NO access to this conversation and can't ask you questions. Brief it like a smart colleague who just walked in: the goal and why, what you've already learned or ruled out, whether it should write code or only research, and exactly what to report back (\`path/file:line\`, a short answer). Don't delegate understanding ("based on your findings, fix the bug"): include the specifics.${modelNote}
- \`fork: true\` forks yourself instead: the fork inherits this conversation and the full toolset (\`subagent_type\` is ignored), and its prompt is a directive ("do X"), not a briefing. Fork for work that builds on this conversation when you don't want its tool output in your context; spawn a fresh agent for independent investigation.`;
}
