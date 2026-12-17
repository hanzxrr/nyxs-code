import type { ModelMessage } from "ai";

/** DeepSeek's own tool-call markup (`<｜DSML｜invoke name="…">`, `</｜DSML｜ calls>`), which a
 *  provider sometimes leaves in the text instead of turning it into a tool call. */
export const LEAKED_TOOL_CALL_RE = /<\/?\s*｜DSML｜[^<>]*>/g;

/** The other text form calls come in: `<tool_code>`, a tag such as `<bash>` or
 *  `<invoke name="…">` holding `<parameter name="…">` lines, or a call whose tags lost their names
 *  (a line `<>: code`, then `</>`). It opens a line of its own: the same tags inside a sentence or
 *  an inline code span are prose about them. */
const LEAKED_CALL_BLOCK_RE = /^([ \t]*)(?:<tool_code>|<[A-Za-z_][\w-]*(?:\s+name="[^"]*")?>\s*<parameter name="[^"]*">|<>(?=[:\s]))/gm;

/** A leaked call is the end of the reply: from its first tag on there is only markup, so the text
 *  ends on a closing tag. A block followed by more prose is an example the reply goes on about. */
const ENDS_ON_CLOSING_TAG_RE = /<\/[\w-]*>\s*$/;

/** Where the call the reply ends with starts, outside a code block (where it is an example), or -1.
 *  This text is cut from the chat and the history, so a false match would hide part of a reply. */
function leakedBlockStart(text: string): number {
  if (!ENDS_ON_CLOSING_TAG_RE.test(text)) return -1;
  for (const m of text.matchAll(LEAKED_CALL_BLOCK_RE)) {
    const fences = text.slice(0, m.index).match(/^\s*(?:```|~~~)/gm)?.length ?? 0;
    if (fences % 2 === 0) return m.index + m[1].length;
  }
  return -1;
}

/** The text without the call markup: DSML tags, and a block call with all that follows it. */
export function stripLeakedToolCalls(text: string): string {
  const start = leakedBlockStart(text);
  return (start < 0 ? text : text.slice(0, start)).replace(LEAKED_TOOL_CALL_RE, "");
}

/** Retries a turn gets for a call that came as text: a model that keeps writing them can't loop. */
export const MAX_LEAKED_CALL_RETRIES = 2;

export const LEAKED_TOOL_CALL_PROMPT =
  "Your last message ended with tool-call markup written as plain text (such as `</｜DSML｜ invoke>` or `<tool_code>`), so no tool ran and the turn would have ended there. " +
  "If you meant to call a tool, call it again now through the tool-calling interface, never as text. If you were done, give your final answer.";

const textOf = (m: ModelMessage) =>
  typeof m.content === "string" ? m.content : m.content.map((p) => (p.type === "text" ? p.text : "")).join("");

/** The pass ended on a reply that holds the markup: the call it was making never ran. */
export function endsWithLeakedToolCall(messages: ModelMessage[]): boolean {
  const last = messages.at(-1);
  if (last?.role !== "assistant") return false;
  const text = textOf(last);
  return new RegExp(LEAKED_TOOL_CALL_RE.source).test(text) || leakedBlockStart(text) >= 0;
}

/** The pass with the markup taken out of its replies' text, so the model doesn't copy it. */
export function withoutLeakedToolCalls(messages: ModelMessage[]): ModelMessage[] {
  const clean = (t: string) => stripLeakedToolCalls(t).trimEnd();
  return messages.map((m): ModelMessage => {
    if (m.role !== "assistant") return m;
    if (typeof m.content === "string") return { ...m, content: clean(m.content) };
    return { ...m, content: m.content.map((p) => (p.type === "text" ? { ...p, text: clean(p.text) } : p)) };
  });
}
