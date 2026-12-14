import { listen } from "@tauri-apps/api/event";

/** Lets go of what was under the mouse: whatever shows on hover (a tooltip) hides, as when the
 *  mouse leaves the window. */
export function releaseHover(doc: Document = document): void {
  const under = [...doc.querySelectorAll(":hover")].pop();
  if (!under) return;
  for (const type of ["pointerout", "mouseout"]) {
    under.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, relatedTarget: null }));
  }
}

/** Keeps the app's idea of where the mouse is right while it's over a website of the browser
 *  panel. Returns what to call when the mouse goes onto the site.
 *
 *  WebKit goes on believing the mouse is where the app last saw it. When something moves under that
 *  place (the toolbar grows) it makes up a `mouseover` there, which would show a tooltip for a
 *  button nobody points at: one at the same place as the last real event is dropped. */
export function followPointer(win: Window = window): () => void {
  let away = false;
  let x = -1;
  let y = -1;
  const seen = (e: MouseEvent) => {
    if (away && e.clientX === x && e.clientY === y && e.type === "mousemove") return;
    away = false;
    x = e.clientX;
    y = e.clientY;
  };
  const madeUp = (e: MouseEvent) => {
    if (away && e.clientX === x && e.clientY === y) e.stopImmediatePropagation();
  };
  for (const type of ["mousemove", "mousedown", "mouseup"] as const) win.addEventListener(type, seen, true);
  for (const type of ["mouseover", "pointerover"] as const) win.addEventListener(type, madeUp, true);
  return () => {
    releaseHover(win.document);
    away = true;
  };
}

/** On macOS the app isn't told that the mouse went onto a website of the browser panel, which is a
 *  view of its own over the app; the native side says it (preview_webview/mac_holes.rs). */
export function installPagePointer(): void {
  const left = followPointer();
  void listen("preview-pointer", left).catch(() => undefined);
}
