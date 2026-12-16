import type { ModelMessage } from "ai";

/** DeepSeek's own tool-call markup (`<｜DSML｜invoke name="…">`, `</｜DSML｜ calls>`), which a
 *  provider sometimes leaves in the text instead of turning it into a tool call. */
export const LEAKED_TOOL_CALL_RE = /<\/?\s*｜DSML｜[^<>]*>/g;

/** Retries a turn gets for a call that came as text: a model that keeps writing them can't loop. */
export const MAX_LEAKED_CALL_RETRIES = 2;

export const LEAKED_TOOL_CALL_PROMPT =
  "Your last message ended with tool-call markup written as plain text (`</｜DSML｜ invoke>`), so no tool ran and the turn would have ended there. " +
  "If you meant to call a tool, call it again now through the tool-calling interface, never as text. If you were done, give your final answer.";

const textOf = (m: ModelMessage) =>
  typeof m.content === "string" ? m.content : m.content.map((p) => (p.type === "text" ? p.text : "")).join("");

/** The pass ended on a reply that holds the markup: the call it was making never ran. */
export function endsWithLeakedToolCall(messages: ModelMessage[]): boolean {
  const last = messages.at(-1);
  return last?.role === "assistant" && new RegExp(LEAKED_TOOL_CALL_RE.source).test(textOf(last));
}

/** The pass with the markup taken out of its replies' text, so the model doesn't copy it. */
export function withoutLeakedToolCalls(messages: ModelMessage[]): ModelMessage[] {
  const clean = (t: string) => t.replace(LEAKED_TOOL_CALL_RE, "").trimEnd();
  return messages.map((m): ModelMessage => {
    if (m.role !== "assistant") return m;
    if (typeof m.content === "string") return { ...m, content: clean(m.content) };
    return { ...m, content: m.content.map((p) => (p.type === "text" ? { ...p, text: clean(p.text) } : p)) };
  });
}
