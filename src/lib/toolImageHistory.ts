import type { ModelMessage } from "ai";
import type { ChatMessage } from "@/components/Message";

/** What the model reads in place of a screenshot left out of the saved history. */
export const OLD_TOOL_IMAGE_NOTE = "[Old screenshot left out of the saved history to save space. Take a new one if you need it.]";

/** How many of a chat's latest tool images its saved history keeps. */
export const KEPT_TOOL_IMAGES = 3;

type Part = { type?: string; data?: unknown; mediaType?: unknown };
type ToolResult = { type?: string; output?: { type?: string; value?: unknown } };

const isImage = (p: Part): boolean =>
  (p?.type === "image-data" || p?.type === "file-data") && typeof p.data === "string" && /^image\//.test(String(p.mediaType ?? ""));

/** The tool results of `m` with images in them, in order: a model message holds them only in a
 *  `content` output's list. */
function imageResults(m: ModelMessage): ToolResult[] {
  if (m.role !== "tool" || !Array.isArray(m.content)) return [];
  return (m.content as ToolResult[]).filter(
    (p) => p?.type === "tool-result" && p.output?.type === "content" && Array.isArray(p.output.value) && (p.output.value as Part[]).some(isImage),
  );
}

function countImages(m: ModelMessage): number {
  return imageResults(m).reduce((n, r) => n + (r.output!.value as Part[]).filter(isImage).length, 0);
}

/** `m` with its first `drop` tool images replaced by the note. */
function dropImages(m: ModelMessage, drop: number): ModelMessage {
  let left = drop;
  const content = (m.content as ToolResult[]).map((p) => {
    if (left <= 0 || !imageResults({ role: "tool", content: [p] } as ModelMessage).length) return p;
    const value = (p.output!.value as Part[]).map((part) => {
      if (left <= 0 || !isImage(part)) return part;
      left--;
      return { type: "text", text: OLD_TOOL_IMAGE_NOTE };
    });
    return { ...p, output: { ...p.output, value } };
  });
  return { ...m, content } as ModelMessage;
}

/** The tool images in a message's `responseMessages`, by the message: a message is replaced on every
 *  change, and a save looks at every message of the chat. */
const imageCounts = new WeakMap<ChatMessage, number>();

function imagesIn(m: ChatMessage): number {
  let n = imageCounts.get(m);
  if (n === undefined) {
    n = (m.responseMessages ?? []).reduce((sum, rm) => sum + countImages(rm), 0);
    imageCounts.set(m, n);
  }
  return n;
}

/** Each message as saved without its first `drop` tool images, by the message. A new copy on every
 *  save left the saved JSON and hash of each one (messageLine, sessionMerge) to be made again. */
const stripped = new WeakMap<ChatMessage, { drop: number; message: ChatMessage }>();

/** `m` without its first `drop` tool images, the older ones. */
function withoutFirstImages(m: ChatMessage, drop: number): ChatMessage {
  const hit = stripped.get(m);
  if (hit?.drop === drop) return hit.message;
  let left = drop;
  const responseMessages = m.responseMessages!.map((rm) => {
    const n = Math.min(left, countImages(rm));
    left -= n;
    return n ? dropImages(rm, n) : rm;
  });
  const message = { ...m, responseMessages };
  stripped.set(m, { drop, message });
  return message;
}

/** The chat as it is saved: the screenshots its tools took (Computer, the browser's, an MCP
 *  server's) stay in the latest `keep` only. Each one is a JPEG of a few hundred KB in base64,
 *  and a long desktop or browser task left dozens in the chat's file and its session, rewritten
 *  on every save, and sent back to the model on every turn after a reload. Only the model reads
 *  these (`responseMessages`); what the chat shows, and the user's own images, are untouched.
 *  Returns `messages` itself when nothing goes, and the same copy of a message while what goes of
 *  it stays the same. */
export function withoutOldToolImages(messages: ChatMessage[], keep = KEPT_TOOL_IMAGES): ChatMessage[] {
  let seen = 0;
  let out: ChatMessage[] | null = null;
  for (let i = messages.length - 1; i >= 0; i--) {
    const n = imagesIn(messages[i]);
    if (!n) continue;
    // The images after the latest `keep` go, so of a message's own, the first ones.
    const drop = Math.min(n, Math.max(0, seen + n - keep));
    seen += n;
    if (!drop) continue;
    out ??= [...messages];
    out[i] = withoutFirstImages(messages[i], drop);
  }
  return out ?? messages;
}

/** Images let go at once when the model's history drops old screenshots. */
export const TOOL_IMAGE_BATCH = 6;

/** How many of the latest tool images the model's history keeps: between KEPT_TOOL_IMAGES and
 *  KEPT_TOOL_IMAGES + TOOL_IMAGE_BATCH - 1, letting the oldest go TOOL_IMAGE_BATCH at a time. Dropping
 *  one per new screenshot changed an old part of the history on every turn of a desktop or browser
 *  task, and the prompt cache missed from there on; now that happens once every 6 screenshots. */
export function modelHistoryImageKeep(messages: ChatMessage[]): number {
  const total = messages.reduce((n, m) => n + imagesIn(m), 0);
  if (total <= KEPT_TOOL_IMAGES) return total;
  return total - Math.floor((total - KEPT_TOOL_IMAGES) / TOOL_IMAGE_BATCH) * TOOL_IMAGE_BATCH;
}
