import * as THREE from "three";
import { digitFrames, type Digit } from "./grasp";

/**
 * A finger (or the thumb) as one piece of skin: a tube along its phalanges, bent at each joint by blending
 * the two bones round it, so there is no seam and no ink line between phalanges. Its knuckles are a little
 * wider than the bones between, the pad side is fuller than the back, and the tip is round. Built in the
 * digit's own base space; `grasp.ts` uses the same bones, so what it touches is what is drawn.
 */

const AROUND = 18;
/** How far into the palm the tube starts, so its open end never shows. */
const INTO_PALM = 5;

const smoothstep = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

/** Radius along the digit: wider at the knuckles, slimmer between, tapering to the tip. */
function radiusAt(d: Digit, s: number, starts: number[], thenar: number) {
  const n = d.lens.length;
  const pts: [number, number][] = [[-INTO_PALM, d.radii[0] * (1.05 + thenar)], [0, d.radii[0] * (1.04 + thenar * 0.5)]];
  for (let i = 0; i < n; i++) {
    const r = d.radii[i];
    const next = i + 1 < n ? d.radii[i + 1] : r * 0.96;
    pts.push([starts[i] + d.lens[i] * 0.5, r * 0.95]);
    pts.push([starts[i] + d.lens[i], i + 1 < n ? ((r + next) / 2) * 1.04 : r * 0.97]);
  }
  for (let i = 1; i < pts.length; i++) {
    if (s <= pts[i][0]) {
      const t = smoothstep((s - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]));
      return pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t;
    }
  }
  return pts[pts.length - 1][1];
}

export type DigitMesh = { geometry: THREE.BufferGeometry; nail: { at: THREE.Vector3; turn: THREE.Quaternion; size: THREE.Vector3 } };

function buildDigit(d: Digit, angles: readonly number[], thenar: number): DigitMesh {
  const frames = digitFrames(d, angles);
  const n = d.lens.length;
  const starts: number[] = [];
  let total = 0;
  for (const l of d.lens) {
    starts.push(total);
    total += l;
  }
  const tipR = d.radii[n - 1] * 0.97;
  // Rings along the length, then a round cap.
  const rings: { s: number; r: number }[] = [];
  const step = 1.6;
  for (let s = -INTO_PALM; s < total; s += step) rings.push({ s, r: radiusAt(d, s, starts, thenar) });
  for (let j = 0; j <= 7; j++) {
    const a = (j / 8) * (Math.PI / 2);
    rings.push({ s: total + tipR * Math.sin(a) * 0.92, r: tipR * Math.cos(a) });
  }
  const tipS = total + tipR * 0.92;

  // A point at length `s` and section offset (x, z): blended between the bones round the nearest joint.
  const place = (s: number, x: number, z: number) => {
    const local = (i: number) => new THREE.Vector3(x, -(s - starts[i]), z).applyMatrix4(frames[i]);
    let bone = 0;
    for (let i = 1; i < n; i++) if (s >= starts[i]) bone = i;
    for (let j = 1; j < n; j++) {
      const blend = d.radii[j] * 0.9;
      if (Math.abs(s - starts[j]) < blend) {
        const t = smoothstep((s - (starts[j] - blend)) / (2 * blend));
        return local(j - 1).lerp(local(j), t);
      }
    }
    return local(bone);
  };

  const pos: number[] = [];
  for (const ring of rings) {
    for (let a = 0; a < AROUND; a++) {
      const th = (a / AROUND) * Math.PI * 2;
      const c = Math.cos(th);
      const sn = Math.sin(th);
      // Wider than deep; the pad (towards the palm, -z) fuller than the back.
      const x = ring.r * 1.06 * c;
      const z = ring.r * (sn < 0 ? 0.97 : 0.84) * sn;
      const p = place(ring.s, x, z);
      pos.push(p.x, p.y, p.z);
    }
  }
  const tip = place(tipS, 0, 0);
  pos.push(tip.x, tip.y, tip.z);
  const idx: number[] = [];
  for (let r = 0; r + 1 < rings.length; r++) {
    for (let a = 0; a < AROUND; a++) {
      const i0 = r * AROUND + a;
      const i1 = r * AROUND + ((a + 1) % AROUND);
      const j0 = i0 + AROUND;
      const j1 = i1 + AROUND;
      idx.push(i0, i1, j0, i1, j1, j0);
    }
  }
  const last = (rings.length - 1) * AROUND;
  const tipI = rings.length * AROUND;
  for (let a = 0; a < AROUND; a++) idx.push(last + a, last + ((a + 1) % AROUND), tipI);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();

  // The nail lies on the back of the last phalanx, near its end.
  const nailFrame = frames[n - 1].clone().multiply(new THREE.Matrix4().makeTranslation(0, -d.lens[n - 1] * 0.62, tipR * 0.8));
  const at = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  nailFrame.decompose(at, turn, new THREE.Vector3());
  return { geometry: g, nail: { at, turn, size: new THREE.Vector3(tipR * 0.72, d.lens[n - 1] * 0.44, tipR * 0.24) } };
}

const CACHE = new Map<string, DigitMesh>();
const KEEP = 600;

/** The digit's mesh at these joint angles; kept, as a held grip or a pose holds the same angles for many frames. */
export function digitMesh(name: string, d: Digit, angles: readonly number[], thenar = 0): DigitMesh {
  const key = `${name}|${angles.map((a) => Math.round(a * 250)).join(",")}`;
  const known = CACHE.get(key);
  if (known) {
    CACHE.delete(key);
    CACHE.set(key, known);
    return known;
  }
  const made = buildDigit(d, angles.map((a) => Math.round(a * 250) / 250), thenar);
  CACHE.set(key, made);
  if (CACHE.size > KEEP) {
    const oldest = CACHE.keys().next().value as string;
    CACHE.get(oldest)?.geometry.dispose();
    CACHE.delete(oldest);
  }
  return made;
}
