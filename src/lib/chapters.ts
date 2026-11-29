import type { ChatMessage } from "@/components/Message";
import type { SessionToolDef } from "@/lib/sessionTools";

// Chapters of a session (Claude Desktop's `mark_chapter`): the agent marks where a phase of its
// work starts ("Research", "Implementation", "Verification"). The transcript draws a divider
// there (ChapterDivider, in Message) and a floating index jumps between them (ChapterIndex).

/** More than this many in a session and they stop being an index. */
export const MAX_CHAPTERS = 8;
const TITLE_CHARS = 40;

const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));

/** A chapter's title, as the divider and the index show it. */
export function chapterTitle(input: unknown): string {
  const t = str((input as Record<string, unknown> | null)?.title).replace(/\s+/g, " ").trim();
  return t.length > TITLE_CHARS ? `${t.slice(0, TITLE_CHARS - 1).trimEnd()}…` : t;
}

/** The chapter's call in a reply, by the built-in models' name or the MCP one a CLI agent uses. */
export function isChapterTool(name: string): boolean {
  return name === "MarkChapter" || name.endsWith("__mark_chapter");
}

export interface Chapter {
  /** The call's id: its divider carries it as `data-chapter-id`. */
  id: string;
  messageId: string;
  title: string;
}

// The reply's tool calls are kept in its text as ⟦TOOL⟧id⟦SEP⟧name⟦SEP⟧detail⟦/TOOL⟧, and a
// call that failed gets ⟦TOOLEND⟧id⟦SEP⟧err…
const CHAPTER_RE = /⟦TOOL⟧([^⟦]*)⟦SEP⟧MarkChapter⟦SEP⟧([^⟦]*)⟦\/TOOL⟧/g;
const MARK = "⟦SEP⟧MarkChapter⟦SEP⟧";

/** Each message's chapters, by the message object: the ones that didn't change since the last
 *  look aren't read again, so a streaming reply only costs its own text. */
const perMessage = new WeakMap<ChatMessage, Chapter[]>();

function chaptersIn(m: ChatMessage): Chapter[] {
  const known = perMessage.get(m);
  if (known) return known;
  const out: Chapter[] = [];
  if (m.role === "assistant" && typeof m.content === "string" && m.content.includes(MARK)) {
    for (const [, id, detail] of m.content.matchAll(CHAPTER_RE)) {
      if (m.content.includes(`⟦TOOLEND⟧${id}⟦SEP⟧err`)) continue;
      const title = detail.trim();
      if (title) out.push({ id, messageId: m.id, title });
    }
  }
  perMessage.set(m, out);
  return out;
}

/** The chapters of a conversation, in order. */
export function chaptersOf(messages: ChatMessage[]): Chapter[] {
  return messages.flatMap(chaptersIn);
}

/** How many chapters each session's agent marked while the app runs, to refuse a ninth. */
const marked = new Map<string, number>();

export const MARK_CHAPTER_TOOL: SessionToolDef = {
  name: "MarkChapter",
  mcpName: "mark_chapter",
  description:
    'Mark where a new phase of your work starts in this conversation ("Research", "Implementation", "Verification"): the user sees a divider there and can jump between chapters from an index. ' +
    `Only in long tasks, when the work moves on to another phase: 3 to ${MAX_CHAPTERS} in a whole session, never two in a row, none for a short answer or a quick fix. Call it before the phase's first step.`,
  inputSchema: {
    type: "object",
    properties: {
      title: { type: "string", description: `The phase, in 1 to 3 words in the user's language (at most ${TITLE_CHARS} characters).` },
    },
    required: ["title"],
    additionalProperties: false,
  },
  readOnly: true,
  // Marking is only worth it unprompted: deferred, the model never thinks of it.
  alwaysLoad: true,
  run: async (input, ctx) => {
    const title = chapterTitle(input);
    if (!title) throw new Error("Pass the chapter's title.");
    const n = ctx.chat ? marked.get(ctx.chat) ?? 0 : 0;
    if (n >= MAX_CHAPTERS) throw new Error(`This session has ${MAX_CHAPTERS} chapters already: go on without marking more.`);
    if (ctx.chat) marked.set(ctx.chat, n + 1);
    return `Chapter "${title}" marked. Go on with the work.`;
  },
};
