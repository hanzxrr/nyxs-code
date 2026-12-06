// Formatting the text being typed in a note: bold and italic on the selection, list lines, and
// whether the selection already has them. The note being typed in is `[data-note-editing]`.

export type TypingCommand = "bold" | "italic" | "insertUnorderedList" | "insertOrderedList";

let saved: Range | null = null;

/** The note being typed in. */
export const typingNote = (): HTMLElement | null => document.querySelector<HTMLElement>("[data-note-editing]");

/** Keeps the selection in the note before a menu takes the focus. */
export function keepTypingSelection(): void {
  const sel = window.getSelection();
  const note = typingNote();
  saved = sel && sel.rangeCount && note?.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
}

/** Runs a formatting command on the note's selection (the kept one when a menu took the focus). */
export function runTyping(cmd: TypingCommand): void {
  const note = typingNote();
  if (!note) return;
  const sel = window.getSelection();
  if (document.activeElement !== note) note.focus({ preventScroll: true });
  if (saved && sel) {
    sel.removeAllRanges();
    sel.addRange(saved);
    saved = null;
  }
  document.execCommand("styleWithCSS", false, "false");
  document.execCommand(cmd);
}

/** What the selection in the note has: all of it bold or italic, and the list it is in. */
export function typingState(): { bold: boolean; italic: boolean; list: "none" | "bullet" | "numbered" } {
  const note = typingNote();
  const sel = window.getSelection();
  if (!note || !sel?.anchorNode || !note.contains(sel.anchorNode)) return { bold: false, italic: false, list: "none" };
  const at = sel.anchorNode.nodeType === 1 ? (sel.anchorNode as Element) : sel.anchorNode.parentElement;
  const list = at?.closest("ol, ul");
  return {
    bold: document.queryCommandState?.("bold") ?? false,
    italic: document.queryCommandState?.("italic") ?? false,
    list: list && note.contains(list) ? (list.tagName === "OL" ? "numbered" : "bullet") : "none",
  };
}

/** Turns the selection's lines into a list of that kind, or out of the one they are in. */
export function setTypingList(kind: "none" | "bullet" | "numbered", now: "none" | "bullet" | "numbered"): void {
  if (kind === now) return;
  const cmd: TypingCommand = (kind === "none" ? now : kind) === "numbered" ? "insertOrderedList" : "insertUnorderedList";
  // After the menu that picked it has closed and handed the focus back, not before.
  setTimeout(() => runTyping(cmd), 0);
}
