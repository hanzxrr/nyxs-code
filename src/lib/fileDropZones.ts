// Files dragged from outside the app onto a chat. One set of window listeners serves every chat on
// screen (split view has two), so they don't undo each other's drop effect.

interface FileDropZone {
  element: Element;
  onOver: (over: boolean) => void;
  onFiles: (files: FileList) => void;
}

/** The browser repeats `dragover` at least every 350 ms or so while a drag is over the page. This
 *  long without one means it ended with no event: the element under the pointer was removed. */
const DRAG_LOST_MS = 1000;

const zones = new Set<FileDropZone>();
let over: FileDropZone | null = null;
/** Where the drag last entered, to tell leaving the window from moving between elements. */
let entered: EventTarget | null = null;
/** A drag that started in the app: a picture of the chat also says it carries "Files". */
let fromApp = false;
let lost: ReturnType<typeof setTimeout> | undefined;

function show(next: FileDropZone | null) {
  clearTimeout(lost);
  if (next) lost = setTimeout(() => show(null), DRAG_LOST_MS);
  if (next === over) return;
  over?.onOver(false);
  over = next;
  next?.onOver(true);
}

const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
const zoneAt = (target: EventTarget | null) =>
  fromApp || !(target instanceof Node) ? null : ([...zones].find((z) => z.element.contains(target)) ?? null);

function onDragOver(e: DragEvent) {
  if (e.type === "dragenter") entered = e.target;
  if (!hasFiles(e)) return;
  // A drop zone of its own (a design's canvas, the video bin) takes the files over it.
  if (e.defaultPrevented) return show(null);
  // Also outside a chat: without this the webview would open the dropped file in place of the app.
  e.preventDefault();
  const zone = zoneAt(e.target);
  if (e.dataTransfer) e.dataTransfer.dropEffect = zone ? "copy" : "none";
  show(zone);
}

/** Entering an element comes before leaving the previous one, so only a drag that leaves the window
 *  or is cancelled (Escape) leaves the element it last entered. `relatedTarget` would say the same,
 *  but macOS's webview always gives null. */
function onDragLeave(e: DragEvent) {
  if (e.target !== entered) return;
  entered = null;
  show(null);
}

function onDrop(e: DragEvent) {
  entered = null;
  show(null);
  if (!hasFiles(e) || e.defaultPrevented) return;
  e.preventDefault();
  const files = e.dataTransfer?.files;
  if (files?.length) zoneAt(e.target)?.onFiles(files);
}

const endAppDrag = () => {
  fromApp = false;
};
function onDragStart() {
  fromApp = true;
  // `dragend` is lost when the dragged element is removed; the pointer only moves again once the
  // drag is over.
  window.addEventListener("pointermove", endAppDrag, { once: true });
}

const listeners = [
  ["dragenter", onDragOver],
  ["dragover", onDragOver],
  ["dragleave", onDragLeave],
  ["drop", onDrop],
] as const;

/** Hands `onFiles` the files dropped anywhere on `element`, and tells `onOver` while they're held
 *  over it. Returns what undoes it. */
export function addFileDropZone(zone: FileDropZone): () => void {
  if (zones.size === 0) {
    for (const [type, listener] of listeners) window.addEventListener(type, listener);
    window.addEventListener("dragstart", onDragStart, true);
    window.addEventListener("dragend", endAppDrag, true);
  }
  zones.add(zone);
  return () => {
    zones.delete(zone);
    if (over === zone) show(null);
    if (zones.size > 0) return;
    for (const [type, listener] of listeners) window.removeEventListener(type, listener);
    window.removeEventListener("dragstart", onDragStart, true);
    window.removeEventListener("dragend", endAppDrag, true);
    window.removeEventListener("pointermove", endAppDrag);
    entered = null;
    fromApp = false;
  };
}
