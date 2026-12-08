// Cars: four bodies made from a side profile with rounded edges, cut wheel arches, a glass cabin with
// its pillars, wheels with spokes and calipers, lamps that light, plates, mirrors and door seams. One
// piece per material (paint, glass, chrome, plastic, rubber): the mix of shines is what reads as a toy
// car and not as a block. Built along +x and turned so the front looks at +z, like `House`.
import React, { useEffect, useMemo } from "react";
import * as THREE from "three";
import { TessellateModifier } from "three/examples/jsm/modifiers/TessellateModifier.js";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { glossMaterial, useGlossLight } from "./gloss";
import { mixHex } from "./light";
import { clamp, pathAt, pathDistance, rad, type PathKey, type Vec3 } from "./math";
import { NO_INK } from "./pipeline";
import { shade } from "./puppet";
import { Halo, Toon } from "./stage";
import { RealCar } from "./carreal";
import { useWorld, useWorldLook } from "./World";

export type CarKind = "coupe" | "suv" | "wagon" | "pickup";

/** A body's measures, metres. x runs from the back (-) to the front (+); y is up. */
export type Body = {
  length: number;
  width: number;
  wheel: number;
  wheelbase: number;
  /** Height of the sills over the road. */
  clear: number;
  /** Top of the front bumper; base of the windshield; rear deck (or bed rail). */
  nose: number;
  hood: number;
  deck: number;
  roof: number;
  /** x of the windshield's base, the roof's front and back, and the rear glass's base. */
  screen: number;
  roofFront: number;
  roofBack: number;
  rearGlass: number;
  /** Cabin width, and the width the C pillar takes from the side window. */
  cabin: number;
  cPillar: number;
  /** Two doors a side or one. */
  doors: 1 | 2;
  /** A pickup's open bed from the cab back. */
  bed?: number;
};

export const BODIES: Record<CarKind, Body> = {
  coupe: {
    length: 4.5, width: 1.86, wheel: 0.34, wheelbase: 2.7, clear: 0.2, nose: 0.62, hood: 0.86, deck: 0.92, roof: 1.34,
    screen: 0.6, roofFront: -0.05, roofBack: -0.85, rearGlass: -1.5, cabin: 1.58, cPillar: 0.26, doors: 1,
  },
  suv: {
    length: 4.75, width: 1.96, wheel: 0.39, wheelbase: 2.85, clear: 0.3, nose: 0.86, hood: 1.1, deck: 1.12, roof: 1.78,
    screen: 0.92, roofFront: 0.35, roofBack: -1.9, rearGlass: -2.12, cabin: 1.74, cPillar: 0.14, doors: 2,
  },
  wagon: {
    length: 4.8, width: 1.86, wheel: 0.33, wheelbase: 2.8, clear: 0.18, nose: 0.62, hood: 0.86, deck: 0.92, roof: 1.47,
    screen: 0.75, roofFront: 0.12, roofBack: -1.95, rearGlass: -2.22, cabin: 1.6, cPillar: 0.16, doors: 2,
  },
  pickup: {
    length: 5.3, width: 1.98, wheel: 0.4, wheelbase: 3.3, clear: 0.32, nose: 0.95, hood: 1.14, deck: 1.14, roof: 1.88,
    screen: 1.0, roofFront: 0.5, roofBack: -0.62, rearGlass: -0.7, cabin: 1.76, cPillar: 0.12, doors: 2, bed: 1.95,
  },
};

export const BEVEL = 0.1;
export const TYRE_W = 0.26;

/** The body's side: sills with the wheel arches cut out, bumpers, hood, belt and the trunk or bed. */
export function bodyShape(b: Body): THREE.Shape {
  const f = b.length / 2;
  const r = -b.length / 2;
  const [xr, xf] = axles(b);
  const arch = b.wheel + 0.06 + BEVEL;
  const deck = b.bed ? b.clear + 0.5 : b.deck;
  const s = new THREE.Shape();
  s.moveTo(r + 0.14, b.clear);
  for (const x of [xr, xf]) {
    s.lineTo(x - arch, b.clear);
    s.lineTo(x - arch, b.wheel);
    s.absarc(x, b.wheel, arch, Math.PI, 0, true);
    s.lineTo(x + arch, b.clear);
  }
  s.lineTo(f - 0.16, b.clear);
  s.quadraticCurveTo(f, b.clear, f, b.clear + 0.18);
  s.lineTo(f, b.nose - 0.12);
  s.quadraticCurveTo(f, b.nose, f - 0.14, b.nose + 0.03);
  s.quadraticCurveTo(b.screen + (f - b.screen) * 0.35, b.hood + 0.02, b.screen, b.hood);
  if (b.bed) {
    s.lineTo(b.rearGlass, b.hood);
    s.lineTo(b.rearGlass, deck);
  } else s.lineTo(b.rearGlass, b.deck);
  const tail = b.bed ? 0.06 : Math.min(0.42, (b.rearGlass - r) * 0.5);
  s.lineTo(r + tail, deck);
  s.quadraticCurveTo(r + 0.03, deck, r, deck - 0.16);
  s.lineTo(r, b.clear + 0.18);
  s.quadraticCurveTo(r, b.clear, r + 0.14, b.clear);
  return s;
}

/** Rear and front axle x. */
export const axles = (b: Body): [number, number] => {
  const shift = b.bed ? 0.25 : 0.05;
  return [-b.wheelbase / 2 + shift, b.wheelbase / 2 + shift];
};

/** The greenhouse seen from the side: windshield, roof and rear glass over the belt. */
export function cabinShape(b: Body, inset = 0): THREE.Shape {
  const belt = Math.max(b.hood, b.bed ? b.hood : b.deck) - 0.01;
  const s = new THREE.Shape();
  const round = 0.16;
  const k = (a: number, z: number, t: number) => a + (z - a) * t;
  s.moveTo(b.screen - inset, belt);
  // Up the windshield to just before the roof, round the corner, along the roof, down the back.
  const tf = 1 - round / Math.hypot(b.screen - b.roofFront, b.roof - belt);
  s.lineTo(k(b.screen, b.roofFront, tf), k(belt, b.roof, tf));
  s.quadraticCurveTo(b.roofFront, b.roof, b.roofFront - round, b.roof);
  s.lineTo(b.roofBack + round * 0.6, b.roof);
  const tb = round / Math.hypot(b.roofBack - b.rearGlass, b.roof - belt);
  s.quadraticCurveTo(b.roofBack, b.roof, k(b.roofBack, b.rearGlass, tb), k(b.roof, belt, tb));
  s.lineTo(b.rearGlass + inset, belt);
  s.closePath();
  return s;
}

/** The side windows, as holes in the pillars' panel: one or two panes between A, B and C pillars. */
export function windowHoles(b: Body): THREE.Path[] {
  const belt = Math.max(b.hood, b.bed ? b.hood : b.deck) + 0.05;
  const top = b.roof - 0.09;
  const onLine = (x0: number, y0: number, x1: number, y1: number, y: number) => x0 + ((x1 - x0) * (y - y0)) / (y1 - y0);
  const aBottom = onLine(b.screen, b.hood, b.roofFront, b.roof, belt) - 0.12;
  const aTop = onLine(b.screen, b.hood, b.roofFront, b.roof, top) - 0.12;
  const cBottom = onLine(b.rearGlass, b.deck, b.roofBack, b.roof, belt) + b.cPillar;
  const cTop = onLine(b.rearGlass, b.deck, b.roofBack, b.roof, top) + b.cPillar * 0.7;
  const pane = (pts: [number, number][]) => {
    const p = new THREE.Path();
    p.moveTo(...pts[0]);
    for (const q of pts.slice(1)) p.lineTo(...q);
    p.closePath();
    return p;
  };
  if (b.doors === 1) {
    const quarter = cTop + (aTop - cTop) * 0.22;
    return [
      pane([[aBottom, belt], [quarter + 0.05, belt], [quarter + 0.05, top], [aTop, top]].reverse() as [number, number][]),
      pane([[quarter - 0.05, belt], [cBottom, belt], [cTop, top], [quarter - 0.05, top]].reverse() as [number, number][]),
    ];
  }
  const bx = (aBottom + cBottom) / 2 + 0.08;
  return [
    pane([[aBottom, belt], [bx + 0.06, belt], [bx + 0.06, top], [aTop, top]].reverse() as [number, number][]),
    pane([[bx - 0.06, belt], [cBottom, belt], [cTop, top], [bx - 0.06, top]].reverse() as [number, number][]),
  ];
}

/**
 * How wide the car is at a point, as a share of its full width: narrower towards the roof (the sides
 * lean in) and towards the bumpers seen from above (round corners). Every piece of the shell takes it,
 * so pillars stay on their glass.
 */
export function widthAt(b: Body, x: number, y: number) {
  const half = b.length / 2 + BEVEL;
  const ends = 1 - 0.13 * Math.pow(Math.min(1, Math.abs(x) / half), 5);
  const belt = Math.max(b.hood, b.deck);
  const up = Math.min(1, Math.max(0, (y - belt) / (b.roof - belt)));
  // The body's shoulder rounds over its top 40 %, then the cabin leans in.
  const shoulder = 1 - 0.05 * Math.pow(Math.min(1, Math.max(0, (y - b.clear) / (belt - b.clear) - 0.6) / 0.4), 2);
  return ends * shoulder * (1 - 0.16 * up);
}

/**
 * Bends a straight extrusion into the car's round plan and leaning sides. The flat sides come as long thin
 * triangles that would stay flat between their corners and show as creases: they are cut small first, and
 * the normals are smoothed except across real edges.
 */
export function rounded(g: THREE.BufferGeometry, b: Body): THREE.BufferGeometry {
  const fine = new TessellateModifier(0.14, 9).modify(g.index ? g.toNonIndexed() : g);
  const pos = fine.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setZ(i, pos.getZ(i) * widthAt(b, pos.getX(i), pos.getY(i)));
  const out = toCreasedNormals(fine, rad(38));
  fine.dispose();
  if (out !== g) g.dispose();
  return out;
}

const extrudeCache = new Map<string, THREE.BufferGeometry>();
export function extruded(key: string, make: () => THREE.Shape, depth: number, bevel: number, b?: Body) {
  let g = extrudeCache.get(key);
  if (!g) {
    g = new THREE.ExtrudeGeometry(make(), {
      depth: Math.max(0.001, depth - bevel * 2),
      bevelEnabled: bevel > 0,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 4,
      curveSegments: 18,
    });
    g.translate(0, 0, -(depth - bevel * 2) / 2);
    if (b) g = rounded(g, b);
    else g.computeVertexNormals();
    extrudeCache.set(key, g);
  }
  return g;
}

export type CarDamage = {
  /** 0..1: how far the front or back is pushed in. */
  front?: number;
  rear?: number;
  /** The windshield is cracked. */
  windshield?: boolean;
  /** The airbags are out. */
  airbag?: boolean;
};

export type CarProps = {
  kind?: CarKind;
  paint?: string;
  position?: Vec3;
  /** Degrees around the vertical: 0 the front looks at +z (towards the usual camera), 90 to +x. */
  turn?: number;
  /** Drives: the front follows the way, the wheels turn the metres and the body dips when it brakes. */
  path?: readonly PathKey[];
  /** Brake lights: on, or on from frames. With a `path` they also light by themselves when it slows down. */
  brake?: boolean | ((frame: number) => boolean);
  /** Headlights: "auto" (on when lamps are), on or off. */
  lights?: "auto" | boolean;
  /** Words on the plates. */
  plate?: string;
  /** Rims: colour and finish, and the calipers' colour. */
  rims?: string;
  caliper?: string;
  /** Degrees the front wheels steer (+ to the car's left). */
  steer?: number;
  damage?: CarDamage;
  /** Far traffic: no plates, seams or mirrors, fewer spokes. */
  simple?: boolean;
  seed?: number;
};

/** A car on the road. Wheels on the ground, its shadow from the tyres. */
/** Each body's own colour when the scene gives none, so two different cars never come out alike. */
const PAINTS: Record<CarKind, string> = { coupe: "#d70c55", suv: "#2f5f9e", wagon: "#3f8a5a", pickup: "#e0a43a" };

export const Car: React.FC<CarProps> = ({
  kind = "coupe", paint: given, position = [0, 0, 0], turn = 0, path, brake, lights = "auto", plate = "NYX 042",
  rims: givenRims, caliper: givenCaliper, steer = 0, damage, simple = false,
}) => {
  const rims = givenRims ?? "#1b1c22";
  const caliper = givenCaliper ?? "#2f7bd9";
  const { frame, light, sun } = useWorld();
  const real = useWorldLook() === "real";
  useGlossLight(light, sun);
  const paint = given ?? PAINTS[kind];
  const b = BODIES[kind];
  const at = path?.length ? pathAt(path, frame) : position;
  const heading = path?.length ? headingOf(path, frame, turn) : turn;
  const travelled = path?.length ? pathDistance(path, frame) : 0;
  const speed = path?.length ? pathDistance(path, frame + 1) - pathDistance(path, frame) : 0;
  const slowing = path?.length ? speed - (pathDistance(path, frame) - pathDistance(path, frame - 1)) : 0;
  const braking = (typeof brake === "function" ? brake(frame) : brake) || slowing < -0.004;
  const lamps = lights === "auto" ? light.lamps > 0.3 : lights;
  // Dips forward when it brakes, sits back when it pulls away.
  const pitch = clamp(-slowing * 6, -0.035, 0.035);
  const bob = 0.006 * Math.sin(travelled * 2.7) * clamp(speed * 8);
  if (real) {
    return (
      <group position={at as [number, number, number]} rotation-y={rad(heading)}>
        <RealCar kind={kind} paint={paint} given={given} travelled={travelled} steer={steer} braking={braking} lamps={lamps} lampsLevel={light.lamps}
          pitch={pitch} bob={bob} damage={damage} simple={simple} plate={plate} rims={givenRims} caliper={givenCaliper} />
      </group>
    );
  }
  return (
    <group position={at as [number, number, number]} rotation-y={rad(heading)}>
      <UnderShadow length={b.length} width={b.width} />
      <group rotation-y={-Math.PI / 2}>
        <Wheels b={b} travelled={travelled} rims={rims} caliper={caliper} steer={steer} simple={simple} />
        <group position-y={bob} rotation-z={pitch}>
          <Shell kind={kind} b={b} paint={paint} damage={damage} simple={simple} />
          <Lamps b={b} lamps={lamps} braking={braking} lampsLevel={light.lamps} simple={simple} />
          {simple ? null : <Plates b={b} text={plate} />}
        </group>
      </group>
    </group>
  );
};

/** The way a path goes at a frame, in the kit's degrees; `fallback` where it stands still. */
export function headingOf(path: readonly PathKey[], frame: number, fallback: number) {
  for (const d of [2, 6, 14]) {
    const a = pathAt(path, frame - d);
    const c = pathAt(path, frame + d);
    const dx = c[0] - a[0];
    const dz = c[2] - a[2];
    if (Math.hypot(dx, dz) > 0.02) return (Math.atan2(dx, dz) * 180) / Math.PI;
  }
  return fallback;
}

const Shell: React.FC<{ kind: CarKind; b: Body; paint: string; damage?: CarDamage; simple: boolean }> = ({ kind, b, paint, damage, simple }) => {
  const body = extruded(`body|${kind}`, () => bodyShape(b), b.width, BEVEL, b);
  const cabin = extruded(`cabin|${kind}`, () => cabinShape(b), b.cabin, 0.05, b);
  const frames = useMemo(
    () =>
      ([-1, 1] as const).map((k) => {
        const s = cabinShape(b);
        s.holes.push(...windowHoles(b));
        const g = new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: false, curveSegments: 18 });
        g.translate(0, 0, k > 0 ? b.cabin / 2 - 0.004 : -b.cabin / 2 - 0.016);
        return rounded(g, b);
      }),
    [b],
  );
  useEffect(() => () => frames.forEach((g) => g.dispose()), [frames]);
  const paintM = glossMaterial(paint, "paint");
  const glass = glossMaterial(mixHex("#10141d", paint, 0.06), "glass");
  const trim = glossMaterial("#17181d", "satin");
  const chrome = glossMaterial("#c9ced6", "chrome");
  const front = clamp(damage?.front ?? 0);
  const rear = clamp(damage?.rear ?? 0);
  // The bevel grows the profile: the faces are this far out.
  const f = b.length / 2 + BEVEL;
  const r = -b.length / 2 - BEVEL;
  const belt = Math.max(b.hood, b.deck);
  const doorTop = (b.bed ? b.hood : Math.min(b.hood, b.deck)) - 0.06;
  const seamH = doorTop - b.clear - 0.12;
  const onLine = (y: number) => b.screen + ((b.roofFront - b.screen) * (y - b.hood)) / (b.roof - b.hood);
  const doorFront = onLine(belt) + 0.02;
  const doorBack = b.doors === 1 ? doorFront - 1.35 : doorFront - 2.05;
  const roofLen = b.roofFront - b.roofBack;
  return (
    <group>
      {/* A dent squeezes the end it hit, the rest of the body stays. */}
      <group scale={[1 - 0.06 * (front + rear), 1, 1]} position-x={0.12 * (rear - front) * b.length * 0.25}>
        <mesh geometry={body} material={paintM} castShadow receiveShadow />
      </group>
      <mesh geometry={cabin} material={glass} castShadow />
      {frames.map((g, i) => (
        <mesh key={i} geometry={g} material={paintM} castShadow />
      ))}
      {/* The roof's panel over the glass. */}
      <mesh position={[b.roofBack + roofLen / 2 - 0.02, b.roof - 0.012, 0]} material={paintM} castShadow>
        <boxGeometry args={[roofLen - 0.1, 0.05, b.cabin * widthAt(b, 0, b.roof) - 0.08]} />
      </mesh>
      {b.bed ? <Bed b={b} paint={paintM} trim={trim} /> : null}
      {/* Bumpers' lower lips, the grille and its badge. */}
      <mesh position={[f - 0.04 - front * 0.2, b.clear + 0.06, 0]} material={trim}><boxGeometry args={[0.14, 0.12, b.width - 0.24]} /></mesh>
      <mesh position={[r + 0.04 + rear * 0.2, b.clear + 0.06, 0]} material={trim}><boxGeometry args={[0.14, 0.12, b.width - 0.24]} /></mesh>
      <mesh position={[f - 0.02 - front * 0.2, (b.clear + b.nose) / 2 + 0.02, 0]} material={trim}><boxGeometry args={[0.08, (b.nose - b.clear) * 0.42, b.width * 0.46]} /></mesh>
      {simple ? null : (
        <>
          <mesh position={[f + 0.025 - front * 0.2, (b.clear + b.nose) / 2 + 0.03, 0]} material={chrome}><boxGeometry args={[0.02, 0.07, 0.16]} /></mesh>
          {/* Grille slats. */}
          {[-1, 0, 1].map((i) => (
            <mesh key={i} position={[f + 0.022 - front * 0.2, (b.clear + b.nose) / 2 + 0.02 + i * 0.055, 0]} material={chrome}>
              <boxGeometry args={[0.012, 0.012, b.width * 0.42]} />
            </mesh>
          ))}
          {([-1, 1] as const).map((k) => (
            <group key={k}>
              {/* Mirror on its stalk. */}
              <mesh position={[doorFront - 0.08, b.hood + 0.16, k * (b.width * 0.5 * widthAt(b, doorFront, b.hood + 0.16) + 0.1)]} scale={[0.07, 0.065, 0.11]} material={paintM} castShadow><sphereGeometry args={[1, 18, 12]} /></mesh>
              <mesh position={[doorFront - 0.02, b.hood + 0.12, k * (b.width * 0.5 * widthAt(b, doorFront, b.hood + 0.12) + 0.02)]} material={trim}><boxGeometry args={[0.05, 0.035, 0.12]} /></mesh>
              {/* Door seams and handles. */}
              {[doorFront, doorBack, ...(b.doors === 2 ? [(doorFront + doorBack) / 2] : [])].map((x, i) => (
                <mesh key={i} position={[x, b.clear + 0.12 + seamH / 2, k * (b.width * 0.5 * widthAt(b, x, b.clear + 0.4) + 0.002)]} layers={NO_INK}>
                  <boxGeometry args={[0.014, seamH, 0.006]} />
                  <meshBasicMaterial color={shade(paint, -0.55)} />
                </mesh>
              ))}
              {(b.doors === 2 ? [doorFront - 0.45, (doorFront + doorBack) / 2 - 0.45] : [doorBack + 0.25]).map((x, i) => (
                <mesh key={`h${i}`} position={[x, doorTop - 0.1, k * (b.width * 0.5 * widthAt(b, x, doorTop - 0.1) + 0.006)]} material={chrome}><boxGeometry args={[0.18, 0.035, 0.025]} /></mesh>
              ))}
              {/* Side skirt. */}
              <mesh position={[(axles(b)[0] + axles(b)[1]) / 2, b.clear + 0.04, k * (b.width / 2 - 0.02)]} material={trim}>
                <boxGeometry args={[b.wheelbase - (b.wheel + 0.14) * 2, 0.08, 0.06]} />
              </mesh>
            </group>
          ))}
          {/* Exhaust. */}
          <mesh position={[r + 0.02, b.clear + 0.05, b.width / 2 - 0.42]} rotation-z={Math.PI / 2} material={chrome}><cylinderGeometry args={[0.045, 0.045, 0.14, 14]} /></mesh>
        </>
      )}
      {damage?.windshield ? <Crack b={b} /> : null}
      {damage?.airbag ? <Airbag b={b} /> : null}
    </group>
  );
};

const Bed: React.FC<{ b: Body; paint: THREE.Material; trim: THREE.Material }> = ({ b, paint, trim }) => {
  const r = -b.length / 2 - BEVEL;
  const len = b.rearGlass - r - 0.08;
  const mid = r + 0.04 + len / 2;
  const floor = b.clear + 0.5;
  const wall = b.deck - floor;
  return (
    <group>
      {([-1, 1] as const).map((k) => (
        <mesh key={k} position={[mid, floor + wall / 2, k * (b.width / 2 - 0.06)]} material={paint} castShadow receiveShadow><boxGeometry args={[len, wall, 0.1]} /></mesh>
      ))}
      <mesh position={[r + 0.06, floor + wall / 2, 0]} material={paint} castShadow><boxGeometry args={[0.1, wall, b.width - 0.02]} /></mesh>
      <mesh position={[mid, floor + 0.01, 0]} material={trim} receiveShadow><boxGeometry args={[len, 0.03, b.width - 0.2]} /></mesh>
      {([-1, 1] as const).map((k) => (
        <mesh key={`rail${k}`} position={[mid, b.deck + 0.015, k * (b.width / 2 - 0.06)]} material={trim}><boxGeometry args={[len, 0.03, 0.12]} /></mesh>
      ))}
    </group>
  );
};

const Wheels: React.FC<{ b: Body; travelled: number; rims: string; caliper: string; steer: number; simple: boolean }> = ({ b, travelled, rims, caliper, steer, simple }) => {
  const [xr, xf] = axles(b);
  const spin = -travelled / b.wheel;
  return (
    <>
      {[xr, xf].flatMap((x, axle) =>
        ([-1, 1] as const).map((k) => (
          <group key={`${axle}${k}`} position={[x, b.wheel, k * (b.width / 2 - TYRE_W / 2 - 0.04)]} rotation-y={axle ? rad(steer) : 0}>
            {/* Mirrored for the left side, so the rim's face always looks out. */}
            <group rotation-y={k > 0 ? 0 : Math.PI}>
              <Wheel radius={b.wheel} spin={k > 0 ? spin : -spin} rims={rims} caliper={caliper} simple={simple} />
            </group>
          </group>
        )),
      )}
    </>
  );
};

const Wheel: React.FC<{ radius: number; spin: number; rims: string; caliper: string; simple: boolean }> = ({ radius, spin, rims, caliper, simple }) => {
  const rubber = glossMaterial("#1d1d22", { reflect: [0.0, 0.08], spec: 0.15, spot: 0.97 });
  const rim = glossMaterial(rims, "paint");
  const lip = glossMaterial("#b9bec7", "chrome");
  const cal = glossMaterial(caliper, "satin");
  const face = TYRE_W / 2;
  const spokes = simple ? 5 : 10;
  return (
    <group>
      <mesh rotation-x={Math.PI / 2} material={rubber} castShadow receiveShadow>
        <cylinderGeometry args={[radius, radius, TYRE_W, 36]} />
      </mesh>
      {/* Sidewall bulge: the tyre's rounded shoulder. */}
      <mesh position-z={face - 0.01} material={rubber}>
        <torusGeometry args={[radius - 0.045, 0.045, 10, 36]} />
      </mesh>
      {/* Brake caliper: still, behind the spokes. */}
      {simple ? null : (
        <mesh position={[-radius * 0.3, radius * 0.3, face - 0.045]} rotation-z={rad(45)} material={cal}>
          <boxGeometry args={[radius * 0.28, radius * 0.5, 0.05]} />
        </mesh>
      )}
      <group rotation-z={spin} position-z={face - 0.02}>
        <mesh rotation-x={Math.PI / 2} material={rim}>
          <cylinderGeometry args={[radius * 0.68, radius * 0.68, 0.02, 32]} />
        </mesh>
        <mesh position-z={0.012} material={lip}>
          <torusGeometry args={[radius * 0.68, 0.014, 6, 36]} />
        </mesh>
        {Array.from({ length: spokes }, (_, i) => (
          <mesh key={i} rotation-z={(i / spokes) * Math.PI * 2} position-z={0.018} material={rim}>
            <boxGeometry args={[radius * 0.08, radius * 1.26, 0.03]} />
          </mesh>
        ))}
        <mesh position-z={0.03} rotation-x={Math.PI / 2} material={lip}>
          <cylinderGeometry args={[radius * 0.14, radius * 0.16, 0.03, 16]} />
        </mesh>
      </group>
    </group>
  );
};

const Lamps: React.FC<{ b: Body; lamps: boolean; braking: boolean; lampsLevel: number; simple: boolean }> = ({ b, lamps, braking, lampsLevel, simple }) => {
  const f = b.length / 2 + BEVEL;
  const r = -b.length / 2 - BEVEL;
  const headY = b.nose - 0.1;
  const tailY = b.deck - 0.2;
  const corner = (b.width / 2) * 0.87;
  const head = lamps ? 1.2 + 1.2 * lampsLevel : 0.4;
  const tail = braking ? 2.8 : lamps ? 1.2 : 0.35;
  const lens = glossMaterial("#e9f2ff", "glass", head);
  const red = glossMaterial("#d41c2a", "glass", tail);
  const amber = glossMaterial("#ff9b2e", "glass", 0.25);
  return (
    <>
      {([-1, 1] as const).map((k) => (
        <group key={k}>
          <mesh position={[f - 0.05, headY, k * (corner - 0.26)]} material={lens}><boxGeometry args={[0.12, 0.1, 0.42]} /></mesh>
          {simple ? null : <mesh position={[f - 0.07, headY - 0.07, k * (corner - 0.1)]} material={amber}><boxGeometry args={[0.1, 0.035, 0.14]} /></mesh>}
          <mesh position={[r + 0.04, tailY, k * (corner - 0.24)]} material={red}><boxGeometry args={[0.1, 0.16, 0.5]} /></mesh>
          <mesh position={[r + 0.3, tailY, k * (b.width / 2 - 0.06)]} rotation-y={k * 0.35} material={red}><boxGeometry args={[0.36, 0.13, 0.06]} /></mesh>
          {lamps || braking ? (
            <>
              {lamps ? <Halo position={[f + 0.12, headY, k * (corner - 0.26)]} color="#fff1d0" size={0.22 + 0.25 * lampsLevel} strength={0.25 + 0.4 * lampsLevel} /> : null}
              <Halo position={[r - 0.1, tailY, k * (corner - 0.24)]} color="#ff3040" size={braking ? 0.34 : 0.22} strength={braking ? 0.55 : 0.3} />
            </>
          ) : null}
        </group>
      ))}
      {/* A light strip across the back. */}
      {b.bed ? null : <mesh position={[r + 0.03, tailY + 0.03, 0]} material={red}><boxGeometry args={[0.08, 0.04, b.width - 1.1]} /></mesh>}
    </>
  );
};

const plates = new Map<string, THREE.CanvasTexture>();
export function plateTexture(text: string) {
  let t = plates.get(text);
  if (t) return t;
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 144;
  const g = c.getContext("2d")!;
  g.fillStyle = "#f4f1e8";
  g.beginPath();
  g.roundRect(4, 4, 504, 136, 18);
  g.fill();
  g.strokeStyle = "#1f2a44";
  g.lineWidth = 8;
  g.stroke();
  g.fillStyle = "#1f2a44";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = "800 96px system-ui, sans-serif";
  g.fillText(text, 256, 80, 460);
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  plates.set(text, t);
  return t;
}

const Plates: React.FC<{ b: Body; text: string }> = ({ b, text }) => {
  const map = plateTexture(text);
  const f = b.length / 2 + BEVEL;
  const r = -b.length / 2 - BEVEL;
  return (
    <>
      <mesh position={[f + 0.035, b.clear + 0.2, 0]} rotation-y={Math.PI / 2}>
        <planeGeometry args={[0.5, 0.14]} />
        <meshToonMaterial map={map} />
      </mesh>
      <mesh position={[r - 0.012, b.deck - 0.42, 0]} rotation-y={-Math.PI / 2}>
        <planeGeometry args={[0.5, 0.14]} />
        <meshToonMaterial map={map} />
      </mesh>
    </>
  );
};

let blob: THREE.CanvasTexture | null = null;
function blobTexture() {
  if (blob) return blob;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(64, 64, 8, 64, 64, 64);
  r.addColorStop(0, "rgba(0,0,0,1)");
  r.addColorStop(0.55, "rgba(0,0,0,0.85)");
  r.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  blob = new THREE.CanvasTexture(c);
  return blob;
}

/** The dark under the car where no sky reaches: what plants it on the road. */
const UnderShadow: React.FC<{ length: number; width: number }> = ({ length, width }) => (
  <mesh rotation-x={-Math.PI / 2} position-y={0.02} layers={NO_INK} renderOrder={2}>
    <planeGeometry args={[width * 1.25, length * 1.12]} />
    <meshBasicMaterial map={blobTexture()} color="#140c26" transparent opacity={0.62} depthWrite={false} polygonOffset polygonOffsetFactor={-4} polygonOffsetUnits={-4} />
  </mesh>
);

/** A star of cracks on the driver's side of the windshield. */
export const Crack: React.FC<{ b: Body }> = ({ b }) => {
  const map = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d")!;
    g.strokeStyle = "rgba(235,245,255,0.95)";
    g.lineWidth = 2.2;
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * Math.PI * 2 + 0.3 * Math.sin(i * 7.1);
      g.beginPath();
      g.moveTo(128, 128);
      let x = 128;
      let y = 128;
      for (let s = 0; s < 5; s++) {
        x += Math.cos(a + 0.35 * Math.sin(i * 3 + s)) * 24;
        y += Math.sin(a + 0.35 * Math.sin(i * 3 + s)) * 24;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    for (const rr of [18, 40, 66]) {
      g.beginPath();
      g.arc(128, 128, rr, 0, Math.PI * 2);
      g.globalAlpha = 0.5;
      g.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, []);
  useEffect(() => () => map.dispose(), [map]);
  const y = (b.hood + b.roof) / 2;
  const x = b.screen + ((b.roofFront - b.screen) * (y - b.hood)) / (b.roof - b.hood);
  // The glass leans back this much from the vertical; the crack lies on it, just outside.
  const lean = Math.atan2(b.screen - b.roofFront, b.roof - b.hood);
  const out = 0.06;
  return (
    <group position={[x + Math.cos(lean) * out, y + Math.sin(lean) * out, -b.cabin * 0.22]} rotation-z={lean}>
      <mesh rotation-y={Math.PI / 2} layers={NO_INK}>
        <planeGeometry args={[0.7, 0.7]} />
        <meshBasicMaterial map={map} transparent depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
};

/** White cushions in front of the seats, seen through the glass. */
export const Airbag: React.FC<{ b: Body }> = ({ b }) => {
  const x = b.screen - 0.32;
  const y = b.hood + 0.2;
  return (
    <>
      {([-1, 1] as const).map((k) => (
        <mesh key={k} position={[x, y, k * b.cabin * 0.22]} scale={[0.6, 1, 1]}>
          <sphereGeometry args={[0.26, 20, 14]} />
          <Toon color="#f3f1ea" />
        </mesh>
      ))}
    </>
  );
};
