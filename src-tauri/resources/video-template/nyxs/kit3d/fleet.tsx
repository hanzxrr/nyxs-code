// The fleet: buses, lorries, service vehicles, vans, small cars, two-wheelers and a tractor, for the real look.
// Each kind drives like `Car` (a path, the front along the way, wheels that roll the metres and steer into the
// bend by themselves, lamps, brake lights, a dip when it brakes), and is built from the real look's materials:
// clear-coated paint, dark glass that reflects the sky, black plastic, aluminium, rubber, lit lenses. A kind
// that has a model in `MODELS` (a glTF the project keeps in its media) is drawn from it, with its wheels on
// pivots; without the file the built body stands in. No real maker, fleet or country is written anywhere.
import React, { useEffect, useMemo } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { BuiltCar, CAR_MODEL, Contact, headGlow, loadCar, materials, tailGlow, useLamp, type Mats } from "./carreal";
import { clamp, pathAt, pathDistance, rad, type PathKey, type Vec3 } from "./math";
import { useLoaded } from "./stage";
import { headingOf, plateTexture, type Body, type CarKind } from "./vehicles";
import { useWorld } from "./World";
import { kitMedia } from "./library";

export type VehicleKind =
  | "bus" | "schoolBus" | "semi" | "garbageTruck" | "deliveryTruck" | "mixer" | "craneTruck"
  | "ambulance" | "fireTruck" | "police" | "taxi"
  | "van" | "minivan" | "cityCar" | "motorbike" | "bicycle" | "scooter" | "tractor";

export const VEHICLE_KINDS: readonly VehicleKind[] = [
  "bus", "schoolBus", "semi", "garbageTruck", "deliveryTruck", "mixer", "craneTruck", "ambulance", "fireTruck", "police", "taxi",
  "van", "minivan", "cityCar", "motorbike", "bicycle", "scooter", "tractor",
];

type Frames<T> = T | ((frame: number) => T);

export type VehicleProps = {
  kind: VehicleKind;
  /** The main paint (the body; a lorry's cab keeps its own white unless `cab` is given). */
  color?: string;
  /** A lorry's cab colour; the semi's trailer colour is `trailerColor`. */
  cab?: string;
  trailerColor?: string;
  position?: Vec3;
  /** Degrees around the vertical: 0 the front looks at +z, 90 at +x. */
  turn?: number;
  /** Drives: the front follows the way, the wheels roll and steer by themselves, it dips when it brakes. `drivePath` makes a smooth one. */
  path?: readonly PathKey[];
  /** Brake lights: on, or on from frames. With a `path` they also light by themselves when it slows down. */
  brake?: Frames<boolean>;
  /** Headlights: "auto" (on when lamps are), on or off. */
  lights?: "auto" | boolean;
  /** Flashing beacons: the ambulance's, fire truck's and patrol car's, the school bus's warning lamps, the works lorries' amber ones. */
  beacons?: Frames<boolean>;
  /** 0..1: the bus's doors (and the school bus's stop arm), the garbage truck's tailgate, the crane's boom, the mixer's chute. */
  open?: Frames<number>;
  /** Degrees the front wheels steer; by default from the bend of the path. */
  steer?: number;
  /** The semi without its trailer. */
  trailer?: boolean;
  /** Standing still: degrees the semi's trailer is turned from the tractor. */
  hitch?: number;
  plate?: string;
  /** Far traffic: fewer small parts. */
  simple?: boolean;
  /** A model of one's own instead of the kind's (a glTF in the project's media), driven the same way. */
  model?: FleetModel;
};

/** Length, width and height of each kind, metres (the semi with its trailer). */
export const VEHICLE_SIZE: Record<VehicleKind, readonly [number, number, number]> = {
  bus: [10.0, 2.55, 3.1], schoolBus: [8.0, 2.55, 2.7], semi: [16.5, 2.55, 4.0], garbageTruck: [7.7, 2.6, 2.85], deliveryTruck: [7.0, 2.4, 3.3],
  mixer: [8.9, 2.5, 3.6], craneTruck: [12.5, 2.6, 3.5], ambulance: [6.9, 2.4, 2.6], fireTruck: [8.4, 2.6, 2.95], police: [5.1, 1.95, 1.6],
  taxi: [5.1, 1.95, 1.6], van: [5.4, 2.1, 2.0], minivan: [5.0, 1.9, 1.78], cityCar: [3.8, 1.6, 1.45], motorbike: [2.15, 0.8, 1.25],
  bicycle: [1.9, 0.6, 1.1], scooter: [1.8, 0.7, 1.15], tractor: [4.8, 2.3, 3.0],
};

// ------------------------------------------------------------------------------------------------ paths

/**
 * A smooth drive through points (a curve through them, not corners), at `speed` metres a second from frame `at`:
 * `start` metres to get up to speed from standing (0: already moving), `stop` metres to slow down to a halt at
 * the last point (0: still moving there). Keys every metre or so, so the front turns smoothly in the bends.
 */
export function drivePath(points: readonly Vec3[], o: { at: number; speed: number; start?: number; stop?: number; fps?: number }): PathKey[] {
  const fps = o.fps ?? 30;
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, "centripetal");
  const length = curve.getLength();
  const step = Math.max(0.6, (1.4 * o.speed) / fps);
  const n = Math.max(2, Math.ceil(length / step));
  const pts = curve.getSpacedPoints(n);
  const start = Math.min(o.start ?? 0, length / 2);
  const stop = Math.min(o.stop ?? 0, length - start);
  const v = o.speed;
  // Time to reach s metres: even pull-away over `start`, cruise, even braking over the last `stop`.
  const tStart = start > 0 ? (2 * start) / v : 0;
  const cruise = (length - start - stop) / v;
  const timeAt = (s: number) => {
    if (s < start) return Math.sqrt(4 * s * start) / v;
    if (s <= length - stop) return tStart + (s - start) / v;
    const left = length - s;
    return tStart + cruise + (2 * stop) / v - Math.sqrt(4 * left * stop) / v;
  };
  return pts.map((p, i) => ({ at: o.at + timeAt((i / n) * length) * fps, pos: [p.x, p.y, p.z] as Vec3, ease: "linear" as const }));
}

const deg = (r: number) => (r * 180) / Math.PI;
const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;

/** The way the path's first (or last) stretch goes, in the kit's degrees. */
function endHeading(path: readonly PathKey[], last: boolean) {
  const n = path.length;
  for (let i = 1; i < n; i++) {
    const [a, b] = last ? [path[n - 1 - i].pos, path[n - 1].pos] : [path[0].pos, path[i].pos];
    if (Math.hypot(b[0] - a[0], b[2] - a[2]) > 0.05) return deg(Math.atan2(b[0] - a[0], b[2] - a[2]));
  }
  return 0;
}

/** How sharply the way bends at a frame: radians of heading per metre (+ towards +x). */
function bendOf(path: readonly PathKey[], frame: number, fallback: number) {
  const d = pathDistance(path, frame + 3) - pathDistance(path, frame - 3);
  if (d < 0.05) return 0;
  return rad(wrap(headingOf(path, frame + 3, fallback) - headingOf(path, frame - 3, fallback))) / d;
}

/**
 * The semi's trailer: its axles are dragged by the kingpin, so it cuts the bend and swings back after it.
 * Worked out from the start of the path every quarter frame, once per path.
 */
const hitches = new WeakMap<readonly PathKey[], Map<string, { from: number; h: number[] }>>();
function trailerHeading(path: readonly PathKey[], frame: number, kingpin: number, reach: number, fallback: number) {
  let byPath = hitches.get(path);
  if (!byPath) hitches.set(path, (byPath = new Map()));
  const key = `${kingpin}|${reach}|${fallback}`;
  let t = byPath.get(key);
  if (!t) {
    const from = Math.floor(path[0].at) - 1;
    const to = Math.ceil(path[path.length - 1].at) + 2;
    const pin = (f: number) => {
      const p = pathAt(path, f);
      const h = rad(headingOf(path, f, fallback));
      return [p[0] + Math.sin(h) * kingpin, p[2] + Math.cos(h) * kingpin] as const;
    };
    const h0 = rad(headingOf(path, from, fallback));
    const k0 = pin(from);
    let ax = k0[0] - Math.sin(h0) * reach;
    let az = k0[1] - Math.cos(h0) * reach;
    const h: number[] = [];
    for (let f = from; f <= to; f++) {
      for (let q = 0; q < 4; q++) {
        const k = pin(f + q / 4);
        const dx = ax - k[0];
        const dz = az - k[1];
        const len = Math.hypot(dx, dz) || 1;
        ax = k[0] + (dx / len) * reach;
        az = k[1] + (dz / len) * reach;
      }
      const k = pin(f + 1);
      h.push(deg(Math.atan2(k[0] - ax, k[1] - az)));
    }
    byPath.set(key, (t = { from, h }));
  }
  const i = Math.round(frame) - t.from - 1;
  return t.h[Math.max(0, Math.min(t.h.length - 1, i))];
}

// ------------------------------------------------------------------------------------------- the vehicle

type Drive = {
  frame: number;
  travelled: number;
  steer: number;
  braking: boolean;
  lamps: boolean;
  lampsLevel: number;
  beacons: boolean;
  open: number;
  /** Radians a two-wheeler leans into the bend (+ towards -x). */
  lean: number;
  /** Standing with no path: two-wheelers lean on their stand. */
  parked: boolean;
  /** Degrees the semi's trailer is turned from the tractor. */
  hitch: number;
  plate: string;
  simple: boolean;
};

type Spec = { wheelbase: number; length: number; width: number; pitch: number };
const SPECS: Record<VehicleKind, Spec> = {
  bus: { wheelbase: 5.9, length: 10.0, width: 2.55, pitch: 0.5 },
  schoolBus: { wheelbase: 7.0, length: 8.0, width: 2.55, pitch: 0.5 },
  semi: { wheelbase: 3.45, length: 6.0, width: 2.5, pitch: 0.4 },
  garbageTruck: { wheelbase: 5.1, length: 7.7, width: 2.6, pitch: 0.4 },
  deliveryTruck: { wheelbase: 4.3, length: 7.0, width: 2.4, pitch: 0.6 },
  mixer: { wheelbase: 5.4, length: 8.9, width: 2.5, pitch: 0.4 },
  craneTruck: { wheelbase: 5.4, length: 12.5, width: 2.6, pitch: 0.4 },
  ambulance: { wheelbase: 3.9, length: 6.9, width: 2.4, pitch: 0.8 },
  fireTruck: { wheelbase: 5.5, length: 8.4, width: 2.6, pitch: 0.5 },
  police: { wheelbase: 2.8, length: 5.1, width: 1.95, pitch: 1 },
  taxi: { wheelbase: 2.8, length: 5.1, width: 1.95, pitch: 1 },
  van: { wheelbase: 3.8, length: 5.4, width: 2.1, pitch: 0.9 },
  minivan: { wheelbase: 2.95, length: 5.0, width: 1.9, pitch: 1 },
  cityCar: { wheelbase: 2.4, length: 3.8, width: 1.6, pitch: 1 },
  motorbike: { wheelbase: 1.44, length: 2.15, width: 0.8, pitch: 0.6 },
  bicycle: { wheelbase: 1.04, length: 1.9, width: 0.6, pitch: 0 },
  scooter: { wheelbase: 1.2, length: 1.8, width: 0.7, pitch: 0.6 },
  tractor: { wheelbase: 2.5, length: 4.8, width: 2.3, pitch: 0.3 },
};

const TWO_WHEELS: VehicleKind[] = ["motorbike", "bicycle", "scooter"];
/** The semi's fifth wheel, metres behind the tractor's middle, and from it to the trailer's middle axle. */
const KINGPIN = -1.5;
const TRAILER_REACH = 10.6;

const at = <T,>(v: Frames<T> | undefined, frame: number, fallback: T): T => (v === undefined ? fallback : typeof v === "function" ? (v as (f: number) => T)(frame) : v);

/** A vehicle of the fleet on the road. Wheels on the ground, the dark under it where no sky reaches. */
export const Vehicle: React.FC<VehicleProps> = (p) => {
  const { frame, light } = useWorld();
  const spec = SPECS[p.kind];
  const path = p.path?.length ? p.path : undefined;
  // Standing before the path starts or after it ends, it keeps the way of its first or last stretch.
  const turn = p.turn ?? (path ? endHeading(path, frame >= path[path.length - 1].at) : 0);
  const pos = path ? pathAt(path, frame) : (p.position ?? [0, 0, 0]);
  const heading = path ? headingOf(path, frame, turn) : turn;
  const travelled = path ? pathDistance(path, frame) : 0;
  const speed = path ? pathDistance(path, frame + 1) - travelled : 0;
  const slowing = path ? speed - (travelled - pathDistance(path, frame - 1)) : 0;
  const bend = path ? bendOf(path, frame, turn) : 0;
  const twoWheels = TWO_WHEELS.includes(p.kind);
  const steer = p.steer ?? clamp(deg(Math.atan(spec.wheelbase * bend)), twoWheels ? -12 : -38, twoWheels ? 12 : 38);
  // A two-wheeler leans so the bend's pull and its weight meet at the tyres.
  const v = speed * 30;
  const lean = twoWheels ? clamp(Math.atan((v * v * bend) / 9.81), -0.6, 0.6) : 0;
  const d: Drive = {
    frame,
    travelled,
    steer,
    braking: at(p.brake, frame, false) || slowing < -0.004,
    lamps: (p.lights ?? "auto") === "auto" ? light.lamps > 0.3 : !!p.lights,
    lampsLevel: light.lamps,
    beacons: at(p.beacons, frame, false),
    open: clamp(at(p.open, frame, 0)),
    lean,
    parked: !path && p.steer === undefined,
    hitch: p.kind === "semi" ? (path ? wrap(trailerHeading(path, frame, KINGPIN, TRAILER_REACH, turn) - heading) : (p.hitch ?? 0)) : 0,
    plate: p.plate ?? "KT 3108",
    simple: p.simple ?? false,
  };
  // Dips forward when it brakes, sits back when it pulls away.
  const pitch = clamp(-slowing * 6 * spec.pitch, -0.03, 0.03);
  return (
    <group position={pos as [number, number, number]} rotation-y={rad(heading)}>
      {twoWheels ? null : <Contact length={spec.length} width={spec.width} />}
      <group rotation-x={pitch}>
        <Kind kind={p.kind} d={d} color={p.color} cab={p.cab} trailerColor={p.trailerColor} trailer={p.trailer ?? true} model={p.model} />
      </group>
    </group>
  );
};

type KindProps = { kind: VehicleKind; d: Drive; color?: string; cab?: string; trailerColor?: string; trailer: boolean; model?: FleetModel };

const Kind: React.FC<KindProps> = (p) => {
  const model = p.model ?? MODELS[p.kind];
  if (model) return <ModelVehicle {...p} model={model} />;
  return <Built {...p} />;
};

const Built: React.FC<KindProps> = ({ kind, d, color, cab, trailerColor, trailer }) => {
  switch (kind) {
    case "bus": return <Bus d={d} color={color ?? "#c92a2f"} />;
    case "schoolBus": return <SchoolBus d={d} color={color ?? "#f4b20c"} />;
    case "semi": return <Semi d={d} color={color ?? cab ?? "#1f4f8f"} trailerColor={trailerColor ?? "#e4e6e9"} trailer={trailer} />;
    case "garbageTruck": return <GarbageTruck d={d} color={color ?? "#2f7d4a"} cab={cab ?? "#eeeeea"} />;
    case "deliveryTruck": return <DeliveryTruck d={d} color={color ?? "#f1f1ee"} cab={cab ?? "#eeeeea"} />;
    case "mixer": return <Mixer d={d} color={color ?? "#e86f1c"} cab={cab ?? "#eeeeea"} />;
    case "craneTruck": return <CraneTruck d={d} color={color ?? "#e8b30e"} cab={cab ?? "#eeeeea"} />;
    case "ambulance": return <Ambulance d={d} color={color ?? "#f4f4f1"} />;
    case "fireTruck": return <FireTruck d={d} color={color ?? "#c3141b"} />;
    case "police": return <Sedan d={d} kind="police" color={color ?? "#f2f3f5"} />;
    case "taxi": return <Sedan d={d} kind="taxi" color={color ?? "#f2c12e"} />;
    case "minivan": return <Sedan d={d} kind="minivan" color={color ?? "#8c939c"} />;
    case "cityCar": return <Sedan d={d} kind="cityCar" color={color ?? "#3a8fb7"} />;
    case "van": return <Van d={d} color={color ?? "#eeeeea"} />;
    case "motorbike": return <Motorbike d={d} color={color ?? "#1d1e22"} />;
    case "bicycle": return <Bicycle d={d} color={color ?? "#2a6fb5"} />;
    case "scooter": return <Scooter d={d} color={color ?? "#8ccbb9"} />;
    case "tractor": return <Tractor d={d} color={color ?? "#2f6e3b"} />;
  }
};

// ------------------------------------------------------------------------------------------- materials

type Extra = {
  steel: THREE.MeshStandardMaterial;
  alu: THREE.MeshStandardMaterial;
  galv: THREE.MeshStandardMaterial;
  glass: THREE.MeshPhysicalMaterial;
  chassis: THREE.MeshStandardMaterial;
  tyre: THREE.MeshStandardMaterial;
  rimSteel: THREE.MeshStandardMaterial;
  rimGrey: THREE.MeshStandardMaterial;
  seat: THREE.MeshStandardMaterial;
  hole: THREE.MeshBasicMaterial;
  well: THREE.MeshStandardMaterial;
  mat: THREE.MeshStandardMaterial;
  white: THREE.MeshPhysicalMaterial;
  frost: THREE.MeshPhysicalMaterial;
};
let extraCache: Extra | null = null;
function extra(): Extra {
  if (extraCache) return extraCache;
  extraCache = {
    steel: new THREE.MeshStandardMaterial({ color: "#8d939a", metalness: 0.85, roughness: 0.38 }),
    alu: new THREE.MeshStandardMaterial({ color: "#d4d7db", metalness: 1, roughness: 0.24 }),
    galv: new THREE.MeshStandardMaterial({ color: "#a7abb0", metalness: 0.7, roughness: 0.55 }),
    // Dark tinted glass: the sky's reflection on it, the inside too dark to make out.
    glass: new THREE.MeshPhysicalMaterial({ color: "#26313b", metalness: 0.35, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 2.4 }),
    chassis: new THREE.MeshStandardMaterial({ color: "#17181b", metalness: 0.35, roughness: 0.6 }),
    tyre: new THREE.MeshStandardMaterial({ color: "#19191c", metalness: 0, roughness: 0.9, side: THREE.DoubleSide }),
    rimSteel: new THREE.MeshStandardMaterial({ color: "#dcdde0", metalness: 0.45, roughness: 0.32 }),
    rimGrey: new THREE.MeshStandardMaterial({ color: "#5d6268", metalness: 0.7, roughness: 0.3 }),
    seat: new THREE.MeshStandardMaterial({ color: "#1d1d20", metalness: 0, roughness: 0.62 }),
    hole: new THREE.MeshBasicMaterial({ color: "#050506" }),
    well: new THREE.MeshStandardMaterial({ color: "#0d0d0f", roughness: 0.95, side: THREE.DoubleSide }),
    mat: new THREE.MeshStandardMaterial({ color: "#232326", roughness: 0.95 }),
    white: new THREE.MeshPhysicalMaterial({ color: "#f3f3f0", metalness: 0.1, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.05 }),
    frost: new THREE.MeshPhysicalMaterial({ color: "#c9d0d6", metalness: 0, roughness: 0.5, clearcoat: 0.6 }),
  };
  return extraCache;
}

/** Head, tail and indicator lenses of one vehicle, lit as it drives. */
function useLights(d: Drive) {
  return {
    head: useLamp("#eaf2ff", headGlow(d.lamps, d.lampsLevel)),
    tail: useLamp("#ff1424", tailGlow(d.lamps, d.braking)),
    amber: useLamp("#ff8a1e", 0.5),
  };
}

/** A beacon's lens: coloured plastic when off, blinding when on. */
function useLens(color: string, on: boolean) {
  const m = useMemo(() => new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.45), emissive: color, roughness: 0.15, metalness: 0 }), [color]);
  useEffect(() => () => m.dispose(), [m]);
  m.emissiveIntensity = on ? 24 : 0.25;
  return m;
}

/** Two beacons that take turns, like a light bar. */
const flash = (frame: number, phase: 0 | 1) => {
  const t = (frame + phase * 8) % 16;
  return t < 3 || (t >= 5 && t < 8);
};

function usePaint(color: string) {
  return materials(color);
}

// ------------------------------------------------------------------------------------------- geometry

const geo = new Map<string, THREE.BufferGeometry>();
function cached<T extends THREE.BufferGeometry>(key: string, make: () => T): T {
  let g = geo.get(key);
  if (!g) geo.set(key, (g = make()));
  return g as T;
}
const rbox = (w: number, h: number, l: number, r: number) =>
  cached(`rb|${w}|${h}|${l}|${r}`, () => new RoundedBoxGeometry(w, h, l, 3, Math.max(0.002, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, l / 2 - 0.001))));

type V3 = [number, number, number];

/** A rounded box: size [across, up, along], centre. */
const B: React.FC<{ s: V3; p: V3; m: THREE.Material; r?: number; rx?: number; ry?: number; rz?: number; shadow?: boolean }> = ({ s, p, m, r = 0.03, rx = 0, ry = 0, rz = 0, shadow = true }) => (
  <mesh geometry={rbox(s[0], s[1], s[2], r)} position={p} rotation={[rx, ry, rz]} material={m} castShadow={shadow} receiveShadow />
);

/** A round bar from a to b. */
const Tube: React.FC<{ a: V3; b: V3; r: number; m: THREE.Material }> = ({ a, b, r, m }) => {
  const dir = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = dir.length();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  const g = cached(`tube|${r}|${len.toFixed(3)}`, () => new THREE.CylinderGeometry(r, r, len, 12));
  return <mesh geometry={g} position={[(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]} quaternion={q} material={m} castShadow />;
};

/** A cylinder lying across (axle along x). */
const Disc: React.FC<{ r: number; w: number; p: V3; m: THREE.Material; seg?: number; r2?: number }> = ({ r, w, p, m, seg = 28, r2 }) => {
  const g = cached(`disc|${r}|${r2 ?? r}|${w}|${seg}`, () => new THREE.CylinderGeometry(r, r2 ?? r, w, seg).rotateZ(Math.PI / 2));
  return <mesh geometry={g} position={p} material={m} castShadow />;
};

type Corner = readonly [number, number, number?];
type Arch = { z: number; y: number; r: number };

/**
 * A side profile in (z, y): corners with their rounding, the first two the rear and front ends of a flat
 * bottom, the wheel arches cut in that bottom.
 */
function outline(c: readonly Corner[], arches: readonly Arch[] = []): THREE.Shape {
  const s = new THREE.Shape();
  const n = c.length;
  const P = c.map(([z, y]) => new THREE.Vector2(z, y));
  const cut = (i: number, toward: THREE.Vector2) => {
    const d = toward.clone().sub(P[i]);
    const len = d.length() || 1;
    return P[i].clone().add(d.multiplyScalar(Math.min(c[i][2] ?? 0, len / 2) / len));
  };
  const start = cut(0, P[1]);
  s.moveTo(start.x, start.y);
  const bottom = P[0].y;
  for (const a of [...arches].sort((p, q) => p.z - q.z)) {
    const dy = bottom - a.y;
    if (dy >= a.r) continue;
    if (dy > 0) {
      const t = Math.asin(dy / a.r);
      s.lineTo(a.z - Math.cos(t) * a.r, bottom);
      s.absarc(a.z, a.y, a.r, Math.PI - t, t, true);
    } else {
      s.lineTo(a.z - a.r, bottom);
      s.lineTo(a.z - a.r, a.y);
      s.absarc(a.z, a.y, a.r, Math.PI, 0, true);
      s.lineTo(a.z + a.r, bottom);
    }
  }
  for (let k = 1; k <= n; k++) {
    const i = k % n;
    const a = cut(i, P[(i - 1 + n) % n]);
    const b = cut(i, P[(i + 1) % n]);
    s.lineTo(a.x, a.y);
    if (!a.equals(b)) s.quadraticCurveTo(P[i].x, P[i].y, b.x, b.y);
  }
  return s;
}

/** A profile pushed across the vehicle's width, centred, its edges rounded by `bevel`. */
function slab(key: string, make: () => THREE.Shape, width: number, bevel = 0.04) {
  return cached(`slab|${key}`, () => {
    const g = new THREE.ExtrudeGeometry(make(), { depth: width - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 20 });
    g.translate(0, 0, -(width - 2 * bevel) / 2);
    g.rotateY(-Math.PI / 2);
    return g;
  });
}

/** The black liner seen through a wheel arch. */
const Well: React.FC<{ a: Arch; width: number; bottom: number }> = ({ a, width, bottom }) => {
  const t = Math.asin(clamp((bottom - a.y) / a.r, 0, 0.99));
  const g = cached(`well|${a.r}|${width}|${t.toFixed(3)}`, () => new THREE.CylinderGeometry(a.r - 0.012, a.r - 0.012, width, 28, 1, true, t, Math.PI - 2 * t).rotateZ(Math.PI / 2));
  return <mesh geometry={g} position={[0, a.y, a.z]} material={extra().well} />;
};

/** A mudguard over a wheel: a part of a ring, `width` wide, at x. */
const Fender: React.FC<{ r: number; width: number; p: V3; m?: THREE.Material; from?: number; to?: number }> = ({ r, width, p, m, from = 0.2, to = Math.PI - 0.2 }) => {
  const g = cached(`fender|${r}|${width}|${from}|${to}`, () => new THREE.CylinderGeometry(r, r, width, 28, 1, true, from, to - from).rotateZ(Math.PI / 2));
  return <mesh geometry={g} position={p} material={m ?? extra().well} castShadow />;
};

// --------------------------------------------------------------------------------------------- wheels

type WheelSpec = { z: number; x: number; r: number; w: number; steer?: boolean; dual?: boolean; rim?: "steel" | "alloy" | "grey" };

function tyreGeometry(r: number, w: number, ri: number) {
  return cached(`tyre|${r}|${w}|${ri}`, () => {
    const h = w / 2;
    const s = Math.min(0.07, w * 0.28, (r - ri) * 0.35);
    const pts = [
      [ri, -h * 0.9], [r - s * 1.7, -h], [r - s * 0.45, -h + s * 0.45], [r, -h + s * 1.5],
      [r, h - s * 1.5], [r - s * 0.45, h - s * 0.45], [r - s * 1.7, h], [ri, h * 0.9],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    return new THREE.LatheGeometry(pts, 48).rotateZ(-Math.PI / 2);
  });
}

/** A tyre on its rim, the rim's face to +x; `spin` radians rolled. */
const Wheel: React.FC<{ r: number; w: number; spin: number; rim: "steel" | "alloy" | "grey"; dual?: boolean; simple: boolean }> = ({ r, w, spin, rim, dual, simple }) => {
  const e = extra();
  const ri = r * (rim === "alloy" ? 0.7 : 0.6);
  const face = w / 2;
  const rimM = rim === "steel" ? e.rimSteel : e.rimGrey;
  const nuts = rim === "steel" ? 10 : 5;
  return (
    <group>
      <mesh geometry={tyreGeometry(r, w, ri)} material={e.tyre} castShadow receiveShadow />
      {dual ? <mesh geometry={tyreGeometry(r, w, ri)} position-x={-w - 0.03} material={e.tyre} castShadow /> : null}
      <group rotation-x={spin}>
        <Disc r={ri} w={w * 0.86} p={[0, 0, 0]} m={rimM} seg={32} />
        {/* The dish, the hub and its nuts. */}
        <Disc r={ri * 0.92} r2={ri * 0.78} w={0.03} p={[face - 0.05, 0, 0]} m={rimM} seg={32} />
        <Disc r={ri * 0.34} r2={ri * 0.4} w={0.09} p={[face - 0.02, 0, 0]} m={rim === "steel" ? e.galv : e.alu} seg={20} />
        {simple
          ? null
          : Array.from({ length: nuts }, (_, i) => {
              const a = (i / nuts) * Math.PI * 2;
              return <Disc key={i} r={0.016} w={0.05} p={[face + 0.02, Math.sin(a) * ri * 0.26, Math.cos(a) * ri * 0.26]} m={e.galv} seg={6} />;
            })}
        {rim === "steel"
          ? Array.from({ length: 8 }, (_, i) => {
              const a = ((i + 0.5) / 8) * Math.PI * 2;
              return <Disc key={`h${i}`} r={ri * 0.11} w={0.01} p={[face - 0.03, Math.sin(a) * ri * 0.6, Math.cos(a) * ri * 0.6]} m={e.hole} seg={14} />;
            })
          : Array.from({ length: 5 }, (_, i) => (
              <mesh key={`s${i}`} geometry={rbox(0.03, ri * 1.55, ri * 0.2, 0.01)} position-x={face - 0.04} rotation-x={(i / 5) * Math.PI * 2} material={rim === "alloy" ? e.alu : e.rimGrey} />
            ))}
      </group>
    </group>
  );
};

/** All the wheels of a vehicle, rolling `travelled` metres, the steering ones turned. */
const Wheels: React.FC<{ list: readonly WheelSpec[]; d: Drive }> = ({ list, d }) => (
  <>
    {list.flatMap((w, i) =>
      ([-1, 1] as const).map((k) => {
        const spin = d.travelled / w.r;
        return (
          <group key={`${i}${k}`} position={[k * w.x, w.r, w.z]} rotation-y={w.steer ? rad(d.steer) : 0}>
            <group rotation-y={k > 0 ? 0 : Math.PI}>
              <Wheel r={w.r} w={w.w} spin={k > 0 ? spin : -spin} rim={w.rim ?? "steel"} dual={w.dual} simple={d.simple} />
            </group>
          </group>
        );
      }),
    )}
  </>
);

// ----------------------------------------------------------------------------------------- shared parts

const Plate: React.FC<{ text: string; p: V3; back?: boolean }> = ({ text, p, back }) => (
  <mesh position={p} rotation-y={back ? Math.PI : 0}>
    <planeGeometry args={[0.52, 0.12]} />
    <meshStandardMaterial map={plateTexture(text)} roughness={0.45} metalness={0.1} />
  </mesh>
);

/** A big lorry mirror on its arm, at the cab's front corner. */
const Mirror: React.FC<{ k: 1 | -1; p: V3; reach?: number; m: Mats }> = ({ k, p, reach = 0.32, m }) => (
  <group position={p}>
    <Tube a={[0, 0.25, 0]} b={[k * reach, 0.1, 0.05]} r={0.018} m={m.plastic} />
    <Tube a={[0, -0.35, 0]} b={[k * reach, -0.2, 0.05]} r={0.018} m={m.plastic} />
    <B s={[0.09, 0.46, 0.24]} p={[k * (reach + 0.04), -0.05, 0.05]} m={m.plastic} r={0.03} />
    <mesh position={[k * (reach + 0.04), -0.05, -0.075]} rotation-y={Math.PI} material={m.mirror}>
      <planeGeometry args={[0.2, 0.4]} />
    </mesh>
  </group>
);

/**
 * A lorry's cab over the front axle: painted shell, a tall windshield in a black frame, door windows, the
 * grille, a bumper with its lamps, the sun visor, steps, mirrors. `z` is its front face.
 */
const Cab: React.FC<{ z: number; len: number; w: number; y0: number; y1: number; paint: Mats; d: Drive; L: ReturnType<typeof useLights>; crew?: boolean; axle: number }> = ({ z, len, w, y0, y1, paint, d, L, crew, axle }) => {
  const e = extra();
  const h = y1 - y0;
  const wsY0 = y0 + h * 0.46;
  const wsH = y1 - 0.14 - wsY0;
  const doorZ = z - (crew ? 0.75 : 0.62);
  return (
    <group>
      <B s={[w, h, len]} p={[0, y0 + h / 2, z - len / 2]} m={paint.paint} r={0.14} />
      {/* Windshield in its rubber frame. */}
      <B s={[w - 0.12, wsH + 0.08, 0.03]} p={[0, wsY0 + wsH / 2, z + 0.002]} m={paint.black} r={0.05} shadow={false} />
      <B s={[w - 0.2, wsH, 0.03]} p={[0, wsY0 + wsH / 2, z + 0.012]} m={e.glass} r={0.04} shadow={false} />
      {/* Sun visor. */}
      <B s={[w - 0.1, 0.06, 0.32]} p={[0, y1 - 0.08, z + 0.12]} m={paint.plastic} r={0.02} rx={-0.12} />
      {/* Grille, with its slats, and the bumper. */}
      <B s={[w * 0.72, h * 0.3, 0.03]} p={[0, y0 + h * 0.26, z + 0.01]} m={paint.black} r={0.03} shadow={false} />
      {[0, 1, 2, 3].map((i) => (
        <B key={i} s={[w * 0.68, 0.025, 0.02]} p={[0, y0 + h * 0.15 + i * h * 0.065, z + 0.03]} m={paint.plastic} r={0.008} shadow={false} />
      ))}
      <B s={[w + 0.02, 0.42, 0.32]} p={[0, y0 - 0.12, z - 0.1]} m={e.chassis} r={0.06} />
      {([-1, 1] as const).map((k) => (
        <group key={k}>
          <B s={[0.42, 0.14, 0.04]} p={[k * (w / 2 - 0.3), y0 - 0.05, z + 0.065]} m={paint.housing} r={0.02} shadow={false} />
          <B s={[0.36, 0.05, 0.02]} p={[k * (w / 2 - 0.3), y0 - 0.03, z + 0.09]} m={L.head} r={0.01} shadow={false} />
          <B s={[0.12, 0.06, 0.02]} p={[k * (w / 2 - 0.08), y0 - 0.06, z + 0.08]} m={L.amber} r={0.01} shadow={false} />
          {/* Door window, the door's seam and handle. */}
          <B s={[0.025, h * 0.38, len * 0.48]} p={[k * (w / 2 + 0.003), y1 - h * 0.28, doorZ]} m={e.glass} r={0.03} shadow={false} />
          {crew ? <B s={[0.025, h * 0.32, len * 0.3]} p={[k * (w / 2 + 0.003), y1 - h * 0.3, z - len + 0.45]} m={e.glass} r={0.03} shadow={false} /> : null}
          <B s={[0.012, h * 0.78, 0.012]} p={[k * (w / 2 + 0.004), y0 + h * 0.42, doorZ - len * 0.27]} m={paint.seam} r={0.004} shadow={false} />
          <B s={[0.03, 0.04, 0.2]} p={[k * (w / 2 + 0.01), y0 + h * 0.5, doorZ - len * 0.2]} m={paint.plastic} r={0.01} shadow={false} />
          {/* Steps behind the front wheel, up to the door. */}
          <B s={[0.28, 0.05, 0.42]} p={[k * (w / 2 - 0.16), y0 - 0.32, axle - 0.88]} m={e.alu} r={0.01} />
          <B s={[0.04, 0.5, 0.42]} p={[k * (w / 2 - 0.03), y0 - 0.3, axle - 0.88]} m={e.chassis} r={0.01} />
          {d.simple ? null : <Mirror k={k} p={[k * (w / 2), y1 - 0.75, z - 0.12]} m={paint} />}
        </group>
      ))}
      <Plate text={d.plate} p={[0, y0 - 0.2, z + 0.065]} />
    </group>
  );
};

/** Two long black rails under a lorry, its front and rear ends. */
const Chassis: React.FC<{ from: number; to: number; y?: number }> = ({ from, to, y = 0.88 }) => {
  const e = extra();
  return (
    <>
      {[-1, 1].map((k) => (
        <B key={k} s={[0.1, 0.28, from - to]} p={[k * 0.43, y, (from + to) / 2]} m={e.chassis} r={0.01} />
      ))}
    </>
  );
};

/** A lorry's rear: the underrun bar, its tail lamps and plate. */
const LorryRear: React.FC<{ z: number; w: number; y?: number; d: Drive; L: ReturnType<typeof useLights> }> = ({ z, w, y = 0.62, d, L }) => {
  const e = extra();
  return (
    <group>
      <B s={[w - 0.2, 0.12, 0.1]} p={[0, y - 0.12, z]} m={e.galv} r={0.02} />
      {([-1, 1] as const).map((k) => (
        <group key={k}>
          <Tube a={[k * 0.43, y + 0.25, z + 0.3]} b={[k * 0.6, y - 0.1, z]} r={0.03} m={e.chassis} />
          <B s={[0.36, 0.14, 0.06]} p={[k * (w / 2 - 0.3), y + 0.08, z - 0.01]} m={e.chassis} r={0.02} />
          <B s={[0.14, 0.1, 0.02]} p={[k * (w / 2 - 0.22), y + 0.08, z - 0.045]} m={L.tail} r={0.01} shadow={false} />
          <B s={[0.1, 0.1, 0.02]} p={[k * (w / 2 - 0.4), y + 0.08, z - 0.045]} m={L.amber} r={0.01} shadow={false} />
        </group>
      ))}
      <Plate text={d.plate} p={[0, y + 0.1, z - 0.045]} back />
    </group>
  );
};

/** Beacons on a roof: a pair or a bar of lenses that take turns. */
const Beacons: React.FC<{ d: Drive; colors: readonly [string, string]; p: V3; span: number; bar?: boolean }> = ({ d, colors, p, span, bar }) => {
  const a = useLens(colors[0], d.beacons && flash(d.frame, 0));
  const b = useLens(colors[1], d.beacons && flash(d.frame, 1));
  const e = extra();
  if (bar) {
    return (
      <group position={p}>
        <B s={[span, 0.07, 0.3]} p={[0, 0, 0]} m={e.chassis} r={0.03} />
        <B s={[span / 2 - 0.04, 0.08, 0.26]} p={[span / 4, 0.07, 0]} m={a} r={0.035} shadow={false} />
        <B s={[span / 2 - 0.04, 0.08, 0.26]} p={[-span / 4, 0.07, 0]} m={b} r={0.035} shadow={false} />
      </group>
    );
  }
  return (
    <group position={p}>
      {([-1, 1] as const).map((k) => (
        <group key={k} position-x={(k * span) / 2}>
          <Disc r={0.09} w={0.04} p={[0, 0, 0]} m={e.chassis} />
          <mesh position-y={0.08} material={k > 0 ? a : b}>
            <cylinderGeometry args={[0.07, 0.08, 0.14, 18]} />
          </mesh>
        </group>
      ))}
    </group>
  );
};

// ------------------------------------------------------------------------------------------- textures

const textures = new Map<string, THREE.CanvasTexture>();
function drawn(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat?: [number, number]) {
  let t = textures.get(key);
  if (t) return t;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...repeat);
  }
  textures.set(key, t);
  return t;
}

/** A bus's route display: amber dots on black. */
const routeSign = (text: string) =>
  drawn(`route|${text}`, 1024, 128, (g) => {
    g.fillStyle = "#050505";
    g.fillRect(0, 0, 1024, 128);
    g.fillStyle = "#ffb21a";
    g.font = "700 92px system-ui, sans-serif";
    g.textBaseline = "middle";
    g.textAlign = "center";
    g.fillText(text, 512, 68, 980);
  });

/** Aluminium roller shutters or a box van's ribbed panels: horizontal ribs. */
const ribs = (rows: number) =>
  drawn(`ribs|${rows}`, 64, 512, (g) => {
    g.fillStyle = "#d8dbde";
    g.fillRect(0, 0, 64, 512);
    const step = 512 / rows;
    for (let i = 0; i < rows; i++) {
      const y = i * step;
      const grad = g.createLinearGradient(0, y, 0, y + step);
      grad.addColorStop(0, "#f2f4f6");
      grad.addColorStop(0.55, "#c9cdd2");
      grad.addColorStop(0.9, "#9da3aa");
      grad.addColorStop(1, "#6f757c");
      g.fillStyle = grad;
      g.fillRect(0, y, 64, step);
    }
  });

/** A trailer's side: flat panels between rivet lines. */
const trailerSide = () =>
  drawn("trailerSide", 2048, 256, (g) => {
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, 2048, 256);
    const posts = 22;
    for (let i = 1; i < posts; i++) {
      const x = (i / posts) * 2048;
      g.fillStyle = "rgba(120,126,134,0.55)";
      g.fillRect(x - 2, 0, 4, 256);
      g.fillStyle = "rgba(255,255,255,0.6)";
      g.fillRect(x + 2, 0, 2, 256);
      g.fillStyle = "rgba(90,96,104,0.5)";
      for (let y = 10; y < 256; y += 14) g.fillRect(x - 6, y, 3, 3);
    }
    g.fillStyle = "rgba(110,116,124,0.6)";
    g.fillRect(0, 0, 2048, 6);
    g.fillRect(0, 250, 2048, 6);
  });

/** The mixer's drum: its colour in wide bands that spiral round, so one sees it turn. */
const drumStripes = (color: string) =>
  drawn(`drum|${color}`, 512, 512, (g) => {
    g.fillStyle = "#efefec";
    g.fillRect(0, 0, 512, 512);
    g.fillStyle = color;
    for (let i = -2; i < 6; i++) {
      g.beginPath();
      const x = i * 128;
      g.moveTo(x, 0);
      g.lineTo(x + 64, 0);
      g.lineTo(x + 64 + 256, 512);
      g.lineTo(x + 256, 512);
      g.closePath();
      g.fill();
    }
  });

/** Red and white squares for the emergency vehicles' sides (invented, no fleet's). */
const chequer = (a: string, b: string) =>
  drawn(`chq|${a}|${b}`, 512, 64, (g) => {
    for (let i = 0; i < 8; i++)
      for (let j = 0; j < 2; j++) {
        g.fillStyle = (i + j) % 2 ? a : b;
        g.fillRect(i * 64, j * 32, 64, 32);
      }
  }, [1, 1]);

const signText = (text: string, fg: string, bg: string) =>
  drawn(`sign|${text}|${fg}|${bg}`, 256, 96, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, 256, 96);
    g.fillStyle = fg;
    g.font = "800 66px system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, 128, 52, 236);
  });

/** The school bus's stop arm: a red octagon with a white rim and word. */
const stopSign = () =>
  drawn("stop", 256, 256, (g) => {
    const oct = (r: number) => {
      g.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = ((i + 0.5) / 8) * Math.PI * 2;
        g.lineTo(128 + Math.cos(a) * r, 128 + Math.sin(a) * r);
      }
      g.closePath();
    };
    g.clearRect(0, 0, 256, 256);
    g.fillStyle = "#ffffff";
    oct(126);
    g.fill();
    g.fillStyle = "#c8141c";
    oct(114);
    g.fill();
    g.fillStyle = "#ffffff";
    g.font = "800 74px system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("STOP", 128, 132);
  });

// ------------------------------------------------------------------------------------------------ buses

const BUS_W = 2.55;
const BUS_ARCHES: Arch[] = [
  { z: 3.3, y: 0.5, r: 0.62 },
  { z: -2.6, y: 0.5, r: 0.62 },
];
const BUS_WHEELS: WheelSpec[] = [
  { z: 3.3, x: BUS_W / 2 - 0.22, r: 0.5, w: 0.3, steer: true },
  { z: -2.6, x: BUS_W / 2 - 0.22, r: 0.5, w: 0.28, dual: true },
];

/** A low-floor city bus, 12 m: a wide windshield with the route over it, a band of glass, two doors on the right. */
const Bus: React.FC<{ d: Drive; color: string }> = ({ d, color }) => {
  const paint = usePaint(color);
  const e = extra();
  const L = useLights(d);
  const body = slab("bus", () => outline([[-5.98, 0.32, 0.1], [5.98, 0.32, 0.1], [5.98, 2.96, 0.36], [-5.98, 2.96, 0.3]], BUS_ARCHES), BUS_W - 0.02);
  const side = BUS_W / 2 + 0.006;
  // Doors on the right (-x): two double doors that swing out and slide apart.
  const doors = [4.75, 0.15];
  const open = d.open;
  return (
    <group>
      <Wheels list={BUS_WHEELS} d={d} />
      {BUS_ARCHES.map((a, i) => <Well key={i} a={a} width={BUS_W - 0.12} bottom={0.32} />)}
      <mesh geometry={body} material={paint.paint} castShadow receiveShadow />
      {/* White roof and the air conditioning. */}
      <B s={[BUS_W - 0.26, 0.1, 11.3]} p={[0, 3.02, 0]} m={e.white} r={0.05} />
      <B s={[1.8, 0.28, 2.9]} p={[0, 3.18, -0.6]} m={e.white} r={0.1} />
      <B s={[1.4, 0.2, 1.6]} p={[0, 3.12, -4.4]} m={e.white} r={0.08} />
      {/* Front: windshield in black, the route display over it. */}
      <B s={[BUS_W - 0.1, 2.25, 0.03]} p={[0, 1.88, 6.02]} m={paint.black} r={0.08} shadow={false} />
      <B s={[BUS_W - 0.24, 1.82, 0.03]} p={[0, 1.7, 6.035]} m={e.glass} r={0.06} shadow={false} />
      <mesh position={[0, 2.8, 6.05]}>
        <planeGeometry args={[BUS_W - 0.5, 0.2]} />
        <meshStandardMaterial map={routeSign("24  CENTRO")} emissiveMap={routeSign("24  CENTRO")} emissive="#ffffff" emissiveIntensity={1.6} color="#111111" />
      </mesh>
      {/* Bumper, lamps, plate. */}
      <B s={[BUS_W - 0.04, 0.34, 0.12]} p={[0, 0.48, 6.02]} m={paint.plastic} r={0.05} />
      {([-1, 1] as const).map((k) => (
        <group key={k}>
          <B s={[0.5, 0.14, 0.04]} p={[k * (BUS_W / 2 - 0.38), 0.72, 6.06]} m={paint.housing} r={0.03} shadow={false} />
          <B s={[0.42, 0.045, 0.02]} p={[k * (BUS_W / 2 - 0.38), 0.74, 6.085]} m={L.head} r={0.01} shadow={false} />
          <B s={[0.1, 0.06, 0.02]} p={[k * (BUS_W / 2 - 0.08), 0.72, 6.07]} m={L.amber} r={0.01} shadow={false} />
          {/* Rear lamps: tall red strips at the corners. */}
          <B s={[0.24, 0.55, 0.04]} p={[k * (BUS_W / 2 - 0.2), 1.15, -6.03]} m={L.tail} r={0.03} shadow={false} />
          {/* Mirrors on arms that reach forward from the roof. */}
          {d.simple ? null : (
            <group>
              <Tube a={[k * (BUS_W / 2 - 0.1), 2.75, 5.9]} b={[k * (BUS_W / 2 + 0.12), 2.8, 6.45]} r={0.022} m={paint.plastic} />
              <B s={[0.1, 0.42, 0.22]} p={[k * (BUS_W / 2 + 0.14), 2.5, 6.48]} m={paint.plastic} r={0.03} />
            </group>
          )}
          {/* Side glass, with the pillars over it. */}
          <B s={[0.02, 1.32, k > 0 ? 11.2 : 10.9]} p={[k * side, 1.97, k > 0 ? -0.1 : -0.25]} m={e.glass} r={0.05} shadow={false} />
          {Array.from({ length: 8 }, (_, i) => -5.2 + i * 1.5).map((z) => (
            <B key={z} s={[0.03, 1.36, 0.1]} p={[k * (side + 0.004), 1.97, z]} m={paint.black} r={0.01} shadow={false} />
          ))}
          <B s={[0.025, 0.05, 11.6]} p={[k * (side + 0.002), 1.28, 0]} m={paint.black} r={0.01} shadow={false} />
        </group>
      ))}
      {doors.map((z) => (
        <group key={z} position={[-side - 0.012 - 0.07 * open, 0, z]}>
          {([-1, 1] as const).map((s) => (
            <group key={s} position-z={s * (0.31 + 0.56 * open)}>
              <B s={[0.03, 2.3, 0.6]} p={[0, 1.5, 0]} m={paint.black} r={0.02} shadow={false} />
              <B s={[0.03, 2.1, 0.5]} p={[-0.005, 1.55, 0]} m={e.glass} r={0.02} shadow={false} />
            </group>
          ))}
          {/* The dark of the doorway when they open. */}
          {open > 0.05 ? <B s={[0.02, 2.3, 1.2]} p={[0.05, 1.5, 0]} m={e.hole} r={0.01} shadow={false} /> : null}
        </group>
      ))}
      {/* Rear: engine grille, window. */}
      <B s={[1.7, 0.7, 0.03]} p={[0, 0.95, -6.02]} m={paint.black} r={0.04} shadow={false} />
      <B s={[BUS_W - 0.5, 0.75, 0.03]} p={[0, 2.4, -6.02]} m={e.glass} r={0.05} shadow={false} />
      <B s={[0.5, 0.06, 0.03]} p={[0, 2.88, -6.03]} m={L.tail} r={0.01} shadow={false} />
      <Plate text={d.plate} p={[0, 0.42, 6.09]} />
      <Plate text={d.plate} p={[0, 0.65, -6.05]} back />
    </group>
  );
};

const SB_W = 2.42;
const SB_ARCH: Arch = { z: -2.65, y: 0.5, r: 0.62 };
const SB_WHEELS: WheelSpec[] = [
  { z: 4.35, x: 1.0, r: 0.5, w: 0.28, steer: true },
  { z: -2.65, x: SB_W / 2 - 0.24, r: 0.5, w: 0.27, dual: true },
];

/** The yellow school bus with its engine in front, black rub rails, warning lamps and a stop arm. */
const SchoolBus: React.FC<{ d: Drive; color: string }> = ({ d, color }) => {
  const paint = usePaint(color);
  const e = extra();
  const L = useLights(d);
  const body = slab("schoolBus", () => outline([[-5.55, 0.62, 0.08], [3.4, 0.62, 0.05], [3.4, 2.98, 0.24], [-5.55, 2.98, 0.24]], [SB_ARCH]), SB_W - 0.02);
  const side = SB_W / 2 + 0.006;
  const red = useLens("#ff2020", d.beacons && flash(d.frame, 0));
  const red2 = useLens("#ff2020", d.beacons && flash(d.frame, 1));
  const amber = useLens("#ffa015", false);
  return (
    <group>
      <Wheels list={SB_WHEELS} d={d} />
      <Well a={SB_ARCH} width={SB_W - 0.12} bottom={0.62} />
      <mesh geometry={body} material={paint.paint} castShadow receiveShadow />
      {/* The hood, its grille, fenders and bumper. */}
      <B s={[1.5, 0.98, 2.0]} p={[0, 1.27, 4.38]} m={paint.paint} r={0.16} />
      <B s={[1.04, 0.66, 0.04]} p={[0, 1.2, 5.39]} m={paint.black} r={0.04} shadow={false} />
      {[0, 1, 2, 3, 4, 5].map((i) => <B key={i} s={[0.96, 0.02, 0.02]} p={[0, 0.94 + i * 0.1, 5.41]} m={paint.chrome} r={0.006} shadow={false} />)}
      {([-1, 1] as const).map((k) => (
        <group key={k}>
          <Fender r={0.62} width={0.42} p={[k * 1.0, 0.5, 4.35]} from={0.05} to={Math.PI - 0.05} />
          <B s={[0.42, 0.05, 1.2]} p={[k * 1.0, 1.12, 4.35]} m={paint.black} r={0.02} />
          <Disc r={0.11} w={0.05} p={[k * 1.0, 1.0, 5.0]} m={paint.chrome} />
          <mesh position={[k * 1.0, 1.0, 5.03]} rotation-x={Math.PI / 2} material={L.head}><cylinderGeometry args={[0.09, 0.09, 0.02, 20]} /></mesh>
          {/* Rub rails and the window line. */}
          {[0.98, 1.38, 1.66].map((y) => (
            <B key={y} s={[0.03, 0.07, 8.85]} p={[k * (side + 0.004), y, -1.1]} m={paint.black} r={0.01} shadow={false} />
          ))}
          <B s={[0.02, 0.72, 8.3]} p={[k * side, 2.08, -1.25]} m={e.glass} r={0.03} shadow={false} />
          {Array.from({ length: 11 }, (_, i) => -5.05 + i * 0.8).map((z) => (
            <B key={z} s={[0.03, 0.74, 0.1]} p={[k * (side + 0.004), 2.08, z]} m={paint.paint} r={0.01} shadow={false} />
          ))}
          {/* Warning lamps: amber and red pairs, front and back. */}
          {[3.42, -5.57].map((z) => (
            <group key={z}>
              <mesh position={[k * 0.55, 2.82, z + (z > 0 ? 0.03 : -0.03)]} rotation-x={Math.PI / 2} material={k > 0 ? red : red2}><cylinderGeometry args={[0.09, 0.09, 0.04, 20]} /></mesh>
              <mesh position={[k * 0.82, 2.82, z + (z > 0 ? 0.03 : -0.03)]} rotation-x={Math.PI / 2} material={amber}><cylinderGeometry args={[0.09, 0.09, 0.04, 20]} /></mesh>
            </group>
          ))}
          <mesh position={[k * 0.9, 1.25, -5.58]} rotation-x={Math.PI / 2} material={L.tail}><cylinderGeometry args={[0.09, 0.09, 0.03, 20]} /></mesh>
          {d.simple ? null : <Mirror k={k} p={[k * 1.22, 2.3, 3.6]} reach={0.4} m={paint} />}
        </group>
      ))}
      <B s={[2.4, 0.26, 0.2]} p={[0, 0.62, 5.45]} m={paint.black} r={0.04} />
      {/* Windshield, split. */}
      <B s={[SB_W - 0.2, 1.0, 0.03]} p={[0, 2.3, 3.44]} m={e.glass} r={0.06} shadow={false} />
      <B s={[0.06, 1.0, 0.035]} p={[0, 2.3, 3.45]} m={paint.paint} r={0.01} shadow={false} />
      {/* The door on the right, opening, and the stop arm on the left, swinging out. */}
      <group position={[-side - 0.01, 0, 3.0]}>
        {([-1, 1] as const).map((s) => (
          <group key={s} position-z={s * (0.2 + 0.2 * d.open)} rotation-y={s * d.open * 1.2}>
            <B s={[0.03, 1.95, 0.38]} p={[0, 1.65, 0]} m={paint.black} r={0.02} shadow={false} />
            <B s={[0.03, 1.75, 0.3]} p={[-0.005, 1.7, 0]} m={e.glass} r={0.02} shadow={false} />
          </group>
        ))}
      </group>
      <group position={[side + 0.02, 2.0, 2.4]} rotation-y={-d.open * (Math.PI / 2)}>
        <mesh position={[0.02, 0, -0.3]} rotation-y={Math.PI / 2}>
          <planeGeometry args={[0.5, 0.5]} />
          <meshStandardMaterial map={stopSign()} transparent alphaTest={0.5} side={THREE.DoubleSide} roughness={0.4} />
        </mesh>
      </group>
      {/* Rear: emergency door, bumper. */}
      <B s={[0.9, 2.0, 0.03]} p={[0, 1.65, -5.57]} m={paint.black} r={0.03} shadow={false} />
      <B s={[0.7, 0.8, 0.03]} p={[0, 2.15, -5.585]} m={e.glass} r={0.03} shadow={false} />
      <B s={[2.3, 0.24, 0.16]} p={[0, 0.62, -5.6]} m={paint.black} r={0.04} />
      <Plate text={d.plate} p={[0, 0.62, 5.56]} />
      <Plate text={d.plate} p={[0.75, 0.9, -5.6]} back />
    </group>
  );
};

// ---------------------------------------------------------------------------------------------- lorries

const SEMI_WHEELS: WheelSpec[] = [
  { z: 1.9, x: 1.0, r: 0.52, w: 0.32, steer: true },
  { z: -1.55, x: 0.95, r: 0.52, w: 0.3, dual: true },
];
const TRAILER_WHEELS: WheelSpec[] = [-9.3, -10.6, -11.9].map((z) => ({ z, x: 0.97, r: 0.48, w: 0.38 }));

/** A cab-over tractor unit and its box semitrailer; the trailer turns on the kingpin by its own angle. */
const Semi: React.FC<{ d: Drive; color: string; trailerColor: string; trailer: boolean }> = ({ d, color, trailerColor, trailer }) => {
  const paint = usePaint(color);
  const e = extra();
  const L = useLights(d);
  return (
    <group>
      <Wheels list={SEMI_WHEELS} d={d} />
      <Chassis from={2.6} to={-3.0} y={0.9} />
      <Cab axle={1.9} z={3.0} len={2.3} w={2.5} y0={1.2} y1={3.75} paint={paint} d={d} L={L} />
      {/* Roof fairing over the cab. */}
      <B s={[2.36, 0.5, 1.8]} p={[0, 4.0, 1.5]} m={paint.paint} r={0.18} rx={-0.06} />
      {([-1, 1] as const).map((k) => (
        <group key={k}>
          <Fender r={0.62} width={0.42} p={[k * 1.0, 0.52, 1.9]} from={0.1} to={1.7} />
          <Fender r={0.62} width={0.7} p={[k * 0.95, 0.52, -1.55]} from={0.4} to={Math.PI - 0.4} />
          {/* Tanks and the side skirt between the axles. */}
          <mesh position={[k * 0.95, 0.85, 0.15]} rotation-x={Math.PI / 2} material={e.alu} castShadow>
            <cylinderGeometry args={[0.3, 0.3, 1.3, 28]} />
          </mesh>
          <B s={[0.04, 0.42, 1.25]} p={[k * 1.2, 0.72, 0.15]} m={paint.plastic} r={0.02} />
        </group>
      ))}
      {/* Fifth wheel. */}
      <mesh position={[0, 1.18, KINGPIN]} material={e.chassis} castShadow><cylinderGeometry args={[0.45, 0.45, 0.08, 28]} /></mesh>
      <LorryRear z={-3.05} w={2.4} y={0.75} d={d} L={L} />
      {trailer ? (
        <group position={[0, 0, KINGPIN]} rotation-y={rad(d.hitch)}>
          <Trailer d={d} color={trailerColor} L={L} />
        </group>
      ) : null}
    </group>
  );
};

/** The box trailer, its kingpin at the origin, running back along -z. */
const Trailer: React.FC<{ d: Drive; color: string; L: ReturnType<typeof useLights> }> = ({ d, color, L }) => {
  const e = extra();
  const sideMat = useMemo(() => new THREE.MeshStandardMaterial({ map: trailerSide(), color, roughness: 0.42, metalness: 0.25 }), [color]);
  useEffect(() => () => sideMat.dispose(), [sideMat]);
  const front = 1.35;
  const back = -12.25;
  const len = front - back;
  const mid = (front + back) / 2;
  const y0 = 1.32;
  const y1 = 4.0;
  const w = 2.55;
  return (
    <group>
      <Wheels list={TRAILER_WHEELS} d={d} />
      <group position-z={mid}><Contact length={len} width={w} /></group>
      <group position-z={mid}>
        <B s={[w - 0.04, y1 - y0 - 0.02, len - 0.04]} p={[0, (y0 + y1) / 2, 0]} m={sideMat} r={0.03} />
        {([-1, 1] as const).map((k) => (
          <mesh key={k} position={[k * (w / 2 - 0.012), (y0 + y1) / 2, 0]} rotation-y={(k * Math.PI) / 2} material={sideMat} receiveShadow>
            <planeGeometry args={[len - 0.1, y1 - y0 - 0.1]} />
          </mesh>
        ))}
        {/* Aluminium rails along the top and bottom, corner posts. */}
        {([-1, 1] as const).flatMap((k) => [y0 + 0.04, y1 - 0.04].map((y) => <B key={`${k}${y}`} s={[0.06, 0.09, len]} p={[k * (w / 2 - 0.01), y, 0]} m={e.alu} r={0.015} />))}
        {([-1, 1] as const).flatMap((k) => [len / 2 - 0.03, -len / 2 + 0.03].map((z) => <B key={`${k}${z}`} s={[0.08, y1 - y0, 0.08]} p={[k * (w / 2 - 0.02), (y0 + y1) / 2, z]} m={e.alu} r={0.015} />))}
      </group>
      {/* Underframe, landing legs, side guards, mud flaps. */}
      <B s={[1.1, 0.2, len - 0.5]} p={[0, y0 - 0.12, mid]} m={e.chassis} r={0.02} />
      {([-1, 1] as const).map((k) => (
        <group key={k}>
          <B s={[0.12, 1.0, 0.12]} p={[k * 0.75, 0.62, -0.6]} m={e.galv} r={0.01} />
          <B s={[0.25, 0.05, 0.3]} p={[k * 0.75, 0.13, -0.6]} m={e.galv} r={0.01} />
          {[0.5, 0.85].map((y) => <B key={y} s={[0.05, 0.08, 7.0]} p={[k * (w / 2 - 0.08), y, -4.7]} m={e.galv} r={0.01} />)}
          <B s={[0.5, 0.55, 0.02]} p={[k * 0.97, 0.45, -12.5]} m={e.chassis} r={0.01} />
        </group>
      ))}
      {/* Rear doors: the seam, hinges, the lock bars. */}
      <B s={[0.03, y1 - y0 - 0.12, 0.02]} p={[0, (y0 + y1) / 2, back - 0.02]} m={e.chassis} r={0.005} shadow={false} />
      {[-0.85, -0.3, 0.3, 0.85].map((x) => <Tube key={x} a={[x, y0 + 0.08, back - 0.05]} b={[x, y1 - 0.08, back - 0.05]} r={0.02} m={e.galv} />)}
      <LorryRear z={back - 0.05} w={w} y={0.85} d={d} L={L} />
    </group>
  );
};

const GT_WHEELS: WheelSpec[] = [
  { z: 3.3, x: 1.0, r: 0.52, w: 0.32, steer: true },
  { z: -1.15, x: 0.95, r: 0.52, w: 0.3, dual: true },
  { z: -2.5, x: 0.95, r: 0.52, w: 0.3, dual: true },
];

/** A rear-loading garbage truck: compactor body with ribs, a tailgate that lifts, steps for the crew. */
const GarbageTruck: React.FC<{ d: Drive; color: string; cab: string }> = ({ d, color, cab }) => {
  const paint = usePaint(color);
  const cabPaint = usePaint(cab);
  const e = extra();
  const L = useLights(d);
  const amber = useLens("#ff9a10", d.beacons && flash(d.frame, 0));
  const amber2 = useLens("#ff9a10", d.beacons && flash(d.frame, 1));
  const lift = d.open;
  return (
    <group>
      <Wheels list={GT_WHEELS} d={d} />
      <Chassis from={3.9} to={-3.9} />
      <Cab axle={3.3} z={4.35} len={2.1} w={2.5} y0={1.15} y1={3.25} paint={cabPaint} d={d} L={L} />
      <Beacons d={d} colors={["#ff9a10", "#ff9a10"]} p={[0, 3.3, 3.0]} span={1.9} />
      {/* The body and its ribs. */}
      <B s={[2.5, 2.45, 4.55]} p={[0, 2.4, -0.05]} m={paint.paint} r={0.16} />
      {([-1, 1] as const).flatMap((k) => [-1.8, -0.9, 0, 0.9, 1.8].map((z) => <B key={`${k}${z}`} s={[0.08, 2.3, 0.1]} p={[k * 1.26, 2.4, z]} m={paint.paint} r={0.03} />))}
      {([-1, 1] as const).map((k) => (
        <group key={k}>
          <Fender r={0.64} width={0.7} p={[k * 0.95, 0.52, -1.82]} from={0.5} to={Math.PI - 0.5} />
          <Fender r={0.62} width={0.42} p={[k * 1.0, 0.52, 3.3]} from={0.1} to={1.6} />
          <B s={[0.04, 0.35, 2.2]} p={[k * 1.22, 0.85, 1.1]} m={e.galv} r={0.01} />
        </group>
      ))}
      {/* The tailgate, hinged at the top of the body's back. */}
      <group position={[0, 3.55, -2.33]} rotation-x={lift * 1.05}>
        <B s={[2.5, 2.6, 1.25]} p={[0, -1.3, -0.62]} m={paint.paint} r={0.14} />
        <B s={[2.1, 0.75, 0.9]} p={[0, -2.55, -0.62]} m={e.chassis} r={0.06} />
        <B s={[1.9, 0.55, 0.05]} p={[0, -2.35, -1.25]} m={e.hole} r={0.02} shadow={false} />
        {([-1, 1] as const).map((k) => (
          <group key={k}>
            <B s={[0.16, 0.16, 0.04]} p={[k * 1.05, -2.0, -1.27]} m={L.tail} r={0.02} shadow={false} />
            <mesh position={[k * 1.0, 0.08, -0.9]} material={k > 0 ? amber : amber2}><cylinderGeometry args={[0.07, 0.08, 0.15, 18]} /></mesh>
          </group>
        ))}
      </group>
      {/* Steps and grab bars for the crew. */}
      {([-1, 1] as const).map((k) => (
        <group key={k}>
          <B s={[0.6, 0.05, 0.45]} p={[k * 0.85, 0.6, -3.75]} m={e.alu} r={0.01} />
          <Tube a={[k * 1.2, 1.3, -3.55]} b={[k * 1.2, 2.6, -3.55]} r={0.025} m={e.alu} />
        </group>
      ))}
      <Plate text={d.plate} p={[0, 0.7, -3.98]} back />
    </group>
  );
};

const DT_WHEELS: WheelSpec[] = [
  { z: 2.3, x: 0.98, r: 0.45, w: 0.27, steer: true },
  { z: -2.0, x: 0.92, r: 0.45, w: 0.26, dual: true },
];

/** A box lorry for deliveries: small cab, a box with aluminium corners and a roller door at the back. */
const DeliveryTruck: React.FC<{ d: Drive; color: string; cab: string }> = ({ d, color, cab }) => {
  const paint = usePaint(color);
  const cabPaint = usePaint(cab);
  const e = extra();
  const L = useLights(d);
  const shutter = useMemo(() => new THREE.MeshStandardMaterial({ map: ribs(28), color: "#ffffff", metalness: 0.6, roughness: 0.35 }), []);
  useEffect(() => () => shutter.dispose(), [shutter]);
  const y0 = 1.12;
  const y1 = 3.55;
  return (
    <group>
      <Wheels list={DT_WHEELS} d={d} />
      <Chassis from={2.9} to={-3.4} y={0.8} />
      <Cab axle={2.3} z={3.45} len={1.75} w={2.3} y0={1.0} y1={2.95} paint={cabPaint} d={d} L={L} />
      <B s={[2.45, y1 - y0, 4.95]} p={[0, (y0 + y1) / 2, -1.05]} m={paint.paint} r={0.04} />
      {([-1, 1] as const).flatMap((k) => [y0, y1].map((y) => <B key={`${k}${y}`} s={[0.06, 0.07, 4.97]} p={[k * 1.22, y, -1.05]} m={e.alu} r={0.015} />))}
      {([-1, 1] as const).flatMap((k) => [1.43, -3.53].map((z) => <B key={`${k}${z}`} s={[0.07, y1 - y0, 0.07]} p={[k * 1.22, (y0 + y1) / 2, z]} m={e.alu} r={0.015} />))}
      <mesh position={[0, (y0 + y1) / 2 - 0.03, -3.535]} rotation-y={Math.PI} material={shutter}>
        <planeGeometry args={[2.2, y1 - y0 - 0.14]} />
      </mesh>
      {([-1, 1] as const).map((k) => <Fender key={k} r={0.56} width={0.65} p={[k * 0.92, 0.45, -2.0]} from={0.35} to={Math.PI - 0.35} />)}
      <LorryRear z={-3.55} w={2.35} y={0.68} d={d} L={L} />
    </group>
  );
};

const MX_WHEELS: WheelSpec[] = [
  { z: 3.1, x: 1.0, r: 0.52, w: 0.32, steer: true },
  { z: -1.55, x: 0.95, r: 0.52, w: 0.3, dual: true },
  { z: -2.9, x: 0.95, r: 0.52, w: 0.3, dual: true },
];

function drumGeometry() {
  return cached("drum", () => {
    // Radius along the drum, from the front (closed) to the opening at the back.
    const pts: THREE.Vector2[] = [];
    const n = 24;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const r = t < 0.42 ? 0.55 + 0.68 * Math.sin((t / 0.42) * (Math.PI / 2)) : 1.23 - 0.78 * Math.pow((t - 0.42) / 0.58, 1.3);
      pts.push(new THREE.Vector2(r, -2.2 + t * 4.4));
    }
    return new THREE.LatheGeometry(pts, 48).rotateX(-Math.PI / 2);
  });
}

/** A concrete mixer: its striped drum turning, tilted up to the back, the chute under its mouth. */
const Mixer: React.FC<{ d: Drive; color: string; cab: string }> = ({ d, color, cab }) => {
  const paint = usePaint(color);
  const cabPaint = usePaint(cab);
  const e = extra();
  const L = useLights(d);
  const drumMat = useMemo(() => new THREE.MeshPhysicalMaterial({ map: drumStripes(color), roughness: 0.38, metalness: 0.15, clearcoat: 0.6, side: THREE.DoubleSide }), [color]);
  useEffect(() => () => drumMat.dispose(), [drumMat]);
  return (
    <group>
      <Wheels list={MX_WHEELS} d={d} />
      <Chassis from={3.7} to={-4.0} />
      <Cab axle={3.1} z={4.15} len={2.0} w={2.5} y0={1.15} y1={3.3} paint={cabPaint} d={d} L={L} />
      <Beacons d={d} colors={["#ff9a10", "#ff9a10"]} p={[0, 3.35, 2.9]} span={1.9} />
      {/* The drum: on a frame, turning about its own axis. */}
      <group position={[0, 2.35, -0.95]} rotation-x={0.16}>
        <group rotation-z={d.frame * 0.09}>
          <mesh geometry={drumGeometry()} material={drumMat} castShadow receiveShadow />
        </group>
      </group>
      <B s={[0.9, 1.2, 0.25]} p={[0, 1.7, 1.25]} m={paint.paint} r={0.05} />
      <B s={[0.12, 1.5, 0.12]} p={[0.7, 1.8, -3.25]} m={paint.paint} r={0.02} />
      <B s={[0.12, 1.5, 0.12]} p={[-0.7, 1.8, -3.25]} m={paint.paint} r={0.02} />
      {/* The hopper and the chute, which swings down when open. */}
      <B s={[0.9, 0.5, 0.6]} p={[0, 3.25, -3.55]} m={e.galv} r={0.05} />
      <group position={[0, 2.55, -3.75]} rotation-x={-0.4 - d.open * 0.6} rotation-y={d.open * 0.6}>
        <B s={[0.45, 0.1, 1.5]} p={[0, 0, -0.75]} m={e.galv} r={0.04} />
      </group>
      {/* Water tank behind the cab, fenders, ladder. */}
      <mesh position={[0, 1.55, 1.75]} rotation-z={Math.PI / 2} material={e.white} castShadow><cylinderGeometry args={[0.3, 0.3, 1.6, 24]} /></mesh>
      {([-1, 1] as const).map((k) => <Fender key={k} r={0.64} width={0.7} p={[k * 0.95, 0.52, -2.22]} from={0.5} to={Math.PI - 0.5} />)}
      <Tube a={[-0.95, 0.75, -3.6]} b={[-0.95, 3.0, -3.45]} r={0.025} m={e.alu} />
      <LorryRear z={-4.05} w={2.4} y={0.75} d={d} L={L} />
    </group>
  );
};

const CT_WHEELS: WheelSpec[] = [
  { z: 3.1, x: 1.0, r: 0.52, w: 0.32, steer: true },
  { z: -1.7, x: 0.95, r: 0.52, w: 0.3, dual: true },
  { z: -3.0, x: 0.95, r: 0.52, w: 0.3, dual: true },
];

/** A works lorry with a flatbed and a telescopic crane behind the cab; `open` raises the boom and sets the legs down. */
const CraneTruck: React.FC<{ d: Drive; color: string; cab: string }> = ({ d, color, cab }) => {
  const crane = usePaint(color);
  const cabPaint = usePaint(cab);
  const e = extra();
  const L = useLights(d);
  const o = d.open;
  const lift = 0.06 + o * 0.95;
  const reach = 3.6 + o * 2.2;
  const tip = new THREE.Vector3(0, Math.sin(lift) * reach, -Math.cos(lift) * reach);
  const legs = o * 1.1;
  return (
    <group>
      <Wheels list={CT_WHEELS} d={d} />
      <Chassis from={3.7} to={-4.2} />
      <Cab axle={3.1} z={4.2} len={2.0} w={2.5} y0={1.15} y1={3.25} paint={cabPaint} d={d} L={L} />
      <Beacons d={d} colors={["#ff9a10", "#ff9a10"]} p={[0, 3.3, 2.9]} span={1.9} />
      {/* Flatbed with low sides. */}
      <B s={[2.45, 0.14, 4.6]} p={[0, 1.3, -1.95]} m={e.galv} r={0.02} />
      {([-1, 1] as const).map((k) => <B key={k} s={[0.04, 0.38, 4.6]} p={[k * 1.21, 1.55, -1.95]} m={e.alu} r={0.01} />)}
      <B s={[2.45, 0.38, 0.04]} p={[0, 1.55, -4.24]} m={e.alu} r={0.01} />
      {/* The crane: base and outriggers, the column, the boom and its hook. */}
      <B s={[2.3, 0.45, 0.8]} p={[0, 1.3, 1.6]} m={crane.paint} r={0.05} />
      {([-1, 1] as const).map((k) => (
        <group key={k}>
          <B s={[0.5 + legs, 0.18, 0.22]} p={[k * (1.0 + legs / 2), 1.2, 1.6]} m={crane.paint} r={0.03} />
          <B s={[0.16, 1.0, 0.16]} p={[k * (1.3 + legs), 0.75 - o * 0.2, 1.6]} m={e.galv} r={0.02} />
          <B s={[0.36, 0.05, 0.36]} p={[k * (1.3 + legs), Math.max(0.03, 0.27 - o * 0.25), 1.6]} m={e.galv} r={0.01} />
        </group>
      ))}
      <mesh position={[0, 2.1, 1.6]} material={crane.paint} castShadow><cylinderGeometry args={[0.24, 0.3, 1.3, 24]} /></mesh>
      <group position={[0, 2.75, 1.6]}>
        <group rotation-x={lift}>
          <B s={[0.34, 0.36, 3.8]} p={[0, 0, -1.8]} m={crane.paint} r={0.04} />
          <B s={[0.26, 0.28, 3.4]} p={[0, 0.01, -1.9 - (reach - 3.6)]} m={crane.paint} r={0.03} />
        </group>
        <Tube a={[0, -0.25, 0.1]} b={[0, Math.sin(lift) * 1.8 - 0.2, -Math.cos(lift) * 1.8]} r={0.07} m={e.alu} />
        {/* Hook hanging plumb from the tip. */}
        <Tube a={[0, tip.y, tip.z]} b={[0, tip.y - 0.9 - o * 0.6, tip.z]} r={0.008} m={e.chassis} />
        <B s={[0.14, 0.2, 0.08]} p={[0, tip.y - 1.0 - o * 0.6, tip.z]} m={crane.paint} r={0.02} />
      </group>
      {([-1, 1] as const).map((k) => <Fender key={k} r={0.64} width={0.7} p={[k * 0.95, 0.52, -2.35]} from={0.5} to={Math.PI - 0.5} />)}
      <LorryRear z={-4.3} w={2.4} y={0.75} d={d} L={L} />
    </group>
  );
};

// ------------------------------------------------------------------------------------- vans and services

const VAN_W = 2.0;
const VAN_ARCHES: Arch[] = [
  { z: 1.95, y: 0.36, r: 0.45 },
  { z: -1.85, y: 0.36, r: 0.45 },
];
const VAN_WHEELS: WheelSpec[] = [
  { z: 1.95, x: VAN_W / 2 - 0.16, r: 0.36, w: 0.23, steer: true, rim: "grey" },
  { z: -1.85, x: VAN_W / 2 - 0.16, r: 0.36, w: 0.23, rim: "grey" },
];
/** The van's nose: bumper, the short hood, the windshield's foot and top. */
const VAN_NOSE: Corner[] = [[2.78, 0.32, 0.1], [2.84, 0.86, 0.16], [2.15, 1.17, 0.3], [1.22, 2.42, 0.26]];

/** The front of a van: grille, lamps, windshield on the slope, door windows, mirrors. */
const VanFront: React.FC<{ d: Drive; paint: Mats; L: ReturnType<typeof useLights> }> = ({ d, paint, L }) => {
  const e = extra();
  // The windshield lies along the slope from the hood's back to the roof's front.
  const [z0, y0] = [2.15, 1.17];
  const [z1, y1] = [1.22, 2.42];
  const lean = Math.atan2(z0 - z1, y1 - y0);
  const len = Math.hypot(z0 - z1, y1 - y0);
  const side = VAN_W / 2 + 0.006;
  return (
    <group>
      <group position={[0, (y0 + y1) / 2, (z0 + z1) / 2]} rotation-x={-lean}>
        <B s={[VAN_W - 0.14, len - 0.08, 0.03]} p={[0, 0, 0.05]} m={paint.black} r={0.05} shadow={false} />
        <B s={[VAN_W - 0.24, len - 0.18, 0.03]} p={[0, 0, 0.062]} m={e.glass} r={0.05} shadow={false} />
      </group>
      <B s={[VAN_W + 0.04, 0.32, 0.26]} p={[0, 0.47, 2.78]} m={paint.plastic} r={0.06} />
      <B s={[1.05, 0.26, 0.04]} p={[0, 0.78, 2.86]} m={paint.black} r={0.03} shadow={false} />
      {[0, 1, 2].map((i) => <B key={i} s={[1.0, 0.02, 0.02]} p={[0, 0.7 + i * 0.075, 2.88]} m={paint.plastic} r={0.005} shadow={false} />)}
      {([-1, 1] as const).map((k) => (
        <group key={k}>
          <B s={[0.42, 0.17, 0.12]} p={[k * 0.72, 0.9, 2.74]} m={paint.housing} r={0.04} rx={-0.35} shadow={false} />
          <B s={[0.32, 0.05, 0.02]} p={[k * 0.72, 0.93, 2.81]} m={L.head} r={0.01} rx={-0.35} shadow={false} />
          <B s={[0.09, 0.05, 0.02]} p={[k * 0.9, 0.86, 2.8]} m={L.amber} r={0.01} rx={-0.35} shadow={false} />
          <B s={[0.025, 0.62, 0.9]} p={[k * side, 1.78, 0.9]} m={e.glass} r={0.04} shadow={false} />
          <B s={[0.012, 1.1, 0.012]} p={[k * (side + 0.002), 1.0, 0.38]} m={paint.seam} r={0.004} shadow={false} />
          {d.simple ? null : (
            <group>
              <Tube a={[k * (VAN_W / 2), 1.55, 1.55]} b={[k * (VAN_W / 2 + 0.2), 1.6, 1.5]} r={0.02} m={paint.plastic} />
              <B s={[0.1, 0.34, 0.2]} p={[k * (VAN_W / 2 + 0.25), 1.68, 1.48]} m={paint.plastic} r={0.03} />
            </group>
          )}
        </group>
      ))}
      <Plate text={d.plate} p={[0, 0.45, 2.92]} />
    </group>
  );
};

/** A panel van: high roof, sliding door on the right, rear doors with small windows. */
const Van: React.FC<{ d: Drive; color: string }> = ({ d, color }) => {
  const paint = usePaint(color);
  const e = extra();
  const L = useLights(d);
  const body = slab("van", () => outline([[-2.92, 0.32, 0.1], ...VAN_NOSE, [-2.92, 2.48, 0.14]], VAN_ARCHES), VAN_W - 0.02);
  const side = VAN_W / 2 + 0.006;
  return (
    <group>
      <Wheels list={VAN_WHEELS} d={d} />
      {VAN_ARCHES.map((a, i) => <Well key={i} a={a} width={VAN_W - 0.1} bottom={0.32} />)}
      <mesh geometry={body} material={paint.paint} castShadow receiveShadow />
      <VanFront d={d} paint={paint} L={L} />
      {([-1, 1] as const).map((k) => (
        <group key={k}>
          <B s={[0.03, 0.12, 4.6]} p={[k * (side + 0.004), 0.45, 0.1]} m={paint.plastic} r={0.02} shadow={false} />
          <B s={[0.02, 1.85, 0.03]} p={[k * (side + 0.012), 1.28, -2.94]} m={L.tail} r={0.01} shadow={false} />
          <B s={[0.24, 0.9, 0.04]} p={[k * (VAN_W / 2 - 0.12), 1.2, -2.97]} m={L.tail} r={0.03} shadow={false} />
          <B s={[0.7, 0.48, 0.025]} p={[k * 0.44, 1.85, -2.97]} m={e.glass} r={0.03} shadow={false} />
        </group>
      ))}
      {/* The sliding door's seams on the right. */}
      {[0.25, -1.0].map((z) => <B key={z} s={[0.012, 1.85, 0.012]} p={[-side - 0.002, 1.3, z]} m={paint.seam} r={0.004} shadow={false} />)}
      <B s={[0.012, 1.9, 0.012]} p={[0, 1.3, -2.955]} m={paint.seam} r={0.004} shadow={false} />
      <B s={[VAN_W + 0.02, 0.22, 0.18]} p={[0, 0.45, -2.92]} m={paint.plastic} r={0.05} />
      <Plate text={d.plate} p={[0, 0.65, -2.97]} back />
    </group>
  );
};

const AMB_WHEELS: WheelSpec[] = [
  { z: 1.95, x: VAN_W / 2 - 0.16, r: 0.37, w: 0.24, steer: true, rim: "grey" },
  { z: -1.95, x: 0.85, r: 0.37, w: 0.22, dual: true, rim: "grey" },
];

/** An ambulance: a van's cab with a box behind, chequered sides in red, beacons at the four corners. */
const Ambulance: React.FC<{ d: Drive; color: string }> = ({ d, color }) => {
  const paint = usePaint(color);
  const e = extra();
  const L = useLights(d);
  const cab = slab("ambulanceCab", () => outline([[0.1, 0.32, 0.05], ...VAN_NOSE, [0.1, 2.48, 0.05]], [VAN_ARCHES[0]]), VAN_W - 0.02);
  const band = chequer("#d01b20", "#f6f6f2");
  const blue = "#1f5cff";
  const y0 = 0.78;
  const y1 = 2.92;
  const w = 2.3;
  return (
    <group>
      <Wheels list={AMB_WHEELS} d={d} />
      <Well a={VAN_ARCHES[0]} width={VAN_W - 0.1} bottom={0.32} />
      <mesh geometry={cab} material={paint.paint} castShadow receiveShadow />
      <VanFront d={d} paint={paint} L={L} />
      <B s={[w, y1 - y0, 3.3]} p={[0, (y0 + y1) / 2, -1.5]} m={paint.paint} r={0.07} />
      <Chassis from={0.2} to={-3.0} y={0.55} />
      {([-1, 1] as const).map((k) => (
        <group key={k}>
          <Fender r={0.5} width={0.6} p={[k * 0.85, 0.37, -1.95]} from={0.3} to={Math.PI - 0.3} />
          <mesh position={[k * (w / 2 + 0.004), 1.45, -1.5]} rotation-y={(k * Math.PI) / 2}>
            <planeGeometry args={[3.2, 0.32]} />
            <meshStandardMaterial map={band} roughness={0.35} metalness={0.05} />
          </mesh>
          <B s={[0.02, 0.5, 0.7]} p={[k * (w / 2 + 0.006), 2.25, -0.6]} m={e.frost} r={0.03} shadow={false} />
          <B s={[0.03, 0.25, w * 0.7]} p={[k * 0.25, 1.4, -3.17]} m={e.frost} r={0.02} ry={Math.PI / 2} shadow={false} />
          <B s={[0.22, 0.7, 0.04]} p={[k * (w / 2 - 0.13), 1.1, -3.17]} m={L.tail} r={0.03} shadow={false} />
        </group>
      ))}
      <Beacons d={d} colors={[blue, blue]} p={[0, y1 + 0.04, 0.0]} span={w - 0.25} />
      <Beacons d={d} colors={[blue, blue]} p={[0, y1 + 0.04, -3.0]} span={w - 0.25} />
      <B s={[0.012, 1.9, 0.012]} p={[0, 1.8, -3.17]} m={paint.seam} r={0.004} shadow={false} />
      <mesh position={[0, 1.05, -3.16]} rotation-y={Math.PI}>
        <planeGeometry args={[w - 0.1, 0.22]} />
        <meshStandardMaterial map={band} roughness={0.35} />
      </mesh>
      <B s={[w, 0.2, 0.2]} p={[0, 0.55, -3.15]} m={paint.plastic} r={0.05} />
      <Plate text={d.plate} p={[0, 0.72, -3.27]} back />
    </group>
  );
};

const FT_WHEELS: WheelSpec[] = [
  { z: 3.4, x: 1.0, r: 0.52, w: 0.32, steer: true },
  { z: -2.1, x: 0.95, r: 0.52, w: 0.3, dual: true },
];

/** A fire engine: crew cab, lockers with roller shutters, a ladder on the roof, a red light bar. */
const FireTruck: React.FC<{ d: Drive; color: string }> = ({ d, color }) => {
  const paint = usePaint(color);
  const e = extra();
  const L = useLights(d);
  const shutter = useMemo(() => new THREE.MeshStandardMaterial({ map: ribs(40), color: "#ffffff", metalness: 0.75, roughness: 0.3 }), []);
  useEffect(() => () => shutter.dispose(), [shutter]);
  return (
    <group>
      <Wheels list={FT_WHEELS} d={d} />
      <Chassis from={3.9} to={-4.0} />
      <Cab axle={3.4} z={4.45} len={2.9} w={2.5} y0={1.1} y1={3.25} paint={paint} d={d} L={L} crew />
      <Beacons d={d} colors={["#ff1f1f", "#ff1f1f"]} p={[0, 3.3, 3.6]} span={1.9} bar />
      <B s={[2.5, 2.2, 4.85]} p={[0, 2.15, -1.55]} m={paint.paint} r={0.08} />
      {([-1, 1] as const).map((k) => (
        <group key={k}>
          {/* Lockers with aluminium shutters, the white band. */}
          {[-0.1, -1.55, -3.0].map((z) => (
            <mesh key={z} position={[k * 1.257, 2.0, z]} rotation-y={(k * Math.PI) / 2} material={shutter}>
              <planeGeometry args={[1.3, 1.6]} />
            </mesh>
          ))}
          <B s={[0.02, 0.12, 8.0]} p={[k * 1.262, 1.12, 0.4]} m={e.white} r={0.01} shadow={false} />
          <Fender r={0.64} width={0.7} p={[k * 0.95, 0.52, -2.1]} from={0.45} to={Math.PI - 0.45} />
          <Fender r={0.62} width={0.42} p={[k * 1.0, 0.52, 3.4]} from={0.1} to={1.6} />
          {/* The ladder's rails. */}
          <B s={[0.06, 0.1, 6.6]} p={[0.15 + k * 0.28, 3.42, -0.75]} m={e.alu} r={0.01} />
          <B s={[0.25, 0.25, 0.25]} p={[k * 0.9, 3.38, -3.8]} m={e.galv} r={0.02} />
        </group>
      ))}
      {Array.from({ length: 21 }, (_, i) => -4.0 + i * 0.32).map((z) => <B key={z} s={[0.56, 0.035, 0.035]} p={[0.15, 3.42, z]} m={e.alu} r={0.008} />)}
      <B s={[1.0, 0.35, 1.1]} p={[-0.55, 3.38, 0.6]} m={e.galv} r={0.05} />
      <B s={[2.3, 1.3, 0.04]} p={[0, 1.9, -4.0]} m={e.galv} r={0.02} />
      <LorryRear z={-4.05} w={2.4} y={0.75} d={d} L={L} />
    </group>
  );
};

// -------------------------------------------------------------------------------------- cars of the fleet

/** The fleet's car bodies in the kit's measures (x from the back, y up), drawn by the real cars' builder. */
const CAR_BODIES: Record<"police" | "taxi" | "minivan" | "cityCar", Body> = {
  police: {
    length: 4.85, width: 1.86, wheel: 0.34, wheelbase: 2.8, clear: 0.19, nose: 0.66, hood: 0.9, deck: 0.98, roof: 1.46,
    screen: 0.85, roofFront: 0.15, roofBack: -1.0, rearGlass: -1.6, cabin: 1.58, cPillar: 0.22, doors: 2,
  },
  taxi: {
    length: 4.85, width: 1.86, wheel: 0.34, wheelbase: 2.8, clear: 0.19, nose: 0.66, hood: 0.9, deck: 0.98, roof: 1.46,
    screen: 0.85, roofFront: 0.15, roofBack: -1.0, rearGlass: -1.6, cabin: 1.58, cPillar: 0.22, doors: 2,
  },
  minivan: {
    length: 4.9, width: 1.9, wheel: 0.36, wheelbase: 2.95, clear: 0.2, nose: 0.75, hood: 1.0, deck: 1.05, roof: 1.74,
    screen: 1.05, roofFront: 0.25, roofBack: -2.05, rearGlass: -2.25, cabin: 1.66, cPillar: 0.12, doors: 2,
  },
  cityCar: {
    length: 3.6, width: 1.68, wheel: 0.31, wheelbase: 2.4, clear: 0.18, nose: 0.66, hood: 0.88, deck: 0.98, roof: 1.5,
    screen: 0.7, roofFront: 0.05, roofBack: -1.28, rearGlass: -1.5, cabin: 1.48, cPillar: 0.2, doors: 1,
  },
};

/** A car of the fleet: the real cars' built body, and what the service adds (light bar and door bands, the taxi sign). */
const Sedan: React.FC<{ d: Drive; kind: keyof typeof CAR_BODIES; color: string }> = ({ d, kind, color }) => {
  const scene = useLoaded(`car ${CAR_MODEL}`, () => loadCar(CAR_MODEL));
  const b = CAR_BODIES[kind];
  const e = extra();
  const blue = useLens("#1f5cff", d.beacons && flash(d.frame, 0));
  const red = useLens("#ff1f2a", d.beacons && flash(d.frame, 1));
  const taxiSign = useMemo(() => {
    const t = signText("TAXI", "#141414", "#fff6d8");
    return new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: "#ffffff", roughness: 0.3 });
  }, []);
  useEffect(() => () => taxiSign.dispose(), [taxiSign]);
  taxiSign.emissiveIntensity = d.lamps ? 1.6 : 0.45;
  if (!scene) return null;
  const roofMid = (b.roofFront + b.roofBack) / 2;
  const band = kind === "police" ? "#1d2f6b" : "#151515";
  return (
    <>
      <BuiltCar kind={`fleet-${kind}` as CarKind} b={b} scene={scene.scene} paint={color} plate={d.plate} travelled={d.travelled} steer={d.steer} braking={d.braking}
        lamps={d.lamps} lampsLevel={d.lampsLevel} pitch={0} bob={0} simple={d.simple} rims={kind === "police" ? "#1b1c22" : undefined} />
      <group rotation-y={-Math.PI / 2}>
        {kind === "police" ? (
          <>
            <group position={[roofMid, b.roof + 0.02, 0]} rotation-y={Math.PI / 2}>
              <B s={[1.15, 0.07, 0.3]} p={[0, 0.03, 0]} m={e.chassis} r={0.03} />
              <B s={[0.53, 0.08, 0.26]} p={[0.29, 0.1, 0]} m={blue} r={0.035} shadow={false} />
              <B s={[0.53, 0.08, 0.26]} p={[-0.29, 0.1, 0]} m={red} r={0.035} shadow={false} />
            </group>
            {/* A push bar on the nose. */}
            {[-0.35, 0.35].map((z) => <B key={z} s={[0.06, 0.4, 0.05]} p={[b.length / 2 + 0.16, b.clear + 0.3, z]} m={e.chassis} r={0.01} />)}
            <B s={[0.06, 0.06, 0.82]} p={[b.length / 2 + 0.17, b.clear + 0.46, 0]} m={e.chassis} r={0.01} />
          </>
        ) : null}
        {kind === "taxi" ? (
          <group position={[roofMid - 0.05, b.roof + 0.1, 0]}>
            <B s={[0.2, 0.17, 0.58]} p={[0, 0, 0]} m={e.white} r={0.04} />
            {([-1, 1] as const).map((k) => (
              <mesh key={k} position-x={k * 0.101} rotation-y={(k * Math.PI) / 2} material={taxiSign}>
                <planeGeometry args={[0.52, 0.13]} />
              </mesh>
            ))}
          </group>
        ) : null}
        {kind === "police" || kind === "taxi" ? (
          // A band along the doors, just off the body's side.
          ([-1, 1] as const).map((k) => (
            <mesh key={k} position={[0.1, b.clear + 0.42, k * (b.width / 2 + 0.003)]} rotation-y={k > 0 ? 0 : Math.PI}>
              <planeGeometry args={[2.4, kind === "police" ? 0.2 : 0.1]} />
              <meshStandardMaterial map={kind === "taxi" ? chequer("#151515", "#f2c12e") : null} color={kind === "taxi" ? "#ffffff" : band} roughness={0.35} metalness={0.1} />
            </mesh>
          ))
        ) : null}
      </group>
    </>
  );
};

// --------------------------------------------------------------------------------------- two wheels

/** A thin wheel: tyre, rim and the spokes, for the bicycle; `spokes` 0 gives the motorbike's cast rim. */
const ThinWheel: React.FC<{ r: number; tyre: number; spin: number; spokes: number; rimColor?: THREE.Material }> = ({ r, tyre, spin, spokes, rimColor }) => {
  const e = extra();
  const spokeGeo = useMemo(() => {
    if (!spokes) return null;
    const pts: number[] = [];
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * Math.PI * 2;
      const side = i % 2 ? 0.025 : -0.025;
      pts.push(side, Math.sin(a + 0.2) * 0.02, Math.cos(a + 0.2) * 0.02, 0, Math.sin(a) * (r - tyre * 1.6), Math.cos(a) * (r - tyre * 1.6));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }, [r, tyre, spokes]);
  useEffect(() => () => spokeGeo?.dispose(), [spokeGeo]);
  return (
    <group rotation-x={spin}>
      <mesh rotation-y={Math.PI / 2} material={e.tyre} castShadow>
        <torusGeometry args={[r - tyre, tyre, 12, 48]} />
      </mesh>
      <mesh rotation-y={Math.PI / 2} material={rimColor ?? e.alu}>
        <torusGeometry args={[r - tyre * 1.8, tyre * 0.35, 8, 48]} />
      </mesh>
      {spokeGeo ? (
        <lineSegments geometry={spokeGeo}>
          <lineBasicMaterial color="#c9ccd1" />
        </lineSegments>
      ) : (
        Array.from({ length: 5 }, (_, i) => (
          <mesh key={i} geometry={rbox(0.04, (r - tyre * 1.8) * 2, 0.045, 0.01)} rotation-x={(i / 5) * Math.PI} material={rimColor ?? e.rimGrey} />
        ))
      )}
      <Disc r={spokes ? 0.03 : 0.06} w={spokes ? 0.1 : 0.14} p={[0, 0, 0]} m={e.alu} seg={16} />
      {spokes ? null : <Disc r={r * 0.5} w={0.012} p={[0.06, 0, 0]} m={e.steel} seg={32} />}
    </group>
  );
};

/** Lean and stand: a two-wheeler leans into its bends, or on its stand when parked. */
const Lean: React.FC<{ d: Drive; children: React.ReactNode }> = ({ d, children }) => (
  <group rotation-z={d.parked ? -0.13 : -d.lean}>{children}</group>
);

/** A road motorbike: tank, seat, engine, the fork and headlamp that steer, exhaust on the right. */
const Motorbike: React.FC<{ d: Drive; color: string }> = ({ d, color }) => {
  const paint = usePaint(color);
  const e = extra();
  const L = useLights(d);
  const r = 0.31;
  const spin = d.travelled / r;
  const head: V3 = [0, 0.98, 0.5];
  return (
    <Lean d={d}>
      <Contact length={2.0} width={0.6} />
      {/* Rear wheel, swingarm, shock. */}
      <group position={[0, r, -0.72]}><ThinWheel r={r} tyre={0.07} spin={spin} spokes={0} /></group>
      {[-1, 1].map((k) => <Tube key={k} a={[k * 0.1, 0.42, -0.08]} b={[k * 0.1, r, -0.72]} r={0.025} m={e.chassis} />)}
      <Tube a={[0, 0.45, -0.3]} b={[0, 0.78, -0.2]} r={0.03} m={paint.chrome} />
      {/* Frame, engine and its fins, exhaust. */}
      <Tube a={head} b={[0, 0.82, -0.2]} r={0.035} m={e.chassis} />
      <Tube a={[0, 0.88, 0.45]} b={[0, 0.42, 0.12]} r={0.035} m={e.chassis} />
      <B s={[0.3, 0.36, 0.44]} p={[0, 0.5, 0.05]} m={e.chassis} r={0.05} />
      {[0, 1, 2, 3].map((i) => <B key={i} s={[0.32, 0.02, 0.22]} p={[0, 0.58 + i * 0.05, 0.2]} m={e.galv} r={0.005} />)}
      <Disc r={0.11} w={0.06} p={[0.17, 0.45, 0.02]} m={paint.chrome} />
      <Tube a={[-0.12, 0.42, 0.18]} b={[-0.18, 0.3, -0.25]} r={0.03} m={paint.chrome} />
      <mesh position={[-0.18, 0.42, -0.5]} rotation-x={-0.25} material={paint.chrome} castShadow><cylinderGeometry args={[0.065, 0.075, 0.5, 20]} /></mesh>
      {/* Tank, seat, tail with its lamp. */}
      <mesh position={[0, 0.9, 0.2]} scale={[0.18, 0.13, 0.3]} material={paint.paint} castShadow><sphereGeometry args={[1, 28, 18]} /></mesh>
      <B s={[0.27, 0.09, 0.55]} p={[0, 0.84, -0.3]} m={e.seat} r={0.04} rx={0.08} />
      <B s={[0.16, 0.1, 0.3]} p={[0, 0.88, -0.66]} m={paint.paint} r={0.04} rx={0.2} />
      <B s={[0.12, 0.04, 0.02]} p={[0, 0.88, -0.82]} m={L.tail} r={0.01} rx={0.2} shadow={false} />
      <Plate text={d.plate} p={[0, 0.66, -0.86]} back />
      {/* Fork, front wheel, bars and lamp, turning together. */}
      <group position={[0, 0, head[2]]} rotation-y={rad(d.steer)}>
        <group position-z={-head[2]}>
          <group position={[0, r, 0.72]}><ThinWheel r={r} tyre={0.06} spin={spin} spokes={0} /></group>
          {[-1, 1].map((k) => <Tube key={k} a={[k * 0.09, r, 0.72]} b={[k * 0.09, 1.0, 0.52]} r={0.022} m={paint.chrome} />)}
          <mesh position={[0, r + 0.04, 0.72]} rotation-z={Math.PI / 2} material={paint.paint}>
            <cylinderGeometry args={[r + 0.04, r + 0.04, 0.13, 24, 1, true, -0.2, 1.6]} />
          </mesh>
          <Tube a={[-0.36, 1.08, 0.44]} b={[0.36, 1.08, 0.44]} r={0.014} m={e.chassis} />
          {[-1, 1].map((k) => <Tube key={`g${k}`} a={[k * 0.28, 1.08, 0.44]} b={[k * 0.38, 1.08, 0.44]} r={0.02} m={e.seat} />)}
          <Disc r={0.095} w={0.12} p={[0, 0.92, 0.62]} m={e.chassis} />
          <mesh position={[0, 0.92, 0.68]} rotation-x={Math.PI / 2} material={L.head}><cylinderGeometry args={[0.075, 0.075, 0.02, 24]} /></mesh>
          {d.simple ? null : [-1, 1].map((k) => <Tube key={`m${k}`} a={[k * 0.25, 1.08, 0.44]} b={[k * 0.3, 1.25, 0.4]} r={0.008} m={e.chassis} />)}
        </group>
      </group>
      {d.parked ? <Tube a={[0.12, 0.42, -0.05]} b={[0.25, 0.02, -0.12]} r={0.015} m={e.chassis} /> : null}
    </Lean>
  );
};

/** A town bicycle: diamond frame, spoked wheels, a saddle, pedals that turn with the wheels. */
const Bicycle: React.FC<{ d: Drive; color: string }> = ({ d, color }) => {
  const paint = usePaint(color);
  const e = extra();
  const r = 0.34;
  const spin = d.travelled / r;
  const crank = spin / 2.6;
  const R: V3 = [0, r, -0.52];
  const BB: V3 = [0, 0.29, -0.05];
  const S: V3 = [0, 0.84, -0.2];
  const H: V3 = [0, 0.86, 0.38];
  const Hb: V3 = [0, 0.72, 0.42];
  return (
    <Lean d={d}>
      <group position={R}><ThinWheel r={r} tyre={0.018} spin={spin} spokes={28} /></group>
      {[-1, 1].map((k) => (
        <group key={k}>
          <Tube a={[k * 0.05, R[1], R[2]]} b={[k * 0.03, BB[1], BB[2]]} r={0.011} m={paint.paint} />
          <Tube a={[k * 0.05, R[1], R[2]]} b={[k * 0.02, S[1] - 0.02, S[2]]} r={0.01} m={paint.paint} />
        </group>
      ))}
      <Tube a={BB} b={S} r={0.016} m={paint.paint} />
      <Tube a={S} b={H} r={0.016} m={paint.paint} />
      <Tube a={BB} b={Hb} r={0.019} m={paint.paint} />
      <Tube a={[0, S[1], S[2]]} b={[0, 0.98, -0.25]} r={0.012} m={e.alu} />
      <B s={[0.15, 0.05, 0.27]} p={[0, 1.0, -0.26]} m={e.seat} r={0.025} />
      {/* Crank, chainring and pedals. */}
      <group position={BB} rotation-x={crank}>
        <Disc r={0.1} w={0.01} p={[-0.07, 0, 0]} m={e.galv} seg={32} />
        {[-1, 1].map((k) => (
          <group key={k} rotation-x={k > 0 ? 0 : Math.PI}>
            <B s={[0.015, 0.17, 0.025]} p={[k * 0.085, -0.085, 0]} m={e.alu} r={0.005} />
            <group position={[k * 0.13, -0.17, 0]} rotation-x={-crank * (k > 0 ? 1 : -1)}>
              <B s={[0.09, 0.02, 0.06]} p={[0, 0, 0]} m={e.chassis} r={0.005} />
            </group>
          </group>
        ))}
      </group>
      <Tube a={[-0.07, BB[1] + 0.1, BB[2]]} b={[-0.07, R[1] + 0.03, R[2]]} r={0.004} m={e.chassis} />
      <Tube a={[-0.07, BB[1] - 0.1, BB[2]]} b={[-0.07, R[1] - 0.03, R[2]]} r={0.004} m={e.chassis} />
      {/* Fork, front wheel and bars, steering. */}
      <group position-z={0.4} rotation-y={rad(d.steer)}>
        <group position-z={-0.4}>
          <group position={[0, r, 0.52]}><ThinWheel r={r} tyre={0.018} spin={spin} spokes={28} /></group>
          {[-1, 1].map((k) => <Tube key={k} a={[k * 0.04, r, 0.52]} b={[k * 0.02, Hb[1], Hb[2]]} r={0.011} m={paint.paint} />)}
          <Tube a={Hb} b={[0, 1.0, 0.36]} r={0.014} m={e.alu} />
          <Tube a={[-0.26, 1.0, 0.33]} b={[0.26, 1.0, 0.33]} r={0.011} m={e.alu} />
          {[-1, 1].map((k) => <Tube key={`g${k}`} a={[k * 0.18, 1.0, 0.33]} b={[k * 0.28, 1.0, 0.33]} r={0.017} m={e.seat} />)}
        </group>
      </group>
      {d.parked ? <Tube a={[0.04, 0.3, -0.12]} b={[0.16, 0.01, -0.22]} r={0.008} m={e.alu} /> : null}
    </Lean>
  );
};

/** A step-through scooter: rounded rear cowl, leg shield, floorboard, small wheels, round headlamp. */
const Scooter: React.FC<{ d: Drive; color: string }> = ({ d, color }) => {
  const paint = usePaint(color);
  const e = extra();
  const L = useLights(d);
  const r = 0.23;
  const spin = d.travelled / r;
  return (
    <Lean d={d}>
      <Contact length={1.7} width={0.55} />
      <group position={[0, r, -0.6]}><ThinWheel r={r} tyre={0.06} spin={spin} spokes={0} rimColor={e.rimSteel} /></group>
      <mesh position={[0, 0.55, -0.42]} scale={[0.3, 0.27, 0.48]} material={paint.paint} castShadow><sphereGeometry args={[1, 32, 20]} /></mesh>
      <B s={[0.28, 0.11, 0.66]} p={[0, 0.84, -0.32]} m={e.seat} r={0.05} />
      <B s={[0.36, 0.06, 0.55]} p={[0, 0.3, 0.15]} m={e.mat} r={0.02} />
      <B s={[0.3, 0.14, 0.7]} p={[0, 0.3, 0.1]} m={paint.paint} r={0.05} />
      <B s={[0.44, 0.78, 0.07]} p={[0, 0.66, 0.46]} m={paint.paint} r={0.08} rx={-0.22} />
      <B s={[0.1, 0.04, 0.02]} p={[0, 0.78, -0.9]} m={L.tail} r={0.01} shadow={false} />
      <B s={[0.24, 0.05, 0.08]} p={[0, 0.66, -0.88]} m={paint.chrome} r={0.02} />
      <Plate text={d.plate} p={[0, 0.5, -0.9]} back />
      <group position-z={0.5} rotation-y={rad(d.steer)}>
        <group position-z={-0.5}>
          <group position={[0, r, 0.62]}><ThinWheel r={r} tyre={0.06} spin={spin} spokes={0} rimColor={e.rimSteel} /></group>
          <mesh position={[0, r + 0.05, 0.62]} scale={[0.16, 0.2, 0.3]} material={paint.paint} castShadow><sphereGeometry args={[1, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2]} /></mesh>
          <Tube a={[0, r + 0.15, 0.6]} b={[0, 1.0, 0.5]} r={0.03} m={e.chassis} />
          <B s={[0.5, 0.12, 0.18]} p={[0, 1.04, 0.5]} m={paint.paint} r={0.05} />
          {[-1, 1].map((k) => <Tube key={k} a={[k * 0.25, 1.04, 0.5]} b={[k * 0.33, 1.04, 0.5]} r={0.018} m={e.seat} />)}
          <Disc r={0.08} w={0.1} p={[0, 1.04, 0.6]} m={paint.chrome} />
          <mesh position={[0, 1.04, 0.64]} rotation-x={Math.PI / 2} material={L.head}><cylinderGeometry args={[0.065, 0.065, 0.02, 24]} /></mesh>
          {d.simple ? null : [-1, 1].map((k) => <Tube key={`m${k}`} a={[k * 0.2, 1.08, 0.5]} b={[k * 0.26, 1.28, 0.48]} r={0.008} m={paint.chrome} />)}
        </group>
      </group>
      {d.parked ? <Tube a={[0.1, 0.3, -0.25]} b={[0.22, 0.02, -0.3]} r={0.012} m={e.chassis} /> : null}
    </Lean>
  );
};

// ------------------------------------------------------------------------------------------------ tractor

/** A farm tractor's tyre with its lugs: the lugs turn with it, so one sees it roll. */
const LugWheel: React.FC<{ r: number; w: number; spin: number; rim: THREE.Material }> = ({ r, w, spin, rim }) => {
  const e = extra();
  const lugs = Math.round(r * 30);
  return (
    <group>
      <mesh geometry={tyreGeometry(r - 0.04, w, r * 0.55)} material={e.tyre} castShadow receiveShadow />
      <group rotation-x={spin}>
        {Array.from({ length: lugs }, (_, i) => {
          const a = (i / lugs) * Math.PI * 2;
          return [-1, 1].map((k) => (
            <mesh key={`${i}${k}`} geometry={rbox(w * 0.5, 0.06, 0.07, 0.015)} position={[k * w * 0.24, Math.sin(a) * (r - 0.03), Math.cos(a) * (r - 0.03)]}
              rotation={[-a + Math.PI / 2, k * 0.5, 0]} material={e.tyre} castShadow />
          ));
        })}
        <Disc r={r * 0.55} w={w * 0.7} p={[0, 0, 0]} m={rim} seg={32} />
        <Disc r={r * 0.25} r2={r * 0.3} w={0.12} p={[w / 2 - 0.05, 0, 0]} m={rim} seg={24} />
        {Array.from({ length: 8 }, (_, i) => {
          const a = (i / 8) * Math.PI * 2;
          return <Disc key={i} r={0.02} w={0.04} p={[w / 2 + 0.01, Math.sin(a) * r * 0.2, Math.cos(a) * r * 0.2]} m={e.galv} seg={6} />;
        })}
      </group>
    </group>
  );
};

/** A farm tractor: big lugged rear wheels, a narrow hood, a glass cab, the exhaust stack. */
const Tractor: React.FC<{ d: Drive; color: string }> = ({ d, color }) => {
  const paint = usePaint(color);
  const e = extra();
  const L = useLights(d);
  const amber = useLens("#ff9a10", d.beacons && flash(d.frame, 0));
  const rimM = useMemo(() => new THREE.MeshStandardMaterial({ color: "#c9c3b4", metalness: 0.4, roughness: 0.4 }), []);
  useEffect(() => () => rimM.dispose(), [rimM]);
  const rear = { r: 0.82, w: 0.46, z: -0.9, x: 0.92 };
  const front = { r: 0.5, w: 0.3, z: 1.6, x: 0.78 };
  const glassM = materials(color).glass;
  return (
    <group>
      {([-1, 1] as const).map((k) => (
        <group key={k}>
          <group position={[k * rear.x, rear.r, rear.z]} rotation-y={k > 0 ? 0 : Math.PI}>
            <LugWheel r={rear.r} w={rear.w} spin={(k > 0 ? 1 : -1) * (d.travelled / rear.r)} rim={rimM} />
          </group>
          <group position={[k * front.x, front.r, front.z]} rotation-y={rad(d.steer)}>
            <group rotation-y={k > 0 ? 0 : Math.PI}>
              <LugWheel r={front.r} w={front.w} spin={(k > 0 ? 1 : -1) * (d.travelled / front.r)} rim={rimM} />
            </group>
          </group>
          <Fender r={rear.r + 0.1} width={rear.w + 0.14} p={[k * rear.x, rear.r, rear.z]} m={paint.paint} from={0.2} to={Math.PI - 0.6} />
          <Fender r={front.r + 0.08} width={front.w + 0.08} p={[k * front.x, front.r + 0.02, front.z]} m={paint.paint} from={0.5} to={Math.PI - 0.7} />
        </group>
      ))}
      {/* Engine, hood with its grille and lamps, front weights. */}
      <B s={[0.6, 0.5, 2.2]} p={[0, 0.8, 0.7]} m={e.chassis} r={0.05} />
      <B s={[0.8, 0.72, 2.05]} p={[0, 1.33, 1.05]} m={paint.paint} r={0.12} />
      <B s={[0.68, 0.55, 0.04]} p={[0, 1.3, 2.08]} m={paint.black} r={0.04} shadow={false} />
      {[0, 1, 2, 3, 4].map((i) => <B key={i} s={[0.62, 0.02, 0.02]} p={[0, 1.1 + i * 0.1, 2.1]} m={paint.plastic} r={0.005} shadow={false} />)}
      {([-1, 1] as const).map((k) => (
        <group key={k}>
          <B s={[0.16, 0.1, 0.04]} p={[k * 0.28, 1.6, 2.06]} m={L.head} r={0.02} shadow={false} />
          <B s={[0.1, 0.1, 0.04]} p={[k * 0.75, 2.72, -1.65]} m={L.tail} r={0.02} shadow={false} />
        </group>
      ))}
      {[0, 1, 2, 3].map((i) => <B key={i} s={[0.95, 0.12, 0.2]} p={[0, 0.72 + i * 0.13, 2.25]} m={e.chassis} r={0.02} />)}
      {/* The cab: floor, four posts, glass all round, roof, the seat and wheel inside. */}
      <B s={[1.35, 0.2, 1.5]} p={[0, 1.35, -0.85]} m={e.chassis} r={0.03} />
      {([-1, 1] as const).flatMap((k) => [-0.12, -1.58].map((z) => <B key={`${k}${z}`} s={[0.06, 1.35, 0.06]} p={[k * 0.66, 2.1, z]} m={e.chassis} r={0.015} />))}
      {([-1, 1] as const).map((k) => <B key={k} s={[0.02, 1.25, 1.42]} p={[k * 0.66, 2.1, -0.85]} m={glassM} r={0.02} shadow={false} />)}
      <B s={[1.28, 1.25, 0.02]} p={[0, 2.1, -0.12]} m={glassM} r={0.02} shadow={false} />
      <B s={[1.28, 1.25, 0.02]} p={[0, 2.1, -1.58]} m={glassM} r={0.02} shadow={false} />
      <B s={[1.5, 0.12, 1.7]} p={[0, 2.82, -0.85]} m={paint.paint} r={0.05} />
      <B s={[0.45, 0.5, 0.12]} p={[0, 1.8, -1.15]} m={e.seat} r={0.04} />
      <B s={[0.45, 0.1, 0.45]} p={[0, 1.6, -0.95]} m={e.seat} r={0.03} />
      <mesh position={[0, 1.95, -0.4]} rotation-x={-0.8} material={e.seat}><torusGeometry args={[0.18, 0.02, 8, 24]} /></mesh>
      <mesh position={[0, 2.93, -0.85]} material={amber}><cylinderGeometry args={[0.07, 0.08, 0.14, 18]} /></mesh>
      {/* Exhaust stack. */}
      <Tube a={[0.32, 1.6, 0.25]} b={[0.32, 2.9, 0.25]} r={0.05} m={e.chassis} />
      {/* Linkage at the back. */}
      {[-1, 1].map((k) => <Tube key={k} a={[k * 0.3, 0.7, -1.4]} b={[k * 0.35, 0.55, -2.05]} r={0.04} m={e.chassis} />)}
      <B s={[0.35, 0.15, 0.2]} p={[0, 0.9, -1.65]} m={e.chassis} r={0.02} />
    </group>
  );
};

// ------------------------------------------------------------------------------------------------- models

/**
 * A kind drawn from a model the project keeps (glTF): taken out of its pack, turned to look at +z, its wheels
 * put on pivots (found by name, or cut out of a body made in one piece), its lamps lit, its logos hidden. Until
 * the file is in the project the built body stands in.
 */
export type FleetModel = {
  src: string;
  /** The vehicle's node, when the file holds several (a pack). */
  node?: string;
  /** A node of the pack lying along z: the vehicle takes its turn, so a showroom's layout doesn't matter. */
  align?: string;
  /** Metres along its longest side; by default its own size. */
  length?: number;
  /** Degrees it is turned inside so its front looks at +z. */
  front?: number;
  /** Names of the wheel nodes, and of those that steer. */
  wheels?: RegExp;
  steer?: RegExp;
  /** The wheels are part of the body: cut them out round each axle (found where the body touches the ground, or given). */
  cutWheels?: boolean | readonly { z: number; r: number }[];
  /** Only these materials are cut into wheels (a two-wheeler's tyres and rims, not the fender hugging them). */
  cutOnly?: RegExp;
  /** Materials of the lamps' lenses: lit from their own picture with the headlights and brakes. */
  lamps?: RegExp;
  /** Lamps of the model that flash in turns as beacons: a lens over each, metres from its middle on the ground. */
  flashers?: readonly { p: V3; size: V3; color: string; phase: 0 | 1 }[];
  /** The moving parts of a model, found by their names: the mixer's drum and chute, the crane's boom. */
  rig?: "mixer" | "crane";
  /** Beacons to flash on the model, metres from its middle on the ground. */
  beacons?: { p: V3; span: number; colors: readonly [string, string]; bar?: boolean }[];
  /** Materials repainted with the vehicle's colour. */
  paint?: RegExp;
  /** Meshes or materials hidden (real logos, makers' badges). */
  hide?: RegExp;
};

const PACK = "media/civil_service_pack/scene.gltf";
const pack = (node: string, extra: Partial<FleetModel> = {}): FleetModel => ({ src: PACK, node, align: "citybus", cutWheels: true, lamps: /optics/i, ...extra });
const MODELS: Partial<Record<VehicleKind, FleetModel>> = {
  bus: pack("citybus"),
  schoolBus: pack("school_bus", {
    flashers: [2.6, -3.84].flatMap((z) => [-1, 1].map((k, i) => ({ p: [k * 0.6, 2.27, z] as V3, size: [0.2, 0.2, 0.06] as V3, color: "#ff2020", phase: i as 0 | 1 }))),
  }),
  garbageTruck: pack("garbage_truck"),
  ambulance: pack("ambulance", {
    flashers: [
      // The box's front row, its sides' front corners and its back row.
      ...[-0.89, -0.59, 0.59, 0.89].map((x, i) => ({ p: [x, 2.25, 0.9] as V3, size: [0.2, 0.13, 0.05] as V3, color: "#ff2a2a", phase: (i % 2) as 0 | 1 })),
      ...[-1, 1].map((k, i) => ({ p: [k * 1.3, 2.25, 0.6] as V3, size: [0.05, 0.13, 0.22] as V3, color: "#ff2a2a", phase: i as 0 | 1 })),
      ...[-0.92, -0.58, 0.58, 0.92].map((x, i) => ({ p: [x, 2.3, -3.18] as V3, size: [0.2, 0.13, 0.05] as V3, color: "#ff2a2a", phase: ((i + 1) % 2) as 0 | 1 })),
    ],
  }),
  fireTruck: pack("fire_truck", {
    flashers: [
      ...[-1, 1].map((k, i) => ({ p: [k * 0.27, 2.36, 3.18] as V3, size: [0.5, 0.1, 0.16] as V3, color: "#ff2020", phase: i as 0 | 1 })),
      ...[-1, 1].map((k, i) => ({ p: [k * 0.86, 2.17, -3.93] as V3, size: [0.2, 0.12, 0.06] as V3, color: "#ff2020", phase: i as 0 | 1 })),
    ],
  }),
  police: pack("police_sedan", {
    flashers: [-1, 1].map((k, i) => ({ p: [k * 0.27, 1.53, -0.29] as V3, size: [0.48, 0.09, 0.22] as V3, color: i ? "#ff1f2a" : "#2a5cff", phase: i as 0 | 1 })),
  }),
  taxi: pack("taxi"),
  van: pack("postvan"),
  semi: { src: "media/truck_tractor/scene.gltf", front: 49.7, length: 6.3, hide: /^(Light|Camera)$|wordmark/i, cutWheels: true, lamps: /lampa/i },
  deliveryTruck: { src: "media/box_truck/scene.gltf", length: 7, cutWheels: true },
  mixer: { src: "media/mixer_truck/scene.gltf", rig: "mixer", wheels: /^(left|right)_(front|middle|rear)_wheel(_\d)?$/, steer: /front/, lamps: /headlights|rearlights/i },
  craneTruck: { src: "media/mobile_crane/scene.gltf", rig: "crane", wheels: /^(left|right)_(front|rear)_wheel_\d(_\d)?$/, steer: /front/, lamps: /^lamps/i },
  cityCar: { src: "media/compact_hatchback/scene.gltf", front: -90, hide: /TILES|Concrete/i, wheels: /^node_((front|rear)_(left|right)_wheel|rim)/, lamps: /bulbs/i },
  motorbike: { src: "media/motorcycle/scene.gltf", length: 2.15, cutWheels: true, cutOnly: /Pneu|metal_claro/, lamps: /farol|luzes/i },
  bicycle: { src: "media/bicycle/scene.gltf", front: -90, wheels: /^bicycle_(wheel|needles)_(forward|back)$/, steer: /forward/ },
  scooter: { src: "media/scooter/scene.gltf", front: 180, length: 1.8, hide: /^Cylinder/, cutWheels: true, cutOnly: /RUBBER_A/, lamps: /EMISSIVE/ },
  // Its two axles measured: a tractor's front wheels are far smaller than its rear ones.
  tractor: { src: "media/tractor_02/scene.gltf", front: 90, length: 4.8, hide: /^Object_(2|5|9|13|16|22|23)$/, cutWheels: [{ z: 1.43, r: 0.74 }, { z: -1.41, r: 0.99 }] },
};

const modelLoads = new Map<string, Promise<{ scene: THREE.Group | null }>>();
/** The model, or `scene: null` when the project hasn't got its file (the built body stands in). */
function loadModel(src: string) {
  let p = modelLoads.get(src);
  if (!p) {
    p = new GLTFLoader()
      .loadAsync(kitMedia(src))
      .then(async (g) => {
        await specularGlossiness(g);
        return { scene: g.scene };
      })
      .catch(() => ({ scene: null }));
    modelLoads.set(src, p);
  }
  return p;
}

/**
 * Materials made the old specular-glossiness way, which three.js no longer reads: they would come out white.
 * Their diffuse picture and colour are put back as a plain rough material.
 */
async function specularGlossiness(g: GLTF) {
  const done = new Set<THREE.Material>();
  const jobs: Promise<unknown>[] = [];
  g.scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const mat of [mesh.material].flat() as THREE.MeshStandardMaterial[]) {
      const ext = mat.userData?.gltfExtensions?.KHR_materials_pbrSpecularGlossiness as
        | { diffuseFactor?: number[]; diffuseTexture?: { index: number }; glossinessFactor?: number }
        | undefined;
      if (!ext || done.has(mat)) continue;
      done.add(mat);
      const f = ext.diffuseFactor ?? [1, 1, 1, 1];
      mat.color.setRGB(f[0], f[1], f[2], THREE.LinearSRGBColorSpace);
      if (f[3] < 1) {
        mat.opacity = f[3];
        mat.transparent = true;
      }
      mat.metalness = 0;
      mat.roughness = clamp(1 - (ext.glossinessFactor ?? 0.5), 0.05, 1);
      if (ext.diffuseTexture)
        jobs.push(
          g.parser.getDependency("texture", ext.diffuseTexture.index).then((t: THREE.Texture) => {
            t.colorSpace = THREE.SRGBColorSpace;
            mat.map = t;
            mat.needsUpdate = true;
          }),
        );
    }
  });
  await Promise.all(jobs);
}

type LampUniforms = { uHead: { value: number }; uTail: { value: number }; uCenter: { value: THREE.Vector3 }; uForward: { value: THREE.Vector3 } };
type ModelRig = {
  holder: THREE.Group;
  spin: { o: THREE.Object3D; r: number }[];
  steer: THREE.Object3D[];
  lamps: LampUniforms[];
  size: THREE.Vector3;
  /** What moves with the frame and `open`: a drum turning, a boom rising. */
  moves: ((frame: number, open: number) => void)[];
  /** Points that follow a moving part, for what the kit draws beside the model (a crane's hook cable). */
  points: Record<string, () => THREE.Vector3>;
};

/**
 * A lamp lens lit from its own picture, the front half with the headlights and the back half with the tail and
 * brake lights: the lenses of a model are often one material for all.
 */
function splitLamp(mat: THREE.MeshStandardMaterial): LampUniforms {
  const u: LampUniforms = { uHead: { value: 0.12 }, uTail: { value: 0.12 }, uCenter: { value: new THREE.Vector3() }, uForward: { value: new THREE.Vector3(0, 0, 1) } };
  mat.emissiveIntensity = 1;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLampWorld;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvLampWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLampWorld;\nuniform float uHead;\nuniform float uTail;\nuniform vec3 uCenter;\nuniform vec3 uForward;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance *= dot(vLampWorld - uCenter, uForward) > 0.0 ? uHead : uTail;");
  };
  mat.customProgramCacheKey = () => "fleet-lamp";
  return u;
}

/** The vehicle alone: its node out of the pack, its ancestors' transform kept, its own turn swapped for `align`'s. */
function takeOut(scene: THREE.Group, m: FleetModel): THREE.Object3D | null {
  if (!m.node) return scene.clone(true);
  scene.updateMatrixWorld(true);
  const src = scene.getObjectByName(m.node);
  if (!src) return null;
  const like = m.align ? scene.getObjectByName(m.align) : null;
  const wrap = new THREE.Group();
  src.parent?.matrixWorld.decompose(wrap.position, wrap.quaternion, wrap.scale);
  const v = src.clone(true);
  v.position.set(0, 0, 0);
  if (like) v.quaternion.copy(like.quaternion);
  wrap.add(v);
  const out = new THREE.Group();
  out.add(wrap);
  return out;
}

function rigFleetModel(scene: THREE.Group, m: FleetModel, color?: string): ModelRig | null {
  const model = takeOut(scene, m);
  if (!model) return null;
  const repainted = new Map<THREE.Material, THREE.Material>();
  const lamps: LampUniforms[] = [];
  const lampMeshes: THREE.Mesh[] = [];
  const hidden: THREE.Object3D[] = [];
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (m.hide && (m.hide.test(o.name) || (mesh.isMesh && [mesh.material].flat().some((x) => m.hide!.test(x.name))))) {
      hidden.push(o);
      return;
    }
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const swap = (mat: THREE.Material) => {
      const paint = color && m.paint?.test(mat.name);
      const lamp = m.lamps?.test(mat.name);
      // A body or a decal blended like glass is drawn in a wrong order and shows what is behind it: only
      // glass stays see-through, the rest is cut out where its picture is clear.
      const cutout = mat.transparent && !/glass/i.test(mat.name);
      if (!paint && !lamp && !cutout) return mat;
      let c = repainted.get(mat) as THREE.MeshStandardMaterial | undefined;
      if (!c) {
        c = (mat as THREE.MeshStandardMaterial).clone();
        if (cutout) {
          c.transparent = false;
          c.alphaTest = 0.5;
          c.depthWrite = true;
        }
        if (paint) {
          c.color.set(color!);
          c.map = null;
        }
        if (lamp) {
          c.emissiveMap = c.map;
          c.emissive.set("#ffffff");
          lamps.push(splitLamp(c));
        }
        repainted.set(mat, c);
      }
      return c;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
    if (m.lamps && [mesh.material].flat().some((x) => m.lamps!.test(x.name))) lampMeshes.push(mesh);
  });
  for (const o of hidden) o.removeFromParent();
  model.rotation.y = rad(m.front ?? 0);
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model, true);
  const size = box.getSize(new THREE.Vector3());
  model.position.set(-(box.min.x + size.x / 2), -box.min.y, -(box.min.z + size.z / 2));
  const holder = new THREE.Group();
  holder.add(model);
  const k = m.length ? m.length / Math.max(size.x, size.z) : 1;
  holder.scale.setScalar(k);
  holder.updateMatrixWorld(true);
  const spin: ModelRig["spin"] = [];
  const steer: THREE.Object3D[] = [];
  if (m.wheels) {
    const found: THREE.Object3D[] = [];
    model.traverse((o) => {
      if (m.wheels!.test(o.name) && !found.some((f) => isInside(o, f))) found.push(o);
    });
    for (const w of found) {
      const b = new THREE.Box3().setFromObject(w, true);
      const centre = holder.worldToLocal(b.getCenter(new THREE.Vector3()));
      const pivot = new THREE.Group();
      pivot.position.copy(centre);
      holder.add(pivot);
      pivot.updateMatrixWorld(true);
      const roll = new THREE.Group();
      pivot.add(roll);
      roll.updateMatrixWorld(true);
      roll.attach(w);
      spin.push({ o: roll, r: b.getSize(new THREE.Vector3()).y / 2 || 0.4 });
      // Without names for them, the wheels of the front half steer.
      if (m.steer ? m.steer.test(w.name) : centre.z > 0) steer.push(pivot);
    }
  }
  if (m.cutWheels) cutWheels(holder, model, m.cutWheels, spin, steer, m.cutOnly);
  // Where the vehicle is and which way it looks, read just before its lenses are drawn.
  const centre = new THREE.Vector3();
  const forward = new THREE.Vector3();
  for (const mesh of lampMeshes)
    mesh.onBeforeRender = () => {
      centre.setFromMatrixPosition(holder.matrixWorld);
      forward.setFromMatrixColumn(holder.matrixWorld, 2).normalize();
      for (const u of lamps) {
        u.uCenter.value.copy(centre);
        u.uForward.value.copy(forward);
      }
    };
  const moves: ModelRig["moves"] = [];
  const points: ModelRig["points"] = {};
  if (m.rig === "mixer") rigMixer(holder, moves);
  if (m.rig === "crane") rigCrane(holder, moves, points);
  return { holder, spin, steer, lamps, size: size.multiplyScalar(k), moves, points };
}

type Cut = { z: number; r: number; side: 1 | -1; x0: number; x1: number; both?: boolean };

/**
 * Wheels made in one piece with the body: the axles are where the body touches the ground, a wheel's radius is
 * half the height its tyre reaches over that point, and every triangle inside that circle (on the tyre's side,
 * between its inner and outer face) is moved onto a pivot of its own that rolls and, on the front axle, steers.
 */
function cutWheels(holder: THREE.Group, model: THREE.Object3D, given: true | readonly { z: number; r: number }[], spin: ModelRig["spin"], steer: THREE.Object3D[], only?: RegExp) {
  holder.updateMatrixWorld(true);
  const toHolder = new THREE.Matrix4().copy(holder.matrixWorld).invert();
  const meshes: { mesh: THREE.Mesh; m: THREE.Matrix4; pos: THREE.BufferAttribute }[] = [];
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.visible) return;
    if (only && ![mesh.material].flat().some((x) => only.test(x.name))) return;
    // In metres: holder space scaled back by its own scale.
    const m = new THREE.Matrix4().multiplyMatrices(toHolder, mesh.matrixWorld).premultiply(new THREE.Matrix4().makeScale(holder.scale.x, holder.scale.y, holder.scale.z));
    meshes.push({ mesh, m, pos: mesh.geometry.attributes.position as THREE.BufferAttribute });
  });
  const v = new THREE.Vector3();
  const pts: number[] = [];
  for (const { m, pos } of meshes) for (let i = 0; i < pos.count; i++) pts.push(...v.fromBufferAttribute(pos, i).applyMatrix4(m).toArray());
  const n = pts.length / 3;
  const cuts: Cut[] = [];
  const near = (z: number, side: 1 | -1) => {
    // The tyre's width, from the points where it touches the ground.
    let x0 = Infinity;
    let x1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const x = pts[i * 3] * side;
      if (pts[i * 3 + 1] < 0.04 && x > 0 && Math.abs(pts[i * 3 + 2] - z) < 0.3) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
      }
    }
    return x0 <= x1 ? [x0, x1] : null;
  };
  let axles: { z: number; r: number }[];
  if (given === true) {
    const zs: number[] = [];
    for (let i = 0; i < n; i++) if (pts[i * 3 + 1] < 0.04) zs.push(pts[i * 3 + 2]);
    zs.sort((a, b) => a - b);
    const groups: number[][] = [];
    for (const z of zs) {
      const g = groups[groups.length - 1];
      if (g && z - g[g.length - 1] < 0.35) g.push(z);
      else groups.push([z]);
    }
    // Each axle where the body touches the ground; one radius for all, the circle standing on the ground
    // that most tread points lie on (the arches over the wheels are circles too, but they don't touch it).
    const found = groups.map((g) => {
      const z = (g[0] + g[g.length - 1]) / 2;
      const side = near(z, 1) ?? near(z, -1);
      const ring: [number, number][] = [];
      if (side) for (let i = 0; i < n; i++) {
        const x = Math.abs(pts[i * 3]);
        const dz = pts[i * 3 + 2] - z;
        if (x >= side[0] - 0.02 && x <= side[1] + 0.02 && Math.abs(dz) < 1.2 && pts[i * 3 + 1] < 1.8) ring.push([pts[i * 3 + 1], dz]);
      }
      return { z, ring };
    });
    let best = { count: 0, r: 0.4 };
    for (let r = 0.22; r < 0.95; r += 0.005) {
      let count = 0;
      for (const f of found) for (const [y, dz] of f.ring) if (Math.abs(Math.hypot(y - r, dz) - r) < 0.012) count++;
      if (count > best.count) best = { count, r };
    }
    // A tractor's wheels differ: an axle whose own best circle fits far better than the shared one keeps its own.
    const fits = (f: (typeof found)[number], r: number) => f.ring.filter(([y, dz]) => Math.abs(Math.hypot(y - r, dz) - r) < 0.012).length;
    axles = found.map((f) => {
      let own = { count: 0, r: best.r };
      for (let r = 0.22; r < 0.95; r += 0.005) {
        const count = fits(f, r);
        if (count > own.count) own = { count, r };
      }
      return { z: f.z, r: fits(f, best.r) >= own.count * 0.6 ? best.r : own.r };
    });
  } else axles = [...given];
  for (const a of axles) {
    const r = near(a.z, 1);
    const l = near(a.z, -1);
    // A tyre on the middle line (a two-wheeler) is one wheel, not two halves.
    if (r && l && r[0] < 0.1 && l[0] < 0.1) {
      cuts.push({ z: a.z, r: a.r, side: 1, x0: 0, x1: Math.max(r[1], l[1]) + 0.08, both: true });
      continue;
    }
    for (const [side, w] of [[1, r], [-1, l]] as const) if (w) cuts.push({ z: a.z, r: a.r, side, x0: w[0] - 0.08, x1: w[1] + 0.08 });
  }
  if (!cuts.length) return;
  const front = Math.max(...cuts.map((c) => c.z));
  const pivots = cuts.map((c) => {
    const pivot = new THREE.Group();
    pivot.position.set(c.both ? 0 : (c.side * (c.x0 + c.x1)) / 2 / holder.scale.x, c.r / holder.scale.x, c.z / holder.scale.x);
    holder.add(pivot);
    const roll = new THREE.Group();
    pivot.add(roll);
    spin.push({ o: roll, r: c.r });
    if (c.z === front && axles.length > 1) steer.push(pivot);
    return roll;
  });
  holder.updateMatrixWorld(true);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (const { mesh, m, pos } of meshes) {
    const g = mesh.geometry;
    const index = g.index ? Array.from(g.index.array) : Array.from({ length: pos.count }, (_, i) => i);
    const keep: number[] = [];
    const taken: number[][] = cuts.map(() => []);
    for (let t = 0; t < index.length; t += 3) {
      a.fromBufferAttribute(pos, index[t]).applyMatrix4(m);
      b.fromBufferAttribute(pos, index[t + 1]).applyMatrix4(m);
      c.fromBufferAttribute(pos, index[t + 2]).applyMatrix4(m);
      // Only a triangle wholly inside the wheel goes with it: a fender's or a fork's big triangles stay on the body.
      const inside = (q: Cut, v: THREE.Vector3) => (q.both ? Math.abs(v.x) <= q.x1 : v.x * q.side >= q.x0 && v.x * q.side <= q.x1) && Math.hypot(v.y - q.r, v.z - q.z) < q.r * 1.03;
      const w = cuts.findIndex((q) => inside(q, a) && inside(q, b) && inside(q, c));
      (w < 0 ? keep : taken[w]).push(index[t], index[t + 1], index[t + 2]);
    }
    if (keep.length === index.length) continue;
    const rest = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(g.attributes)) rest.setAttribute(name, attr);
    rest.setIndex(keep);
    mesh.geometry = rest;
    taken.forEach((tri, w) => {
      if (!tri.length) return;
      const part = new THREE.BufferGeometry();
      for (const [name, attr] of Object.entries(g.attributes)) part.setAttribute(name, attr);
      part.setIndex(tri);
      const wheel = new THREE.Mesh(part, mesh.material);
      wheel.castShadow = true;
      wheel.receiveShadow = true;
      wheel.matrixAutoUpdate = false;
      wheel.matrix.copy(new THREE.Matrix4().copy(pivots[w].matrixWorld).invert().multiply(mesh.matrixWorld));
      pivots[w].add(wheel);
    });
  }
}

/** The points of a part in the holder's space. */
function pointsOf(holder: THREE.Group, o: THREE.Object3D) {
  holder.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(holder.matrixWorld).invert();
  const out: THREE.Vector3[] = [];
  o.traverse((x) => {
    const mesh = x as THREE.Mesh;
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
    const m = new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld);
    for (let i = 0; i < pos.count; i += 3) out.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m));
  });
  return out;
}

/** A part put on a pivot at `at` (holder space), keeping where it is. */
function onPivot(holder: THREE.Group, o: THREE.Object3D, at: THREE.Vector3) {
  const pivot = new THREE.Group();
  pivot.position.copy(at);
  holder.add(pivot);
  holder.updateMatrixWorld(true);
  pivot.attach(o);
  return pivot;
}

/** The longest way through a cloud of points (its main axis), and its middle. */
function mainAxis(pts: THREE.Vector3[]) {
  const c = pts.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(pts.length || 1);
  let axis = new THREE.Vector3(0.3, 0.2, 1).normalize();
  for (let it = 0; it < 30; it++) {
    const next = new THREE.Vector3();
    for (const p of pts) {
      const d = p.clone().sub(c);
      next.addScaledVector(d, d.dot(axis));
    }
    axis = next.normalize();
  }
  return { c, axis };
}

/** The mixer's drum turns about its own tilted axis, always; its chute swings out to the side when open. */
function rigMixer(holder: THREE.Group, moves: ModelRig["moves"]) {
  const drum = holder.getObjectByName("mixer");
  if (drum) {
    const { c, axis } = mainAxis(pointsOf(holder, drum));
    const pivot = onPivot(holder, drum, c);
    const q = new THREE.Quaternion();
    const start = pivot.quaternion.clone();
    moves.push((frame) => pivot.quaternion.copy(start).premultiply(q.setFromAxisAngle(axis, frame * 0.07)));
  }
  for (const name of ["unloading_chute", "unloading_chute_2"]) {
    const chute = holder.getObjectByName(name);
    if (!chute) continue;
    const pts = pointsOf(holder, chute);
    // It hangs from its highest point.
    const top = pts.reduce((a, p) => (p.y > a.y ? p : a), pts[0]);
    const pivot = onPivot(holder, chute, top);
    moves.push((_, open) => (pivot.rotation.y = open * 1.3));
  }
}

/**
 * The crane's boom rises about its back end and its sections slide out; the pistons follow it (the barrel turns on
 * its foot, the rod slides out of it) and the hook hangs plumb under the tip.
 */
function rigCrane(holder: THREE.Group, moves: ModelRig["moves"], points: ModelRig["points"]) {
  const get = (n: string) => holder.getObjectByName(n);
  const sections = ["boom_section_1", "boom_section_2", "boom_section_3", "boom_section_4"].map(get).filter(Boolean) as THREE.Object3D[];
  if (!sections.length) return;
  const base = pointsOf(holder, sections[0]);
  const { axis: along } = mainAxis(base);
  // The boom's tip is its end towards the front; its foot, the other end, low.
  if (along.z < 0) along.negate();
  const foot = base.reduce((a, p) => (p.dot(along) < a.dot(along) ? p : a), base[0]).clone();
  foot.y = Math.min(...base.filter((p) => p.distanceTo(foot) < 1.2).map((p) => p.y));
  const boom = new THREE.Group();
  boom.position.copy(foot);
  holder.add(boom);
  holder.updateMatrixWorld(true);
  const slides = sections.map((s, i) => {
    const slide = new THREE.Group();
    boom.add(slide);
    holder.updateMatrixWorld(true);
    slide.attach(s);
    return { slide, out: i * 1.6 };
  });
  for (const n of ["cable"]) get(n)?.removeFromParent();
  const hooks = ["big_hook", "small_hook"].map(get).filter(Boolean) as THREE.Object3D[];
  const hookAt = hooks.map((h) => {
    const pts = pointsOf(holder, h);
    const top = pts.reduce((a, p) => (p.y > a.y ? p : a), pts[0]).clone();
    const pivot = onPivot(holder, h, top);
    return { pivot, top, rest: top.clone() };
  });
  const tipOf = (s: THREE.Object3D) => {
    const pts = pointsOf(holder, s);
    return pts.reduce((a, p) => (p.dot(along) > a.dot(along) ? p : a), pts[0]).clone();
  };
  const tip0 = tipOf(sections[sections.length - 1]);
  const pistons = ["left_boom_piston_1", "left_boom_piston_2", "right_boom_piston_1", "right_boom_piston_2"].map(get).filter(Boolean) as THREE.Object3D[];
  const pist = pistons.map((o) => {
    const pts = pointsOf(holder, o);
    const low = pts.reduce((a, p) => (p.y < a.y ? p : a), pts[0]).clone();
    const high = pts.reduce((a, p) => (p.y > a.y ? p : a), pts[0]).clone();
    return { o, low, high, pts };
  });
  // Each side's barrel turns on the lower foot; its top meets the boom where the rod's top is.
  const sides = new Map<string, typeof pist>();
  for (const p of pist) {
    const key = p.o.name.startsWith("left") ? "l" : "r";
    sides.set(key, [...(sides.get(key) ?? []), p]);
  }
  const pistonMoves: ((r: THREE.Quaternion) => void)[] = [];
  for (const pair of sides.values()) {
    const footP = pair.reduce((a, p) => (p.low.y < a.y ? p.low : a), pair[0].low).clone();
    const topP = pair.reduce((a, p) => (p.high.y > a.y ? p.high : a), pair[0].high).clone();
    const rod = pair.reduce((a, p) => (p.high.y > a.high.y ? p : a), pair[0]);
    const barrelPivot = onPivot(holder, new THREE.Group(), footP);
    for (const p of pair) {
      const inner = new THREE.Group();
      barrelPivot.add(inner);
      holder.updateMatrixWorld(true);
      inner.attach(p.o);
      if (p === rod) inner.name = "rod";
    }
    const dir0 = topP.clone().sub(footP);
    const len0 = dir0.length();
    pistonMoves.push((r) => {
      const top = topP.clone().sub(foot).applyQuaternion(r).add(foot);
      const dir = top.clone().sub(footP);
      barrelPivot.quaternion.setFromUnitVectors(dir0.clone().normalize(), dir.clone().normalize());
      const rodGroup = barrelPivot.children.find((c) => c.name === "rod");
      if (rodGroup) rodGroup.position.copy(dir0.clone().normalize().multiplyScalar(dir.length() - len0));
    });
  }
  const side = new THREE.Vector3(1, 0, 0);
  const r = new THREE.Quaternion();
  const tip = new THREE.Vector3();
  points.tip = () => tip.clone();
  moves.push((_, open) => {
    const lift = open * 0.95;
    r.setFromAxisAngle(side, -lift);
    boom.quaternion.copy(r);
    const reach = open * 1.6;
    for (const s of slides) s.slide.position.copy(along.clone().multiplyScalar(reach * (s.out / 1.6)));
    // The tip of the last section, raised and run out.
    tip.copy(tip0).add(along.clone().multiplyScalar(reach * 3)).sub(foot).applyQuaternion(r).add(foot);
    // Resting, the hooks are fixed at the front; as the boom rises they come to hang plumb under its tip.
    const hangs = Math.min(1, open * 4);
    hookAt.forEach((h, i) => {
      const under = tip.clone().add(new THREE.Vector3(0, -1.2 - open * 1.5 - i * 0.6, 0));
      h.pivot.position.copy(h.rest.clone().lerp(under, hangs * hangs * (3 - 2 * hangs)));
    });
    for (const f of pistonMoves) f(r);
  });
}

const isInside = (o: THREE.Object3D, parent: THREE.Object3D) => {
  for (let p = o.parent; p; p = p.parent) if (p === parent) return true;
  return false;
};

const ModelVehicle: React.FC<KindProps & { model: FleetModel }> = (p) => {
  const loaded = useLoaded(`fleet ${p.model.src}`, () => loadModel(p.model.src));
  const rig = useMemo(() => (loaded?.scene ? rigFleetModel(loaded.scene, p.model, p.color) : null), [loaded, p.model, p.color]);
  if (!loaded) return null;
  if (!rig) return <Built {...p} />;
  for (const s of rig.spin) s.o.rotation.x = p.d.travelled / s.r;
  for (const s of rig.steer) s.rotation.y = rad(p.d.steer);
  for (const l of rig.lamps) {
    l.uHead.value = p.d.lamps ? 3 : 0.2;
    l.uTail.value = (p.d.lamps ? 1.6 : 0.2) + (p.d.braking ? 6 : 0);
  }
  for (const move of rig.moves) move(p.d.frame, p.d.open);
  const tip = rig.points.tip?.();
  return (
    <>
      <group rotation-z={TWO_WHEELS.includes(p.kind) ? -p.d.lean : 0}>
        <primitive object={rig.holder} />
      </group>
      {p.model.beacons?.map((b, i) => <Beacons key={i} d={p.d} colors={b.colors} p={b.p} span={b.span} bar={b.bar} />)}
      {p.model.flashers ? <Flashers d={p.d} list={p.model.flashers} /> : null}
      {tip && p.d.open > 0.02 ? <Tube a={[tip.x, tip.y, tip.z]} b={[tip.x, tip.y - 1.2 - p.d.open * 1.5, tip.z]} r={0.012} m={extra().chassis} /> : null}
      {p.kind === "semi" && p.trailer ? <ModelTrailer d={p.d} color={p.trailerColor ?? "#e4e6e9"} /> : null}
    </>
  );
};

/** A model tractor unit pulls the built trailer, turned on the kingpin like the built one's. */
const ModelTrailer: React.FC<{ d: Drive; color: string }> = ({ d, color }) => {
  const L = useLights(d);
  return (
    <group position={[0, 0, KINGPIN]} rotation-y={rad(d.hitch)}>
      <Trailer d={d} color={color} L={L} />
    </group>
  );
};

/** A model's beacons: a glowing lens over each of its lamps, taking turns. */
const Flashers: React.FC<{ d: Drive; list: NonNullable<FleetModel["flashers"]> }> = ({ d, list }) => {
  const colors = [...new Set(list.map((f) => f.color))];
  const lenses = useMemo(
    () => Object.fromEntries(colors.flatMap((c) => [0, 1].map((ph) => [`${c}|${ph}`, new THREE.MeshStandardMaterial({ color: c, emissive: c, transparent: true, roughness: 0.2 })]))),
    [colors.join()],
  );
  useEffect(() => () => Object.values(lenses).forEach((m) => m.dispose()), [lenses]);
  for (const [key, m] of Object.entries(lenses)) {
    const on = d.beacons && flash(d.frame, Number(key.split("|")[1]) as 0 | 1);
    m.emissiveIntensity = on ? 22 : 0;
    m.opacity = on ? 0.95 : 0;
    m.visible = on;
  }
  return (
    <>
      {list.map((f, i) => (
        <mesh key={i} geometry={rbox(f.size[0], f.size[1], f.size[2], Math.min(...f.size) * 0.3)} position={f.p} material={lenses[`${f.color}|${f.phase}`]} />
      ))}
    </>
  );
};
