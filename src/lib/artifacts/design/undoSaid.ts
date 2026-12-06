import type { DesignDoc } from "./model";
import { onlyGuidesChanged } from "./guides";

export type UndoSaid = "guide" | "pageDelete" | "page" | null;

/** What an undo or redo changed, for saying it: a layout guide, a page deleted (or brought back),
 *  another change to the pages (added, renamed, moved), or something else. */
export function undoSaid(before: DesignDoc | null, after: DesignDoc | null, dir: "undo" | "redo"): UndoSaid {
  if (!before || !after) return null;
  if (onlyGuidesChanged(before, after)) return "guide";
  const a = before.pages;
  const b = after.pages;
  if (a.length !== b.length) {
    // Undoing a delete brings a page back; redoing it takes one away. The other way is an add.
    const grew = b.length > a.length;
    return (dir === "undo") === grew ? "pageDelete" : "page";
  }
  const sig = (d: DesignDoc) => d.pages.map((p) => `${p.id}\u0000${p.name}`).join("\u0001");
  return sig(before) !== sig(after) ? "page" : null;
}
