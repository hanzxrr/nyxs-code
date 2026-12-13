import { FPS, INK_MS, RESOLVED_AT, now, type InkNews, type InkOrder } from "./cues";
import { inkScene } from "./scene";

// The ink splash's own thread: it draws on the canvas the page hands over, so a page busy starting
// up can't make the animation stutter. page.ts is the page's side.

let scene: ReturnType<typeof inkScene> | null = null;
/** The frame on the canvas, to draw it again when the window changes size. */
let shown = -1;

const tell = (news: InkNews) => self.postMessage(news);

function play(): void {
  const start = now();
  const tick = () => {
    const ms = Math.min(now() - start, INK_MS);
    const frame = Math.floor((ms / 1000) * FPS);
    if (frame !== shown) scene?.draw((shown = frame));
    if (ms < INK_MS) requestAnimationFrame(tick);
  };
  tick();
  tell({ startedAt: start });
}

self.onmessage = ({ data: order }: MessageEvent<InkOrder>) => {
  try {
    if (order.type === "start") {
      order.canvas.addEventListener("webglcontextlost", () => tell("failed"));
      scene = inkScene(order.canvas, order.night);
      scene.resize(order.width, order.height, order.ratio);
      if (order.still) return scene.draw((shown = RESOLVED_AT));
      scene.warmUp();
      play();
    } else {
      scene?.resize(order.width, order.height, order.ratio);
      if (shown >= 0) scene?.draw(shown);
    }
  } catch (error) {
    console.warn("[ink splash]", error);
    scene = null;
    tell("failed");
  }
};
