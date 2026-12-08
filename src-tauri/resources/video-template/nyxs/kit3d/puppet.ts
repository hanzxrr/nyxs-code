// The kit's own cast, drawn in code: gumdrop heads with a big round nose, wide-set eyes, tube limbs,
// four-finger hands and chunky boots. One drawing turns from side to side by sliding its features, so a
// character can look anywhere between left, the camera and right.
import { clamp, lerp, rnd, rnd1, smoother } from "./math";
import { gripOfDrawing, type Big, type Grip } from "./grip";
import type { HeldObject } from "./objects3d";
import type { Face, Hand, Limb, Pose } from "./poses";
import { CARD_H, CARD_W, CX, FLOOR, HANG_MAX, PALM, rigOf, type Arm, type HandGoal, type P, type Rig } from "./rig";

export type Hair = "none" | "tuft" | "short" | "bob" | "long" | "bun" | "curly" | "spiky" | "bald";
export type Hat = "none" | "cap" | "beanie" | "topHat" | "crown" | "helmet" | "straw" | "chef" | "captain" | "bandana";
export type Outfit = "tee" | "coat" | "suit" | "dress" | "overalls" | "robe" | "uniform";
export type Beard = "none" | "moustache" | "full" | "stubble";
export type Shoes = "boot" | "sneaker" | "dress" | "flat";

/** What a character looks like. Colours are `#rrggbb`. */
export type Design = {
  skin?: string;
  hair?: Hair;
  hairColor?: string;
  hat?: Hat;
  hatColor?: string;
  outfit?: Outfit;
  /** Main colour of the clothes. */
  top?: string;
  bottom?: string;
  accent?: string;
  boots?: string;
  /** What the feet wear in 3D; by default it follows the outfit. */
  shoes?: Shoes;
  beard?: Beard;
  glasses?: boolean;
  /** 1 is average. */
  wide?: number;
  headSize?: number;
  noseSize?: number;
  noseColor?: string;
  /** Metres from the soles to the top of the head (default 1.7). */
  height?: number;
};

export { CARD_H, CARD_W } from "./rig";
/** Room around the design on a character's canvas, for big hair, hats and leaning poses. */
export const PAD_X = 150;
export const PAD_TOP = 150;
/** Units between the soles and the top of the head. */
export const BODY_UNITS = 900;
export const FEET_V = (CARD_H - FLOOR) / (CARD_H + PAD_TOP);

export const INK = "#2a1a2c";
type Ctx = CanvasRenderingContext2D;

/** Darker (negative) or lighter: shadows lean to violet, so flat colours look painted. */
export function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => clamp(k < 0 ? v * (1 + k) : v + (255 - v) * k, 0, 255);
  const rgb = [f((n >> 16) & 255), f((n >> 8) & 255), f(n & 255)];
  const t = k < 0 ? -k * 0.25 : 0;
  const mixed = [lerp(rgb[0], 52, t), lerp(rgb[1], 24, t), lerp(rgb[2], 84, t)];
  return `#${mixed.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
}

/** Fills a shape with a brush-like outline: thin above, heavier below and to the right. */
function part(c: Ctx, path: Path2D, fill: string, line = 10) {
  c.save();
  c.lineJoin = c.lineCap = "round";
  c.strokeStyle = INK;
  c.fillStyle = INK;
  c.save();
  c.translate(line * 0.16, line * 0.34);
  c.lineWidth = line;
  c.stroke(path);
  c.fill(path);
  c.restore();
  c.lineWidth = line * 0.86;
  c.stroke(path);
  c.fillStyle = fill;
  c.fill(path);
  c.restore();
}

function inside(c: Ctx, path: Path2D, draw: () => void) {
  c.save();
  c.clip(path);
  draw();
  c.restore();
}

function line(c: Ctx, pts: P[], width: number, color = INK) {
  c.save();
  c.lineJoin = c.lineCap = "round";
  c.lineWidth = width;
  c.strokeStyle = color;
  c.beginPath();
  c.moveTo(pts[0].x, pts[0].y);
  if (pts.length === 3) c.quadraticCurveTo(pts[1].x, pts[1].y, pts[2].x, pts[2].y);
  else for (const p of pts.slice(1)) c.lineTo(p.x, p.y);
  c.stroke();
  c.restore();
}

/** Two bones with a rounded joint, as one tube. `half` leaves out the first bone, with an open end. */
function tube(c: Ctx, a: P, j: P, b: P, width: number, fill: string, half = false, ink = 10) {
  // A curve through the joint: the control point sits beyond it.
  const q = { x: j.x * 1.35 - (a.x + b.x) * 0.175, y: j.y * 1.35 - (a.y + b.y) * 0.175 };
  const curve = (t: number) => {
    const p = new Path2D();
    const at = (from: number, by: number, to: number) => lerp(lerp(from, by, t), lerp(by, to, t), t);
    p.moveTo(at(a.x, q.x, b.x), at(a.y, q.y, b.y));
    p.quadraticCurveTo(lerp(q.x, b.x, t), lerp(q.y, b.y, t), b.x, b.y);
    return p;
  };
  const p = curve(half ? 0.5 : 0);
  c.save();
  c.lineJoin = "round";
  c.lineCap = half ? "butt" : "round";
  c.strokeStyle = INK;
  c.save();
  c.translate(ink * 0.12, ink * 0.26);
  c.lineWidth = width + ink * 1.8;
  c.stroke(p);
  c.restore();
  c.lineWidth = width + ink * 1.7;
  c.stroke(p);
  c.strokeStyle = fill;
  c.lineWidth = width;
  // Its colour starts a little before its outline, or the outline would cross the elbow.
  c.stroke(half ? curve(0.42) : p);
  c.restore();
}

const ell = (x: number, y: number, rx: number, ry: number, rot = 0) => {
  const p = new Path2D();
  p.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot, 0, Math.PI * 2);
  return p;
};
const toRad = (d: number) => (d * Math.PI) / 180;

/** Besides the thumb. Four in all, as cartoons have: five get lost at the size of a phone. */
const FINGERS = 3;
const FINGER_W = 20;
const GRIP = { curl: 1, spread: 0, index: 0 };

/** A hand at the end of a forearm that points to +x, with the middle of the palm at the origin. `thumb` is its side, -1..1. */
function drawHand(c: Ctx, skin: string, hand: Hand, thumb: number) {
  const { curl, spread, index } = hand;
  const outline = new Path2D();
  outline.roundRect(-30, -28, lerp(50, 56, curl), 56, 22);
  const roots: { y: number; curl: number }[] = [];
  for (let i = 0; i < FINGERS; i++) {
    const u = (i / (FINGERS - 1)) * 2 - 1;
    // Next to the thumb is the first finger; the last one is the shortest.
    const near = (1 + u * thumb) / 2;
    const points = index * smoother(clamp(near * 2 - 1));
    const bent = curl * (1 - points);
    const length = (i === 1 ? 30 : lerp(24, 27, near)) * lerp(1.12 + 0.3 * points * curl, 0.12, bent);
    const y = u * 13;
    const angle = u * lerp(0.07, 0.36, spread);
    const finger = new Path2D();
    finger.roundRect(-FINGER_W / 2, -FINGER_W / 2, length + FINGER_W, FINGER_W, FINGER_W / 2);
    outline.addPath(finger, new DOMMatrix().translate(10, y).rotate((angle * 180) / Math.PI));
    roots.push({ y, curl: bent });
  }
  const thumbPath = new Path2D();
  const out = new Path2D();
  const thumbLength = lerp(26, 22, curl);
  out.roundRect(-11, -11, thumbLength + 22, 22, 11);
  // Out to its side when the hand is open, across the fingers when it's closed.
  const side = thumb * lerp(19, 13, curl);
  const aim = thumb * lerp(lerp(0.72, 1.08, spread), -0.5, curl);
  thumbPath.addPath(out, new DOMMatrix().translate(-13, side).rotate((aim * 180) / Math.PI));
  const behind = curl < 0.5;
  if (behind) outline.addPath(thumbPath);
  part(c, outline, skin, 9);
  for (let i = 1; i < FINGERS; i++) {
    const y = (roots[i - 1].y + roots[i].y) / 2;
    const bent = Math.min(roots[i - 1].curl, roots[i].curl);
    line(c, [{ x: lerp(13, 8, bent), y: y * 1.02 }, { x: lerp(lerp(28, 20, spread), 24, bent), y: y * lerp(1.04, 1.3, bent) }], 4.5);
  }
  if (!behind) part(c, thumbPath, skin, 7);
}

/** A hand that comes round the edge of a flat thing: the edge is at x 0, and the fingers lie on it towards +x. */
function drawHandOver(c: Ctx, skin: string, span = 37) {
  const reach = [span - 7, span, span - 5];
  const outline = new Path2D();
  const fingers = new Path2D();
  reach.forEach((x, i) => fingers.roundRect(-16, -31 + i * 20.5, x + 16, 21, 10.5));
  outline.roundRect(-34, -30, 40, 60, 19);
  outline.addPath(fingers);
  // What they press on is a little darker under them.
  c.save();
  c.translate(5, 7);
  c.fillStyle = "rgba(52,24,84,0.22)";
  c.fill(fingers);
  c.restore();
  part(c, outline, skin, 9);
  for (let i = 1; i < reach.length; i++) line(c, [{ x: -8, y: -31 + i * 20.5 }, { x: span - 15, y: -31 + i * 20.5 }], 4.5);
}

/** An ear with its rim, its hollow and its lobe. `k` is the side it points to. */
function drawEar(h: Ctx, skin: string, x: number, y: number, k: number) {
  h.save();
  h.translate(x, y);
  h.scale(k, 1);
  const ear = new Path2D("M-16 -30C-4 -52 34 -46 33 -14C32 6 20 12 17 24C14 42 -8 44 -15 26Z");
  part(h, ear, shade(skin, -0.05), 9);
  inside(h, ear, () => {
    h.fillStyle = shade(skin, -0.2);
    h.fill(new Path2D("M-18 -18C-4 -34 20 -32 20 -13C19 3 4 2 5 14C0 20 -12 18 -18 12Z"));
    h.fillStyle = "rgba(225,90,80,0.16)";
    h.fill(ell(4, 30, 14, 11));
  });
  const fold = shade(skin, -0.45);
  line(h, [{ x: -12, y: -20 }, { x: 14, y: -36 }, { x: 20, y: -12 }], 4.5, fold);
  line(h, [{ x: 19, y: -11 }, { x: 14, y: 2 }, { x: 5, y: 12 }], 4.5, fold);
  h.restore();
}

/** What a held thing is drawn with. Origin: the middle of the hand. */
export type HeldAt = { /** The other hand, from this one. */ other: P; frame: number; /** -1 left, 1 right: the way it looks. */ side: 1 | -1; turn: number; /** The hand: -1 the one on the left of the picture from the front, 1 the right one. */ k: 1 | -1; /** Direction of the forearm, radians. */ angle: number };
/** Something in a hand. */
export type Held = {
  hand?: "L" | "R";
  /**
   * "wrap" (default): the hand looks for the nearest edge of the drawing and closes its fingers round it,
   * whatever it is. "edge": a flat thing taken by its edge, as it's seen from the other side.
   * `heldSheet` does it for papers.
   */
  grip?: "wrap" | "edge";
  /**
   * A 3D object of one's own instead of the drawing (`heldObject`): its model, where it is taken and how it
   * is carried. One with `both` takes both hands, whatever `hand` says.
   */
  object?: HeldObject;
  /**
   * A 3D object the kit draws in the hand instead of the drawing; the fingers close on it by themselves.
   * "newspaper" and "box" take both hands, whatever `hand` says.
   */
  shape?:
    | "mug"
    | "briefcase"
    | "glass"
    | "bottle"
    | "can"
    | "phone"
    | "book"
    | "newspaper"
    | "box"
    | "waterBottle"
    | "thermos"
    | "coffeeCup"
    | "tablet"
    | "remote"
    | "letter"
    | "handbag"
    | "bouquet"
    | "hammer"
    | "umbrella"
    | "umbrellaClosed"
    | "pan"
    | "knife"
    | "fork"
    | "flashlight"
    | "suitcase";
  /** For a 3D prop: the handle's radius and which side of the hand its body lies on. */
  handle?: { radius: number; normal: readonly [number, number, number] };
  /** With "edge", where the fingers point on the picture, in radians: into the thing. */
  into?: number;
  /** With "edge", how far its fingers come over the thing (37). */
  span?: number;
  draw: (c: CanvasRenderingContext2D, at: HeldAt) => void;
  /** Where the arm takes it. Without it, the thing goes where the pose has the hand. */
  to?: "eye" | "mouth" | "chest" | ((at: { eye: P; mouth: P; chest: P; head: P; side: 1 | -1; turn: number }) => P);
  /** The point of the drawing that goes to `to`, from the hand. x grows away from the body's middle. */
  point?: readonly [number, number];
  /** In front of the face (default: when `to` is there). */
  over?: boolean;
  /** 0..1 how much the arm goes there (default 1): to bring it up and down. */
  reach?: number;
};
/** Where a worn thing is drawn. Head: origin at the neck, tilt included, up negative. Body: origin at the collar. */
export type WornAt = { H: number; W: number; turn: number; /** How far the features slide. */ t: number; side: 1 | -1; /** `side` without the jump at the front: for things that change sides. */ lean: number; frame: number; /** Width of the body. */ body: number; /** From the collar to the hip. */ torso: number; /** The neck, from the origin. */ neck: P; /** Degrees the head is tilted, as drawn. */ tilt: number };
export type Worn = {
  on?: "head" | "body";
  /**
   * Head: "behind" the skull or in "front" (default). Body: "under" the arms (default: aprons, bow ties),
   * "over" them and under the head (a braid, a scarf) or on "top" of everything.
   */
  layer?: "behind" | "front" | "under" | "over" | "top";
  draw: (c: CanvasRenderingContext2D, at: WornAt) => void;
};

/** Places on the canvas, for `extra`. */
export type ExtraAt = {
  handL: P;
  handR: P;
  head: P;
  neck: P;
  /** Degrees the head is tilted, as drawn. */
  tilt: number;
  /** Draws on the head: origin at the neck, tilt included, up negative. */
  onHead: (draw: () => void) => void;
  frame: number;
};

export type Drawing = {
  design: Design;
  pose: Pose;
  face: Face;
  /** -1 looks left, 0 at the camera, 1 right. */
  turn: number;
  back: boolean;
  /** Where the pupils point, -1..1. */
  gaze: readonly [number, number];
  hold?: readonly Held[];
  wear?: readonly Worn[];
  /** Draws something on top of everything, on the same canvas. */
  extra?: (c: CanvasRenderingContext2D, at: ExtraAt) => void;
  /** What blows its hair to the right of the picture (1 is a strong wind), at three moments a little apart. */
  air?: readonly [number, number, number];
  /** Design units the feet hang under the floor: sitting on something higher than the legs are long. */
  hang?: number;
  frame: number;
};

export const DEFAULT_DESIGN: Required<Omit<Design, "height" | "noseColor" | "shoes">> = {
  skin: "#f3b98a", hair: "tuft", hairColor: "#5b3524", hat: "none", hatColor: "#d94b3d", outfit: "tee", top: "#e8543f", bottom: "#3f5f9e",
  accent: "#f6c445", boots: "#6b3f2a", beard: "none", glasses: false, wide: 1, headSize: 1, noseSize: 1,
};

/** Without a `point`: what is held gets to the face and the hand stays under it, or it would hide the face. */
const MOUTH_POINT = [0, -72] as const;
const EYE_POINT = [0, -136] as const;

/** The joints of a drawing, with the hands where they hold things. */
export function puppetRig(d: Pick<Drawing, "design" | "pose" | "turn" | "back" | "hold">): Rig {
  const s = { ...DEFAULT_DESIGN, ...d.design };
  const goal = (hand: "L" | "R") => {
    const h = d.hold?.find((x) => (x.hand ?? "R") === hand && x.to);
    if (!h?.to || d.back) return undefined;
    const to = h.to;
    return (r: Rig): HandGoal => {
      const k = hand === "L" ? -1 : 1;
      const chest: P = { x: CX + r.turn * r.tw * 0.24, y: r.neck.y + 110 };
      // The eye it looks with: the one ahead.
      const e = r.turn >= 0 ? 1 : 1 - smoother(clamp(-r.turn / 0.1));
      const eye: P = { x: lerp(r.face.eyeL.x, r.face.eyeR.x, e), y: lerp(r.face.eyeL.y, r.face.eyeR.y, e) };
      const at = typeof to === "function" ? to({ eye, mouth: r.face.mouth, chest, head: r.neck, side: r.side, turn: r.turn }) : to === "eye" ? eye : to === "mouth" ? r.face.mouth : chest;
      const [px, py] = h.point ?? (to === "mouth" ? MOUTH_POINT : to === "eye" ? EYE_POINT : [0, 0]);
      return { target: { x: at.x - px * k, y: at.y - py }, weight: h.reach ?? 1, over: h.over ?? (to === "eye" || to === "mouth"), out: h.grip === "edge" || to === "eye" || to === "mouth" ? 1 : 0 };
    };
  };
  return rigOf(s, d.pose, d.turn, d.back, { L: goal("L"), R: goal("R") });
}

const heldFrom = (d: Drawing, r: Rig, a: Arm): HeldAt => {
  const b = a === r.armL ? r.armR : r.armL;
  return { frame: d.frame, side: r.side, turn: r.turn, k: a.k, angle: a.angle, other: { x: b.grip.x - a.grip.x, y: b.grip.y - a.grip.y } };
};

/** How a hand takes what is drawn at it. */
const gripAround = (d: Drawing, r: Rig, a: Arm): Grip | Big | null => {
  const held = d.back ? [] : (d.hold ?? []).filter((h) => (h.hand ?? "R") === (a.k < 0 ? "L" : "R") && h.grip !== "edge");
  if (!held.length) return null;
  const at = heldFrom(d, r, a);
  const draw = (to: Ctx) => {
    for (const h of held) {
      to.save();
      h.draw(to, at);
      to.restore();
    }
  };
  return gripOfDrawing(draw, { x: a.elbow.x - a.grip.x, y: a.elbow.y - a.grip.y });
};

/** Things too big for a hand are taken by their sides, with both if the other is free and gets there. */
function takeBig(d: Drawing): Drawing {
  if (d.back || !d.hold?.length) return d;
  const r = puppetRig(d);
  let hold = d.hold;
  for (const a of [r.armR, r.armL]) {
    const big = gripAround({ ...d, hold }, r, a);
    if (!big || !("weight" in big)) continue;
    const hand = a.k < 0 ? "L" : "R";
    const mine = hold.filter((h) => (h.hand ?? "R") === hand && h.grip !== "edge");
    const at = heldFrom(d, r, a);
    const edge = a.k < 0 ? big.left : big.right;
    const by = { x: a.grip.x + edge * big.weight, y: a.grip.y };
    const far = { x: a.grip.x + (a.k < 0 ? big.right : big.left), y: a.grip.y };
    const other = a.k < 0 ? r.armR : r.armL;
    const free = !hold.some((h) => (h.hand ?? "R") !== hand);
    const own: Held = { hand, grip: "edge", over: false, to: () => by, into: a.k < 0 ? 0 : Math.PI, draw: () => {} };
    const next: Held[] = [...hold.filter((h) => !mine.includes(h)), own];
    if (free && Math.hypot(far.x - other.shoulder.x, far.y - other.shoulder.y) < 226)
      next.push({ hand: a.k < 0 ? "R" : "L", grip: "edge", over: false, reach: big.weight, to: () => far, into: a.k < 0 ? Math.PI : 0, draw: () => {} });
    // It stays where it was; the hands are what moves.
    const got = puppetRig({ ...d, hold: next });
    const grip = (a.k < 0 ? got.armL : got.armR).grip;
    own.draw = (c) => {
      c.translate(a.grip.x - grip.x, a.grip.y - grip.y);
      for (const h of mine) {
        c.save();
        h.draw(c, at);
        c.restore();
      }
    };
    hold = next;
  }
  return hold === d.hold ? d : { ...d, hold };
}

/** Draws a character on a canvas already scaled to design units. */
export function drawPuppet(c: Ctx, drawing: Drawing) {
  const d = takeBig(drawing);
  const s = { ...DEFAULT_DESIGN, ...d.design };
  const { pose: p, face: f } = d;
  const r = puppetRig(d);
  const { turn, side, lean, prof, H, W, tw, bodyH, hipY, ty, by } = r;
  const sq = p.squash;
  const long = s.outfit === "coat" || s.outfit === "dress" || s.outfit === "robe";
  const skirt = s.outfit === "dress" || s.outfit === "robe";
  const sleeve = s.outfit === "overalls" ? s.accent : s.top;
  const trouser = skirt ? shade(s.skin, -0.06) : s.outfit === "overalls" ? s.top : s.bottom;
  const limbW = Math.sqrt(s.wide);

  c.save();
  // The whole figure leans from the feet, so a lean never slides them. Seen from the front a small
  // lean can't show; lying down always does.
  c.translate(CX, FLOOR);
  c.rotate(toRad(p.lean * lean * Math.max(prof, Math.abs(p.lean) > 40 ? 1 : 0.2)));
  c.translate(-CX, -FLOOR);

  const sway = p.sway ?? 0;
  c.translate(sway * (1 - prof), 0);

  // Legs. In a front view the swing shows as a lifted foot, not as a sideways step.
  const leg = (k: -1 | 1, l: Limb) => {
    const hx = CX + k * tw * lerp(0.27, 0.09, prof);
    const L = 112;
    const sw = toRad(l.swing);
    const bend = toRad(l.bend);
    const out = Math.sin(toRad(l.out)) * (1 - prof * 0.8) * k;
    // Seated and seen from the front the thigh points at us: the knee comes just under the hip and the
    // shin hangs. Read like a stride, the legs stood straight down and the sitter looked stood in the chair.
    const knee = { x: hx + (Math.sin(sw) * prof * side + out) * L, y: hipY + Math.cos(sw * lerp(0.4 + 0.6 * prof, 1, clamp(p.sit))) * L };
    const a2 = sw + bend;
    let fy = knee.y + Math.cos(a2 * (0.35 + 0.65 * prof)) * L;
    const standing = p.bob <= 0.12 && p.sit < 0.3 && Math.abs(p.lean) < 40;
    if (standing && l.bend > -14) fy = Math.max(fy, FLOOR - 30);
    fy = Math.min(fy, FLOOR - 30 + clamp(d.hang ?? 0, 0, HANG_MAX));
    const foot = { x: knee.x + (Math.sin(a2) * prof * side + out * 0.6) * L, y: fy };
    // Only a foot off the ground points down.
    const tilt = clamp((-l.bend - 10) / 70) * prof * clamp((FLOOR - 30 - fy) / 36);
    const step = l.foot;
    if (!step || step.on <= 0) return { hip: { x: hx, y: hipY - 10 }, knee, foot, tilt, k };
    // The step happens ahead and behind the hip, and is seen as much as the body is turned; the knee
    // bends forwards to let the foot get there.
    const down = FLOOR - 30 - hipY - step.y;
    const far = clamp(Math.hypot(step.x, down), 40, 2 * L - 0.5);
    const ax = step.x / Math.hypot(step.x, down);
    const ay = down / Math.hypot(step.x, down);
    const off = Math.sqrt(Math.max(0, L * L - (far / 2) ** 2));
    const place = (x: number, y: number): P => ({ x: hx + x * prof * side + out * L * 0.5 - sway * (1 - prof) * (y / Math.max(1, down)), y: hipY + y + x * 0.07 * (1 - prof) });
    const kneeStep = place((ax * far) / 2 + ay * off, (ay * far) / 2 - ax * off);
    const footStep = place(ax * far, ay * far);
    const mix = (from: P, to: P): P => ({ x: lerp(from.x, to.x, step.on), y: lerp(from.y, to.y, step.on) });
    return { hip: { x: hx, y: hipY - 10 }, knee: mix(knee, kneeStep), foot: mix(foot, footStep), tilt: lerp(tilt, (toRad(step.tilt) / 0.75) * prof, step.on), k };
  };
  const legL = leg(-1, p.legL);
  const legR = leg(1, p.legR);
  const drawLeg = (l: typeof legL) => {
    const dim = l.k === side ? -0.18 * smoother(clamp((prof - 0.1) / 0.35)) : 0;
    tube(c, l.hip, l.knee, l.foot, 56 * lerp(1, 0.92, prof) * limbW, shade(trouser, dim));
    c.save();
    c.translate(l.foot.x, l.foot.y);
    c.rotate(l.tilt * 0.75 * side);
    // Toes out from the front, both ahead from the side.
    const toes = lerp(l.k, side, smoother(clamp(prof / 0.5)));
    const len = lerp(20, 46, prof);
    const right = 40 + Math.max(0, toes) * len;
    const left = 40 + Math.max(0, -toes) * len;
    const boot = new Path2D();
    boot.moveTo(-37, -36);
    boot.lineTo(37, -36);
    boot.bezierCurveTo(39, -12, right, -10, right, 18);
    boot.quadraticCurveTo(right - 2, 30, right - 18, 30);
    boot.lineTo(-left + 18, 30);
    boot.quadraticCurveTo(-left + 2, 30, -left, 18);
    boot.bezierCurveTo(-left, -10, -39, -12, -37, -36);
    boot.closePath();
    part(c, boot, shade(s.boots, dim), 9);
    inside(c, boot, () => {
      c.fillStyle = shade(s.boots, -0.45);
      c.fillRect(-110, 15, 220, 30);
      c.fillStyle = shade(s.boots, 0.24);
      c.fillRect(-110, -42, 220, 17);
    });
    c.restore();
  };

  const byEdge = (a: Arm) => !d.back && (d.hold ?? []).some((h) => h.grip === "edge" && (h.hand ?? "R") === (a.k < 0 ? "L" : "R"));
  const holds = (a: Arm) => !d.back && (d.hold ?? []).some((h) => (h.hand ?? "R") === (a.k < 0 ? "L" : "R"));
  const heldAt = (a: Arm) => heldFrom(d, r, a);
  /** What is taken by its edge: in front of both arms, with the hands over its edges. */
  const drawEdges = () => {
    const taken = d.back ? [] : (d.hold ?? []).filter((h) => h.grip === "edge").map((h) => ({ h, a: (h.hand ?? "R") === "L" ? r.armL : r.armR }));
    for (const { h, a } of taken) {
      c.save();
      c.translate(a.grip.x, a.grip.y);
      h.draw(c, heldAt(a));
      c.restore();
    }
    for (const { h, a } of taken) {
      c.save();
      c.translate(a.grip.x, a.grip.y);
      const into = h.into ?? a.angle;
      c.rotate(into);
      // The first finger is the one on top, whichever the hand.
      if (Math.cos(into) < 0) c.scale(1, -1);
      drawHandOver(c, s.skin, h.span);
      c.restore();
    }
  };
  const grips = new Map<number, Grip | null>();
  const gripAt = (a: Arm): Grip | null => {
    if (!grips.has(a.k)) {
      const grip = gripAround(d, r, a);
      grips.set(a.k, grip && "into" in grip ? grip : null);
    }
    return grips.get(a.k) ?? null;
  };
  const drawArm = (arm: Arm, forearm = false) => {
    const color = shade(sleeve, -0.18 * arm.dim);
    const grip = gripAt(arm);
    let a = arm;
    if (grip) {
      // The arm goes to where the hand takes it; the thing stays where it is.
      const by = { x: -Math.cos(grip.into) * (grip.edge + 14), y: -Math.sin(grip.into) * (grip.edge + 14) };
      const to = { x: arm.grip.x + by.x, y: arm.grip.y + by.y };
      const angle = Math.atan2(to.y - arm.elbow.y, to.x - arm.elbow.x);
      a = { ...arm, grip: to, angle, wrist: { x: to.x - Math.cos(angle) * PALM, y: to.y - Math.sin(angle) * PALM } };
    }
    tube(c, a.shoulder, a.elbow, a.wrist, 46 * limbW, color, forearm);
    c.save();
    c.translate(a.grip.x, a.grip.y);
    c.rotate(a.angle);
    const cuff = new Path2D();
    cuff.roundRect(-48, -32, 24, 64, 10);
    part(c, cuff, s.outfit === "suit" || s.outfit === "uniform" ? "#fff6e4" : shade(sleeve, -0.24), 8);
    if (!byEdge(a) && !grip) drawHand(c, s.skin, holds(a) ? GRIP : a.hand, a.thumb);
    c.restore();
    drawThing(arm);
  };
  /** What a hand holds, and the fingers round it. */
  const drawThing = (arm: Arm) => {
    const grip = gripAt(arm);
    for (const h of d.hold ?? []) {
      if ((h.hand ?? "R") !== (arm.k < 0 ? "L" : "R") || d.back || h.grip === "edge") continue;
      c.save();
      c.translate(arm.grip.x, arm.grip.y);
      h.draw(c, heldAt(arm));
      c.restore();
    }
    if (grip) {
      c.save();
      c.translate(arm.grip.x - Math.cos(grip.into) * grip.edge, arm.grip.y - Math.sin(grip.into) * grip.edge);
      c.rotate(grip.into);
      if (Math.cos(grip.into) < 0) c.scale(1, -1);
      drawHandOver(c, s.skin, grip.span);
      c.restore();
    }
  };
  const chin = r.neck.y + 30;
  /** 0 the elbow is up by the face .. 1 it's under the chin. */
  const elbowLow = (a: Arm) => smoother(clamp((a.elbow.y - chin + 10) / 50));
  /** With the elbow up and out past the cheek, an arm in front of the face comes out under the corner of the jaw. */
  const underJaw = (a: Arm): Arm => {
    const past = a.over ? smoother(clamp((Math.abs(a.elbow.x - r.neck.x) - W * 0.3) / (W * 0.14))) * (1 - elbowLow(a)) : 0;
    return past > 0 ? { ...a, shoulder: { x: a.shoulder.x + a.k * 26 * past, y: lerp(a.shoulder.y, Math.max(a.shoulder.y, chin + 16), past) } } : a;
  };
  /** What shows of the far arm in front of the chest. */
  const clipFar = (a: Arm) => {
    // Out of the edge of the body, when its upper half is behind it.
    const outside = tw * 0.5 - 6;
    const edge = CX + side * lerp(lerp(tw * 0.75 + 60, -tw * 0.75 - 60, a.front), outside, a.behind);
    c.beginPath();
    c.rect(side > 0 ? edge : edge - 2000, -200, 2000, CARD_H + 400);
    c.clip();
  };
  /**
   * An arm that passes in front of the face. Its shoulder stays under the head, or the arm would come out
   * of the cheek; with the elbow up by the face, the whole arm is in front.
   */
  const drawArmOver = (a: Arm) => {
    const radius = 52 * elbowLow(a);
    c.save();
    if (a.behind > 0) clipFar(a);
    if (radius > 1) {
      const seen = new Path2D();
      seen.rect(-600, -600, 2400, 3000);
      const from = Math.asin(clamp((chin - a.shoulder.y) / radius, -1, 1));
      const hole = new Path2D();
      hole.arc(a.shoulder.x, a.shoulder.y, radius, from, Math.PI - from, true);
      hole.closePath();
      seen.addPath(hole);
      c.clip(seen, "evenodd");
    }
    drawArm(a);
    c.restore();
    if (radius <= 1) return;
    // The forearm and the hand are in front even where they pass by the shoulder.
    drawArm(a, true);
  };
  const body = torsoPath();
  const worn: WornAt = { H, W, turn, t: turn * W * 0.15, side, lean, frame: d.frame, body: tw, torso: hipY - ty, neck: { x: r.neck.x - CX, y: r.neck.y - ty }, tilt: (r.headTilt * 180) / Math.PI };
  const wears = (on: "head" | "body", layer: Worn["layer"], x = CX, y = ty) => {
    if (d.back) return;
    for (const w of d.wear ?? []) {
      if ((w.on ?? "head") !== on || (w.layer ?? (on === "head" ? "front" : "under")) !== layer) continue;
      c.save();
      c.translate(x, y);
      w.draw(c, worn);
      c.restore();
    }
  };
  const [farArm, nearArm] = (side > 0 ? [r.armR, r.armL] : [r.armL, r.armR]).map(underJaw);
  const [farLeg, nearLeg] = side > 0 ? [legR, legL] : [legL, legR];
  if (!d.back) {
    c.save();
    c.translate(r.neck.x, r.neck.y);
    c.rotate(r.headTilt);
    hairBehind(c, W / 2, -H * (1 - sq * 0.6));
    c.restore();
  }
  drawArm(farArm);
  if (d.back) drawArm(nearArm);
  drawLeg(farLeg);
  drawLeg(nearLeg);
  torso();
  wears("body", "under");
  if (!d.back) {
    // The far arm goes behind the chest little by little: its part in front shrinks towards its own edge.
    if (farArm.front > 0.001) {
      c.save();
      clipFar(farArm);
      drawArm(farArm);
      c.restore();
      if (farArm.behind > 0) drawArm(farArm, true);
    }
    drawArm(nearArm);
    // Which arm is on top changes at the front: turning left, the other one uncovers little by little.
    const under = turn < 0 ? 1 - smoother(clamp(prof / 0.1)) : 0;
    if (under > 0.001 && !nearArm.over && !farArm.over) {
      c.save();
      c.beginPath();
      c.rect(-200, -200, CX + 200 + lerp(-tw - 160, tw + 160, under), CARD_H + 400);
      c.clip();
      if (farArm.front > 0.5) drawArm(farArm);
      c.restore();
    }
    wears("body", "over");
  }

  c.save();
  c.translate(r.neck.x, r.neck.y);
  c.rotate(r.headTilt);
  wears("head", "behind", 0, 0);
  head(c);
  c.restore();
  wornFront();

  // A lowered arm is ahead of the body, so what it holds is in front of the head, as much as the arm is of the chest.
  if (!d.back)
    for (const a of [farArm, nearArm]) {
      if (a.over || a.raised > 0.5 || !gripAt(a) || a.front < 0.001) continue;
      c.save();
      if (a === farArm) clipFar(a);
      drawThing(a);
      c.restore();
    }
  if (farArm.over) drawArmOver(farArm);
  if (nearArm.over) drawArmOver(nearArm);
  drawEdges();
  wears("body", "top");
  const onHead = (draw: () => void) => {
    c.save();
    c.translate(r.neck.x, r.neck.y);
    c.rotate(r.headTilt);
    draw();
    c.restore();
  };
  d.extra?.(c, { handL: r.armL.grip, handR: r.armR.grip, head: { x: r.neck.x, y: r.neck.y - H * 0.5 }, neck: r.neck, tilt: (r.headTilt * 180) / Math.PI, onHead, frame: d.frame });
  c.restore();

  /** What the head wears. A moustache wider than the head goes behind an arm raised at its side. */
  function wornFront() {
    const up = [farArm, nearArm].filter((a) => a.raised > 0.5 && !a.over);
    const draw = (to: Ctx) => {
      to.save();
      to.translate(r.neck.x, r.neck.y);
      to.rotate(r.headTilt);
      for (const w of d.wear ?? []) {
        if ((w.on ?? "head") !== "head" || (w.layer ?? "front") !== "front") continue;
        to.save();
        w.draw(to, worn);
        to.restore();
      }
      to.restore();
    };
    if (d.back || !d.wear?.length) return;
    if (!up.length) return draw(c);
    // Drawn apart, the arms are cut out of it wherever it is off the head.
    const sheet = document.createElement("canvas");
    sheet.width = c.canvas.width;
    sheet.height = c.canvas.height;
    const own = sheet.getContext("2d")!;
    own.setTransform(c.getTransform());
    draw(own);
    const off = new Path2D();
    off.rect(-2000, -2000, 5000, 5000);
    const turnHead = new DOMMatrix().translate(r.neck.x, r.neck.y).rotate((r.headTilt * 180) / Math.PI);
    off.addPath(skullPath(), turnHead);
    own.save();
    own.clip(off, "evenodd");
    own.globalCompositeOperation = "destination-out";
    own.lineCap = own.lineJoin = "round";
    for (const a of up) {
      own.lineWidth = 46 * limbW + 18;
      own.beginPath();
      own.moveTo(a.shoulder.x, a.shoulder.y);
      own.quadraticCurveTo(a.elbow.x * 1.35 - (a.shoulder.x + a.wrist.x) * 0.175, a.elbow.y * 1.35 - (a.shoulder.y + a.wrist.y) * 0.175, a.wrist.x, a.wrist.y);
      own.stroke();
      own.beginPath();
      own.arc(a.grip.x, a.grip.y, 40, 0, 7);
      own.fill();
    }
    own.restore();
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(sheet, 0, 0);
    c.restore();
  }

  function skullPath() {
    const w = W / 2;
    const top = -H * (1 - sq * 0.6);
    const skull = new Path2D();
    skull.moveTo(0, 14);
    skull.bezierCurveTo(w * 0.7, 16, w * 1.06, -H * 0.06, w * 1.0, -H * 0.34);
    skull.bezierCurveTo(w * 0.95, top * 0.78, w * 0.66, top, w * 0.06, top);
    skull.bezierCurveTo(-w * 0.62, top * 1.01, -w * 0.94, top * 0.8, -w * 1.0, -H * 0.36);
    skull.bezierCurveTo(-w * 1.06, -H * 0.06, -w * 0.7, 16, 0, 14);
    skull.closePath();
    return skull;
  }

  function torsoPath() {
    const flare = skirt ? 1.42 : s.outfit === "coat" ? 1.16 : 1.02;
    const sw = tw * (s.outfit === "dress" ? 0.7 : 0.86) * 0.5;
    const t = new Path2D();
    t.moveTo(CX - sw, ty + 46);
    t.quadraticCurveTo(CX - sw, ty, CX - sw * 0.4, ty);
    t.lineTo(CX + sw * 0.4, ty);
    t.quadraticCurveTo(CX + sw, ty, CX + sw, ty + 46);
    t.bezierCurveTo(CX + tw * 0.56, ty + bodyH * 0.45, CX + tw * 0.52 * flare, by - 60, CX + tw * 0.5 * flare, by - 14);
    t.quadraticCurveTo(CX + tw * 0.5 * flare, by + 6, CX + tw * 0.4 * flare, by + 6);
    t.quadraticCurveTo(CX, by + 20, CX - tw * 0.4 * flare, by + 6);
    t.quadraticCurveTo(CX - tw * 0.5 * flare, by + 6, CX - tw * 0.5 * flare, by - 14);
    t.bezierCurveTo(CX - tw * 0.52 * flare, by - 60, CX - tw * 0.56, ty + bodyH * 0.45, CX - sw, ty + 46);
    t.closePath();
    return t;
  }

  function torso() {
    const t = body;
    part(c, t, s.top);
    inside(c, t, outfit);
    c.save();
    c.lineWidth = 8;
    c.strokeStyle = INK;
    c.lineJoin = "round";
    c.stroke(t);
    c.restore();
  }

  function shadeSide() {
    c.save();
    c.globalCompositeOperation = "multiply";
    c.fillStyle = "#c9b2d8";
    // Turning past the front, one side's shade fades out while the other's fades in.
    for (const k of [1, -1]) {
      const on = (1 + k * lean) / 2;
      if (on < 0.01) continue;
      c.globalAlpha = on;
      c.beginPath();
      c.moveTo(CX - k * tw * 0.16, by + 40);
      c.bezierCurveTo(CX - k * tw * 0.34, hipY - 60, CX - k * tw * 0.32, ty + 120, CX - k * tw * 0.26, ty - 20);
      c.lineTo(CX - k * tw * 2, ty - 20);
      c.lineTo(CX - k * tw * 2, by + 40);
      c.closePath();
      c.fill();
    }
    c.restore();
  }

  function outfit() {
    const cx = CX + turn * tw * 0.24;
    const full = (y: number, h: number, color: string) => {
      c.fillStyle = color;
      c.fillRect(0, y, CARD_W, h);
    };
    c.lineJoin = c.lineCap = "round";
    if (s.outfit === "overalls") {
      full(0, ty + 128, s.accent);
      if (d.back) {
        line(c, [{ x: CX - tw * 0.25, y: ty }, { x: CX + tw * 0.2, y: ty + 140 }], 26, s.top);
        line(c, [{ x: CX + tw * 0.25, y: ty }, { x: CX - tw * 0.2, y: ty + 140 }], 26, s.top);
      } else {
        c.fillStyle = s.top;
        c.fillRect(cx - tw * 0.27, ty + 104, tw * 0.54, 90);
        c.fillRect(cx - tw * 0.29, ty, 26, 130);
        c.fillRect(cx + tw * 0.29 - 26, ty, 26, 130);
        line(c, [{ x: cx - tw * 0.27, y: ty + 128 }, { x: cx - tw * 0.27, y: ty + 104 }, { x: cx + tw * 0.27, y: ty + 104 }, { x: cx + tw * 0.27, y: ty + 128 }], 6);
        c.fillStyle = "#ffe9a8";
        for (const k of [-1, 1]) c.fill(ell(cx + k * (tw * 0.29 - 13), ty + 116, 9, 9));
        line(c, [{ x: cx - 34, y: ty + 168 }, { x: cx + 34, y: ty + 168 }], 5);
        line(c, [{ x: cx - 34, y: ty + 168 }, { x: cx, y: ty + 250 }, { x: cx + 34, y: ty + 168 }], 5);
      }
    } else if (s.outfit === "tee") {
      if (!d.back) {
        full(hipY - 152, 36, s.accent);
        full(hipY - 122, 6, shade(s.accent, -0.25));
      }
      full(hipY - 16, 200, trouser);
      full(hipY - 22, 8, INK);
    } else if (!d.back && (s.outfit === "suit" || s.outfit === "coat")) {
      c.fillStyle = "#fff6e4";
      c.beginPath();
      c.moveTo(cx - 50, ty - 10);
      c.lineTo(cx + 50, ty - 10);
      c.lineTo(cx + 6, ty + 150);
      c.lineTo(cx - 6, ty + 150);
      c.fill();
      c.lineWidth = 5;
      c.strokeStyle = INK;
      c.fillStyle = s.accent;
      c.beginPath();
      c.moveTo(cx - 15, ty + 24);
      c.lineTo(cx + 15, ty + 24);
      c.lineTo(cx + 18, ty + 116);
      c.lineTo(cx, ty + 142);
      c.lineTo(cx - 18, ty + 116);
      c.closePath();
      c.fill();
      c.stroke();
      c.fillStyle = shade(s.top, 0.16);
      for (const k of [-1, 1]) {
        c.beginPath();
        c.moveTo(cx + k * 36, ty - 10);
        c.lineTo(cx + k * 74, ty + 40);
        c.lineTo(cx + k * 8, ty + 154);
        c.closePath();
        c.fill();
        c.stroke();
      }
      line(c, [{ x: cx, y: ty + 152 }, { x: cx, y: by + 20 }], 6);
      c.fillStyle = s.accent;
      for (let i = 0; i < (long ? 3 : 2); i++) c.fill(ell(cx + 22, ty + 182 + i * 54, 9, 9));
      if (!long) full(hipY - 2, 200, trouser);
    } else if (s.outfit === "uniform") {
      full(hipY - 56, 42, s.accent);
      full(hipY - 58, 5, INK);
      full(hipY - 16, 5, INK);
      if (!d.back) {
        line(c, [{ x: cx, y: ty }, { x: cx, y: hipY - 56 }], 6);
        c.lineWidth = 4;
        c.strokeStyle = INK;
        for (let i = 0; i < 3; i++) {
          for (const k of [-1, 1]) {
            c.fillStyle = "#ffe28a";
            c.fill(ell(cx + k * 36, ty + 62 + i * 46, 11, 11));
            c.stroke(ell(cx + k * 36, ty + 62 + i * 46, 11, 11));
          }
        }
        c.fillStyle = "#ffe28a";
        c.fillRect(cx - 24, hipY - 62, 48, 52);
        c.strokeRect(cx - 24, hipY - 62, 48, 52);
      }
    } else if (s.outfit === "robe") {
      if (!d.back) {
        line(c, [{ x: cx - 54, y: ty - 10 }, { x: cx + 8, y: ty + 130 }, { x: cx - 4, y: by + 20 }], 22, s.accent);
        line(c, [{ x: cx + 54, y: ty - 10 }, { x: cx + 4, y: ty + 120 }], 22, s.accent);
      }
      full(hipY - 84, 34, s.accent);
      if (!d.back) line(c, [{ x: cx + 10, y: hipY - 52 }, { x: cx + 26, y: hipY + 34 }], 18, s.accent);
    } else if (s.outfit === "dress") {
      full(hipY - 112, 26, s.accent);
      full(by - 26, 44, s.accent);
      if (!d.back) {
        c.fillStyle = s.accent;
        c.beginPath();
        c.moveTo(cx - 46, ty - 10);
        c.quadraticCurveTo(cx, ty + 74, cx + 46, ty - 10);
        c.fill();
      }
    }
    shadeSide();
  }

  /** How far the air takes a lock that would go `units` in a strong wind. It gives less the more it blows. */
  function blown(units: number, i = 0) {
    const v = d.air?.[((i % 3) + 3) % 3] ?? 0;
    return (units * v * 1.35) / (1 + 0.35 * Math.abs(v));
  }

  /** Long hair falls behind the body; over it, it would look like a beard. Seen from behind, it's in front. */
  function hairBehind(h: Ctx, w: number, top: number) {
    if (s.hair !== "long" && s.hair !== "bob") return;
    const drop = s.hair === "long" ? 150 : 24;
    const back = new Path2D();
    back.moveTo(0, top - 18);
    const far = s.hair === "long" ? 104 : 62;
    // It lifts as it goes to its side.
    const tip = (x: number, y: number, k: number, i: number): [number, number] => {
      const by = blown(far * k, i);
      return [x + by, y - Math.abs(by) * 0.34 - Math.max(0, by * Math.sign(x)) * 0.2];
    };
    back.bezierCurveTo(w * 1.2, top - 22, w * 1.26, -H * 0.5, ...tip(w * 1.14, drop * 0.5, 0.45, 0));
    back.quadraticCurveTo(...tip(w * 1.1, drop + 10, 0.9, 0), ...tip(w * 0.6, drop, 1, 1));
    const [ax, ay] = tip(w * 0.6, drop, 1, 1);
    const [bx, by] = tip(-w * 0.6, drop, 1, 2);
    const wave = blown(26, 2) - blown(26, 1);
    back.bezierCurveTo(lerp(ax, bx, 0.33), ay + wave, lerp(ax, bx, 0.66), by - wave, bx, by);
    back.quadraticCurveTo(...tip(-w * 1.1, drop + 10, 0.9, 2), ...tip(-w * 1.14, drop * 0.5, 0.45, 2));
    back.bezierCurveTo(-w * 1.26, -H * 0.5, -w * 1.2, top - 22, 0, top - 18);
    back.closePath();
    part(h, back, shade(s.hairColor, -0.18));
  }

  /** Origin at the neck; up is negative. */
  function head(h: Ctx) {
    const w = W / 2;
    const top = -H * (1 - sq * 0.6);
    const t = turn * W * 0.15;
    const skull = skullPath();
    const hairy = s.hair !== "none" && s.hair !== "bald";
    if (d.back) hairBehind(h, w, top);
    if (s.hair === "bun") part(h, ell(-t * 1.1 + blown(9), top - 26, 56, 50), s.hairColor);
    for (const k of [-1, 1]) {
      // The ear on the side it looks towards hides behind the face; the other comes round to the front.
      const away = smoother(clamp(prof / 0.4));
      // Long hair covers them.
      if (away >= 1 || s.hair === "long" || s.hair === "bob") continue;
      drawEar(h, s.skin, k * w * (0.99 - 0.24 * away) - t * 0.5, -H * 0.37, k);
    }
    part(h, skull, s.skin, 12);
    inside(h, skull, () => {
      const g = h.createRadialGradient(t * 1.2 + w * 0.2, -H * 0.62, H * 0.2, t * 0.8, -H * 0.5, H * 0.82);
      g.addColorStop(0.45, "rgba(120,50,110,0)");
      g.addColorStop(1, "rgba(120,50,110,0.3)");
      h.fillStyle = g;
      h.fillRect(-W, -H * 1.4, W * 2, H * 1.8);
      if (!d.back && (s.beard === "full" || s.beard === "stubble")) {
        h.fillStyle = s.beard === "full" ? s.hairColor : shade(s.skin, -0.2);
        h.beginPath();
        h.moveTo(-W, -H * 0.36);
        h.quadraticCurveTo(-w * 0.7 + t, -H * 0.3, -w * 0.46 + t, -H * 0.3);
        h.quadraticCurveTo(t, -H * 0.4, w * 0.46 + t, -H * 0.3);
        h.quadraticCurveTo(w * 0.7 + t, -H * 0.3, W, -H * 0.36);
        h.lineTo(W, 60);
        h.lineTo(-W, 60);
        h.fill();
      }
      if (d.back && hairy) {
        h.fillStyle = s.hairColor;
        h.fillRect(-W, top - 40, W * 2, H * 0.94);
      }
    });
    if (!d.back) features(h, w, t);
    const ear = smoother(clamp((prof - 0.06) / 0.34));
    if (!d.back && ear > 0.02 && s.hair !== "long" && s.hair !== "bob") {
      // It comes out from behind the cheek: the part inside its edge shows little by little.
      h.save();
      h.beginPath();
      const inner = lerp(w * 1.0, w * 0.25, ear);
      h.rect(side > 0 ? -W : inner, -H, W - inner, H);
      h.clip();
      drawEar(h, s.skin, -side * w * lerp(0.99, 0.6, prof), -H * 0.35, -side);
      h.restore();
    }
    hairFront(h, w, top, t, hairy);
    hat(h, w, top, t);
  }

  function features(h: Ctx, w: number, t: number) {
    const ey = -H * 0.47;
    const gap = W * 0.205 * (1 - prof * 0.3);
    const shift = t * 1.12;
    if (f.blush > 0.05) {
      h.fillStyle = `rgba(232,72,84,${0.36 * Math.min(1, f.blush + 0.2)})`;
      for (const k of [-1, 1]) h.fill(ell(shift + k * gap * 1.75, -H * 0.24, 34, 22));
    }
    for (const k of [-1, 1]) eye(h, k, k * gap + shift, ey, gap);
    mouth(h, shift + turn * W * 0.05);
    // The nose goes last: it is the biggest thing on the face.
    const nx = shift + turn * W * 0.14;
    const ny = -H * 0.35;
    const n = 31 * s.noseSize;
    part(h, ell(nx, ny, n * (1 + prof * 0.12), n * 0.92), d.design.noseColor ?? shade(s.skin, -0.14), 8);
    h.fillStyle = "rgba(255,255,255,0.42)";
    h.fill(ell(nx - n * 0.26, ny - n * 0.36, n * 0.28, n * 0.2, -0.5));
    if (s.beard === "moustache" || s.beard === "full") {
      const m = new Path2D();
      const my = -H * 0.245;
      m.moveTo(nx, my - 12);
      m.bezierCurveTo(nx + 40, my - 26, nx + 78, my - 8, nx + 92, my + 12);
      m.bezierCurveTo(nx + 60, my + 18, nx + 26, my + 20, nx, my + 6);
      m.bezierCurveTo(nx - 26, my + 20, nx - 60, my + 18, nx - 92, my + 12);
      m.bezierCurveTo(nx - 78, my - 8, nx - 40, my - 26, nx, my - 12);
      part(h, m, s.hairColor, 8);
    }
    if (s.glasses) {
      h.lineWidth = 9;
      h.strokeStyle = INK;
      for (const k of [-1, 1]) {
        const e = ell(shift + k * gap, ey, 50, 50);
        h.fillStyle = "rgba(200,232,255,0.26)";
        h.fill(e);
        h.stroke(e);
      }
      line(h, [{ x: shift - gap + 50, y: ey }, { x: shift, y: ey - 12 }, { x: shift + gap - 50, y: ey }], 9);
    }
    if (f.sweat > 0.05) {
      const z = 26 * f.sweat;
      const x = w * 0.78 * lean + t * 0.2;
      const y = -H * 0.72;
      const q = new Path2D();
      q.moveTo(x, y - z * 1.3);
      q.bezierCurveTo(x + z * 1.3, y + z * 0.2, x + z * 0.8, y + z, x, y + z);
      q.bezierCurveTo(x - z * 0.8, y + z, x - z * 1.3, y + z * 0.2, x, y - z * 1.3);
      part(h, q, "#9adcff", 6);
    }
    if (f.tears > 0.05) {
      for (const k of [-1, 1]) {
        const x = shift + k * gap;
        const tear = new Path2D();
        tear.moveTo(x - 15, ey + 34);
        tear.quadraticCurveTo(x - 22, -H * 0.1, x - 26, -2);
        tear.lineTo(x + 26, -2);
        tear.quadraticCurveTo(x + 22, -H * 0.1, x + 15, ey + 34);
        tear.closePath();
        part(h, tear, "#9adcff", 5);
      }
    }
  }

  function eye(h: Ctx, k: number, ex: number, ey: number, gap: number) {
    const near = k === side ? 1 : 1 - prof * 0.2;
    const rx = Math.min(33 * f.eye * near * s.headSize, gap * 0.96);
    const ry = 41 * f.eye * s.headSize;
    if (f.out > 0.5) {
      line(h, [{ x: ex - 24, y: ey - 24 }, { x: ex + 24, y: ey + 24 }], 12);
      line(h, [{ x: ex + 24, y: ey - 24 }, { x: ex - 24, y: ey + 24 }], 12);
    } else if (f.arcs > 0.5 || f.eyeOpen < 0.1) {
      const up = f.arcs > 0.5 ? -1 : 0.7;
      line(h, [{ x: ex - rx, y: ey + 8 }, { x: ex, y: ey + 8 + up * 46 }, { x: ex + rx, y: ey + 8 }], 11);
    } else if (f.hearts > 0.5) {
      const z = 40;
      const heart = new Path2D();
      heart.moveTo(ex, ey + z * 0.8);
      heart.bezierCurveTo(ex - z * 1.5, ey - z * 0.1, ex - z * 0.8, ey - z * 1.2, ex, ey - z * 0.4);
      heart.bezierCurveTo(ex + z * 0.8, ey - z * 1.2, ex + z * 1.5, ey - z * 0.1, ex, ey + z * 0.8);
      part(h, heart, "#f0405a", 8);
    } else {
      const open = clamp(f.eyeOpen, 0.1, 1.2);
      const white = ell(ex, ey, rx, ry);
      part(h, white, "#fffdf6", 8);
      inside(h, white, () => {
        const px = ex + (d.gaze[0] * 0.42 + turn * 0.22) * rx;
        const py = ey + d.gaze[1] * 0.4 * ry + 4;
        h.fillStyle = INK;
        h.fill(ell(px, py, 18.5 * f.pupil * near, 23 * f.pupil));
        h.fillStyle = "#fffdf6";
        h.fill(ell(px + 6 * f.pupil, py - 9 * f.pupil, 5.5 * f.pupil, 6.5 * f.pupil));
        if (open < 0.95) {
          // The lid comes down from above, with its own ink line.
          const lid = ey - ry + (1 - open) * ry * 1.7;
          h.fillStyle = shade(s.skin, -0.12);
          h.fillRect(ex - rx - 10, ey - ry - 20, rx * 2 + 20, lid - ey + ry + 20);
          h.fillStyle = INK;
          h.fillRect(ex - rx - 10, lid - 5, rx * 2 + 20, 10);
        }
      });
    }
    const skew = f.browSkew * lerp(0.35, -1, (1 + k * lean) / 2) * 30;
    const y = ey - ry - 22 - f.brow * 26 + skew + Math.max(0, f.browTilt) * 12;
    // The end near the nose goes down when angry, up when sad.
    const inner = f.browTilt * 20;
    const yl = k < 0 ? y - inner : y + inner;
    const yr = k < 0 ? y + inner : y - inner;
    h.save();
    h.lineCap = "round";
    h.strokeStyle = s.hair === "none" || s.hair === "bald" ? INK : shade(s.hairColor, -0.45);
    h.lineWidth = 15;
    // The head narrows at brow height: the far one stops before its edge.
    const edge = W * 0.4;
    const xl = Math.max(-edge, ex - 36 * near);
    const xr = Math.min(edge, ex + 36 * near);
    h.beginPath();
    h.moveTo(xl, yl);
    h.quadraticCurveTo((xl + xr) / 2, y - 14, xr, yr);
    h.stroke();
    h.restore();
  }

  function mouth(h: Ctx, wanted: number) {
    const my = -H * 0.135;
    const mw = W * 0.3 * (0.35 + f.mouthWidth) * (1 - prof * 0.18);
    // Seen from the side it keeps some cheek between its corner and the head's outline.
    const room = Math.max(0, W * 0.4 - mw / 2 - 10);
    const mx = Math.max(-room, Math.min(room, wanted));
    const curve = f.mouth * 34;
    if (f.mouthOpen < 0.07) {
      line(h, [{ x: mx - mw / 2, y: my - curve * 0.5 }, { x: mx, y: my + curve }, { x: mx + mw / 2, y: my - curve * 0.5 }], 10);
      return;
    }
    const open = f.mouthOpen * 66;
    const smile = Math.max(0, curve);
    const l: P = { x: mx - mw / 2, y: my - curve * 0.4 };
    const r: P = { x: mx + mw / 2, y: l.y };
    const m = new Path2D();
    m.moveTo(l.x, l.y);
    m.quadraticCurveTo(mx, my - open * 0.5 * (1 - Math.max(0, f.mouth)) + curve * 0.35, r.x, r.y);
    m.bezierCurveTo(r.x + 8, my + open * 0.6, mx + mw * 0.3, my + open + smile * 0.3, mx, my + open + smile * 0.3);
    m.bezierCurveTo(mx - mw * 0.3, my + open + smile * 0.3, l.x - 8, my + open * 0.6, l.x, l.y);
    m.closePath();
    part(h, m, "#6a1f38", 8);
    inside(h, m, () => {
      h.fillStyle = "#ef6a72";
      h.fill(ell(mx, my + open + 8, mw * 0.36, open * 0.46));
      if (f.teeth > 0.4) {
        const gum = my + open * 0.04 + curve * 0.12;
        h.fillStyle = "#fffdf6";
        h.fillRect(mx - mw, my - open - 20, mw * 2, gum - my + open + 20);
        h.fillStyle = INK;
        h.fillRect(mx - mw, gum, mw * 2, 5);
      }
    });
    h.save();
    h.lineWidth = 8;
    h.lineJoin = "round";
    h.strokeStyle = INK;
    h.stroke(m);
    h.restore();
  }

  function hairFront(h: Ctx, w: number, top: number, t: number, hairy: boolean) {
    if (s.hair === "bald") {
      for (const k of [-1, 1]) {
        // The one ahead thins out at the edge of the face instead of sliding over the eye.
        const thin = k === side ? 1 - smoother(clamp(prof / 0.4)) : 1;
        if (thin > 0.12) part(h, ell(k * w * (k === side ? 0.96 + 0.06 * (1 - thin) : 0.96 - 0.3 * prof), -H * 0.56, 18 * thin, 40), s.hairColor, 9 * thin);
      }
      return;
    }
    if (!hairy || d.back) return;
    const q = new Path2D();
    if (s.hair === "tuft") {
      if (s.hat !== "none") return;
      q.moveTo(-60 + t, top + 22);
      q.quadraticCurveTo(-64 + t + blown(10), top - 44, -4 + t + blown(40), top - 66 + Math.abs(blown(12)));
      q.quadraticCurveTo(-16 + t + blown(20), top - 36, 8 + t + blown(14, 1), top - 32);
      q.quadraticCurveTo(44 + t + blown(26, 1), top - 74, 82 + t + blown(44, 2), top - 40 + Math.abs(blown(12, 2)));
      q.quadraticCurveTo(52 + t + blown(14, 2), top - 34, 66 + t, top + 22);
      q.quadraticCurveTo(t, top + 52, -60 + t, top + 22);
      q.closePath();
      part(h, q, s.hairColor, 10);
      return;
    }
    // A cap of hair that follows the skull, with a different fringe per style.
    const fringe = -H * 0.74;
    q.moveTo(-w * 1.05, -H * 0.42);
    q.bezierCurveTo(-w * 1.12, top * 0.9, -w * 0.7, top - 24, 0, top - 22);
    q.bezierCurveTo(w * 0.7, top - 24, w * 1.12, top * 0.9, w * 1.05, -H * 0.42);
    if (s.hair === "spiky") {
      for (let i = 0; i <= 6; i++) q.lineTo(lerp(w * 0.94, -w * 0.94, i / 6) + t * 0.8 + (i % 2 === 0 && i > 0 && i < 6 ? blown(44, i) : 0), i % 2 === 0 ? fringe + 60 : fringe - 10);
    } else if (s.hair === "curly") {
      let px = w * 0.95;
      for (let i = 1; i <= 5; i++) {
        const x = lerp(w * 0.95, -w * 0.95, i / 5);
        q.quadraticCurveTo((px + x) / 2 + t * 0.8 + blown(20, i), fringe + 70 + (i % 2) * 14 + blown(6, i + 1), x + t * 0.5, fringe + 8);
        px = x;
      }
    } else if (s.hair === "short" || s.hair === "bun") {
      q.quadraticCurveTo(w * 0.8, fringe + 6, w * 0.34 + t + blown(22), fringe + 4 + blown(8, 1));
      q.quadraticCurveTo(-w * 0.2 + t + blown(28, 1), fringe - 22, -w * 0.5 + t + blown(30, 2), fringe + 32 - Math.abs(blown(8, 2)));
      q.quadraticCurveTo(-w * 0.8, fringe + 26, -w * 0.96, -H * 0.5);
    } else {
      q.quadraticCurveTo(w * 0.84 + blown(8), fringe + 40, w * 0.1 + t + blown(26, 1), fringe - 18);
      q.quadraticCurveTo(-w * 0.1 + t + blown(30, 1), fringe + 26, -w * 0.62 + t + blown(26, 2), fringe + 50 - Math.abs(blown(10, 2)));
      q.quadraticCurveTo(-w * 0.9, fringe + 50, -w * 0.98, -H * 0.4);
    }
    q.closePath();
    part(h, q, s.hairColor, 10);
    inside(h, q, () => {
      h.fillStyle = shade(s.hairColor, 0.24);
      h.fill(ell(lean * w * 0.3 + t, top + 30, w * 0.4, 15, lean * 0.2));
    });
    if (s.hair === "curly") {
      for (let i = 0; i < 6; i++) {
        const a = lerp(-1.25, 1.25, i / 5);
        part(h, ell(Math.sin(a) * w * 0.98 + blown(19, i), top * 0.55 - Math.cos(a) * H * 0.43 + blown(6, i + 1), 48, 46), s.hairColor, 9);
      }
    }
  }

  function hat(h: Ctx, w: number, top: number, t: number) {
    if (s.hat === "none") return;
    const col = s.hatColor;
    const base = -H * 0.72;
    const q = new Path2D();
    const dome = (bw: number, over: number, sag: number) => {
      q.moveTo(-w * bw, base + 16);
      q.bezierCurveTo(-w * 1.08 * bw, top * 1.06, -w * 0.6, top - over, 0, top - over);
      q.bezierCurveTo(w * 0.6, top - over, w * 1.08 * bw, top * 1.06, w * bw, base + 16);
      q.quadraticCurveTo(0, base + sag, -w * bw, base + 16);
      q.closePath();
    };
    const brim = (bw: number, bh: number, y: number, x = 0) => part(h, ell(x, y, bw, bh), shade(col, -0.18), 10);
    const stripe = (y: number, height: number, color: string) => {
      h.fillStyle = color;
      h.fillRect(-W, y, W * 2, height);
    };
    switch (s.hat) {
      case "cap":
        dome(1.04, 48, 40);
        part(h, q, col);
        inside(h, q, () => line(h, [{ x: t, y: top - 60 }, { x: t * 1.5, y: top * 0.9 }, { x: t * 1.8, y: base + 40 }], 6, shade(col, -0.35)));
        if (!d.back) part(h, ell(t * 1.2 + side * w * 0.5 * smoother(clamp(prof / 0.5)), base + 22, w * 0.74, 32, side * 0.06 * smoother(clamp(prof / 0.5))), shade(col, -0.22), 10);
        return;
      case "beanie":
        part(h, ell(0, top - 74, 36, 34), shade(col, 0.4), 9);
        dome(1.05, 48, 40);
        part(h, q, col);
        inside(h, q, () => stripe(base - 34, 90, shade(col, -0.2)));
        return;
      case "helmet":
        dome(1.12, 56, 40);
        part(h, q, col);
        inside(h, q, () => stripe(base - 50, 14, shade(col, -0.3)));
        brim(w * 1.2, 26, base + 22, t * 0.3);
        return;
      case "topHat":
        brim(w * 1.18, 34, base - 4);
        q.moveTo(-w * 0.66, base);
        q.lineTo(-w * 0.72, top - 120);
        q.quadraticCurveTo(0, top - 144, w * 0.72, top - 120);
        q.lineTo(w * 0.66, base);
        q.closePath();
        part(h, q, col);
        inside(h, q, () => stripe(base - 76, 52, s.accent));
        part(h, ell(0, base + 2, w * 1.16, 20), shade(col, -0.1), 9);
        return;
      case "straw":
        brim(w * 1.42, 46, base + 8);
        dome(0.84, 66, 34);
        part(h, q, col);
        inside(h, q, () => stripe(base - 52, 40, s.accent));
        return;
      case "bandana":
        dome(1.04, 26, -6);
        part(h, q, col);
        inside(h, q, () => {
          h.fillStyle = "#fff6e4";
          for (let i = 0; i < 14; i++) h.fill(ell(rnd1("dot", i) * w, lerp(top - 20, base + 20, rnd("dot-y", i)), 9, 9));
        });
        part(h, ell(-lean * w * 1.04, base + 26, 26, 18, 0.5), shade(col, -0.1), 8);
        return;
      case "crown": {
        const y = top + 44;
        q.moveTo(-w * 0.7, y);
        q.lineTo(-w * 0.82, y - 130);
        q.lineTo(-w * 0.4, y - 70);
        q.lineTo(0, y - 154);
        q.lineTo(w * 0.4, y - 70);
        q.lineTo(w * 0.82, y - 130);
        q.lineTo(w * 0.7, y);
        q.quadraticCurveTo(0, y + 26, -w * 0.7, y);
        q.closePath();
        part(h, q, col);
        for (const [x, dy] of [[-0.82, -130], [0, -154], [0.82, -130]]) part(h, ell(x * w, y + dy, 17, 17), s.accent, 7);
        part(h, ell(t * 0.8, y - 26, 20, 20), s.accent, 6);
        return;
      }
      case "chef":
        for (const [x, r] of [[-0.5, 78], [0.5, 78], [0, 92]]) part(h, ell(x * w, top - 78, r, r * 0.86), col);
        q.roundRect(-w * 0.72, top - 66, w * 1.44, 120, 22);
        part(h, q, shade(col, -0.06));
        return;
      case "captain": {
        q.moveTo(-w * 0.86, base - 6);
        q.bezierCurveTo(-w * 1.36, top - 30, -w * 0.9, top - 70, 0, top - 70);
        q.bezierCurveTo(w * 0.9, top - 70, w * 1.36, top - 30, w * 0.86, base - 6);
        q.quadraticCurveTo(0, base + 22, -w * 0.86, base - 6);
        q.closePath();
        part(h, q, "#fff6e4");
        const band = new Path2D();
        band.moveTo(-w * 0.94, base - 34);
        band.quadraticCurveTo(0, base, w * 0.94, base - 34);
        band.lineTo(w * 0.92, base + 14);
        band.quadraticCurveTo(0, base + 46, -w * 0.92, base + 14);
        band.closePath();
        part(h, band, col);
        if (!d.back) {
          part(h, ell(t * 1.2, base + 30, w * 0.74, 24), shade(col, -0.4), 9);
          part(h, ell(t * 1.2, base - 36, 28, 28), s.accent, 8);
        }
      }
    }
  }
}
