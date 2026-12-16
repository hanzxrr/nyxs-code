import { invoke } from "@/lib/ipc";
import { placedPreviewAt, setPreviewWebviewBounds, type Bounds } from "@/lib/previewWebview";

/**
 * How a website follows the side panel's edge while it's dragged, on Windows.
 *
 * The website is a window of its own over the app's page, so three things have to reach the
 * screen together, and each takes its own time: the app's frame with the new edge, the website's
 * window, and the website laid out at its new width. Sent at once, the window got there some
 * 40 ms before the edge and covered the chat, and the layout came last, with an empty strip
 * beside it. So the page is asked for its width first and the window waits for the edge.
 *
 * The layout is also what costs: WebView2 draws the app and its websites in one GPU process, and
 * a page resized on every frame halved the app's own frames. The window moves and cuts the page
 * on every frame, which is cheap, and the page gets its width at a pace.
 */

/** The page gets a new width at most this often. */
const PAGE_EVERY_MS = 25;
/** How long the app's frame takes to reach the screen: at least this time and this many frames
 *  (a busy app has several on their way). The window waits that long, a bit less when the panel
 *  narrows: arriving early it uncovers the panel, arriving late it covers the chat. */
const WIDER = { ms: 22, frames: 3 };
const NARROWER = { ms: 12, frames: 2 };

interface Drag {
  /** Where the box has been; the first is where the window is. */
  trail: { at: number; frame: number; b: Bounds }[];
  frame: number;
  /** The width the page has, and when it got it. */
  page: number;
  pageAt: number;
  sent: string;
  raf: number;
}

const drags = new Map<string, Drag>();

/** The tab's box is at `b` now, with the panel's edge still being dragged. */
export function followPanelDrag(tab: string, b: Bounds): void {
  let drag = drags.get(tab);
  if (!drag) {
    const from = placedPreviewAt(tab) ?? b;
    const d: Drag = { trail: [{ at: 0, frame: 0, b: from }], frame: 0, page: from.width, pageAt: -Infinity, sent: "", raf: 0 };
    const tick = () => {
      d.frame++;
      step(tab, d);
      d.raf = requestAnimationFrame(tick);
    };
    d.raf = requestAnimationFrame(tick);
    drags.set(tab, d);
    drag = d;
  }
  drag.trail.push({ at: performance.now(), frame: drag.frame, b });
}

function step(tab: string, d: Drag): void {
  const now = performance.now();
  const newest = d.trail[d.trail.length - 1].b;
  if (newest.width !== d.page && now - d.pageAt >= PAGE_EVERY_MS) {
    d.page = newest.width;
    d.pageAt = now;
  }
  while (d.trail.length > 1) {
    const next = d.trail[1];
    const wait = next.b.width > d.trail[0].b.width ? WIDER : NARROWER;
    if (now - next.at < wait.ms || d.frame - next.frame < wait.frames) break;
    d.trail.shift();
  }
  const { b } = d.trail[0];
  const key = `${b.x} ${b.y} ${b.width} ${b.height} ${d.page}`;
  if (key === d.sent) return;
  d.sent = key;
  setPreviewWebviewBounds(tab, { ...b, pageWidth: d.page });
}

/** The edge was let go, or the tab left: its page goes where it's told again. */
export function endPanelDrag(tab: string): void {
  const d = drags.get(tab);
  if (!d) return;
  cancelAnimationFrame(d.raf);
  drags.delete(tab);
}

const PAGE_COLOR =
  '[document.body, document.documentElement].map((e) => e ? getComputedStyle(e).backgroundColor : "").find((c) => c && c !== "rgba(0, 0, 0, 0)") || "rgb(255, 255, 255)"';

/** The color of the tab's page, for what shows between it and the edge while one waits for the
 *  other: the panel's own was a dark strip beside a white page. Null when the page doesn't say. */
export async function pageColor(tab: string): Promise<string | null> {
  const answer = await invoke<string>("preview_agent_run", { tab, cmd: "eval", args: { expression: PAGE_COLOR }, timeoutMs: 1000 }).catch(() => "");
  return /rgba?\([^()]+\)/.exec(String(answer))?.[0] ?? null;
}
