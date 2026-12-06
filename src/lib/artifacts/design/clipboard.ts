import type { CanvasItem } from "./model";
import type { PieceStyle } from "./ops";

// The editor's clipboard, as Claude's keeps one per tab: canvas pieces and artboards (with their
// pages), or an element's markup from an artboard. The system clipboard gets text too, so a paste
// elsewhere still works.

export type DesignClip =
  | { kind: "items"; items: CanvasItem[]; pages: Record<string, string> }
  | { kind: "html"; html: string };

let clip: DesignClip | null = null;
let props: { kind: "piece"; style: PieceStyle } | { kind: "css"; css: string } | null = null;

export const designClip = () => clip;
export function setDesignClip(next: DesignClip | null): void {
  clip = next;
}

export const copiedProps = () => props;
export function setCopiedProps(next: typeof props): void {
  props = next;
}

export function resetClipForTests(): void {
  clip = null;
  props = null;
}
