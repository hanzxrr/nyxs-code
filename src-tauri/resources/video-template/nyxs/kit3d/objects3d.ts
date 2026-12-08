import type { ReactNode } from "react";
import * as THREE from "three";
import type { Graspable, Solid, TwoHanded } from "./grasp";

/**
 * 3D props a hand takes. Each one is its drawn shape plus what `grasp.ts` needs: its solid parts and
 * where it is taken. The hand is never posed by hand for one of them.
 */

const v = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);

/** A mug in its own space: y up, the handle towards +x, the middle of the body at the origin. */
export const MUG = {
  r: 27,
  bottom: -33,
  top: 33,
  /** Height of the handle's middle, its bar's distance from the axis, the bar's radius and its inner half height. */
  handleY: 4,
  barX: 40.4,
  barR: 3.2,
  half: 11.2,
} as const;

const arcTop = MUG.handleY + MUG.half + MUG.barR;
const arcLow = MUG.handleY - MUG.half - MUG.barR;

export const MUG_GRASP: Graspable = {
  solids: [
    { kind: "cylinder", a: v(0, MUG.bottom), b: v(0, MUG.top), r: MUG.r, round: 3 },
    { kind: "capsule", a: v(MUG.barX, arcTop), b: v(MUG.barX, arcLow), r: MUG.barR },
    { kind: "capsule", a: v(MUG.r - 3, arcTop), b: v(MUG.barX, arcTop), r: MUG.barR },
    { kind: "capsule", a: v(MUG.r - 3, arcLow), b: v(MUG.barX, arcLow), r: MUG.barR },
  ],
  // The fingers go through the handle and the palm faces the cup.
  grab: { kind: "bar", thumb: v(MUG.barX, MUG.handleY + MUG.half), other: v(MUG.barX, MUG.handleY - MUG.half), r: MUG.barR, palm: v(-1, 0, 0) },
};

/**
 * A briefcase in its own space: y up, the handle's bar at the origin along z, the case hanging under it
 * with its broad faces to ±x (against the leg when carried).
 */
export const BRIEFCASE = {
  /** Half sizes of the case, its top and the corner radius. */
  half: { x: 16, y: 52, z: 76 },
  top: -22,
  round: 6,
  /** The bar's inner half length and radius; the posts stand at its ends. */
  bar: 27,
  barR: 3.6,
} as const;

export const BRIEFCASE_GRASP: Graspable = {
  solids: [
    {
      kind: "box",
      at: v(0, BRIEFCASE.top - BRIEFCASE.half.y, 0),
      half: v(BRIEFCASE.half.x, BRIEFCASE.half.y, BRIEFCASE.half.z),
      round: BRIEFCASE.round,
    },
    { kind: "capsule", a: v(0, 0, -BRIEFCASE.bar - BRIEFCASE.barR), b: v(0, 0, BRIEFCASE.bar + BRIEFCASE.barR), r: BRIEFCASE.barR },
    { kind: "capsule", a: v(0, 0, -BRIEFCASE.bar - BRIEFCASE.barR), b: v(0, BRIEFCASE.top, -BRIEFCASE.bar - BRIEFCASE.barR), r: BRIEFCASE.barR },
    { kind: "capsule", a: v(0, 0, BRIEFCASE.bar + BRIEFCASE.barR), b: v(0, BRIEFCASE.top, BRIEFCASE.bar + BRIEFCASE.barR), r: BRIEFCASE.barR },
  ],
  // The palm faces the leg, the fingers hook over the bar from above; either end takes the thumb.
  grab: { kind: "bar", thumb: v(0, 0, BRIEFCASE.bar), other: v(0, 0, -BRIEFCASE.bar), r: BRIEFCASE.barR, palm: v(-1, 0, 0), either: true },
};

/** The handle's middle line: a D from the wall out to the bar and back, with rounded corners. */
export function mugHandleCurve() {
  const c = 4.5;
  const path = new THREE.CurvePath<THREE.Vector3>();
  path.add(new THREE.LineCurve3(v(MUG.r - 3, arcTop), v(MUG.barX - c, arcTop)));
  path.add(new THREE.QuadraticBezierCurve3(v(MUG.barX - c, arcTop), v(MUG.barX, arcTop), v(MUG.barX, arcTop - c)));
  path.add(new THREE.LineCurve3(v(MUG.barX, arcTop - c), v(MUG.barX, arcLow + c)));
  path.add(new THREE.QuadraticBezierCurve3(v(MUG.barX, arcLow + c), v(MUG.barX, arcLow), v(MUG.barX - c, arcLow)));
  path.add(new THREE.LineCurve3(v(MUG.barX - c, arcLow), v(MUG.r - 3, arcLow)));
  return path;
}

/**
 * The cup's profile for a lathe, outside up, over the rim and down the inside to the coffee, with the
 * colour of each point: the glaze outside, two cream stripes, a cream inside and the coffee with its crema.
 */
export function mugProfile(glaze: string) {
  const { r, bottom: b, top: t } = MUG;
  const cream = "#f3ece0";
  const coffee = "#4a2c1a";
  const crema = "#8c5a35";
  const liquid = t - 9;
  const pts: [number, number, string][] = [
    [0, b, glaze],
    [r - 6, b, glaze],
    [r - 2.4, b + 0.7, glaze],
    [r - 0.6, b + 3, glaze],
    [r, b + 7, glaze],
    [r + 0.05, b + 9.5, glaze],
    [r + 0.05, b + 9.6, cream],
    [r + 0.1, b + 13.4, cream],
    [r + 0.1, b + 13.5, glaze],
    [r + 0.35, t - 11.5, glaze],
    [r + 0.35, t - 11.4, cream],
    [r + 0.4, t - 9.6, cream],
    [r + 0.4, t - 9.5, glaze],
    [r + 0.5, t - 2.2, glaze],
    [r - 0.2, t, glaze],
    [r - 1.7, t + 0.2, cream],
    [r - 3.1, t - 0.6, cream],
    [r - 3.5, t - 3, cream],
    [r - 3.8, liquid + 0.2, cream],
    [r - 3.8, liquid, crema],
    [r - 6.5, liquid, crema],
    [r - 8, liquid, coffee],
    [0, liquid, coffee],
  ];
  return pts;
}

/** A tumbler: y up, a little wider at the top, its middle at the origin. Taken round its body. */
export const GLASS = { bottom: -38, top: 38, rBottom: 17.5, rTop: 21, fill: 18 } as const;
export const GLASS_GRASP: Graspable = {
  solids: [{ kind: "cylinder", a: v(0, GLASS.bottom), b: v(0, GLASS.top), r: 20, round: 2 }],
  grab: { kind: "bar", thumb: v(0, 12), other: v(0, -18), r: 19.5, palm: v(-1, 0, 0) },
};

/** A bottle: body, shoulder, neck and cap; taken round the body below its label's middle. */
export const BOTTLE = { bottom: -62, body: 18, shoulder: 34, top: 72, r: 17, neck: 7 } as const;
export const BOTTLE_GRASP: Graspable = {
  solids: [
    { kind: "cylinder", a: v(0, BOTTLE.bottom), b: v(0, BOTTLE.body), r: BOTTLE.r, round: 3 },
    { kind: "capsule", a: v(0, BOTTLE.body), b: v(0, BOTTLE.shoulder), r: 11.5 },
    { kind: "cylinder", a: v(0, BOTTLE.shoulder - 2), b: v(0, BOTTLE.top), r: BOTTLE.neck + 1 },
  ],
  grab: { kind: "bar", thumb: v(0, 2), other: v(0, -30), r: BOTTLE.r, palm: v(-1, 0, 0) },
};

/** A drink can, its middle at the origin. */
export const CAN = { half: 31, r: 16 } as const;
export const CAN_GRASP: Graspable = {
  solids: [{ kind: "cylinder", a: v(0, -CAN.half), b: v(0, CAN.half), r: CAN.r, round: 2.5 }],
  grab: { kind: "bar", thumb: v(0, 10), other: v(0, -18), r: CAN.r, palm: v(-1, 0, 0) },
};


/** A plastic water bottle: ribbed body, shoulder, neck and a screw cap. Taken round the body like the soda. */
export const WATER_BOTTLE = { bottom: -56, body: 14, shoulder: 30, top: 54, r: 16, neck: 8 } as const;
export const WATER_BOTTLE_GRASP: Graspable = {
  solids: [
    { kind: "cylinder", a: v(0, WATER_BOTTLE.bottom), b: v(0, WATER_BOTTLE.body), r: WATER_BOTTLE.r, round: 3 },
    { kind: "capsule", a: v(0, WATER_BOTTLE.body), b: v(0, WATER_BOTTLE.shoulder), r: 11 },
    { kind: "cylinder", a: v(0, WATER_BOTTLE.shoulder - 2), b: v(0, WATER_BOTTLE.top), r: WATER_BOTTLE.neck + 2 },
  ],
  grab: { kind: "bar", thumb: v(0, 0), other: v(0, -30), r: WATER_BOTTLE.r, palm: v(-1, 0, 0) },
};

/** A steel thermos: one straight body and its cup lid above `cap`. */
export const THERMOS = { bottom: -64, cap: 38, top: 66, r: 17 } as const;
export const THERMOS_GRASP: Graspable = {
  solids: [{ kind: "cylinder", a: v(0, THERMOS.bottom), b: v(0, THERMOS.top), r: THERMOS.r + 0.6, round: 3 }],
  grab: { kind: "bar", thumb: v(0, 4), other: v(0, -28), r: THERMOS.r, palm: v(-1, 0, 0) },
};

/** A paper coffee cup to take away: a little wider at the top, a sleeve, a lid up to `lid`. */
export const COFFEE_CUP = { bottom: -36, top: 32, lid: 40, rBottom: 18, rTop: 21.5 } as const;
export const COFFEE_CUP_GRASP: Graspable = {
  solids: [
    { kind: "cylinder", a: v(0, COFFEE_CUP.bottom), b: v(0, COFFEE_CUP.top), r: COFFEE_CUP.rTop + 0.4, round: 2 },
    { kind: "cylinder", a: v(0, COFFEE_CUP.top - 1), b: v(0, COFFEE_CUP.lid), r: COFFEE_CUP.rTop + 1.4, round: 1.5 },
  ],
  grab: { kind: "bar", thumb: v(0, 10), other: v(0, -20), r: 21, palm: v(-1, 0, 0) },
};

/** A tablet: held up like the phone, screen to +z. */
export const TABLET = { half: { x: 37, y: 54, z: 3.2 }, round: 5 } as const;
export const TABLET_GRASP: Graspable = {
  solids: [{ kind: "box", at: v(0, 0), half: v(TABLET.half.x, TABLET.half.y, TABLET.half.z), round: TABLET.round }],
  grab: { kind: "flat", rest: v(0, -8, -TABLET.half.z), palm: v(0, 0, 1), thumb: v(0, 1, 0), across: TABLET.half.x, deep: TABLET.half.z * 2 },
};

/** A TV remote: buttons on +z, its top (the light) at +y. Taken round its lower half, the thumb on the keys. */
export const REMOTE = { half: { x: 12, y: 50, z: 5 }, round: 4 } as const;
export const REMOTE_GRASP: Graspable = {
  solids: [{ kind: "box", at: v(0, 0), half: v(REMOTE.half.x, REMOTE.half.y, REMOTE.half.z), round: REMOTE.round }],
  grab: { kind: "flat", rest: v(0, -16, -REMOTE.half.z), palm: v(0, 0, 1), thumb: v(0, 1, 0), across: REMOTE.half.x, deep: REMOTE.half.z * 2 },
};

/** A letter in its envelope, long side across: the address faces +z. Held up to read like a book. */
export const LETTER = { half: { x: 58, y: 32, z: 0.8 } } as const;
export const LETTER_GRASP: Graspable = {
  solids: [{ kind: "box", at: v(0, 0), half: v(LETTER.half.x, LETTER.half.y, LETTER.half.z) }],
  grab: { kind: "flat", rest: v(0, -4, -LETTER.half.z), palm: v(0, 0, 1), thumb: v(0, 1, 0), across: LETTER.half.x, deep: LETTER.half.z * 2 },
};

/**
 * A handbag carried like the briefcase: the top of its strap (a bar along z) at the origin, the strap
 * going down at each end to the bag, which hangs with its broad faces to ±x.
 */
export const HANDBAG = { half: { x: 13, y: 34, z: 44 }, top: -36, round: 9, bar: 22, barR: 2.8, foot: 32 } as const;
export const HANDBAG_GRASP: Graspable = {
  solids: [
    { kind: "box", at: v(0, HANDBAG.top - HANDBAG.half.y, 0), half: v(HANDBAG.half.x, HANDBAG.half.y, HANDBAG.half.z), round: HANDBAG.round },
    { kind: "capsule", a: v(0, 0, -HANDBAG.bar), b: v(0, 0, HANDBAG.bar), r: HANDBAG.barR },
    { kind: "capsule", a: v(0, 0, -HANDBAG.bar), b: v(0, HANDBAG.top + 2, -HANDBAG.foot), r: HANDBAG.barR },
    { kind: "capsule", a: v(0, 0, HANDBAG.bar), b: v(0, HANDBAG.top + 2, HANDBAG.foot), r: HANDBAG.barR },
  ],
  grab: { kind: "bar", thumb: v(0, 0, HANDBAG.bar - 4), other: v(0, 0, -HANDBAG.bar + 4), r: HANDBAG.barR, palm: v(-1, 0, 0), either: true },
};

/**
 * A bunch of flowers: the stems wrapped tight in paper below y 0 (where it is taken), the paper opening
 * into a cone above with the flowers in it. Its radius at `y` (0..`cone`) is `bouquetCone(y)`.
 */
export const BOUQUET = { bottom: -78, r: 9.5, cone: 80, rim: 43 } as const;
export const bouquetCone = (y: number) => BOUQUET.r + ((BOUQUET.rim - BOUQUET.r) * Math.max(0, y)) / BOUQUET.cone;
export const BOUQUET_GRASP: Graspable = {
  solids: [
    { kind: "cylinder", a: v(0, BOUQUET.bottom), b: v(0, 2), r: BOUQUET.r, round: 1 },
    // The cone, as steps that never fall inside it.
    { kind: "cylinder", a: v(0, 2), b: v(0, 12), r: bouquetCone(12) },
    { kind: "cylinder", a: v(0, 12), b: v(0, 26), r: bouquetCone(26) },
    { kind: "cylinder", a: v(0, 26), b: v(0, 44), r: bouquetCone(44) },
    { kind: "cylinder", a: v(0, 44), b: v(0, BOUQUET.cone), r: BOUQUET.rim },
  ],
  grab: { kind: "bar", thumb: v(0, -8), other: v(0, -40), r: BOUQUET.r, palm: v(-1, 0, 0) },
};

/** A claw hammer held upright: the wooden handle along y, the steel head on top along z (face +z, claw -z). */
export const HAMMER = { bottom: -78, top: 44, r: 5.5, head: { y: 52, half: { x: 6.5, y: 8, z: 30 } } } as const;
export const HAMMER_GRASP: Graspable = {
  solids: [
    { kind: "cylinder", a: v(0, HAMMER.bottom), b: v(0, HAMMER.top), r: HAMMER.r + 0.4, round: 2 },
    { kind: "box", at: v(0, HAMMER.head.y), half: v(HAMMER.head.half.x, HAMMER.head.half.y, HAMMER.head.half.z), round: 2 },
  ],
  grab: { kind: "bar", thumb: v(0, -6), other: v(0, -40), r: HAMMER.r + 0.4, palm: v(-1, 0, 0) },
};

/** The same grab with the palm facing the other way across x: for the left hand of a thing that isn't turned round for it. */
export function leftOf(g: Graspable): Graspable {
  if (g.grab.kind !== "bar") return g;
  return { solids: g.solids, grab: { ...g.grab, palm: g.grab.palm.clone().setX(-g.grab.palm.x) } };
}

/**
 * An open umbrella held up over the head: y up along the shaft, the middle of the wooden grip at the
 * origin, the crook curling forward (+z) under the fist, the canopy's top at `top`.
 */
export const UMBRELLA = { bottom: -40, grip: 36, r: 7.5, shaft: 3, top: 700, canopy: 390, drop: 150, ribs: 8 } as const;
export const UMBRELLA_GRASP: Graspable = {
  solids: [
    { kind: "cylinder", a: v(0, UMBRELLA.bottom - 4), b: v(0, UMBRELLA.grip), r: UMBRELLA.r + 0.3, round: 2 },
    { kind: "capsule", a: v(0, UMBRELLA.bottom - 4), b: v(0, UMBRELLA.bottom - 30, 14), r: UMBRELLA.r },
    { kind: "cylinder", a: v(0, UMBRELLA.grip), b: v(0, 200), r: UMBRELLA.shaft + 0.5 },
  ],
  grab: { kind: "bar", thumb: v(0, 24), other: v(0, -24), r: UMBRELLA.r + 0.3, palm: v(-1, 0, 0) },
};

/**
 * A closed umbrella hanging by its crook like the briefcase: the top of the crook's arc at the origin
 * (radius `crook`, in the yz plane), the shaft going down from its -z end to the tip at `tip`.
 */
export const UMBRELLA_CLOSED = { crook: 27, r: 6, tip: -235, furl: 17, furlFrom: -80 } as const;
const crookArc = (n: number) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = (i / n) * Math.PI;
    return v(0, -UMBRELLA_CLOSED.crook + Math.sin(a) * UMBRELLA_CLOSED.crook, Math.cos(a) * UMBRELLA_CLOSED.crook);
  });
export const UMBRELLA_CLOSED_GRASP: Graspable = {
  solids: [
    ...crookArc(8)
      .slice(1)
      .map((b, i) => ({ kind: "capsule" as const, a: crookArc(8)[i], b, r: UMBRELLA_CLOSED.r + 0.3 })),
    { kind: "capsule", a: v(0, -UMBRELLA_CLOSED.crook, UMBRELLA_CLOSED.crook), b: v(0, -UMBRELLA_CLOSED.crook - 12, UMBRELLA_CLOSED.crook), r: UMBRELLA_CLOSED.r },
    { kind: "capsule", a: v(0, -UMBRELLA_CLOSED.crook, -UMBRELLA_CLOSED.crook), b: v(0, UMBRELLA_CLOSED.furlFrom, -UMBRELLA_CLOSED.crook), r: UMBRELLA_CLOSED.r },
    { kind: "cylinder", a: v(0, UMBRELLA_CLOSED.furlFrom, -UMBRELLA_CLOSED.crook), b: v(0, UMBRELLA_CLOSED.tip, -UMBRELLA_CLOSED.crook), r: UMBRELLA_CLOSED.furl + 1 },
  ],
  grab: { kind: "bar", thumb: v(0, -1.5, 12), other: v(0, -1.5, -12), r: UMBRELLA_CLOSED.r + 0.3, palm: v(-1, 0, 0), either: true },
};

/**
 * A frying pan held out level by its handle: the middle of the grip at the origin, the handle running
 * down to the pan along `PAN_AXIS` (+z, falling at `PAN.rise`), the pan's rim at y `rim`.
 */
export const PAN = { rise: 0.25, handle: { back: -48, front: 58, r: 5.2 }, r: 66, rRim: 74, depth: 24 } as const;
export const PAN_AXIS = v(0, -Math.sin(PAN.rise), Math.cos(PAN.rise));
/** Where the pan's middle is: the handle meets its wall. */
export const PAN_CENTRE = PAN_AXIS.clone().multiplyScalar(PAN.handle.front).add(v(0, 6 - PAN.depth / 2, PAN.rRim - 2));
export const PAN_GRASP: Graspable = {
  solids: [
    { kind: "capsule", a: PAN_AXIS.clone().multiplyScalar(PAN.handle.back), b: PAN_AXIS.clone().multiplyScalar(PAN.handle.front), r: PAN.handle.r + 0.4 },
    { kind: "cylinder", a: PAN_CENTRE.clone().setY(PAN_CENTRE.y - PAN.depth / 2), b: PAN_CENTRE.clone().setY(PAN_CENTRE.y + PAN.depth / 2), r: PAN.rRim + 1 },
  ],
  grab: { kind: "bar", thumb: PAN_AXIS.clone().multiplyScalar(26), other: PAN_AXIS.clone().multiplyScalar(-30), r: PAN.handle.r + 0.4, palm: v(-1, 0, 0) },
};

/** A table knife and fork: along +z from the grip (the middle of the handle at the origin) to the tip at `tip`. */
export const KNIFE = { back: -44, front: 12, tip: 74, r: 4.2 } as const;
export const FORK = { back: -44, front: 12, tip: 76, r: 3.8 } as const;
const cutleryGrasp = (c: { back: number; front: number; tip: number; r: number }): Graspable => ({
  solids: [
    { kind: "capsule", a: v(0, 0, c.back), b: v(0, 0, c.front), r: c.r + 0.4 },
    { kind: "box", at: v(0, 0, (c.front + c.tip) / 2), half: v(1.5, 6, (c.tip - c.front) / 2) },
  ],
  grab: { kind: "bar", thumb: v(0, 0, 8), other: v(0, 0, -36), r: c.r + 0.4, palm: v(-1, 0, 0) },
});
export const KNIFE_GRASP = cutleryGrasp(KNIFE);
export const FORK_GRASP = cutleryGrasp(FORK);

/** A torch: along +z from the tail (`back`) to the lens (`front`), its grip's middle at the origin. */
export const FLASHLIGHT = { back: -62, head: 22, front: 52, r: 12, rHead: 18 } as const;
export const FLASHLIGHT_GRASP: Graspable = {
  solids: [
    { kind: "cylinder", a: v(0, 0, FLASHLIGHT.back), b: v(0, 0, FLASHLIGHT.head), r: FLASHLIGHT.r + 0.4, round: 2 },
    { kind: "cylinder", a: v(0, 0, FLASHLIGHT.head), b: v(0, 0, FLASHLIGHT.front), r: FLASHLIGHT.rHead + 0.5, round: 2 },
  ],
  grab: { kind: "bar", thumb: v(0, 0, 8), other: v(0, 0, -36), r: FLASHLIGHT.r + 0.4, palm: v(-1, 0, 0) },
};

/**
 * A wheeled suitcase pulled behind: the bar of its pulled-out handle at the origin along x, the case
 * below it (-y). Its handle and wheels are on its back, the +z face that looks up to the puller as it
 * leans, so it rides on its wheels with the other edge off the ground. `tilt` is how far it leans back while
 * pulled (radians, about x), so the wheels reach the ground from a hanging hand.
 */
export const SUITCASE = { half: { x: 92, y: 128, z: 56 }, round: 14, ext: 74, bar: 44, barR: 4.2, wheelR: 15, tilt: 0.77 } as const;
/** The case's middle: under the bar, which rises straight out of its back. */
export const suitcaseMiddle = () => v(0, -SUITCASE.ext - SUITCASE.half.y, -(SUITCASE.half.z - 14));
/** The palm faces back to the case, which leans away behind the hand. */
const suitcasePalm = v(0, -Math.sin(SUITCASE.tilt), -Math.cos(SUITCASE.tilt));
export const SUITCASE_GRASP: Graspable = {
  solids: [
    { kind: "box", at: suitcaseMiddle(), half: v(SUITCASE.half.x, SUITCASE.half.y, SUITCASE.half.z), round: SUITCASE.round },
    { kind: "capsule", a: v(-SUITCASE.bar, 0), b: v(SUITCASE.bar, 0), r: SUITCASE.barR },
    ...[-1, 1].map((s) => ({ kind: "capsule" as const, a: v(s * (SUITCASE.bar + 2), 0), b: v(s * (SUITCASE.bar + 2), -SUITCASE.ext), r: SUITCASE.barR })),
  ],
  grab: { kind: "bar", thumb: v(-SUITCASE.bar + 6, 0), other: v(SUITCASE.bar - 6, 0), r: SUITCASE.barR, palm: suitcasePalm, either: true },
};
/** A wheel's middle in the suitcase's space, on side `s`. */
export const suitcaseWheel = (s: 1 | -1) => v(s * (SUITCASE.half.x - 16), -SUITCASE.ext - SUITCASE.half.y * 2 + 4, suitcaseMiddle().z + SUITCASE.half.z - 10);

/**
 * Where a drink's lips go and how far it tips to them: the top of its opening (y), how far from its axis
 * the near side of the opening is, and the tilt at the sip in radians.
 */
export const DRINK_LIP = {
  mug: { top: MUG.top, out: MUG.r - 1.5, tilt: 0.95 },
  glass: { top: GLASS.top, out: GLASS.rTop - 1.5, tilt: 1.0 },
  bottle: { top: BOTTLE.top, out: BOTTLE.neck - 1, tilt: 1.35 },
  can: { top: CAN.half, out: 10, tilt: 1.15 },
  waterBottle: { top: WATER_BOTTLE.top, out: WATER_BOTTLE.neck - 1, tilt: 1.35 },
  thermos: { top: THERMOS.top, out: 12, tilt: 1.2 },
  coffeeCup: { top: COFFEE_CUP.lid, out: 16, tilt: 1.0 },
} as const;

/** A phone: its screen faces +z, its top is +y. It lies on the palm, the fingers round its far side. */
export const PHONE = { half: { x: 16.5, y: 35, z: 3.6 }, round: 4.5 } as const;
export const PHONE_GRASP: Graspable = {
  solids: [{ kind: "box", at: v(0, 0), half: v(PHONE.half.x, PHONE.half.y, PHONE.half.z), round: PHONE.round }],
  grab: { kind: "flat", rest: v(0, -4, -PHONE.half.z), palm: v(0, 0, 1), thumb: v(0, 1, 0), across: PHONE.half.x, deep: PHONE.half.z * 2 },
};

/** A closed book: its front cover faces +z, its spine on -x. Held up like the phone. */
export const BOOK = { half: { x: 38, y: 50, z: 8 }, round: 1.5 } as const;
export const BOOK_GRASP: Graspable = {
  solids: [{ kind: "box", at: v(0, 0), half: v(BOOK.half.x, BOOK.half.y, BOOK.half.z), round: BOOK.round }],
  grab: { kind: "flat", rest: v(0, -6, -BOOK.half.z), palm: v(0, 0, 1), thumb: v(0, 1, 0), across: BOOK.half.x, deep: BOOK.half.z * 2 },
};

/**
 * An open newspaper held up to read: its front faces +z (the reader once it is turned round). Each hand
 * holds a side edge, the fingers behind the paper and the thumb over the front.
 */
export const NEWSPAPER = { half: { x: 150, y: 100, z: 1 } } as const;
/**
 * How far the opened paper falls back (-z) at `x`: flat where the hands hold its sides, then each page
 * curving back to the middle fold, as a broadsheet does held open.
 */
export function newspaperBend(x: number) {
  const u = Math.min(1, Math.abs(x) / NEWSPAPER.half.x);
  const t = Math.max(0, 1 - u / 0.6);
  return -18 * t ** 1.6 + 3.5 * Math.sin(Math.PI * t) * (1 - t);
}
const paperSolids: Solid[] = [{ kind: "box", at: v(0, 0), half: v(NEWSPAPER.half.x, NEWSPAPER.half.y, NEWSPAPER.half.z) }];
const paperGrab = (side: 1 | -1): Graspable => ({
  solids: paperSolids,
  grab: { kind: "flat", rest: v(side * (NEWSPAPER.half.x - 32), -6, -NEWSPAPER.half.z), palm: v(0, 0, 1), thumb: v(0, 1, 0), across: 32, deep: NEWSPAPER.half.z * 2 },
});
// Turned round to face its reader, the paper's +x edge is on the left hand's side.
export const NEWSPAPER_GRASP: TwoHanded = { L: paperGrab(1), R: paperGrab(-1) };

/** A cardboard box carried before the body: the palms press its sides, thumbs up, fingers forward. */
export const BOX = { half: { x: 80, y: 62, z: 58 }, round: 3 } as const;
const boxSolids: Solid[] = [{ kind: "box", at: v(0, 0), half: v(BOX.half.x, BOX.half.y, BOX.half.z), round: BOX.round }];
const boxGrab = (side: 1 | -1): Graspable => ({
  solids: boxSolids,
  grab: { kind: "flat", rest: v(side * BOX.half.x, -12, 12), palm: v(-side, 0, 0), thumb: v(0, 1, 0), across: 30, deep: BOX.half.x * 2, thumbOver: false },
});
export const BOX_GRASP: TwoHanded = { L: boxGrab(-1), R: boxGrab(1) };

// ---------------------------------------------------------------- objects of one's own

/** Design units in a metre, for a figure of the default height (1.7 m, 900 units): a hand's space is in them. */
export const METRE = 900 / 1.7;

type V3 = readonly [number, number, number];
const vec = (p: V3) => v(p[0], p[1], p[2]);

/** What a model of one's own gets each frame: the world's down in its own space (to hang a rope), the frame. */
export type HeldObjectAt = { down: THREE.Vector3; frame: number };

/**
 * Any 3D object for `hold`: its model in its own space (design units, `METRE` to a metre; a glTF with
 * `<Model>` scaled by `METRE`), where it is taken (`grasp`, or `both` for two hands) and how it is
 * carried, as the kit's own objects are. The fingers close on its solids by the same solver.
 */
export type HeldObject = {
  model: ReactNode | ((at: HeldObjectAt) => ReactNode);
  /** One hand: its grab surface and solids (`graspBar`, `graspCylinder`, `graspFlat`). */
  grasp?: Graspable;
  /** The left hand's, when the object isn't turned round for it (`leftOf(grasp)`). */
  graspL?: Graspable;
  /** Two hands (`graspBox`): one grab for each. */
  both?: TwoHanded;
  /**
   * One hand: "front" at the waist (default), "hang" from a hanging arm, "read" held up before the eyes,
   * "overhead", "aim" (pointing ahead, with `aim`), "pull", or "fist": where the pose puts the hand, the arm
   * as the pose has it. Two hands: "carry" before the belly (default) or "read" held up.
   */
  carry?: "front" | "hang" | "read" | "overhead" | "aim" | "pull" | "fist" | "carry";
  aim?: { at: V3; pitch: number; yaw: number };
};

/**
 * Taken round a bar from `from` (the thumb's end) to `to`, of radius `r`: a handle, a strap, a stick. The
 * palm faces `palm` (default -x, so the object lies on that side of the hand). `solids` are the rest of the
 * object, which the fingers must not go into.
 */
export function graspBar(from: V3, to: V3, r: number, o: { palm?: V3; solids?: Solid[]; either?: boolean } = {}): Graspable {
  return {
    solids: [{ kind: "capsule", a: vec(from), b: vec(to), r }, ...(o.solids ?? [])],
    grab: { kind: "bar", thumb: vec(from), other: vec(to), r, palm: vec(o.palm ?? [-1, 0, 0]), either: o.either },
  };
}

/** Taken round a thick round body from `from` to `to` (a bottle, a torch); the rest of it goes in `solids`. */
export function graspCylinder(from: V3, to: V3, r: number, o: { palm?: V3; solids?: Solid[] } = {}): Graspable {
  return {
    solids: [{ kind: "cylinder", a: vec(from), b: vec(to), r, round: Math.min(3, r / 4) }, ...(o.solids ?? [])],
    grab: { kind: "bar", thumb: vec(from), other: vec(to), r, palm: vec(o.palm ?? [-1, 0, 0]) },
  };
}

/**
 * Something flat lying on the palm, as a phone or a book (half sizes `half`, its front +z, its top +y),
 * taken a little below its middle (`low`).
 */
export function graspFlat(half: V3, o: { round?: number; low?: number; solids?: Solid[] } = {}): Graspable {
  return {
    solids: [{ kind: "box", at: v(0, 0), half: vec(half), round: o.round ?? 0 }, ...(o.solids ?? [])],
    grab: { kind: "flat", rest: v(0, -(o.low ?? 6), -half[2]), palm: v(0, 0, 1), thumb: v(0, 1, 0), across: half[0], deep: half[2] * 2 },
  };
}

/**
 * A long or bulky thing in both hands, as the box is carried: the palms press its two ends across x (half
 * sizes `half`), thumbs up. `solids` replaces the box when the object has another shape.
 */
export function graspBox(half: V3, o: { round?: number; solids?: Solid[]; low?: number } = {}): TwoHanded {
  const solids: Solid[] = o.solids ?? [{ kind: "box", at: v(0, 0), half: vec(half), round: o.round ?? 0 }];
  const side = (s: 1 | -1): Graspable => ({
    solids,
    grab: { kind: "flat", rest: v(s * half[0], -(o.low ?? 0), 0), palm: v(-s, 0, 0), thumb: v(0, 1, 0), across: Math.min(30, half[2]), deep: half[0] * 2, thumbOver: false },
  });
  return { L: side(-1), R: side(1) };
}

// ---------------------------------------------------------------- objects made with these (handtools.tsx)

/** A rope's end through the fist ("fist" carry): a thin bar along the hand. */
export const ROPE_END_GRASP: Graspable = graspBar([0, 8, 0], [0, -8, 0], 4.4);

/** A long plank carried before the body by its near edge, a rope tied round both ends looping under it. */
export const PLANK = { half: { x: 300, y: 8, z: 52 }, hands: 70 } as const;
const P = PLANK;
const plankSolids = [{ kind: "box" as const, at: v(0, 0), half: v(P.half.x, P.half.y, P.half.z), round: 1.5 }];
/** Each hand hooks the near edge (-z) a little either side of the middle, the palm on the plank's edge. */
const plankHand = (s: 1 | -1): Graspable => ({
  solids: plankSolids,
  grab: { kind: "bar", thumb: v(s * (P.hands - 22), 0, -P.half.z), other: v(s * (P.hands + 22), 0, -P.half.z), r: P.half.y, palm: v(0, 0, 1) },
});
export const PLANK_GRASP: TwoHanded = { L: plankHand(-1), R: plankHand(1) };

/** A ball of twine, taken whole in the hand. */
export const YARN_R = 30;

export const YARN_GRASP: Graspable = {
  solids: [{ kind: "capsule", a: v(0, -0.5), b: v(0, 0.5), r: YARN_R + 1 }],
  grab: { kind: "bar", thumb: v(0, 10), other: v(0, -10), r: YARN_R, palm: v(-1, 0, 0) },
};

/** A camera: its body across x, the lens to +z, the grip on its +x end where the right hand takes it. */
export const CAMERA = { half: { x: 62, y: 38, z: 24 }, lens: 30, grip: { x: 58, r: 14 } } as const;
const CB = CAMERA.half;
export const CAMERA_GRASP: Graspable = graspCylinder([CAMERA.grip.x, 26, 12], [CAMERA.grip.x, -26, 12], CAMERA.grip.r, {
  solids: [
    { kind: "box", at: v(0, 0), half: v(CB.x, CB.y, CB.z), round: 8 },
    { kind: "cylinder", a: v(-12, -2, CB.z - 2), b: v(-12, -2, CB.z + 46), r: CAMERA.lens + 1 },
  ],
});

/** A tape measure: its case in the palm, the steel tape pulled out ahead (+z) for `TAPE.out`. */
export const TAPE = { half: { x: 18, y: 18, z: 10 }, out: 190, width: 6.5 } as const;
const TH = TAPE.half;
export const TAPE_GRASP: Graspable = graspCylinder([0, 13, 0], [0, -13, 0], TH.x - 1, {
  solids: [{ kind: "box", at: v(0, 0), half: v(TH.x, TH.y, TH.z), round: 6 }],
});
