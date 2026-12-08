import * as Remotion from "remotion";
import * as THREE from "three";
import { BODY_UNITS, puppetRig, type Drawing } from "./puppet";
import { CX, FLOOR, HAND_R, type P, type Rig } from "./rig";

// What a character looks like on screen, frame by frame, for the check of `nyxs/review.mjs`: where its
// head and hands are in the picture, whether it moves without walking. `lib/audit.mjs` reads it.

/** review.mjs finds the notes among the page's logs by this. */
export const AUDIT_MARK = "[nyxs-audit]";

/** Set by nyxs/review.mjs for a check. */
export const auditing = () => Boolean((globalThis as { process?: { env?: Record<string, string> } }).process?.env?.NYXS_AUDIT);

const internals = (Remotion as unknown as { Internals?: { useTimelinePosition?: () => number } }).Internals;

/**
 * The frame of the whole composition. Null outside a check, so that nothing else depends on Remotion's
 * internals, and in an adopted project whose Remotion can't tell. A page is of a check or it isn't, so
 * the hook is always called or never.
 */
export const useCompositionFrame = (): number | null => (auditing() && internals?.useTimelinePosition ? internals.useTimelinePosition() : null);

function hash(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

const round = (v: number) => Math.round(v * 1000) / 1000;

export type Noted = {
  /** Of the composition. */
  at: number;
  /** Of the world it is in. */
  frame: number;
  name?: string;
  seed: number;
  drawing: Pick<Drawing, "design" | "pose" | "turn" | "back" | "hold">;
  /** What the drawing is on, already placed. */
  card: THREE.Object3D;
  camera: THREE.Camera;
  feet: readonly number[];
  distance: number;
};

/** Notes one character of one frame. Positions are shares of the picture, from its top left. */
export function noteCharacter(o: Noted) {
  const v = new THREE.Vector3(0, 0.5, 0).applyMatrix4(o.card.matrixWorld).applyMatrix4(o.camera.matrixWorldInverse);
  // Behind the camera everything projects back to front.
  if (v.z >= 0) return;
  const rig = puppetRig(o.drawing);
  const on = (p: P): [number, number] => {
    v.set((p.x - CX) / BODY_UNITS, (FLOOR - p.y) / BODY_UNITS, 0).applyMatrix4(o.card.matrixWorld).project(o.camera);
    return [round((v.x + 1) / 2), round((1 - v.y) / 2)];
  };
  const corners = [-0.5, 0.5].flatMap((x) => [0, -0.98].map((y) => on(rig.onHead({ x: x * rig.W, y: y * rig.H }))));
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  const hand = ({ grip, front }: Rig["armL"]) => {
    const at = on(grip);
    return [at[0], at[1], round(Math.abs(on({ x: grip.x + HAND_R, y: grip.y })[0] - at[0])), round(front)];
  };
  const arms = [rig.armL, rig.armR];
  const foot = on({ x: CX, y: FLOOR });
  const { pose, design, turn, back } = o.drawing;
  console.log(
    AUDIT_MARK +
      JSON.stringify({
        f: o.at,
        /** Where its world starts: a new one is a new shot. */
        s: o.at - o.frame,
        id: `${hash(JSON.stringify(design))}.${o.seed}`,
        n: o.name,
        head: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
        hands: arms.map(hand),
        /** The hands from the neck, in units of the drawing. */
        body: arms.flatMap((a) => [Math.round(a.grip.x - rig.neck.x), Math.round(a.grip.y - rig.neck.y)]),
        foot,
        size: round(foot[1] - Math.min(...ys)),
        d: round(o.distance),
        at: o.feet.map(round),
        legs: [round(pose.legL.swing), round(pose.legR.swing)],
        sit: round(pose.sit),
        turn: round(turn),
        back: back || undefined,
      }),
  );
}

export type NotedFigure = {
  /** Of the composition. */
  at: number;
  /** Of the world it is in. */
  frame: number;
  name?: string;
  /** Same design and seed, same character. */
  id: string;
  camera: THREE.Camera;
  /** The corners of the box round the head, in the world. */
  head: readonly THREE.Vector3[];
  /** Each palm in the world, a point a hand's width beside it, and how far it is from the neck in body units. */
  hands: readonly { at: THREE.Vector3; side: THREE.Vector3; fromNeck: readonly [number, number] }[];
  /** On the floor, between the feet. */
  foot: THREE.Vector3;
  /** Metres from the camera to the head. */
  distance: number;
  /** Each foot's place along the stride, changing only while it steps. */
  legs: readonly [number, number];
  sit: number;
  /** Degrees it is turned from the camera: 0 faces it, 180 shows its back. */
  turn: number;
};

/** Notes one 3D figure of one frame, in the same shape as a card's notes. */
export function noteFigure(o: NotedFigure) {
  o.camera.updateMatrixWorld();
  const view = new THREE.Vector3();
  const middle = o.head.reduce((m, p) => m.add(p), new THREE.Vector3()).divideScalar(o.head.length);
  // Behind the camera everything projects back to front.
  if (view.copy(middle).applyMatrix4(o.camera.matrixWorldInverse).z >= 0) return;
  const on = (p: THREE.Vector3): [number, number] => {
    view.copy(p).project(o.camera);
    return [round((view.x + 1) / 2), round((1 - view.y) / 2)];
  };
  const corners = o.head.map(on);
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  const foot = on(o.foot);
  console.log(
    AUDIT_MARK +
      JSON.stringify({
        f: o.at,
        s: o.at - o.frame,
        id: o.id,
        n: o.name,
        head: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
        // A 3D hand is always drawn whole: it counts as fully shown.
        hands: o.hands.map((h) => {
          const at = on(h.at);
          return [at[0], at[1], round(Math.abs(on(h.side)[0] - at[0])), 1];
        }),
        body: o.hands.flatMap((h) => h.fromNeck.map(Math.round)),
        foot,
        size: round(foot[1] - Math.min(...ys)),
        d: round(o.distance),
        at: o.foot.toArray().map(round),
        legs: o.legs.map(round),
        sit: round(o.sit),
        turn: round(o.turn),
        back: Math.abs(o.turn) > 120 || undefined,
      }),
  );
}

/** A character's id in the notes: its design and its seed. */
export const noteId = (design: unknown, seed: number) => `${hash(JSON.stringify(design ?? {}))}.${seed}`;
