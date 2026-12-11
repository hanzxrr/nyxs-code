// Directing by name: a scene is told as who is where, what they do on which frame and how it is framed,
// and `direct()` works out the camera keys and the character props the kit already takes. Typed
// coordinates were where most corrections went (a head cut by the edge, someone inside a table, a thing
// that pops into a hand), so here the numbers come from the place's marks and from the picture's safe
// area, and the plan is checked before a frame is drawn. Pure: no React, no three.
import type { CameraKey, CameraState, Shake } from "./camera";
import { cameraAt } from "./camera";
import type { ExpressionKey, PoseKey } from "./poses";
import { clamp, glide, lerp, rad, smoother, type PathKey, type Vec3 } from "./math";
import { EXPRESSIONS, POSES, babbleAt, type Expression, type Pose } from "./poses";
import { FIGURE_SEAT } from "./rig";
import {
  SAFE_TALL, SAFE_WIDE, UP, add, along, axes, blocks, cross, crosses, dot, flat, inBox, len, lengthOf, mul, project, routeRound, seatHeight, sightThrough, stage, step, sub, unit, walked,
  type Lens, type Mark, type Safe, type Solid, type Stage,
} from "./place";

export type Size = "face" | "close" | "medium" | "full" | "wide" | "far" | "detail";
/**
 * Where the camera stands. The first eight are sides of the STAGE, not of anybody: "front" is the stage's +z side,
 * so someone who faces -z is seen "front" from behind. The four `facing…` ones go by the subject itself, by where it
 * faces on that frame (where it walks, or the character or mark it turns or looks to): "facing" sees its face,
 * "behind" its back, "facing-left" and "facing-right" three quarters, the camera moved towards its own left or right.
 * Someone talking to another faces that other: "facing" would put the lens behind them (the plan says `covered`),
 * so a conversation is framed "facing-left" or "facing-right".
 */
export type StageSide = "front" | "front-left" | "left" | "back-left" | "back" | "back-right" | "right" | "front-right";
export type FacingSide = "facing" | "facing-left" | "facing-right" | "behind";
export type Side = StageSide | FacingSide;
export type Height = "low" | "eye" | "high" | "top";
export type Pace = "stroll" | "walk" | "hurry" | "run" | number;
/** A mark, a point, or a mark and metres from it: `["desk", 0.5, 0]`. */
export type Place = string | Vec3 | readonly [string, number, number];
/** A character, a thing, a mark or a point. */
export type Target = string | Vec3;

/** Of a character: the part of the body the framing is about (shares of its height), how much of the safe height it fills, lens and blur. */
const SIZES: Record<Exclude<Size, "detail">, { span: readonly [number, number]; fill: number; group: number; thing: number; fov: number; blur: number }> = {
  face: { span: [0.62, 1.03], fill: 0.78, group: 0.9, thing: 0.72, fov: 30, blur: 12 },
  close: { span: [0.5, 1.04], fill: 0.74, group: 0.9, thing: 0.55, fov: 32, blur: 10 },
  medium: { span: [0.3, 1.05], fill: 0.72, group: 0.88, thing: 0.4, fov: 36, blur: 6 },
  full: { span: [0, 1.06], fill: 0.88, group: 0.88, thing: 0.3, fov: 38, blur: 3 },
  wide: { span: [0, 1.06], fill: 0.53, group: 0.56, thing: 0.2, fov: 42, blur: 0 },
  far: { span: [0, 1.06], fill: 0.29, group: 0.32, thing: 0.12, fov: 44, blur: 0 },
};
const SIDES: Record<StageSide, number> = { front: 0, "front-left": -35, left: -78, "back-left": -145, back: 180, "back-right": 145, right: 78, "front-right": 35 };
/** Degrees from where the subject faces. Facing +z, its own left is +x, which is +90 here. */
const FACING: Record<FacingSide, number> = { facing: 0, "facing-left": 35, "facing-right": -35, behind: 180 };
const isFacing = (s: unknown): s is FacingSide => typeof s === "string" && s in FACING;
const HEIGHTS: Record<Height, number> = { low: -9, eye: 3, high: 24, top: 58 };
const PACES: Record<Exclude<Pace, number>, number> = { stroll: 0.8, walk: 1.3, hurry: 2, run: 3.2 };
const HEAD: readonly [number, number] = [0.64, 1];

/** A framing: who or what is seen, how big and from where. The kit finds the camera. */
export type ShotKey = {
  /** Frame at which the camera IS on this framing (the move ends here, on the word). */
  at: number;
  on: Target | readonly Target[];
  /** How much is seen: a face, head and shoulders, from the waist, the whole body, the body in its place, a far view. `detail` is a thing filling the picture. A number is the share of the safe height. */
  size?: Size | number;
  /**
   * The side the camera is on: a side of the stage ("front" is +z, whoever faces where), one that goes by the
   * subject ("facing" sees its face, "behind" its back), or degrees round the stage (0 from +z, 90 from +x). Two
   * people with none given are seen along the line between them.
   */
  from?: Side | number;
  /** From under, level, from above, from the top; or degrees of elevation. */
  height?: Height | number;
  /** Over this character's shoulder: it stays near the lens, seen from behind. */
  past?: string;
  /** Where the subject sits in the picture (default the middle of the safe area). */
  place?: "center" | "left" | "right";
  /** Keeps the framing on a subject that walks (default: when it does). */
  follow?: boolean;
  /** Frames the move takes (default 24; with the scene's `flow`, since the last framing). */
  over?: number;
  cut?: boolean;
  roll?: number;
  push?: number;
  blur?: number;
  fov?: number;
  /** The hit of a line: a faster push and a little roll. */
  punch?: boolean;
  focus?: Target;
};

type ActSpec = { pose?: keyof typeof POSES; over: number; for?: number; stays?: boolean; windup?: boolean; feel?: Expression };
const ACTS = {
  stand: { pose: "stand", over: 10, stays: true },
  think: { pose: "think", over: 9, stays: true },
  hips: { pose: "hips", over: 8, stays: true },
  crossed: { pose: "crossed", over: 9, stays: true },
  carry: { pose: "carry", over: 8, stays: true },
  crouch: { pose: "crouch", over: 8, stays: true },
  point: { pose: "point", over: 6, for: 40, windup: true },
  pointUp: { pose: "pointUp", over: 7, for: 40, windup: true },
  cheer: { pose: "cheer", over: 6, for: 36, windup: true, feel: "happy" },
  shrug: { pose: "shrug", over: 8, for: 30 },
  wave: { pose: "wave", over: 7, for: 44, windup: true },
  facepalm: { pose: "facepalm", over: 7, for: 40 },
  hide: { pose: "hide", over: 5, for: 30, feel: "scared" },
  flinch: { pose: "crouch", over: 5, for: 16, feel: "scared" },
  jump: { pose: "jump", over: 5, for: 9, windup: true },
  laugh: { over: 4, for: 40, feel: "laugh" },
  nod: { over: 4, for: 18 },
  no: { over: 4, for: 22 },
  stamp: { over: 2, for: 8, windup: true },
  bow: { over: 8, for: 22 },
  reach: { over: 6, for: 14, windup: true },
} satisfies Record<string, ActSpec>;
export type Act = keyof typeof ACTS;
const actOf = (a: Act): ActSpec => ACTS[a];
/** Gestures, which end by themselves, and ways to stand, which stay. */
export const ACT_NAMES = { gestures: (Object.keys(ACTS) as Act[]).filter((a) => !actOf(a).stays), stances: (Object.keys(ACTS) as Act[]).filter((a) => actOf(a).stays) };

/** One thing a character does, on a frame. Several of these fields together happen at once. */
export type Beat = {
  at: number;
  /** Walks in from a side of the picture, or from a mark that is out of sight, to `to`. */
  enter?: "left" | "right" | Place;
  to?: Place;
  /** Walks to a mark. */
  go?: Place;
  /** Walks out of the picture by a side, or to a mark that is out of sight, and is gone. */
  exit?: "left" | "right" | Place;
  /** How fast (default a walk), or the frame it gets there. */
  pace?: Pace;
  arrive?: number;
  /** A gesture or a way to stand. Gestures end by themselves after `for` frames. */
  do?: Act;
  for?: number;
  /** The face from here on. */
  feel?: Expression;
  /** What the eyes go to, and the body a little. "camera" looks at us; "hands" down at what it holds. */
  look?: Target | "camera" | "hands";
  /** What the body turns to: a target, "camera", "back", or -1 (screen left) .. 1. */
  turn?: Target | "camera" | "back" | number;
  /** Talks until this frame; `mouth` follows a voice (0..1). */
  say?: number;
  mouth?: (frame: number) => number;
  /** A prop comes to the hand: from a thing or a character, or it was `in` a pocket. */
  take?: string;
  from?: string;
  /** Hands a prop it holds to another character. */
  give?: string;
  /** Leaves a prop it holds on a thing or a mark. */
  put?: string;
  on?: string;
  /** Puts a prop it holds away, in a pocket. */
  stow?: string;
  sit?: boolean;
};

export type Role = {
  /** Metres: the design's height times its scale (default 1.7). */
  height?: number;
  /** The design's `wide` (default 1). */
  wide?: number;
  /** Where it is when the scene opens. Without it, it isn't there until a beat with `enter`. */
  at?: Place;
  seed?: number;
  /** Props in its hands from the start. */
  holds?: string | readonly string[];
  feel?: Expression;
  look?: Beat["look"];
  turn?: Beat["turn"];
  do?: Act;
  sit?: boolean;
  beats?: readonly Beat[];
};

/** A typed lens in a directed scene: `lands: true` makes its `at` the frame it gets there, as a framing's. */
export type TypedKey = CameraKey & { lands?: boolean };

/**
 * A piece of ground, in metres on the floor: a box between two corners, a circle, or a strip `w` wide between
 * two points. `below`: it counts only for a camera lower than this (the top of what grows or stands there).
 */
export type Zone = ({ box: readonly [readonly [number, number], readonly [number, number]] } | { circle: readonly [number, number]; r: number } | { strip: readonly [readonly [number, number], readonly [number, number]]; w: number }) & { below?: number };

const inZone = (z: Zone, p: Vec3): boolean => {
  if ("box" in z) {
    const [[x0, z0], [x1, z1]] = z.box;
    return p[0] >= Math.min(x0, x1) && p[0] <= Math.max(x0, x1) && p[2] >= Math.min(z0, z1) && p[2] <= Math.max(z0, z1);
  }
  if ("circle" in z) return Math.hypot(p[0] - z.circle[0], p[2] - z.circle[1]) <= z.r;
  const [[ax, az], [bx, bz]] = z.strip;
  const l = Math.hypot(bx - ax, bz - az) || 1;
  const u = ((p[0] - ax) * (bx - ax) + (p[2] - az) * (bz - az)) / l;
  const v = Math.abs((p[0] - ax) * (bz - az) - (p[2] - az) * (bx - ax)) / l;
  return u >= 0 && u <= l && v <= z.w / 2;
};

/** Something that opens, lights up or fills: 0 before `at`, 1 after `over` frames, and back to 0 from `until`. */
export type Cue = number | { at: number; over?: number; until?: number };

export type SceneSpec = {
  stage?: Stage;
  /** Frames the scene lasts. */
  length: number;
  cast?: Record<string, Role>;
  /**
   * Framings (`on`: the kit finds the lens; `at` is the frame the camera GETS there) and typed lenses (`pos`/`look`).
   * A typed lens is the kit's own `CameraKey`, whose `at` is where its move STARTS: give it `lands: true` and its `at`
   * is where it lands, like a framing's, the move taking the same time a framing's would.
   */
  camera: readonly (ShotKey | TypedKey)[];
  /**
   * Ground the camera keeps out of (standing wheat, a pond, a crowd), and, when given, the only ground it may
   * stand on. Each zone applies under its `below` height, if it has one: over it, the camera may fly.
   */
  cameraOut?: readonly Zone[];
  cameraIn?: readonly Zone[];
  /** The camera never stops: long eased moves (two seconds or more) and, between them, a slow push on the framing. */
  flow?: boolean;
  /** Props that start on a thing or a mark: `{ logbook: "desk" }`. */
  props?: Record<string, string>;
  cues?: Record<string, Cue>;
  fps?: number;
  /** Width over height (default 9:16). */
  aspect?: number;
  safe?: Partial<Safe>;
};

/** A place to look at in the plan, as `check` gives its own. Frames are of the scene. */
export type Issue = { code: string; severity: "high" | "medium" | "low"; from: number; to: number; what: string };

/** What a character takes on a frame. Null when it isn't in the scene yet, or has left. */
export type ActorState = {
  name: string;
  seed: number;
  position?: Vec3;
  path?: readonly PathKey[];
  /** Relative to the camera of the frame: -1 profile to screen left, 0 to the camera, 1 to screen right. */
  face: number | "auto" | "back";
  /**
   * Where it faces in the world, in degrees (0 towards +z, 90 towards +x, as `Figure`'s `turn`), when it is turned to
   * someone, a mark, a thing or a point: then this decides, and `face` is only how that looks from the camera.
   */
  yaw?: number;
  pose: readonly PoseKey[];
  expression: readonly ExpressionKey[];
  gaze: readonly [number, number];
  talk?: (frame: number) => number;
  /** Metres high the seat it sits on is, while it is at one or near it. */
  seat?: number;
  /** Where that seat is, on the floor: near it the card is drawn in front of the chair, standing or sitting. */
  seatAt?: Vec3;
};

export type Scene = {
  length: number;
  camera: readonly CameraKey[];
  shakes: readonly Shake[];
  issues: readonly Issue[];
  /** One per framing: its frames, who is in it and how big. */
  shots: readonly { from: number; to: number; on: readonly string[]; size: string }[];
  actor(name: string, frame: number): ActorState | null;
  /** Where a character's feet are; null when it isn't there. */
  where(name: string, frame: number): Vec3 | null;
  lens(frame: number): CameraState;
  cue(name: string, frame: number): number;
  /** The props a character holds on a frame. */
  held(name: string, frame: number): string[];
  /** The thing or mark a prop rests on, or null while someone holds it or it is put away. */
  rests(prop: string, frame: number): string | null;
  names: readonly string[];
  /** The plan as it came out, a line per framing and per walk: where the lens stands, who walks from where to where. To see why something looks as it does. */
  describe(): string[];
};

type Box = { c: Vec3; w: number; h: number };
type Leg = {
  from: number;
  to: number;
  route: Vec3[];
  total: number;
  kind: "go" | "enter" | "exit";
  side?: "left" | "right";
  pace: Pace | undefined;
  fixed: boolean;
  seat: boolean;
  seatHeight?: number;
  seatAt?: Vec3;
  /** Degrees the seat it walks to faces: it turns that way standing, and only then sits. */
  seatFace?: number;
  /** Where it stops in front of that seat, to turn its back to it and sit down onto it. */
  front?: Vec3;
  /** The frame of the beat that made it: a walk from a seat starts `SEAT_DOWN` frames after its beat. */
  beat: number;
  /** Getting up from a seat first: from `from` the hips go from the seat to its front while it stands. */
  rise?: { from: number; seat: Vec3; front: Vec3; face: number };
};

/**
 * Sitting down as people do: they stop in front of the chair, turn their back to it (`SEAT_TURN` frames) and lower
 * themselves onto the seat (`SEAT_DOWN` frames), the hips going back `SEAT_FRONT` metres. Before, a walker sat facing
 * the way it came (into the chair's back) and turned after, seated, through the back (short 15, 2026-12-10).
 */
const SEAT_TURN = 10;
const SEAT_DOWN = 12;
const SEAT_FRONT = 0.4;
// Getting up is the same backwards: it stands while its hips go forward to the seat's front (`SEAT_DOWN` frames), and
// only then walks. Before, it walked off from inside the chair while it stood up, and \`do: "stand"\` left it standing
// in the chair.

const listed = (kind: string, name: string, all: string[], where: string) => `No ${kind} "${name}"${where}. ${all.length ? `There ${all.length === 1 ? "is" : "are"}: ${all.join(", ")}.` : `There are none.`}`;

const limb = (out: number, swing: number, bend: number) => ({ out, swing, bend, up: 0 });

/**
 * A scene from its plan. Throws when a name isn't in the stage or the cast (with the names there are),
 * and lists in `issues` what would look wrong, before anything is drawn.
 */
export function direct(spec: SceneSpec): Scene {
  const fps = spec.fps ?? 30;
  const aspect = spec.aspect ?? 9 / 16;
  const safe: Safe = { ...(aspect < 1 ? SAFE_TALL : SAFE_WIDE), ...spec.safe };
  const st = spec.stage ?? stage({});
  const { length } = spec;
  const cast = spec.cast ?? {};
  const names = Object.keys(cast);
  const solids = Object.entries(st.solids);
  const issues: Issue[] = [];
  const note = (code: string, severity: Issue["severity"], from: number, to: number, what: string) => issues.push({ code, severity, from: Math.round(from), to: Math.round(to), what });
  for (const n of names) if (n in st.marks || n in st.things) throw new Error(`"${n}" is a character and also a ${n in st.marks ? "mark" : "thing"} of the stage: rename one.`);
  if (!spec.camera.length) throw new Error("The scene has no camera: give it at least one framing, `{ at: 0, on: … }`.");

  const place = (p: Place, who: string): Vec3 => {
    if (typeof p === "string") {
      const m = st.marks[p];
      if (!m) throw new Error(listed("mark", p, Object.keys(st.marks), ` for ${who}`));
      return m.pos;
    }
    if (typeof p[0] === "string") {
      const m = place(p[0], who);
      return [m[0] + (p[1] as number), m[1], m[2] + (p[2] as number)];
    }
    return p as Vec3;
  };
  const markOf = (p: Place | undefined) => (typeof p === "string" ? st.marks[p] : p && typeof p[0] === "string" ? st.marks[p[0]] : undefined);
  const isSide = (p: Beat["enter"]): p is "left" | "right" => p === "left" || p === "right";

  type Player = {
    name: string;
    role: Role;
    height: number;
    wide: number;
    seed: number;
    beats: Beat[];
    legs: Leg[];
    start: Vec3 | null;
    /** First and last frame it is seen. */
    seen: [number, number];
  };
  const players: Record<string, Player> = {};
  names.forEach((name, i) => {
    const role = cast[name];
    const beats = [...(role.beats ?? [])].sort((a, b) => a.at - b.at);
    for (const b of beats) {
      const moves = [b.enter, b.go, b.exit].filter((x) => x !== undefined).length;
      if (moves > 1) throw new Error(`${name}'s beat at ${b.at} has more than one of enter, go and exit: one walk per beat.`);
      if (b.enter !== undefined && b.to === undefined) throw new Error(`${name}'s beat at ${b.at} enters without \`to\`: say the mark it walks to.`);
      if (b.do !== undefined && !(b.do in ACTS)) throw new Error(listed("action", b.do, Object.keys(ACTS), ` (${name}, frame ${b.at})`));
      if (b.feel !== undefined && !(b.feel in EXPRESSIONS)) throw new Error(listed("expression", b.feel, Object.keys(EXPRESSIONS), ` (${name}, frame ${b.at})`));
    }
    if (role.at === undefined && beats.find((b) => b.enter !== undefined || b.go !== undefined || b.exit !== undefined)?.enter === undefined) {
      throw new Error(`${name} has no \`at\`: say the mark it starts on, or make its first walk an \`enter\`.`);
    }
    players[name] = { name, role, height: role.height ?? 1.7, wide: role.wide ?? 1, seed: role.seed ?? i + 1, beats, legs: [], start: role.at === undefined ? null : place(role.at, name), seen: [0, Infinity] };
  });
  const player = (name: string, where: string) => {
    const p = players[name];
    if (!p) throw new Error(listed("character", name, names, where));
    return p;
  };

  const holding: Record<string, { at: number; by: string | null; on: string | null }[]> = {};
  const hold = (prop: string, atFrame: number, by: string | null, on: string | null) => (holding[prop] ??= []).push({ at: atFrame, by, on });
  for (const [prop, on] of Object.entries(spec.props ?? {})) {
    if (!(on in st.things) && !(on in st.marks)) throw new Error(listed("thing or mark", on, [...Object.keys(st.things), ...Object.keys(st.marks)], ` for the prop "${prop}"`));
    hold(prop, -1, null, on);
  }
  for (const p of Object.values(players)) for (const prop of [p.role.holds ?? []].flat()) hold(prop, -1, p.name, null);
  const ownerAt = (prop: string, f: number) => [...(holding[prop] ?? [])].sort((a, b) => a.at - b.at).filter((h) => h.at <= f).at(-1) ?? null;
  // Who has what, frame by frame: in order of time, whoever does it, so a prop can go from hand to hand.
  for (const { p, b } of Object.values(players).flatMap((p) => p.beats.map((b) => ({ p, b }))).sort((x, y) => x.b.at - y.b.at)) {
    const prop = b.take ?? b.give ?? b.put ?? b.stow;
    if (prop !== undefined) {
      const has = ownerAt(prop, b.at);
      if (b.take !== undefined) {
        if (b.from !== undefined && b.from !== "pocket" && !(b.from in players) && !(b.from in st.things) && !(b.from in st.marks)) throw new Error(`${p.name} takes "${prop}" from "${b.from}", which is nothing here (frame ${b.at}).`);
        if (!has && b.from === undefined) note("prop-pop", "medium", b.at, b.at + 6, `"${prop}" appears in ${p.name}'s hand: take it \`from\` a thing, a character or "pocket", or start the scene with it in \`holds\` or \`props\`.`);
        hold(prop, b.at + 6, p.name, null);
      } else if (has?.by !== p.name) {
        throw new Error(`${p.name} ${b.give !== undefined ? "gives" : b.stow !== undefined ? "puts away" : "puts down"} "${prop}" at ${b.at} without holding it: it has to \`take\` it first, or start with it in \`holds\`.`);
      } else if (b.stow !== undefined) {
        hold(prop, b.at + 6, null, null);
      } else if (b.give !== undefined) {
        if (b.to === undefined || typeof b.to !== "string" || !(b.to in players)) throw new Error(`${p.name} gives "${prop}" at ${b.at}: say \`to\` which character.`);
        hold(prop, b.at + 6, b.to, null);
      } else {
        if (b.on === undefined || (!(b.on in st.things) && !(b.on in st.marks))) throw new Error(`${p.name} puts "${prop}" down at ${b.at}: say \`on\` which thing or mark.`);
        hold(prop, b.at + 6, null, b.on);
      }
    }
  }
  const held = (name: string, f: number) => Object.keys(holding).filter((prop) => ownerAt(prop, f)?.by === name);
  const rests = (prop: string, f: number) => ownerAt(prop, f)?.on ?? null;

  const speedOf = (pace: Pace | undefined) => (typeof pace === "number" ? pace : PACES[pace ?? "walk"]);
  /** Where someone who stopped in front of a seat is while it turns and sits down onto it. */
  const settleAt = (leg: Leg, f: number): Vec3 => {
    const k = smoother(clamp((f - leg.to - SEAT_TURN) / SEAT_DOWN, 0, 1));
    return [lerp(leg.front![0], leg.seatAt![0], k), 0, lerp(leg.front![2], leg.seatAt![2], k)];
  };
  const sitting = (p: Player, f: number): boolean => {
    let sat = Boolean(p.role.sit) || Boolean(markOf(p.role.at)?.seat);
    for (const b of p.beats) {
      if (b.at > f) break;
      if (b.sit !== undefined) sat = b.sit;
      if (b.enter !== undefined || b.go !== undefined || b.exit !== undefined || b.do === "stand") sat = false;
    }
    const last = [...p.legs].reverse().find((l) => f >= l.to);
    const walking = p.legs.some((l) => f >= l.from && f < l.to);
    // Getting up (a walk's first frames, or standing) since it sat there leaves the seat.
    const up = (b: Beat) => b.sit === false || b.go !== undefined || b.exit !== undefined || b.enter !== undefined || b.do === "stand";
    if (!walking && last?.seat && !p.beats.some((b) => up(b) && b.at >= last.to && b.at <= f)) sat = true;
    return sat;
  };
  /** Where someone getting up from a seat is: from the seat to its front as it stands. */
  const riseAt = (leg: Leg, f: number): Vec3 => {
    const r = leg.rise!;
    const k = smoother(clamp((f - r.from) / SEAT_DOWN, 0, 1));
    return [lerp(r.seat[0], r.front[0], k), 0, lerp(r.seat[2], r.front[2], k)];
  };
  /** In front of a seat that faces `face`, when that isn't inside something (a table). */
  const frontOf = (seat: Vec3, face: number): Vec3 | undefined => {
    const ahead: Vec3 = [seat[0] + Math.sin(rad(face)) * SEAT_FRONT, 0, seat[2] + Math.cos(rad(face)) * SEAT_FRONT];
    return solids.some(([, s]) => blocks(s) && inBox(ahead, s)) ? undefined : ahead;
  };
  /** The seat it is on just before frame `f`, when that seat faces somewhere and has room in front to get up. */
  const risingFrom = (p: Player, f: number): Leg["rise"] | undefined => {
    if (!sitting(p, f - 1)) return undefined;
    const last = [...p.legs].reverse().find((l) => l.to <= f - 1);
    const seat = last ? (last.seat && last.seatFace !== undefined && last.seatAt ? { at: last.seatAt, face: last.seatFace } : undefined) : (() => {
      const m = markOf(p.role.at);
      return seatHeight(m) !== undefined && m!.face !== undefined && p.start ? { at: p.start, face: m!.face } : undefined;
    })();
    const front = seat && frontOf(seat.at, seat.face);
    return seat && front ? { from: f, seat: seat.at, front, face: seat.face } : undefined;
  };
  const at = (p: Player, f: number, legs: readonly Leg[], real: boolean): Vec3 | null => {
    let pos = p.start;
    for (const leg of legs) {
      if (leg.rise && f >= leg.rise.from && f < leg.from) return real ? riseAt(leg, f) : leg.rise.seat;
      if (f < leg.from) break;
      if (!real && leg.kind === "enter") pos = leg.route[leg.route.length - 1];
      else if (!real && leg.kind === "exit") pos = leg.route[0];
      else if (f >= leg.to && leg.front && leg.seatAt) pos = real ? settleAt(leg, f) : leg.seatAt;
      else pos = f >= leg.to ? leg.route[leg.route.length - 1] : along(leg.route, walked((f - leg.from) / Math.max(1, leg.to - leg.from)) * leg.total);
    }
    return pos;
  };
  const framesFor = (metres: number, pace: Pace | undefined) => Math.max(8, Math.ceil((metres / speedOf(pace)) * fps));

  // First the walks whose ends are marks: the camera is found from them, and only then the sides of the
  // picture people come in from, which depend on where the camera is.
  for (const p of Object.values(players)) {
    let here = p.start;
    for (const b of p.beats) {
      const target = b.enter !== undefined ? b.to : (b.go ?? b.exit);
      // Seated, a walk or standing up starts by getting up to the seat's front.
      const rise = b.enter === undefined && (target !== undefined || b.do === "stand" || b.sit === false) ? risingFrom(p, b.at) : undefined;
      if (target === undefined) {
        if (rise) p.legs.push({ from: b.at + SEAT_DOWN, to: b.at + SEAT_DOWN + 2, route: [rise.front, rise.front], total: 0, kind: "go", pace: undefined, fixed: true, seat: false, beat: b.at, rise });
        if (rise) here = rise.front;
        continue;
      }
      const kind = b.enter !== undefined ? "enter" : b.go !== undefined ? "go" : "exit";
      const side = isSide(b.enter) ? b.enter : isSide(b.exit) ? b.exit : undefined;
      const start = rise ? b.at + SEAT_DOWN : b.at;
      const origin = rise ? rise.front : b.enter !== undefined ? (isSide(b.enter) ? place(b.to!, p.name) : place(b.enter, p.name)) : (at(p, b.at, p.legs, true) ?? here);
      if (!origin) throw new Error(`${p.name} walks at ${b.at} before it is anywhere: start it with \`at\` or with an \`enter\`.`);
      const end = kind === "exit" && side ? origin : place(kind === "enter" ? b.to! : (target as Place), p.name);
      const seatMark = markOf(kind === "enter" ? b.to : (target as Place));
      const seatFace = seatHeight(seatMark) === undefined ? undefined : seatMark!.face;
      // Walking to a seat that faces somewhere, it stops in front of it; when that is inside something (a table), at the seat.
      const front = seatFace === undefined ? undefined : frontOf(end, seatFace);
      const stop = front ?? end;
      const route = side ? [origin, stop] : (routeRound(origin, stop, solids.map(([, s]) => s)) ?? [origin, stop]);
      if (!side && route.length === 2 && solids.some(([, s]) => blocks(s) && crosses(origin, stop, s))) {
        const hit = solids.find(([, s]) => blocks(s) && crosses(origin, stop, s))![0];
        note("through", "high", b.at, b.at, `${p.name} walks through "${hit}" and there is no way round it: use marks on the same side of it.`);
      }
      const total = lengthOf(route);
      if (b.arrive !== undefined && b.arrive <= b.at) throw new Error(`${p.name}'s walk at ${b.at} arrives at ${b.arrive}: it has to be later.`);
      const seatTop = seatHeight(markOf(kind === "enter" ? b.to : (target as Place)));
      if (b.arrive !== undefined && b.arrive <= start) throw new Error(`${p.name} gets up from the seat at ${b.at} and walks until ${start}: \`arrive\` at ${b.arrive} is too soon.`);
      p.legs.push({ from: start, to: b.arrive ?? start + framesFor(total, b.pace), route, total, kind, side, pace: b.pace, fixed: b.arrive !== undefined, seat: seatTop !== undefined, seatHeight: seatTop, seatAt: seatTop === undefined ? undefined : end, seatFace, front, beat: b.at, rise });
      here = end;
      if (kind === "enter" && p.seen[0] === 0 && p.start === null) p.seen[0] = b.at;
    }
    if (p.start === null && p.legs[0]) p.start = p.legs[0].route[0];
  }
  const anchor = (name: string, f: number): Vec3 => {
    const p = players[name];
    return at(p, f, p.legs, false) ?? p.legs[0]?.route.at(-1) ?? [0, 0, 0];
  };


  /**
   * The seat it is on, walking to, or just got up from, and where it is: kept while it walks away from it, as
   * the card stays in front of the chair until it is clear of it.
   */
  const seatOf = (p: Player, f: number): { h: number; at: Vec3 } | undefined => {
    const first = seatHeight(markOf(p.role.at));
    let s = first === undefined || !p.start ? undefined : { h: first, at: p.start };
    for (const leg of p.legs) {
      if (leg.from > f) break;
      if (leg.seat && leg.seatHeight !== undefined && leg.seatAt) s = { h: leg.seatHeight, at: leg.seatAt };
      else if (f >= leg.from + 40) s = undefined;
    }
    return s;
  };
  /** Metres a sitter is lifted onto a seat higher than its legs reach (as `Figure` does). */
  const liftOf = (p: Player, f: number) => {
    const s = seatOf(p, f);
    return s === undefined ? 0 : Math.max(0, s.h - (FIGURE_SEAT / 900) * p.height);
  };

  const bodyBox = (name: string, pos: Vec3, f: number, span: readonly [number, number]): Box => {
    const p = players[name];
    const drop = sitting(p, f) ? 0.2 - liftOf(p, f) / p.height : 0;
    const y0 = span[0] > 0.1 ? span[0] - drop : span[0];
    const y1 = span[1] - drop;
    return { c: [pos[0], pos[1] + ((y0 + y1) / 2) * p.height, pos[2]], w: (span[0] > 0.45 ? 0.36 : 0.44 * p.wide) * p.height, h: (y1 - y0) * p.height };
  };
  const kindOf = (t: Target, where: string): "actor" | "thing" | "mark" | "point" => {
    if (typeof t !== "string") return "point";
    if (t in players) return "actor";
    if (t in st.things) return "thing";
    if (t in st.marks) return "mark";
    throw new Error(`Nothing is called "${t}"${where}. Characters: ${names.join(", ") || "none"}. Things: ${Object.keys(st.things).join(", ") || "none"}. Marks: ${Object.keys(st.marks).join(", ") || "none"}.`);
  };
  /** The part of someone a size is about. With something in the hands, a close shot goes down to them: it is what the shot is for, and it would hang under the captions. */
  const spanOf = (name: string, key: ShotKey, size: { name: string; span: readonly [number, number] }): readonly [number, number] => {
    if (size.name !== "close") return size.span;
    // While the framing is held: someone who takes a thing out half way through needs the room from the start.
    const until = heldUntil.get(key.at) ?? key.at;
    const holds = Object.values(holding).some((owners) => owners.some((o, i) => o.by === name && o.at <= until && (owners[i + 1]?.at ?? Infinity) > key.at));
    return holds ? [0.3, size.span[1]] : size.span;
  };
  /** Until which frame each framing is held, by the frame it lands on. */
  const heldUntil = new Map<number, number>();
  /** What a framing is about, as upright boxes. Someone who is coming in counts as already there. */
  const boxOf = (t: Target, f: number, span: readonly [number, number], where: string): Box => {
    const kind = kindOf(t, where);
    if (kind === "actor") return bodyBox(t as string, anchor(t as string, f), f, span);
    if (kind === "thing") {
      const thing = st.things[t as string];
      return { c: thing.pos, w: thing.size[0], h: thing.size[1] };
    }
    if (kind === "mark") {
      const m = st.marks[t as string].pos;
      return { c: [m[0], m[1] + ((span[0] + span[1]) / 2) * 1.7, m[2]], w: 0.7, h: (span[1] - span[0]) * 1.7 };
    }
    return { c: t as Vec3, w: 0.4, h: 0.4 };
  };

  const edge = { w: 1 - safe.left - safe.right, h: 1 - safe.top - safe.bottom };
  const middle = (where: ShotKey["place"]) => ({ x: safe.left + edge.w * (where === "left" ? 0.3 : where === "right" ? 0.7 : 0.5), y: safe.top + edge.h * 0.5 });

  type Solved = { pos: Vec3; look: Vec3; fov: number; focus: Vec3; az: number; el: number; fill: number; pushed: number; tight?: string };
  /**
   * The camera that sees the boxes from a direction, their picture filling `fill` of the safe area around
   * `mid`. Found by looking: people at different depths don't come out the size a flat sum says.
   */
  const fit = (boxes: readonly Box[], az: number, el: number, fov: number, fill: number, mid: { x: number; y: number }): { pos: Vec3; look: Vec3; d: number } => {
    const back: Vec3 = [Math.sin(rad(az)) * Math.cos(rad(el)), Math.sin(rad(el)), Math.cos(rad(az)) * Math.cos(rad(el))];
    const f = mul(back, -1);
    const level = cross(f, UP);
    const r = len(level) < 1e-6 ? ([1, 0, 0] as Vec3) : unit(level);
    const u = cross(r, f);
    const t = Math.tan(rad(fov) / 2);
    const points = boxes.flatMap((b) => [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sy]) => add(add(b.c, mul(r, (sx * b.w) / 2)), mul(UP, (sy * b.h) / 2))));
    let aim = mul(boxes.reduce((n, b) => add(n, b.c), [0, 0, 0] as Vec3), 1 / boxes.length);
    const half = { w: Math.min(mid.x - safe.left, 1 - safe.right - mid.x), h: Math.min(mid.y - safe.top, 1 - safe.bottom - mid.y) };
    const across = Math.min(0.95, fill + 0.17);
    let d = Math.max(0.7, ...boxes.map((b) => b.h / (fill * edge.h * 2 * t)));
    for (let i = 0; i < 14; i++) {
      const c = { pos: sub(aim, mul(f, d)), look: aim, fov, roll: 0 };
      const seen = points.map((p) => project(c, aspect, p));
      if (seen.some((p) => p.z < 0.4)) {
        d *= 1.5;
        continue;
      }
      const [x0, x1, y0, y1] = [Math.min(...seen.map((p) => p.x)), Math.max(...seen.map((p) => p.x)), Math.min(...seen.map((p) => p.y)), Math.max(...seen.map((p) => p.y))];
      const H = 2 * d * t;
      aim = add(aim, add(mul(r, ((x0 + x1) / 2 - mid.x) * H * aspect), mul(u, (mid.y - (y0 + y1) / 2) * H)));
      const k = Math.max((x1 - x0) / 2 / (half.w * across), (y1 - y0) / 2 / (half.h * fill));
      d = Math.max(0.7, d * k);
      if (Math.abs(k - 1) < 0.002 && Math.abs((x0 + x1) / 2 - mid.x) < 0.002 && Math.abs((y0 + y1) / 2 - mid.y) < 0.002) break;
    }
    return { pos: sub(aim, mul(f, d)), look: aim, d };
  };
  /** Which side of the room a point is past, if any. */
  const pastWall = (p: Vec3, pad: number): string | null => {
    const r = st.room;
    if (!r) return null;
    const under = (v: number, end: number | null | undefined) => end !== null && end !== undefined && v < end + pad;
    const over = (v: number, end: number | null | undefined) => end !== null && end !== undefined && v > end - pad;
    if (under(p[0], r.x?.[0])) return "left wall";
    if (over(p[0], r.x?.[1])) return "right wall";
    if (under(p[2], r.z?.[0])) return "back wall";
    if (over(p[2], r.z?.[1])) return "front edge";
    return over(p[1], r.top) ? "ceiling" : null;
  };
  // A framing stands well inside: the move between two of them curves, and may go a little wider than both.
  // Less in a small place (a lift), where thirty centimetres from every wall would leave no room at all.
  const sides2 = [st.room?.x, st.room?.z].flatMap((r) => (r && r[0] !== null && r[1] !== null ? [r[1] - r[0]] : []));
  const margin = clamp(0.08 * Math.min(4, ...sides2), 0.1, 0.3);
  const cameraOut = spec.cameraOut ?? [];
  const cameraIn = spec.cameraIn ?? [];
  const under = (z: Zone, p: Vec3) => z.below === undefined || p[1] < z.below;
  /** Why the camera may not stand at a point because of the scene's zones, or null. */
  const zoneBlock = (p: Vec3): string | null => {
    if (cameraOut.some((z) => inZone(z, p) && under(z, p))) return "into ground the scene keeps it out of (`cameraOut`)";
    if (cameraIn.length && !cameraIn.some((z) => inZone(z, p)) && cameraIn.every((z) => under(z, p))) return "off the ground the scene keeps it on (`cameraIn`)";
    return null;
  };
  /** A zone the camera clears by going higher. */
  const overZone = (p: Vec3) => zoneBlock(p) !== null && [...cameraOut, ...cameraIn].some((z) => z.below !== undefined);
  const inRoom = (p: Vec3, pad = margin) => pastWall(p, pad) === null && zoneBlock(p) === null;
  const inSolid = (p: Vec3) => solids.some(([, s]) => inBox(p, s) && p[1] > s.min[1] && p[1] < s.max[1]);
  /** Where a hold starts so that its slow push ends on the framing: `pushed` of the way further back. */
  const before = (pos: Vec3, look: Vec3, pushed: number): Vec3 => add(look, mul(sub(pos, look), 1 / (1 - pushed)));

  /**
   * Where someone faces on a frame, in the stage's degrees (0 towards +z, 90 towards +x), from the world alone:
   * where it walks, the character, mark, thing or point it last turned or looked to, or where its last walk went.
   * Null when the plan doesn't say (it faces the camera, or nothing was asked).
   */
  const headingAt = (name: string, f: number): number | null => {
    const p = players[name];
    if (!p) return null;
    const deg = (d: Vec3) => (Math.hypot(d[0], d[2]) < 1e-4 ? null : (Math.atan2(d[0], d[2]) * 180) / Math.PI);
    const leg = p.legs.find((l) => f >= l.from && f < l.to && l.total > 0.05);
    if (leg) return deg(sub(anchor(name, Math.min(leg.to, f + 3)), anchor(name, Math.max(leg.from, f - 3))));
    const here = anchor(name, f);
    const toward = (t: Beat["turn"] | Beat["look"] | undefined): number | null | undefined => {
      if (t === undefined || typeof t === "number" || t === "camera" || t === "back" || t === "hands") return undefined;
      const point = Array.isArray(t) ? (t as Vec3) : typeof t === "string" && t in players ? anchor(t, f) : typeof t === "string" && st.marks[t] ? st.marks[t].pos : typeof t === "string" && st.things[t] ? st.things[t].pos : null;
      return point ? deg(sub(point, here)) : undefined;
    };
    const last = [...p.beats].reverse().find((b) => b.at <= f && (b.turn !== undefined || b.look !== undefined || b.go !== undefined || b.enter !== undefined));
    // Turned to the camera, or by a share of the picture: where that is in the world depends on the lens, not the plan.
    const byLens = (b: { turn?: Beat["turn"]; look?: Beat["look"] }) => b.turn === "camera" || b.turn === "back" || typeof b.turn === "number" || (b.turn === undefined && b.look === "camera");
    if (last ? byLens(last) : byLens(p.role)) return null;
    const said = last ? (toward(last.turn) ?? toward(last.look)) : (toward(p.role.turn) ?? toward(p.role.look));
    if (said !== undefined) return said;
    const went = [...p.legs].reverse().find((l) => l.to <= f && l.total > 0.05);
    if (went) {
      const [a, b] = went.route.slice(-2);
      return deg(sub(b, a));
    }
    return null;
  };

  const unknownFacing = new Set<number>();
  /** The stage side a `facing…` framing stands on: by where its first character faces on that frame. */
  const facingSide = (k: ShotKey, f: number): number => {
    const side = k.from as FacingSide;
    const who = subjects(k).find((t): t is string => typeof t === "string" && t in players);
    const h = who === undefined ? null : headingAt(who, f);
    if (h === null) {
      if (!unknownFacing.has(k.at)) {
        unknownFacing.add(k.at);
        note("facing-unknown", "medium", k.at, k.at, `The ${label(k)} is "${side}", but the plan doesn't say where ${who ?? "its subject"} faces then (a walk, or a \`turn\`/\`look\` to someone or a mark): it is shot from the stage's front.`);
      }
      return FACING[side];
    }
    return h + FACING[side];
  };

  const sizeOf = (k: ShotKey, single: boolean, kind: string) => {
    const person = kind === "actor" || kind === "mark";
    const name = typeof k.size === "number" ? "full" : k.size === "detail" ? "face" : (k.size ?? (person ? "medium" : "face"));
    const s = SIZES[name];
    const fill = typeof k.size === "number" ? k.size : !single ? s.group : person ? s.fill : s.thing;
    return { name, span: s.span, fill, fov: s.fov, blur: s.blur };
  };
  const subjects = (k: ShotKey) => (Array.isArray(k.on) && typeof k.on[0] !== "number" ? (k.on as readonly Target[]) : [k.on as Target]);
  const label = (k: ShotKey) => `framing at @${k.at}`;

  /** Degrees between two sides, the short way round. */
  const apartOf = (a: number, b: number) => Math.abs(((((a - b + 180) % 360) + 360) % 360) - 180);
  /**
   * `pushed`: how much nearer the hold's slow push ends, so it starts that much further. `as` repeats a
   * framing's lens for the frames it follows. `near`: the side the last framing was shot from.
   */
  const solve = (k: ShotKey, f: number, pushed: number, as?: Solved, near?: number): Solved => {
    const on = subjects(k);
    const where = ` (${label(k)})`;
    const kinds = on.map((t) => kindOf(t, where));
    const size = sizeOf(k, on.length === 1, kinds[0]);
    const boxes = on.map((t, i) => boxOf(t, f, kinds[i] === "actor" ? spanOf(t as string, k, size) : size.span, where));
    const focus = k.focus !== undefined ? boxOf(k.focus, f, HEAD, where).c : kinds[0] === "actor" ? boxOf(on[0], f, HEAD, where).c : boxes[0].c;
    const mid = middle(k.place);
    if (k.past !== undefined) {
      const near = player(k.past, where);
      const a = anchor(k.past, f);
      const c = boxes[0].c;
      const dir = unit([c[0] - a[0], 0, c[2] - a[2]]);
      const right: Vec3 = [-dir[2], 0, dir[0]];
      // On the left of the near one, so its back covers the right of the picture, where the app's buttons are.
      const shoulder = k.from === "right" ? 1 : -1;
      const m = { x: k.place ? mid.x : mid.x + 0.07 * shoulder, y: mid.y };
      // Heads are a third of a body here, and the picture is narrow: with a long lens the near one's head is
      // wider than the whole picture. So a wide lens from well behind, the near one's head half out of the
      // side, and the far one as big as that leaves it: this shot shows where they are, not a face.
      const fov = as?.fov ?? k.fov ?? 50;
      const back = 2.6;
      const t = Math.tan(rad(fov) / 2);
      const apart = flat(a, c);
      const edgeX = shoulder < 0 ? 0.98 : 0.02;
      const aside = clamp((Math.abs(edgeX - m.x) * 2 * t * aspect) / (1 / back - 1 / (back + apart)), 0.35, 1.6);
      const pos: Vec3 = [a[0] - dir[0] * back + right[0] * shoulder * aside, a[1] + near.height * 0.92, a[2] - dir[2] * back + right[2] * shoulder * aside];
      let look = c;
      for (let i = 0; i < 3; i++) {
        const { r, u } = axes({ pos, look, fov, roll: 0 });
        const d = len(sub(c, pos));
        look = sub(sub(c, mul(r, (m.x - 0.5) * 2 * d * t * aspect)), mul(u, (0.5 - m.y) * 2 * d * t));
      }
      const far = as?.pushed ?? (inRoom(before(pos, look, pushed)) ? pushed : 0);
      return { pos: before(pos, look, far), look, fov, focus, az: (Math.atan2(pos[0] - c[0], pos[2] - c[2]) * 180) / Math.PI, el: 0, fill: size.fill, pushed: far, tight: inRoom(pos) ? undefined : `the camera behind ${k.past} is outside the room: turn them round, or frame it from a side` };
    }
    // With no side asked, the front first; in a place too small for it, a corner gives more room than a wall.
    let sides = k.from === undefined ? [0, -25, 25, -45, 45] : [typeof k.from === "number" ? k.from : isFacing(k.from) ? facingSide(k, f) : SIDES[k.from]];
    /** Not across the room from the last framing: a camera that swings round to the other side reads as a spin. */
    const steady = (list: number[]) => (near === undefined ? list : [...list].sort((x, y) => apartOf(x, near) - apartOf(y, near)));
    if (as) sides = [as.az];
    else if (k.from === undefined && boxes.length > 1) {
      // Side by side, two people in a narrow picture come out tiny: look along the line between them,
      // from the side of it nearest the front. People are as tall as each other, so a little off the line
      // or one covers the other; a thing up on a wall doesn't cover anybody.
      let [a, b] = [boxes[0], boxes[1]];
      for (const x of boxes) for (const y of boxes) if (flat(x.c, y.c) > flat(a.c, b.c)) [a, b] = [x, y];
      if (flat(a.c, b.c) > 0.6) {
        const line = (Math.atan2(b.c[0] - a.c[0], b.c[2] - a.c[2]) * 180) / Math.PI;
        const off = Math.abs(a.c[1] - b.c[1]) > (a.h + b.h) / 2 ? 22 : 40;
        const turn = (v: number) => ((((v + 180) % 360) + 360) % 360) - 180;
        sides = [...new Set([...[line + off, line - off, line + 180 - off, line + 180 + off].map(turn).sort((x, y) => Math.abs(x) - Math.abs(y)), 0, -25, 25])];
      }
    }
    if (!as && k.from === undefined) sides = steady(sides);
    const el0 = typeof k.height === "number" ? k.height : HEIGHTS[k.height ?? "eye"];
    const shot = (az: number, fov: number, fill: number) => {
      let el = el0;
      let got = fit(boxes, az, el, fov, fill, mid);
      // A lens under the floor looks at the ground from inside it.
      for (let i = 0; i < 5 && got.pos[1] < 0.22; i++) {
        el += clamp(((0.24 - got.pos[1]) / got.d) * 60, 1, 12);
        got = fit(boxes, az, el, fov, fill, mid);
      }
      // Over a zone it may fly over (the wheat): up until it clears it, rather than to another side.
      for (let i = 0; i < 10 && overZone(got.pos) && el < 75; i++) {
        el += 6;
        got = fit(boxes, az, el, fov, fill, mid);
      }
      return { ...got, el, az };
    };
    const base = k.fov ?? size.fov;
    if (as) {
      const got = shot(as.az, as.fov, as.fill);
      return { pos: before(got.pos, got.look, as.pushed), look: got.look, fov: as.fov, focus, az: as.az, el: got.el, fill: as.fill, pushed: as.pushed };
    }
    // Against a wall the camera can't go back: first it frames tighter, then from another side when none
    // was asked for, then it takes a wider lens.
    const fills = [...new Set([size.fill, (size.fill + 0.94) / 2, 0.94].filter((x) => x >= size.fill))];
    const lenses = k.fov !== undefined ? [k.fov] : [...new Set([base, base + 8, base + 16, base + 24, 66].filter((x) => x <= 66))];
    let last: (ReturnType<typeof shot> & { fov: number; fill: number }) | null = null;
    for (const fov of lenses) {
      for (const az of sides) {
        for (const fill of fills) {
          const got = { ...shot(az, fov, fill), fov, fill };
          last = got;
          if (!inRoom(got.pos) || inSolid(got.pos)) continue;
          let far = pushed;
          const clear = (x: number) => inRoom(before(got.pos, got.look, x)) && !inSolid(before(got.pos, got.look, x));
          for (let i = 0; i < 6 && far > 0.005 && !clear(far); i++) far /= 2;
          if (!clear(far)) far = 0;
          return { pos: before(got.pos, got.look, far), look: got.look, fov, focus, az, el: got.el, fill, pushed: far };
        }
      }
    }
    const got = last!;
    const ahead = unit(sub(got.look, got.pos));
    let pos = got.pos;
    for (let d = got.d; d > 0.75 && !inRoom(pos); d -= got.d / 60) pos = add(got.pos, mul(ahead, got.d - d));
    return { pos, look: got.look, fov: got.fov, focus, az: got.az, el: got.el, fill: got.fill, pushed: 0, tight: `the camera has no room on that side to see ${on.map(String).join(" and ")} this big: another \`from\`, or a smaller \`size\`` };
  };

  const shakes: Shake[] = [];
  /** The framings as they are shot: one that didn't fit its place comes out tighter than it was asked. */
  const shotKeys: (ShotKey | null)[] = [];
  const landed: (Solved | null)[] = [];
  const TIGHTER: Partial<Record<string, Size>> = { far: "wide", wide: "full", full: "medium", medium: "close", close: "face" };
  spec.camera.forEach((k, i) => {
    if (i > 0 && k.at <= spec.camera[i - 1].at) throw new Error(`The framing at ${k.at} isn't after the one before it (${spec.camera[i - 1].at}): give the framings in order.`);
  });
  /** Frames each move takes: it ends on the framing's own frame, and never starts before the last one ended. */
  /** Keys whose `at` is where the camera gets there: framings, and typed lenses with `lands`. */
  const lands = (k: ShotKey | TypedKey | undefined) => k !== undefined && ("on" in k || Boolean((k as TypedKey).lands));
  const overs = spec.camera.map((k, i) => {
    if (!lands(k)) return k.over ?? 23;
    const last = i > 0 ? spec.camera[i - 1].at : 0;
    const cut = "on" in k ? k.cut : k.over === 0;
    // With flow a move takes two seconds or more and most of the gap; what is left, the last framing is held, still pushing in.
    return i === 0 || cut ? 0 : Math.min(k.at - last, k.over ?? (spec.flow ? Math.max(60, Math.round((k.at - last) * 0.6)) : 24));
  });
  const camera: CameraKey[] = spec.camera.map((asked, i) => {
    if (!("on" in asked)) {
      landed.push(null);
      shotKeys.push(null);
      if (!asked.lands) return asked;
      const { lands: _, ...key } = asked;
      return { ...key, at: asked.at - overs[i], over: overs[i] };
    }
    let k = asked;
    const over = overs[i];
    const nextKey = spec.camera[i + 1];
    const next = nextKey?.at ?? length;
    /** The framing is held until the next move starts. */
    const leaves = nextKey ? (lands(nextKey) ? nextKey.at - overs[i + 1] : nextKey.at) : length;
    heldUntil.set(k.at, leaves);
    if (over > 0 && over < 12) note("quick-move", "medium", k.at - over, k.at, `The camera gets to the ${label(k)} in ${over} frames, which reads as a jerk: start it earlier, or make it a cut.`);
    // The kit's slow push starts past the middle of the move and goes on while the framing is held.
    const pushing = Math.max(0, leaves - (k.at - 0.4 * over));
    const rate = k.push ?? (k.punch ? 0.004 : 0.0015);
    const far = rate > 0 ? Math.min(0.18, rate * pushing) : 0;
    const lastSide = landed.filter(Boolean).at(-1)?.az;
    let still = solve(k, k.at, far, undefined, lastSide);
    // A whole body doesn't fit in a lift: nearer sizes are tried before giving up, and it says so.
    const people = subjects(k).some((t) => typeof t === "string" && t in players);
    for (let size = sizeOf(k, subjects(k).length === 1, kindOf(subjects(k)[0], "")).name as string; still.tight && people && typeof k.size !== "number" && TIGHTER[size]; ) {
      size = TIGHTER[size]!;
      const tighter = solve({ ...k, size: size as Size }, k.at, far, undefined, lastSide);
      if (tighter.tight) continue;
      note("tighter", "low", k.at, k.at, `The place has no room for the ${label(k)} as "${asked.size ?? "medium"}": it is shot as "${size}".`);
      k = { ...k, size: size as Size };
      still = tighter;
    }
    if (lastSide !== undefined && over > 0 && apartOf(still.az, lastSide) > 75) {
      note("swing", "medium", k.at - over, k.at, `The camera swings ${Math.round(apartOf(still.az, lastSide))} degrees round the room to get to the ${label(k)}: it reads as a spin. Keep to one side (\`from\`), or make it a cut.`);
    }
    landed.push(still);
    shotKeys.push(k);
    if (still.tight) note("no-room", "high", k.at, k.at, `At the ${label(k)}, ${still.tight}.`);
    const walks = subjects(k).some((t) => typeof t === "string" && t in players && flat(anchor(t, k.at), anchor(t, Math.max(k.at, next - 1))) > 0.4);
    const follow = k.follow ?? walks;
    const seen = new Map<number, Solved>();
    const live = (f: number) => {
      let s = seen.get(f);
      if (!s) {
        if (seen.size > 4000) seen.clear();
        s = solve(k, f, still.pushed, still);
        seen.set(f, s);
      }
      return s;
    };
    const size = sizeOf(k, subjects(k).length === 1, kindOf(subjects(k)[0], ""));
    return {
      at: k.at - over,
      over,
      pos: follow ? (f: number) => live(f).pos : still.pos,
      look: follow ? (f: number) => live(f).look : still.look,
      focus: follow ? (f: number) => live(f).focus : still.focus,
      fov: still.fov,
      roll: k.roll ?? (k.punch ? 4 : 0),
      push: rate <= 0 ? rate : pushing > 0 ? still.pushed / pushing : rate,
      blur: k.blur ?? size.blur,
    };
  });
  const lens = (f: number) => cameraAt(camera, f, shakes);
  // A typed lens moves from its `at` for `over` frames. Typed as if `at` were where it lands (as a framing's is),
  // every move ends a stretch late and is still going when the next one starts.
  // The usual way to type it wrong: each key's `over` is the gap since the key before, as if the move ended on `at`;
  // then every framing lands one gap late, and the moves run back to back, so nothing overlaps to give it away.
  const typedAsLanding = spec.camera.flatMap((asked, i) => (i > 0 && !("on" in asked) && !asked.lands && (asked.over ?? 23) > 1 && asked.over === asked.at - spec.camera[i - 1].at ? [asked.at] : []));
  if (typedAsLanding.length) {
    note("late-move", typedAsLanding.length > 1 ? "medium" : "low", typedAsLanding[0], typedAsLanding.at(-1)! + (spec.camera.find((k) => k.at === typedAsLanding.at(-1))?.over ?? 0), `The typed camera keys at @${typedAsLanding.join(", @")} each take as long as the gap since the key before: that is how a key that should ARRIVE on its \`at\` is written, but a typed key's \`at\` is where its move STARTS, so each gets there one gap late. Give them \`lands: true\` (and drop \`over\`), or start each move at the key before's \`at\`.`);
  }
  camera.forEach((c, i) => {
    const asked = spec.camera[i];
    if ("on" in asked || asked.lands) return;
    const ends = c.at + (c.over ?? 23);
    const next = camera[i + 1]?.at ?? length;
    if (ends > next + 1) {
      note("late-move", "medium", c.at, ends, `The typed camera key at @${c.at} moves until @${ends}, past @${next}, where the next move starts: a typed key's \`at\` is where its move STARTS (a framing's is where it lands). If @${c.at} is where it should arrive, give it \`lands: true\`.`);
    }
  });

  // Now the sides: a point beside where they go that the camera of that frame doesn't see. Straight across
  // the picture first; when a wall or the furniture is in the way, more and more towards or away from the
  // camera, so nobody walks out through a building.
  const beside = (c: Lens, from: Vec3, side: "left" | "right", p: Player): Vec3 => {
    const { r } = axes({ ...c, roll: 0 });
    const across = unit([r[0], 0, r[2]]);
    const sign = side === "left" ? -1 : 1;
    const walls = solids.map(([, s]) => s).filter(blocks);
    let first: Vec3 | null = null;
    for (const turn of [0, 20, -20, 40, -40, 60, -60, 75, -75]) {
      const a = rad(turn);
      const way: Vec3 = [(across[0] * Math.cos(a) + across[2] * Math.sin(a)) * sign, 0, (across[2] * Math.cos(a) - across[0] * Math.sin(a)) * sign];
      let out: Vec3 = add(from, mul(way, 18));
      for (let k = 0.3; k < 18; k += 0.2) {
        const q = add(from, mul(way, k));
        const s = project(c, aspect, [q[0], q[1] + p.height * 0.5, q[2]]);
        const half = s.z > 0.05 ? (0.25 * p.wide * p.height) / (2 * s.z * Math.tan(rad(c.fov) / 2) * aspect) : 0;
        if (s.z <= 0.05 || (sign < 0 ? s.x < -half - 0.03 : s.x > 1 + half + 0.03)) {
          out = add(from, mul(way, k + 0.3));
          break;
        }
      }
      first ??= out;
      if (!walls.some((w) => crosses(from, out, w) || inBox(out, w, 0.2))) return out;
    }
    return first!;
  };
  for (const p of Object.values(players)) {
    p.legs.forEach((leg, i) => {
      const end = leg.route[leg.route.length - 1];
      // A walk that starts while the last one is still going starts from where it got to.
      // One that gets up from a seat first starts at the seat's front, where getting up left it.
      const from = leg.rise ? leg.rise.front : ((i > 0 ? at(p, leg.from, p.legs.slice(0, i), true) : null) ?? leg.route[0]);
      if (leg.kind === "enter" && leg.side) leg.route = [beside(lens(leg.from), end, leg.side, p), end];
      else if (leg.kind === "exit" && leg.side) {
        // Out of the picture when it gets there, and the camera may have moved by then.
        let out = beside(lens(leg.from + framesFor(4, leg.pace)), from, leg.side, p);
        for (let n = 0; n < 3; n++) out = beside(lens(leg.fixed ? leg.to : leg.from + framesFor(flat(from, out), leg.pace)), from, leg.side, p);
        leg.route = [from, out];
      } else if (flat(from, leg.route[0]) > 0.05) leg.route = routeRound(from, end, solids.map(([, s]) => s)) ?? [from, end];
      else return;
      leg.total = lengthOf(leg.route);
      if (!leg.fixed) leg.to = leg.from + framesFor(leg.total, leg.pace);
      else if (leg.side) {
        // With its frames given and the side free, it comes from as far as a walk at a person's pace takes.
        const walk = (0.95 * (leg.to - leg.from)) / fps;
        if (leg.total < walk) {
          const [a, b] = leg.route;
          leg.route = leg.kind === "enter" ? [add(b, mul(unit(sub(a, b)), walk)), b] : [a, add(a, mul(unit(sub(b, a)), walk))];
          leg.total = walk;
        }
      }
    });
    const first = p.legs[0];
    if (p.role.at === undefined && first) p.start = first.route[0];
    const out = p.legs[p.legs.length - 1];
    if (out?.kind === "exit") p.seen[1] = out.to;
  }
  const where = (name: string, f: number): Vec3 | null => {
    const p = player(name, "");
    return f < p.seen[0] || f > p.seen[1] ? null : at(p, f, p.legs, true);
  };
  const walking = (p: Player, f: number) => p.legs.some((l) => f >= l.from && f < l.to && l.total > 0.05);

  const head = (name: string, f: number): Vec3 | null => {
    const pos = where(name, f);
    return pos ? bodyBox(name, pos, f, HEAD).c : null;
  };
  const pointOf = (t: Target, f: number, who: string): Vec3 | null => {
    const kind = kindOf(t, ` (${who})`);
    if (kind === "actor") return head(t as string, f);
    if (kind === "thing") return st.things[t as string].pos;
    if (kind === "mark") return add(st.marks[t as string].pos, [0, 1.2, 0]);
    return t as Vec3;
  };

  type Track = {
    pose: PoseKey[];
    expression: ExpressionKey[];
    looks: { at: number; to: Target | "camera" | "hands" | "ahead" }[];
    turns: { at: number; to: NonNullable<Beat["turn"]> | "free"; back?: boolean }[];
    says: { from: number; to: number; mouth?: (frame: number) => number }[];
    path: PathKey[];
  };

  const tracks: Record<string, Track> = {};
  for (const p of Object.values(players)) {
    const t: Track = { pose: [], expression: [], looks: [], turns: [], says: [], path: [] };
    tracks[p.name] = t;
    let stance: keyof typeof POSES = p.role.sit || markOf(p.role.at)?.seat ? "sit" : "stand";
    let mood: Expression = p.role.feel ?? "neutral";
    const first = p.seen[0];
    const opening = p.role.do && actOf(p.role.do).stays ? actOf(p.role.do).pose : undefined;
    if (opening && (stance !== "sit" || opening === "stand")) stance = opening;
    t.expression.push({ at: first, expression: mood });
    t.looks.push({ at: first, to: p.role.look ?? "ahead" });
    if (p.role.turn !== undefined) t.turns.push({ at: first, to: p.role.turn });
    /** A way to stand taken while seated (think, arms crossed): its upper body over the seated legs. */
    let held: Pose | null = null;
    /** A gesture's way back, dropped when something else starts before it. */
    let back: PoseKey | null = null;
    let calm: ExpressionKey | null = null;
    const pose = (key: PoseKey) => {
      if (back && back.at >= key.at - 2) t.pose.splice(t.pose.indexOf(back), 1);
      back = null;
      t.pose.push(key);
    };
    const over = (base: keyof typeof POSES, change: Partial<Pose>): Pose => ({ ...POSES[base], ...change });
    /**
     * Most gestures are whole standing poses: done seated, they stood the sitter up on the seat (short 15, frame 467).
     * Seated, only their upper body is taken; the legs, the seat and the height stay the sitter's.
     */
    const seatedAs = (key: keyof typeof POSES): keyof typeof POSES | Pose => {
      if (stance !== "sit" || key === "sit") return key;
      const sit = POSES.sit;
      const g = POSES[key];
      return { ...g, legL: sit.legL, legR: sit.legR, sit: sit.sit, bob: sit.bob, squash: Math.min(g.squash, 0.06), sway: 0, plantL: undefined, plantR: undefined };
    };
    // Seated from the start with a way to stand (think, arms crossed): its upper body, still seated.
    if (opening && stance === "sit" && opening !== "sit") held = seatedAs(opening) as Pose;
    t.pose.push({ at: first, pose: held ?? stance });
    const gesture = (b: Beat, act: Act) => {
      const a = actOf(act);
      const lasts = b.for ?? a.for ?? 0;
      const base: Pose = held ?? POSES[stance];
      const lastKey = t.pose[t.pose.length - 1];
      // A small move the other way first: without it a gesture starts from nothing and looks mechanical.
      if (a.windup && b.at - 4 > lastKey.at + 2 && b.at - 4 >= first) pose({ at: b.at - 4, pose: { ...base, squash: base.squash + 0.045, lean: base.lean - 2.5, headDrop: base.headDrop + 0.02 }, over: 4 });
      if (a.stays) {
        if (stance === "sit" && a.pose !== "stand") {
          // Seated, a way to stand is its arms and head; getting up is \`do: "stand"\` or a walk.
          held = a.pose === "sit" ? null : (seatedAs(a.pose!) as Pose);
          pose({ at: b.at, pose: held ?? "sit", over: a.over });
          return;
        }
        held = null;
        stance = a.pose!;
        pose({ at: b.at, pose: stance, over: a.over });
        return;
      }
      const end = b.at + lasts;
      if (act === "laugh" || act === "nod" || act === "no" || act === "wave") {
        const beat = act === "laugh" ? 5 : act === "wave" ? 6 : 4;
        for (let f = b.at, i = 0; f < end; f += beat, i++) {
          const odd = i % 2 === 1;
          if (act === "laugh") pose({ at: f, pose: { ...base, squash: odd ? 0.035 : -0.03, bob: odd ? 0 : 0.03, headTilt: odd ? 5 : -5, lean: base.lean - 3 }, over: beat });
          else if (act === "nod") pose({ at: f, pose: { ...base, headDrop: odd ? 0 : 0.07, lean: base.lean + (odd ? 0 : 3) }, over: beat });
          else if (act === "no") pose({ at: f, pose: { ...base, headTilt: odd ? 7 : -7 }, over: beat });
          else pose({ at: f, pose: over("wave", { armR: { ...POSES.wave.armR, bend: odd ? 16 : 46 }, legL: base.legL, legR: base.legR, sit: base.sit }), over: beat });
        }
      } else if (act === "stamp") {
        pose({ at: b.at, pose: { ...base, squash: 0.12, ...(stance === "sit" ? {} : { legR: limb(8, 30, -50) }), lean: base.lean + 6 }, over: 2 });
        shakes.push({ at: b.at + 2, strength: 0.05, over: 6 });
      } else if (act === "bow") pose({ at: b.at, pose: { ...base, lean: 28, headDrop: 0.06 }, over: a.over });
      else if (act === "reach") pose({ at: b.at, pose: { ...base, armR: limb(64, 70, 14), lean: base.lean + 6 }, over: a.over });
      else pose({ at: b.at, pose: seatedAs(a.pose!), over: a.over });
      back = { at: end, pose: held ?? stance, over: 10 };
      t.pose.push(back);
    };
    const feel = (atFrame: number, e: Expression, until?: number) => {
      if (calm && calm.at >= atFrame) t.expression.splice(t.expression.indexOf(calm), 1);
      calm = null;
      t.expression.push({ at: atFrame, expression: e });
      if (until === undefined) mood = e;
      else {
        calm = { at: until, expression: mood };
        t.expression.push(calm);
      }
    };
    if (p.role.do && !actOf(p.role.do).stays) gesture({ at: first, do: p.role.do }, p.role.do);
    for (const b of p.beats) {
      const leg = p.legs.find((l) => l.beat === b.at);
      if (leg) {
        if (stance === "sit") {
          stance = "stand";
          held = null;
          pose({ at: b.at, pose: "stand", over: leg.rise ? SEAT_DOWN : 8 });
        }
        if (leg.seat) {
          stance = "sit";
          held = null;
          if (leg.seatFace === undefined) pose({ at: leg.to - 4, pose: "sit", over: 10 });
          else pose({ at: leg.to + SEAT_TURN, pose: "sit", over: SEAT_DOWN });
        }
        t.turns.push({ at: leg.to, to: "free" });
      }
      if (b.sit !== undefined) {
        stance = b.sit ? "sit" : "stand";
        held = null;
        pose({ at: b.at, pose: stance, over: 10 });
      }
      if (b.do) gesture(b, b.do);
      if (b.feel) feel(b.at, b.feel);
      else if (b.do && actOf(b.do).feel) feel(b.at, actOf(b.do).feel!, b.at + (b.for ?? actOf(b.do).for ?? 30) + 10);
      if (b.look !== undefined) {
        if (b.look !== "camera" && b.look !== "hands") kindOf(b.look, ` (${p.name} looks, frame ${b.at})`);
        t.looks.push({ at: b.at, to: b.look });
      }
      if (b.turn !== undefined) {
        if (typeof b.turn !== "number" && b.turn !== "camera" && b.turn !== "back") kindOf(b.turn, ` (${p.name} turns, frame ${b.at})`);
        t.turns.push({ at: b.at, to: b.turn });
      }
      if ((b.take ?? b.give ?? b.put ?? b.stow) !== undefined && !b.do) gesture({ at: b.at }, "reach");
      if (b.say !== undefined) {
        if (b.say <= b.at) throw new Error(`${p.name} talks from ${b.at} until ${b.say}: \`say\` is the frame the line ends.`);
        t.says.push({ from: b.at, to: b.say, mouth: b.mouth });
      }
    }
    t.pose.sort((a, b) => a.at - b.at);
    t.expression.sort((a, b) => a.at - b.at);
    if (p.legs.length) {
      const l0 = p.legs[0];
      const keys: PathKey[] = [{ at: Math.min(first, l0.rise?.from ?? l0.from), pos: l0.rise?.seat ?? l0.route[0] }];
      for (const leg of p.legs) {
        // Getting up first: from the seat to its front.
        if (leg.rise) {
          if (keys[keys.length - 1].at < leg.rise.from) keys.push({ at: leg.rise.from, pos: leg.rise.seat });
          for (let f = leg.rise.from + 3; f < leg.from; f += 3) keys.push({ at: f, pos: riseAt(leg, f) });
        }
        const startPos = at(p, leg.from, p.legs, true)!;
        if (keys[keys.length - 1].at < leg.from) keys.push({ at: leg.from, pos: startPos, ease: "linear" });
        // Sampled, because a walk round a corner has to slow down only at its two ends.
        for (let f = leg.from + 3; f < leg.to; f += 3) keys.push({ at: f, pos: at(p, f, p.legs, true)!, ease: "linear" });
        keys.push({ at: leg.to, pos: leg.route[leg.route.length - 1], ease: "linear" });
        // Turned round in front of the seat, it goes back onto it as it sits down.
        if (leg.front && leg.seatAt) {
          const next = p.legs[p.legs.indexOf(leg) + 1]?.from ?? Infinity;
          for (let f = leg.to + SEAT_TURN; f <= leg.to + SEAT_TURN + SEAT_DOWN && f < next; f += 3) keys.push({ at: f, pos: settleAt(leg, f) });
        }
      }
      t.path = keys;
    }
  }

  const gazeTo = (p: Player, to: Target | "camera" | "hands" | "ahead", f: number): [number, number] => {
    if (to === "hands") return [0, 0.65];
    if (to === "camera" || to === "ahead") return [0, 0];
    const eyes = head(p.name, f);
    const target = pointOf(to, f, p.name);
    if (!eyes || !target) return [0, 0];
    const c = lens(f);
    const [a, b] = [project(c, aspect, eyes), project(c, aspect, target)];
    if (b.z <= 0.05 || a.z <= 0.05) return [0, 0];
    // Left or right is as the picture shows it. Up or down is as it is in the world: further away, a taller
    // head comes out lower in the picture, and the eyes would go down to look up at someone.
    const up = (Math.atan2(target[1] - eyes[1], Math.max(0.3, flat(eyes, target))) * 180) / Math.PI;
    return [clamp(((b.x - a.x) * aspect) / 0.16, -1, 1), clamp(-up / 32, -1, 1)];
  };
  const gaze = (p: Player, f: number): [number, number] => {
    const t = tracks[p.name];
    let i = 0;
    while (i + 1 < t.looks.length && t.looks[i + 1].at <= f) i++;
    const now = gazeTo(p, t.looks[i].to, f);
    const since = f - t.looks[i].at;
    if (i === 0 || since >= 6) return [step(now[0], 0.05), step(now[1], 0.05)];
    const before = gazeTo(p, t.looks[i - 1].to, f);
    const k = smoother((since + 1) / 6);
    return [step(lerp(before[0], now[0], k), 0.05), step(lerp(before[1], now[1], k), 0.05)];
  };
  /** Is the target behind the character, as the camera sees them? Then it shows its back. */
  const behind = (p: Player, to: Target, f: number) => {
    const eyes = head(p.name, f);
    const target = pointOf(to, f, p.name);
    if (!eyes || !target) return false;
    const c = lens(f);
    const [a, b] = [project(c, aspect, eyes), project(c, aspect, target)];
    return b.z > a.z + 0.6 && Math.abs(b.x - a.x) * aspect < 0.1;
  };
  /** Which way a walk left it looking, as the kit turns a walker: null when it walked away from us. */
  const afterWalk = (p: Player, f: number): number | null => {
    const leg = [...p.legs].reverse().find((l) => l.to <= f && l.total > 0.05);
    if (!leg) return 0;
    const [a, b] = leg.route.slice(-2);
    const d = unit([b[0] - a[0], 0, b[2] - a[2]]);
    const c = lens(f);
    const ahead = unit([c.look[0] - c.pos[0], 0, c.look[2] - c.pos[2]]);
    const right: Vec3 = [-ahead[2], 0, ahead[0]];
    return dot(d, ahead) > 0.86 ? null : clamp(dot(d, right) * 1.15, -1, 1);
  };
  /** What decides its turn on a frame, since when, and how late the body follows. */
  const turned = (p: Player, f: number): { v: number | "auto" | "back"; at: number; late: number } => {
    const t = tracks[p.name];
    const overShoulder = shotKeys.find((k, i) => k?.past === p.name && f >= k.at - 12 && f < (spec.camera[i + 1]?.at ?? length) - 12);
    if (overShoulder) return { v: "back", at: overShoulder.at - 12, late: 0 };
    const turn = [...t.turns].sort((a, b) => a.at - b.at).filter((x) => x.at <= f).at(-1);
    const look = t.looks.filter((x) => x.at <= f).at(-1)!;
    const lead = turn && turn.to !== "free" && turn.at >= look.at ? turn : null;
    if (lead) {
      if (lead.to === "back") return { v: "back", at: lead.at, late: 0 };
      if (lead.to === "camera") return { v: 0, at: lead.at, late: 0 };
      if (typeof lead.to === "number") return { v: lead.to, at: lead.at, late: 0 };
      lead.back ??= behind(p, lead.to as Target, lead.at);
      return { v: lead.back ? "back" : clamp(gazeTo(p, lead.to as Target, f)[0] * 1.2, -0.9, 0.9), at: lead.at, late: 0 };
    }
    // After a walk it keeps looking where it went until something else is said.
    if (turn?.to === "free" && turn.at >= look.at) return { v: "auto", at: turn.at, late: 0 };
    if (look.to === "camera" || look.to === "hands") return { v: 0, at: look.at, late: 0 };
    if (look.to === "ahead") return { v: p.legs.some((l) => l.to <= f) ? "auto" : 0, at: look.at, late: 0 };
    // The eyes get there first, the body three frames later.
    return { v: clamp(gazeTo(p, look.to, f)[0] * 0.7, -0.75, 0.75), at: look.at, late: 3 };
  };
  const face = (p: Player, f: number): number | "auto" | "back" => {
    if (walking(p, f)) return "auto";
    const now = turned(p, f);
    if (typeof now.v !== "number") return now.v;
    const before = now.at > p.seen[0] ? turned(p, now.at - 1).v : now.v;
    const was = before === "auto" ? afterWalk(p, f) : before === "back" ? null : before;
    const since = f - now.at - now.late;
    if (since < 0) return was === null ? before : step(was, 0.02);
    return step(was === null || since >= 8 ? now.v : lerp(was, now.v, smoother((since + 1) / 8)), 0.02);
  };

  const degOf = (d: Vec3) => (Math.atan2(d[0], d[2]) * 180) / Math.PI;
  /** Degrees from `a` to `b` the short way round. */
  const turnBy = (a: number, b: number) => ((((b - a + 180) % 360) + 360) % 360) - 180;
  /** Degrees the lens is at, seen from a point: where a figure turned "to the camera" faces. */
  const lensSide = (pos: Vec3, f: number) => {
    const c = lens(f);
    return degOf(sub(c.pos, pos));
  };
  /** The turn that leads on a frame when it is towards something in the world: that thing and since when. */
  const worldTurn = (p: Player, f: number): { yaw: number; at: number } | null => {
    if (walking(p, f)) return null;
    const t = tracks[p.name];
    if (shotKeys.some((k, i) => k?.past === p.name && f >= k.at - 12 && f < (spec.camera[i + 1]?.at ?? length) - 12)) return null;
    const turn = [...t.turns].sort((a, b) => a.at - b.at).filter((x) => x.at <= f).at(-1);
    const look = t.looks.filter((x) => x.at <= f).at(-1)!;
    if (!turn || turn.to === "free" || turn.at < look.at || turn.to === "back" || turn.to === "camera" || typeof turn.to === "number") return null;
    const pos = where(p.name, f);
    const target = pointOf(turn.to as Target, f, p.name);
    if (!pos || !target || flat(pos, target) < 0.05) return null;
    return { yaw: degOf(sub(target, pos)), at: turn.at };
  };
  /**
   * Seated on a seat that faces somewhere, the body faces that way: a \`look\` or a \`turn\` moves only the head. Before,
   * a sitter faced the camera or what it looked at, and its body went through the chair's back (short 15, 2026-12-10).
   * Arriving at the seat, it turns there from the way it walked, standing, before it sits.
   */
  const seatYaw = (p: Player, f: number): number | undefined => {
    const rising = p.legs.find((l) => l.rise && f >= l.rise.from && f < l.from);
    if (rising) return rising.rise!.face;
    if (walking(p, f) || !sitting(p, f)) return undefined;
    const last = [...p.legs].reverse().find((l) => l.to <= f);
    if (!last) {
      const m = markOf(p.role.at);
      return seatHeight(m) === undefined ? undefined : m!.face;
    }
    if (!last.seat || last.seatFace === undefined) return undefined;
    const since = f - last.to;
    if (since >= SEAT_TURN || last.total < 0.05) return last.seatFace;
    const [a, b] = last.route.slice(-2);
    const came = degOf(sub(b, a));
    return came + turnBy(came, last.seatFace) * smoother((since + 1) / SEAT_TURN);
  };
  /**
   * Where it faces in the world, when it is turned to something: the real bearing, so it can be seen in profile or
   * from behind as the place has it. Before, `face` (a share of the picture, at most a profile) did it, and someone
   * turned to a person behind them still showed their face. Turns over 8 frames from wherever it faced before.
   */
  const yawOf = (p: Player, f: number): number | undefined => {
    const settled = seatYaw(p, f);
    if (settled !== undefined) return settled;
    const now = worldTurn(p, f);
    if (!now) {
      // Leaving a turn to something for one by the camera ("camera", a share of the picture): from that bearing to
      // where the new one is, over the same 8 frames, instead of a jump.
      if (walking(p, f)) return undefined;
      const cur = turned(p, f);
      if (typeof cur.v !== "number" || cur.at - 1 < p.seen[0]) return undefined;
      const since = f - cur.at - cur.late;
      if (since >= 8) return undefined;
      const left = yawOf(p, cur.at - 1);
      if (left === undefined) return undefined;
      if (since < 0) return left;
      const pos = where(p.name, f)!;
      const to = lensSide(pos, f) + cur.v * 90;
      return left + turnBy(left, to) * smoother((since + 1) / 8);
    }
    const since = f - now.at;
    if (since >= 8 || now.at - 1 < p.seen[0]) return now.yaw;
    const pf = now.at - 1;
    const pos = where(p.name, pf) ?? where(p.name, f)!;
    let was: number;
    const earlier = yawOf(p, pf);
    if (earlier !== undefined) was = earlier;
    else if (walking(p, pf)) was = degOf(sub(anchor(p.name, pf), anchor(p.name, pf - 2)));
    else {
      const v = face(p, pf);
      const went = [...p.legs].reverse().find((l) => l.to <= pf && l.total > 0.05);
      was = v === "back" ? lensSide(pos, pf) + 180 : v === "auto" ? (went ? degOf(sub(went.route.at(-1)!, went.route.at(-2)!)) : now.yaw) : lensSide(pos, pf) + v * 90;
    }
    return was + turnBy(was, now.yaw) * smoother((since + 1) / 8);
  };

  const actor = (name: string, f: number): ActorState | null => {
    const p = player(name, "");
    if (f < p.seen[0] || f > p.seen[1]) return null;
    const t = tracks[name];
    const says = t.says.find((s) => f >= s.from && f < s.to);
    const yaw = yawOf(p, f);
    return {
      name,
      seed: p.seed,
      ...(t.path.length ? { path: t.path } : { position: p.start ?? [0, 0, 0] }),
      face: face(p, f),
      ...(yaw !== undefined ? { yaw } : {}),
      pose: t.pose,
      expression: t.expression,
      gaze: gaze(p, f),
      ...(says ? { talk: says.mouth ?? ((frame: number) => babbleAt(frame, p.seed)) } : {}),
      ...(seatOf(p, f) ? { seat: seatOf(p, f)!.h, seatAt: [seatOf(p, f)!.at[0], seatOf(p, f)!.h, seatOf(p, f)!.at[2]] as Vec3 } : {}),
    };
  };

  const cue = (name: string, f: number) => {
    const c = spec.cues?.[name];
    if (c === undefined) throw new Error(listed("cue", name, Object.keys(spec.cues ?? {}), ""));
    const k = typeof c === "number" ? { at: c } : c;
    return glide(f, k.at, k.over ?? 18) * (k.until === undefined ? 1 : 1 - glide(f, k.until, k.over ?? 18));
  };

  const scene: Scene = {
    length,
    camera,
    shakes,
    issues,
    shots: spec.camera.map((raw, i) => {
      const k = shotKeys[i];
      return {
        from: raw.at,
        to: spec.camera[i + 1]?.at ?? length,
        on: k ? subjects(k).filter((t): t is string => typeof t === "string") : [],
        size: k ? sizeOf(k, subjects(k).length === 1, kindOf(subjects(k)[0], "")).name : "free",
      };
    }),
    actor,
    where,
    lens,
    cue,
    held,
    rests,
    names,
    describe: () => {
      const n = (v: number) => (Math.round(v * 100) / 100).toString();
      const at = (p: Vec3) => `(${n(p[0])}, ${n(p[1])}, ${n(p[2])})`;
      return [
        ...shotKeys.flatMap((k, i) => {
          const got = landed[i];
          if (!k || !got) return [`framing at @${spec.camera[i].at}: typed by hand`];
          const size = sizeOf(k, subjects(k).length === 1, kindOf(subjects(k)[0], "")).name;
          return [`framing at @${k.at} on ${subjects(k).map(String).join(" + ")}${k.past ? ` past ${k.past}` : ""}, ${size}: lens at ${at(got.pos)} looking at ${at(got.look)}, ${n(got.fov)} degrees, from ${n(got.az)} around and ${n(got.el)} up; the move takes ${overs[i]} frames`];
        }),
        ...Object.values(players).flatMap((p) => [
          `${p.name}: ${p.start ? `starts at ${at(p.start)}` : "not there"}${p.seen[0] > 0 ? `, from @${p.seen[0]}` : ""}${Number.isFinite(p.seen[1]) ? `, gone at @${p.seen[1]}` : ""}`,
          ...p.legs.map((l) => `${p.name} walks @${l.from} to @${l.to}, ${n(l.total)} m, ${at(l.route[0])} to ${at(l.route[l.route.length - 1])}${l.route.length > 2 ? ` round ${l.route.length - 2} corner${l.route.length > 3 ? "s" : ""}` : ""}`),
        ]),
      ];
    },
  };

  // The plan, looked at before drawing.
  const inPicture = (s: { x: number; y: number; z: number }, pad = 0) => s.z > 0.05 && s.x >= -pad && s.x <= 1 + pad && s.y >= -pad && s.y <= 1 + pad;
  const corners = (b: Box, c: Lens) => {
    const { r } = axes({ ...c, roll: 0 });
    const across = unit([r[0], 0, r[2]]);
    return [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sy]) => project(c, aspect, add(add(b.c, mul(across, (sx * b.w) / 2)), mul(UP, (sy * b.h) / 2))));
  };
  const rect = (b: Box, c: Lens) => {
    const ps = corners(b, c);
    return { x0: Math.min(...ps.map((p) => p.x)), x1: Math.max(...ps.map((p) => p.x)), y0: Math.min(...ps.map((p) => p.y)), y1: Math.max(...ps.map((p) => p.y)), z: Math.min(...ps.map((p) => p.z)) };
  };
  const within = (p: Vec3, s: Solid, pad = 0) => inBox(p, s, pad) && p[1] > s.min[1] - pad && p[1] < s.max[1] + pad;
  /** The solid between the lens and a point. What the point itself is part of (a bed, for its pillow) doesn't hide it. */
  const hiddenBy = (from: Vec3, to: Vec3) => solids.find(([, s]) => !within(to, s, 0.06) && sightThrough(from, add(from, mul(sub(to, from), 0.96)), s))?.[0];
  shotKeys.forEach((k, i) => {
    if (!k) return;
    const next = spec.camera[i + 1];
    const nextOver = next && lands(next) ? camera[i + 1].over ?? 0 : 0;
    const until = Math.max(k.at, (next?.at ?? length) - nextOver - 1);
    const on = subjects(k);
    const size = sizeOf(k, on.length === 1, kindOf(on[0], ""));
    const said = new Set<string>();
    const once = (code: string, severity: Issue["severity"], f: number, what: string, key = code + what) => {
      if (said.has(key)) return;
      said.add(key);
      note(code, severity, f, until, what);
    };
    for (let f = k.at; f <= until; f += Math.max(1, Math.ceil((until - k.at) / 30))) {
      const c = lens(f);
      for (const t of on) {
        const who = typeof t === "string" ? t : "the point";
        const isActor = typeof t === "string" && t in players;
        if (isActor && !where(t as string, f)) continue;
        const box = isActor ? bodyBox(t as string, where(t as string, f)!, f, spanOf(t as string, k, size)) : boxOf(t, f, size.span, "");
        const r = rect(box, c);
        if (r.z <= 0.05 || r.x1 < 0 || r.x0 > 1 || r.y1 < 0 || r.y0 > 1) once("subject-out", "high", f, `${who} is out of the picture in the ${label(k)}${k.follow === false ? " (the camera doesn't follow)" : ""}.`);
        else if (r.x0 < -0.01 || r.x1 > 1.01 || r.y0 < -0.01) once("subject-cut", "high", f, `${who} is cut by the edge in the ${label(k)}.`);
        else if (r.y1 > 1 - safe.bottom + 0.04 && (!isActor || size.name === "face" || size.name === "close")) once("under-captions", "medium", f, `${who} goes under the captions in the ${label(k)}.`);
        const eye = isActor ? head(t as string, f)! : box.c;
        const inHand = isActor ? held(t as string, f) : [];
        if (inHand.length && size.name === "face") {
          const pos = where(t as string, f)!;
          // The thing hangs under the hand that holds it.
          const hands = project(c, aspect, [pos[0], pos[1] + players[t as string].height * 0.34, pos[2]]);
          if (hands.y > 1 - safe.bottom) once("held-low", "medium", f, `${who} holds "${inHand.join('", "')}" under the captions in the ${label(k)}: a "close" or a "medium" shows the hands, or frame the thing itself.`);
        }
        const wall = hiddenBy(c.pos, eye);
        if (wall) once("hidden", "high", f, `"${wall}" hides ${who} from the camera in the ${label(k)}: another \`from\` or \`height\`.`);
        if (isActor) {
          const mine = rect(bodyBox(t as string, where(t as string, f)!, f, HEAD), c);
          for (const other of names) {
            if (other === t || other === k.past || on.includes(other)) continue;
            const pos = where(other, f);
            if (!pos) continue;
            const body = rect(bodyBox(other, pos, f, [0, 1]), c);
            const cover = Math.max(0, Math.min(mine.x1, body.x1) - Math.max(mine.x0, body.x0)) * Math.max(0, Math.min(mine.y1, body.y1) - Math.max(mine.y0, body.y0));
            if (body.z > 0.05 && body.z < mine.z - 0.2 && cover > 0.4 * (mine.x1 - mine.x0) * (mine.y1 - mine.y0)) once("covered", "medium", f, `${other} stands in front of ${who}'s face in the ${label(k)}.`);
          }
        }
      }
      if (on.length > 1) {
        const tall = on
          .filter((t): t is string => typeof t === "string" && ((t in players && where(t, f) !== null) || t in st.marks))
          .map((t) => rect(t in players ? bodyBox(t, where(t, f)!, f, [0, 1]) : boxOf(t, f, [0, 1], ""), c))
          .map((r) => r.y1 - r.y0);
        if (tall.length > 1 && Math.max(...tall) < 0.2) once("small-pair", "low", f, `In the ${label(k)} they are far apart across a narrow picture and come out small (${Math.round(Math.max(...tall) * 100)} % of the height): bring them closer, one behind the other, or frame one.`, "small-pair");
      }
    }
  });
  // A framing repeated to hold it counts once.
  const angles = shotKeys
    .map((k, i) => (k && landed[i] ? { at: k.at, side: `${Math.round(landed[i]!.az / 15)}|${Math.round(landed[i]!.el / 10)}|${sizeOf(k, subjects(k).length === 1, kindOf(subjects(k)[0], "")).name}`, on: subjects(k).join("+") } : null))
    .filter((x, i, all) => !(x && all[i - 1] && x.side === all[i - 1]!.side && x.on === all[i - 1]!.on));
  for (let i = 2; i < angles.length; i++) {
    const [a, b, c] = [angles[i - 2], angles[i - 1], angles[i]];
    if (a && b && c && a.side === b.side && b.side === c.side) note("same-angle", "low", a.at, c.at, `Three framings in a row from the same side, height and size (from @${a.at}): they read as one shot. Change \`from\`, \`height\` or \`size\` in one.`);
  }
  for (let f = 0; f < length; f += 2) {
    const c = lens(f);
    const inside = solids.find(([, s]) => within(c.pos, s));
    if (inside && !issues.some((x) => x.code === "camera-inside" && x.what.includes(`"${inside[0]}"`))) note("camera-inside", "high", f, f, `The camera goes through "${inside[0]}" at @${f}, on its way between two framings: another \`from\` for one of them.`);
    const wall = pastWall(c.pos, 0.02);
    if (wall && !issues.some((x) => x.code === "camera-outside")) {
      note("camera-outside", "high", f, f, `The camera goes past the ${wall} at @${f}, on its way between two framings: it would look through it. Another \`from\` for one of them, or a cut.`);
    }
    if (c.pos[1] < 0.08 && !issues.some((x) => x.code === "camera-under")) note("camera-under", "high", f, f, `The camera goes under the floor at @${f}.`);
    const zone = zoneBlock(c.pos);
    if (zone && !issues.some((x) => x.code === "camera-zone" && Math.abs(x.to - f) <= 2)) note("camera-zone", "high", f, f, `The camera goes ${zone} at @${f}: another \`from\`, a higher \`height\`, or a framing nearer the subject.`);
    else if (zone) issues.find((x) => x.code === "camera-zone" && Math.abs(x.to - f) <= 2)!.to = f;
  }
  // A seat with no solid round it is a chair anyone walks through, and its sitter walks in from anywhere.
  const sat = new Set(Object.values(players).flatMap((p) => [p.role.at, ...p.beats.map((b) => b.go ?? b.to)].filter((x): x is string => typeof x === "string" && Boolean(st.marks[x]?.seat))));
  for (const name of sat) {
    if (!solids.some(([, s]) => blocks(s) && inBox(st.marks[name].pos, s))) note("seat-alone", "medium", 0, 0, `The seat "${name}" is inside no solid: give its chair one (\`chair(pos, turn)\` gives both), or people walk through it.`);
  }
  for (const p of Object.values(players)) {
    for (const [name, s] of solids) {
      // A chair is walked into to sit on it.
      if (!blocks(s) || Object.values(st.marks).some((m) => m.seat && inBox(m.pos, s))) continue;
      const f = Array.from({ length: Math.ceil(length / 3) }, (_, i) => i * 3).find((x) => {
        const pos = where(p.name, x);
        return pos && inBox(pos, s, -0.05) && !sitting(p, x);
      });
      if (f !== undefined) note("inside", "high", f, f, `${p.name} is inside "${name}" at @${f}.`);
    }
    for (const leg of p.legs) {
      if (leg.total < 0.3) continue;
      const speed = leg.total / ((leg.to - leg.from) / fps);
      const fast = leg.pace === "run" || (typeof leg.pace === "number" && leg.pace > 2.4) ? 4.6 : 2.4;
      if (speed > fast) note("too-fast", "medium", leg.from, leg.to, `${p.name} covers ${leg.total.toFixed(1)} m in ${leg.to - leg.from} frames (${speed.toFixed(1)} m/s): give it more frames, a nearer mark, or \`pace: "run"\`.`);
      else if (speed < 0.45) note("too-slow", "low", leg.from, leg.to, `${p.name} takes ${leg.to - leg.from} frames for ${leg.total.toFixed(1)} m (${speed.toFixed(1)} m/s): it will shuffle.`);
    }
    const appear = (f: number, verb: string, mark: Mark | undefined) => {
      if (mark?.out || f <= 0 || f >= length - 1) return;
      const pos = at(p, f, p.legs, true);
      if (!pos) return;
      const c = lens(f);
      const r = rect(bodyBox(p.name, pos, f, [0, 1]), c);
      const seen = r.z > 0.05 && r.x1 > 0.02 && r.x0 < 0.98 && r.y1 > 0.02 && r.y0 < 0.98 && !hiddenBy(c.pos, bodyBox(p.name, pos, f, [0.3, 0.9]).c);
      if (seen) note("pop", "high", f, f, `${p.name} ${verb} inside the picture at @${f}: use a side ("left", "right") the camera doesn't see then, or a mark that is \`out\` of sight.`);
    };
    const first = p.legs[0];
    if (p.role.at === undefined && first?.kind === "enter") appear(first.from, "appears", first.side ? undefined : markOf(p.beats.find((b) => b.at === first.from)?.enter as Place));
    if (Number.isFinite(p.seen[1])) {
      const out = p.legs[p.legs.length - 1];
      appear(p.seen[1], "vanishes", out.side ? undefined : markOf(p.beats.find((b) => b.at === out.from)?.exit as Place));
    }
    for (const b of p.beats) {
      if (!b.do && !b.feel) continue;
      const eyes = head(p.name, b.at + 2);
      if (!eyes) {
        note("unseen", "medium", b.at, b.at, `${p.name} ${b.do ? `does "${b.do}"` : `turns ${b.feel}`} at @${b.at} while it isn't in the scene.`);
        continue;
      }
      const c = lens(b.at + 2);
      const r = rect(bodyBox(p.name, where(p.name, b.at + 2)!, b.at + 2, HEAD), c);
      if (!inPicture({ x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2, z: r.z })) note("unseen", "medium", b.at, b.at, `${p.name} ${b.do ? `does "${b.do}"` : `turns ${b.feel}`} at @${b.at} out of the picture: frame it then, or move the beat.`);
      else if (b.feel && r.y1 - r.y0 < 0.05) note("tiny-face", "low", b.at, b.at, `${p.name}'s face changes at @${b.at} but is ${Math.round((r.y1 - r.y0) * 100)} % of the picture: nobody will read it. A closer framing there.`);
    }
  }
  // A line said with the back to the camera, or still walking (a walker faces where it goes): its mouth is the point
  // of the shot and nobody sees it. Only while its face is in the picture: a voice off is fine.
  for (const p of Object.values(players)) {
    for (const s of tracks[p.name].says) {
      let back: number | null = null;
      let walk: number | null = null;
      for (let f = s.from; f < s.to; f += 3) {
        const pos = where(p.name, f);
        if (!pos) continue;
        const c = lens(f);
        const r = rect(bodyBox(p.name, pos, f, HEAD), c);
        if (!inPicture({ x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2, z: r.z })) continue;
        const ahead = unit([c.look[0] - c.pos[0], 0, c.look[2] - c.pos[2]]);
        if (walking(p, f)) {
          walk ??= f;
          const d = unit(sub(anchor(p.name, f + 2), anchor(p.name, Math.max(s.from, f - 2))));
          if (dot(d, ahead) > 0.5) back ??= f;
        } else {
          const v = face(p, f);
          // Turned to someone behind it on a slant, the kit draws it nearly from behind though `face` says profile:
          // where it faces in the world against where the lens is tells.
          const h = headingAt(p.name, f);
          const lensSide = (Math.atan2(c.pos[0] - pos[0], c.pos[2] - pos[2]) * 180) / Math.PI;
          if (v === "back" || (v === "auto" && afterWalk(p, f) === null) || (h !== null && apartOf(lensSide, h) > 115)) back ??= f;
        }
      }
      if (back !== null) note("talks-back", "high", back, s.to, `${p.name} says a line with its back to the camera from @${back}: let it stop and \`turn\` to the camera or to someone in front of it, or frame it \`from: "facing"\`.`);
      if (walk !== null) note("talks-walking", back !== null ? "low" : "medium", walk, s.to, `${p.name} is still walking while it talks from @${walk}, and a walker faces where it goes: let it arrive before the line (an earlier beat, a nearer mark or a faster \`pace\`).`);
    }
  }
  // A framing that shows one person close, from behind, by a stage side: most often "front" taken for its face.
  shotKeys.forEach((k, i) => {
    if (!k || k.past !== undefined || isFacing(k.from) || !landed[i]) return;
    const on = subjects(k).filter((t): t is string => typeof t === "string" && t in players);
    const size = sizeOf(k, subjects(k).length === 1, kindOf(subjects(k)[0], "")).name;
    if (on.length !== 1 || !["face", "close", "medium"].includes(size)) return;
    const h = headingAt(on[0], k.at + 2);
    if (h === null || apartOf(landed[i]!.az, h) < 120) return;
    note("from-behind", "medium", k.at, k.at, `The ${label(k)} sees ${on[0]} from behind: \`from: "${typeof k.from === "string" ? k.from : k.from ?? "(none)"}"\` is a side of the stage, and ${on[0]} faces away from it then. For its face, \`from: "facing"\`.`);
  });
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      let run = 0;
      for (let f = 0; f < length; f += 3) {
        const [a, b] = [where(names[i], f), where(names[j], f)];
        const close = a && b && flat(a, b) < 0.32 && !walking(players[names[i]], f) && !walking(players[names[j]], f);
        run = close ? run + 1 : 0;
        if (run === 4) note("on-top", "medium", f - 9, f, `${names[i]} and ${names[j]} stand on the same spot from @${f - 9}: one is drawn over the other. Give them marks at least half a metre apart.`);
      }
    }
  }
  const events = [...spec.camera.map((k) => k.at), ...Object.values(players).flatMap((p) => p.beats.map((b) => b.at)), ...Object.values(spec.cues ?? {}).map((c) => (typeof c === "number" ? c : c.at)), 0, length].sort((a, b) => a - b);
  for (let i = 1; i < events.length; i++) {
    if (events[i] - events[i - 1] > 90) note("nothing-happens", "low", events[i - 1], events[i], `Nothing new from @${events[i - 1]} to @${events[i]} (${((events[i] - events[i - 1]) / fps).toFixed(1)} s): a beat, a cue or a framing in between.`);
  }
  const rank = { high: 0, medium: 1, low: 2 };
  issues.sort((a, b) => rank[a.severity] - rank[b.severity] || a.from - b.from);
  return scene;
}

/**
 * The issues with the frames of the whole video: `offset` is where the scene starts in it. Frames inside
 * the texts are written `@12` so that they move too.
 */
export function issuesAt(issues: readonly Issue[], offset = 0): Issue[] {
  return issues.map((i) => ({ ...i, from: i.from + offset, to: i.to + offset, what: i.what.replace(/@(-?\d+)/g, (_, f) => String(Number(f) + offset)) }));
}

/** The plan's issues as lines. */
export function planLines(issues: readonly Issue[], offset = 0): string[] {
  return issuesAt(issues, offset).map((i) => `[${i.severity}] ${i.code} ${i.from}${i.to > i.from ? `-${i.to}` : ""}: ${i.what}`);
}
