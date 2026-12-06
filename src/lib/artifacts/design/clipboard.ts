import type { CanvasItem } from "./model";
import type { PieceStyle } from "./ops";

// The editor's clipboard, one per tab: canvas pieces and artboards (with their
// pages), or an element's markup from an artboard. The system clipboard gets text too, so a paste
// elsewhere still works, and a paste here can tell whether something was copied outside since.

export type DesignClip =
  /** `from`: the design they were copied in (a paste in another asks before taking their code). */
  | { kind: "items"; items: CanvasItem[]; pages: Record<string, string>; from?: string }
  | { kind: "html"; html: string };

let clip: DesignClip | null = null;
let props: { kind: "piece"; style: PieceStyle } | { kind: "css"; css: string } | null = null;
// The text the last copy left on the system clipboard (null while it hasn't, or couldn't), and when.
let mirror: { text: string | null; at: number } = { text: null, at: 0 };

/** How long a copy that couldn't reach the system clipboard still wins a paste. */
const UNMIRRORED_MS = 30_000;

export const designClip = () => clip;
/** A new copy; `keepMirror` for the same copy moved on (a second paste lands further). */
export function setDesignClip(next: DesignClip | null, keepMirror = false): void {
  clip = next;
  if (!keepMirror) mirror = { text: null, at: Date.now() };
}

/** The copy's text, put on the system clipboard (or `written` already, when it was started before
 *  the copy was complete): a paste of the same text pastes the copy. */
export async function mirrorDesignClip(text: string, written?: Promise<void>): Promise<void> {
  const of = clip;
  try {
    await (written ?? navigator.clipboard.writeText(text));
    if (clip === of) mirror = { text, at: mirror.at };
  } catch {
    // Left as it was: the copy still wins a paste for a while.
  }
}

const sameText = (a: string, b: string) => a.replace(/\r\n?/g, "\n") === b.replace(/\r\n?/g, "\n");

/**
 * What a paste with this on the system clipboard takes: the design's copy, or what was copied
 * outside after it (a picture or text).
 */
export function pasteSource(board: { text: string; hasImage: boolean }, now = Date.now()): "clip" | "outside" {
  if (!clip) return "outside";
  if (mirror.text != null) {
    if (!board.hasImage && sameText(board.text, mirror.text)) return "clip";
  } else if (now - mirror.at < UNMIRRORED_MS) return "clip";
  return board.hasImage || board.text.trim() ? "outside" : "clip";
}

/** The text a copy of canvas pieces leaves on the system clipboard: their titles and words. */
export function clipText(items: CanvasItem[]): string {
  return items
    .map((i) => (i.kind === "artboard" ? i.title : i.kind === "note" ? i.text : ""))
    .filter((s) => s.trim())
    .join("\n");
}

export const copiedProps = () => props;
export function setCopiedProps(next: typeof props): void {
  props = next;
}

export function resetClipForTests(): void {
  clip = null;
  props = null;
  mirror = { text: null, at: 0 };
}
