import { LEAKED_TOOL_CALL_RE } from "@/lib/leakedToolCall";
import { stripPrCreatedTags } from "@/lib/prCreatedTag";

export type Segment =
  | { type: "text"; content: string }
  | { type: "code"; lang: string; content: string; /** False while the fence is still being written. */ closed: boolean }
  | { type: "tool"; id: string; name: string; detail: string }
  | { type: "reasoning"; id: string }
  | { type: "todo" }
  | { type: "plan" };

/** "stopped": cut off by a stop before it reported back, which is neither a result nor a failure. */
export type ToolEnd = { status: "ok" } | { status: "err"; message: string } | { status: "stopped" };

/** The same end for what a step shows: `parseMessage` builds the ends anew on every tick. */
export function sameToolEnd(a: ToolEnd | undefined, b: ToolEnd | undefined): boolean {
  return a === b || (!!a && !!b && a.status === b.status && (a.status !== "err" || a.message === (b as typeof a).message));
}

/** Whether a tool's result can be counted: it neither failed nor was cut off. */
export function toolCompleted(end: ToolEnd | undefined): boolean {
  return end?.status !== "err" && end?.status !== "stopped";
}

const END_TOKEN =
  /⟦TOOLEND⟧([^⟦]*?)⟦SEP⟧(ok|err|stop)(?:⟦SEP⟧([\s\S]*?))?⟦\/TOOLEND⟧/g;
// A fence closes with as many backticks as it opened with, so a ````markdown block can show a
// ``` one inside it.
const TOKEN =
  /(`{3,})(\w*)\n?([\s\S]*?)\1(?!`)|⟦TOOL⟧([^⟦]*?)⟦SEP⟧([\s\S]*?)⟦SEP⟧([\s\S]*?)⟦\/TOOL⟧|⟦TODO⟧|⟦PLAN⟧|⟦REASONING⟧([^⟦]*?)⟦\/REASONING⟧/g;

/** What a parse of a streaming message can hand the next one: the segments up to `prefix`,
 *  which more text at the end can't change. */
interface ParsePrefix {
  prefix: string;
  segments: Segment[];
}

/** By message id, for the few messages streaming at a time. */
const prefixes = new Map<string, ParsePrefix>();
const MAX_PREFIXES = 16;

/** `cacheKey` (the id of a message being streamed): the parse starts after the part of the text
 *  the previous call for that key had settled, instead of the whole reply on every tick. */
export function parseMessage(text: string, cacheKey?: string): { segments: Segment[]; endMap: Map<string, ToolEnd> } {
  const endMap = new Map<string, ToolEnd>();
  let e: RegExpExecArray | null;
  END_TOKEN.lastIndex = 0;
  while ((e = END_TOKEN.exec(text)) !== null) {
    endMap.set(e[1], e[2] === "err" ? { status: "err", message: e[3] ?? "" } : e[2] === "stop" ? { status: "stopped" } : { status: "ok" });
  }
  const stripped = text.replace(END_TOKEN, "");

  const reuse = cacheKey ? prefixes.get(cacheKey) : undefined;
  const fromPrefix = !!reuse && stripped.startsWith(reuse.prefix);
  const segments: Segment[] = fromPrefix ? reuse.segments.slice() : [];
  let last = fromPrefix ? reuse.prefix.length : 0;
  // Segments from here on are new to this call and still need their text cleaned.
  const fresh = segments.length;
  // Settled: no text before it holds the start of a fence or a token that later text could close
  // (it would then swallow what follows), and its last token doesn't end the text (one more
  // backtick changes where a fence ends).
  let settled = last;
  let settledCount = segments.length;
  let unsettled = false;
  let m: RegExpExecArray | null;
  TOKEN.lastIndex = last;
  while ((m = TOKEN.exec(stripped)) !== null) {
    if (m.index > last) {
      const between = stripped.slice(last, m.index);
      if (between.includes("```") || between.includes("⟦")) unsettled = true;
      segments.push({ type: "text", content: between });
    }
    if (m[0].startsWith("```")) {
      // Opened with more backticks than it matched with: a longer closing fence may still come.
      if (stripped[m.index + m[1].length] === "`") unsettled = true;
      segments.push({ type: "code", lang: m[2] || "code", content: m[3].replace(/\n$/, ""), closed: true });
    } else if (m[0] === "⟦TODO⟧") {
      segments.push({ type: "todo" });
    } else if (m[0] === "⟦PLAN⟧") {
      segments.push({ type: "plan" });
    } else if (m[7] !== undefined) {
      segments.push({ type: "reasoning", id: m[7] });
    } else {
      segments.push({ type: "tool", id: m[4], name: m[5], detail: m[6] ?? "" });
    }
    last = TOKEN.lastIndex;
    if (!unsettled && last < stripped.length) {
      settled = last;
      settledCount = segments.length;
    }
  }
  if (last < stripped.length) {
    const tail = stripped.slice(last);
    const open = /`{3,}(\w*)[ \t]*\n?/.exec(tail);
    if (open) {
      const before = tail.slice(0, open.index);
      if (before) segments.push({ type: "text", content: before });
      segments.push({ type: "code", lang: open[1] || "code", content: tail.slice(open.index + open[0].length), closed: false });
    } else {
      segments.push({ type: "text", content: tail });
    }
  }

  for (const seg of segments.slice(fresh)) {
    if (seg.type === "text") {
      // `<pr-created>` is for Nyxs (it links the PR to the session), not for the reader.
      seg.content = stripPrCreatedTags(
        seg.content
          .replace(/<(mm:)?think>[\s\S]*?<\/(mm:)?think>/gi, "")
          .replace(/<\/?(mm:)?think>/gi, "")
          // A tool call the provider left as text: the turn asks for it again, the reader needn't see it.
          .replace(LEAKED_TOOL_CALL_RE, ""),
      );
    }
  }

  if (cacheKey) {
    prefixes.delete(cacheKey);
    prefixes.set(cacheKey, { prefix: stripped.slice(0, settled), segments: segments.slice(0, settledCount) });
    if (prefixes.size > MAX_PREFIXES) prefixes.delete(prefixes.keys().next().value!);
  }
  return { segments, endMap };
}
