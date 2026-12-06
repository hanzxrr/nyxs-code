// The frames showing the artboards, so the editor can talk to each one's engine.

import { boardKey, componentBoards } from "./components";
import { boardPage, designSnapshot } from "./designStore";

/** Each artboard's frame, by id, for the editor to talk to its engine. */
export const boardFrames = new Map<string, HTMLIFrameElement>();

/** The frame showing an artboard: on the canvas, or on its own (single view, full screen). */
export const frameFor = (board: string) => boardFrames.get(board) ?? boardFrames.get(`${board}@single`) ?? boardFrames.get(`${board}@full`);

/** Every artboard redraws its component instances with the components' pages as they are now
 *  (a component changed, was renamed, made or unmade). */
export async function refreshInstances(): Promise<void> {
  const doc = designSnapshot().doc;
  if (!doc) return;
  const pages: Record<string, string> = {};
  for (const c of componentBoards(doc)) if (!(c.title in pages)) pages[c.title] = await boardPage(boardKey(c)).catch(() => "");
  for (const f of boardFrames.values()) f.contentWindow?.postMessage({ source: "nyxs-design", cmd: "components", pages }, "*");
}

/** The artboard whose frame sent a message. */
export function boardOfWindow(win: Window): string | null {
  for (const [id, f] of boardFrames) if (f.contentWindow === win) return id;
  return null;
}
