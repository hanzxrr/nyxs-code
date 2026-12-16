import { onFrame } from "@/lib/frameClock";
import { svgSource } from "@/lib/mods/svg";
import { compileScene, nodeAt, wrap, type Scene, type SceneNode } from "./compile";
import { knownBoxes, Recent, rememberBoxes, sceneKey } from "./memo";
import { IDENTITY, multiply, Unsupported, type Matrix } from "./motion";

/** A piece drawn: its picture and the part of the scene it covers (x, y, width, height). */
interface Sprite {
  picture: ImageBitmap;
  box: number[];
}

/** How far around the scene a piece is looked for, in scene sizes, the first time and the last. */
const LOOKS = [1, 4];
/** The pixels of the picture a piece is looked for in. */
const LOOK_SIZE = 1200;
/** All the pieces together, in windowfuls: past it their memory costs more than it saves. */
const MAX_WINDOWFULS = 4;
const MAX_SIDE = 8192;

async function picture(source: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = svgSource(source);
  await img.decode();
  return img;
}

function canvasOf(w: number, h: number, read = false): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d", { willReadFrequently: read });
  if (!g) throw new Unsupported("no canvas to draw on");
  return [c, g];
}

/** The part of a picture with something drawn, or null when it's all clear. */
function drawnPart(g: CanvasRenderingContext2D, w: number, h: number): number[] | null {
  const { data } = g.getImageData(0, 0, w, h);
  let [left, top, right, bottom] = [w, h, -1, -1];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!data[(y * w + x) * 4 + 3]) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      bottom = y;
    }
  }
  return right < 0 ? null : [left, top, right + 1, bottom + 1];
}

/** Where a piece is, in the scene's units: first roughly, then close up for its exact edges. */
async function findBox(inside: string, width: number, height: number): Promise<number[] | null> {
  let area: number[] = [];
  let found: number[] | null = null;
  const look = async (a: number[]) => {
    const k = LOOK_SIZE / Math.max(a[2], a[3]);
    const [w, h] = [Math.max(1, Math.ceil(a[2] * k)), Math.max(1, Math.ceil(a[3] * k))];
    const [, g] = canvasOf(w, h, true);
    g.drawImage(await picture(wrap(inside, a, [w, h])), 0, 0, w, h);
    const part = drawnPart(g, w, h);
    const [px, py] = [a[2] / w, a[3] / h];
    return { part, w, h, px, py, box: part && [a[0] + part[0] * px, a[1] + part[1] * py, (part[2] - part[0]) * px, (part[3] - part[1]) * py] };
  };
  for (const around of LOOKS) {
    area = [-width * around, -height * around, width * (1 + 2 * around), height * (1 + 2 * around)];
    const seen = await look(area);
    const { part } = seen;
    found = seen.box;
    if (!part || (part[0] > 0 && part[1] > 0 && part[2] < seen.w && part[3] < seen.h)) break;
    if (around === LOOKS[LOOKS.length - 1]) throw new Unsupported("a piece with no end in sight");
  }
  if (!found) return null;
  const edge = (Math.max(area[2], area[3]) / LOOK_SIZE) * 2;
  return (await look([found[0] - edge, found[1] - edge, found[2] + edge * 2, found[3] + edge * 2])).box;
}

/** Scenes compiled before, or why they can't be: the theme coming back doesn't compile it again. */
const compiled = new Recent<Scene | Unsupported>(3);

function compiledScene(source: string): Scene {
  const key = sceneKey(source);
  let scene = compiled.get(key);
  if (scene === undefined) {
    try {
      scene = compileScene(source);
    } catch (e) {
      if (!(e instanceof Unsupported)) throw e;
      scene = e;
    }
    compiled.set(key, scene);
  }
  if (scene instanceof Unsupported) throw scene;
  return scene;
}

/**
 * Plays a theme's animated Svg on two canvases: `ground`, drawn once, and `stage`, where the pieces
 * move at up to 60 frames a second on the clock the app's other animations share.
 */
export class ScenePlayer {
  private sprites: (Sprite | null)[] = [];
  private boxes: (number[] | null)[] = [];
  private offClock: (() => void) | null = null;
  private time = 0;
  /** When it was last drawn. From the start, since the Svg shown meanwhile was already moving. */
  private last = performance.now();
  private played = false;
  private size = "";
  private dead = false;
  private readonly scene: Scene;
  private readonly source: string;
  private readonly ground: HTMLCanvasElement;
  private readonly stage: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D;

  /** Throws `Unsupported` when only the browser can play this scene. */
  constructor(source: string, ground: HTMLCanvasElement, stage: HTMLCanvasElement) {
    this.scene = compiledScene(source);
    this.source = source;
    this.ground = ground;
    this.stage = stage;
    const g = stage.getContext("2d");
    if (!g) throw new Unsupported("no canvas to draw on");
    this.g = g;
  }

  /** Draws the pieces for the window's size. Again after it changes; what was there stays until then. */
  async prepare(): Promise<void> {
    const { width, height, pieces } = this.scene;
    if (!this.boxes.length) {
      const known = knownBoxes(this.source, pieces.length);
      if (known) this.boxes = known;
      else {
        this.boxes = await Promise.all(pieces.map((p) => findBox(p.inside, width, height)));
        rememberBoxes(this.source, this.boxes);
      }
    }
    const { w, h, k, x, y } = this.place();
    const key = `${w}x${h}`;
    if (!w || !h || key === this.size) return;
    const sizes = pieces.map((p, i) => {
      const box = this.boxes[i];
      return box && [Math.ceil(box[2] * k * p.scale), Math.ceil(box[3] * k * p.scale)];
    });
    if (sizes.some((s) => s && Math.max(...s) > MAX_SIDE) || sizes.reduce((sum, s) => sum + (s ? s[0] * s[1] : 0), 0) > w * h * MAX_WINDOWFULS) {
      throw new Unsupported("pieces too large to keep");
    }
    const back = await picture(wrap(this.scene.ground, [0, 0, width, height], [Math.ceil(width * k), Math.ceil(height * k)]));
    const sprites = await Promise.all(
      pieces.map(async (p, i): Promise<Sprite | null> => {
        const box = this.boxes[i];
        const size = sizes[i];
        if (!box || !size) return null;
        // A clear pixel all around, so its edges stay soft when it turns.
        const [pw, ph] = [size[0] + 2, size[1] + 2];
        const [ux, uy] = [box[2] / size[0], box[3] / size[1]];
        const area = [box[0] - ux, box[1] - uy, box[2] + 2 * ux, box[3] + 2 * uy];
        const [c, g] = canvasOf(pw, ph);
        g.drawImage(await picture(wrap(p.inside, area, [pw, ph])), 0, 0, pw, ph);
        return { picture: await createImageBitmap(c), box: area };
      }),
    );
    if (this.dead) {
      for (const s of sprites) s?.picture.close();
      return;
    }
    for (const s of this.sprites) s?.picture.close();
    this.sprites = sprites;
    this.size = key;
    this.ground.width = this.stage.width = w;
    this.ground.height = this.stage.height = h;
    this.ground.getContext("2d")?.drawImage(back, x, y, width * k, height * k);
    this.draw();
  }

  /** The window in pixels, and the scene over it: filling it, centered, as `xMidYMid slice` says. */
  private place() {
    const dpr = window.devicePixelRatio || 1;
    const [w, h] = [Math.round(this.stage.clientWidth * dpr), Math.round(this.stage.clientHeight * dpr)];
    const k = Math.max(w / this.scene.width, h / this.scene.height);
    return { w, h, k, x: (w - this.scene.width * k) / 2, y: (h - this.scene.height * k) / 2 };
  }

  /** Draws the scene as it is `t` seconds in (by default, where it's playing). */
  draw(t = this.time): void {
    const { w, h, k, x, y } = this.place();
    const g = this.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.stage.width, this.stage.height);
    const base: Matrix = multiply([this.stage.width / (w || 1), 0, 0, this.stage.height / (h || 1), 0, 0], [k, 0, 0, k, x, y]);
    for (const n of this.scene.nodes) this.drawNode(n, t, base, 1);
  }

  private drawNode(n: SceneNode, t: number, above: Matrix, solid: number): void {
    const { matrix, opacity } = nodeAt(n, t, n.piece === null ? null : this.boxes[n.piece]);
    const alpha = solid * Math.min(1, Math.max(0, opacity));
    if (!alpha) return;
    const m = matrix === IDENTITY ? above : multiply(above, matrix);
    for (const c of n.children) this.drawNode(c, t, m, alpha);
    const s = n.piece === null ? null : this.sprites[n.piece];
    if (!s) return;
    this.g.setTransform(...m);
    this.g.globalAlpha = alpha;
    this.g.drawImage(s.picture, s.box[0], s.box[1], s.box[2], s.box[3]);
  }

  start(): void {
    if (this.offClock || this.dead) return;
    if (this.played) this.last = performance.now();
    this.played = true;
    this.offClock = onFrame(60, (now) => {
      this.time += Math.max(0, now - this.last) / 1000;
      this.last = now;
      this.draw();
    });
  }

  stop(): void {
    this.offClock?.();
    this.offClock = null;
  }

  dispose(): void {
    this.dead = true;
    this.stop();
    for (const s of this.sprites) s?.picture.close();
    this.sprites = [];
  }
}
