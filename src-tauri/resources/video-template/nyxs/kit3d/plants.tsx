// Trees, pines, bushes and grass. A crown is hundreds of drawn sprays of leaves round a dark core, lit as one
// volume, each moved by the wind on its own. They are instances of one card, so a whole wood is cheap.
import { useFrame } from "@react-three/fiber";
import React, { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { smoothAlpha } from "./card";
import { lerp, rnd, rnd1, type Vec3 } from "./math";
import { NO_INK } from "./pipeline";
import { shade } from "./puppet";
import { Toon, at, toonRamp, type Place } from "./stage";
import { GUST_GLSL, windAt } from "./wind";
import { RealBush, RealGrass, RealPine, RealTree, type Bloom } from "./plantsreal";
import { useWorld, useWorldLook } from "./World";

type Uniforms = { windTime: { value: number }; windStrength: { value: number }; windDir: { value: THREE.Vector2 } };
const windUniforms = (): Uniforms => ({ windTime: { value: 0 }, windStrength: { value: 0 }, windDir: { value: new THREE.Vector2(1, 0) } });

export function useWindUniforms() {
  const { frame, wind } = useWorld();
  const uniforms = useMemo(windUniforms, []);
  useFrame(() => {
    uniforms.windTime.value = frame / 30;
    uniforms.windStrength.value = wind.strength;
    uniforms.windDir.value.set(wind.dir[0], wind.dir[1]);
  }, -9);
  return uniforms;
}

/** The wind at a piece, as that piece sees it once turned. */
export function useWind(place: Place, amount = 1) {
  const { frame, wind } = useWorld();
  const [x, , z] = place.position ?? [0, 0, 0];
  const a = ((place.turn ?? 0) * Math.PI) / 180;
  const dir = [wind.dir[0] * Math.cos(a) - wind.dir[1] * Math.sin(a), wind.dir[0] * Math.sin(a) + wind.dir[1] * Math.cos(a)] as const;
  return (seed: number, late = 0) => {
    const w = windAt(wind, frame - late, x, z, seed);
    return { flutter: w.flutter * amount, x: dir[0] * w.lean * amount, z: dir[1] * w.lean * amount };
  };
}

export type Kind = "leaves" | "needles" | "bush" | "frond" | "blooms";

const drawings = new Map<string, THREE.CanvasTexture>();
/** A spray that grows up from the middle of the bottom. White and greys: each one takes its own green. */
function sprayTexture(kind: Kind) {
  const had = drawings.get(kind);
  if (had) return had;
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.lineJoin = g.lineCap = "round";
  const ink = "#566b4f";
  if (kind === "frond") {
    // A palm leaf: a rib that arches over, with long leaflets hanging from both sides of it.
    const rib = (u: number) => ({ x: 128 + Math.sin(u * 1.2) * 26 * u, y: 250 - u * 232 });
    for (const pass of [0, 1]) {
      for (let i = 1; i < 26; i++) {
        const u = i / 26;
        const r = rib(u);
        for (const k of [-1, 1]) {
          const long = lerp(70, 26, u) * (0.85 + 0.25 * rnd("frond", i, k));
          const a = k * lerp(1.15, 0.6, u);
          g.beginPath();
          g.moveTo(r.x, r.y);
          g.quadraticCurveTo(r.x + Math.sin(a) * long * 0.6, r.y - Math.cos(a) * long * 0.3, r.x + Math.sin(a) * long, r.y + long * 0.22);
          g.lineWidth = pass ? 9 : 16;
          g.strokeStyle = pass ? ["#ffffff", "#e8f1e2", "#f6faf2"][i % 3] : ink;
          g.stroke();
        }
      }
      g.beginPath();
      for (let i = 0; i <= 20; i++) {
        const r = rib(i / 20);
        if (i) g.lineTo(r.x, r.y);
        else g.moveTo(r.x, r.y);
      }
      g.lineWidth = pass ? 6 : 12;
      g.strokeStyle = pass ? "#dfe9d6" : ink;
      g.stroke();
    }
  } else if (kind === "blooms") {
    // A cluster of small five-petal flowers on a few leaves: white, so each takes its own colour; the
    // middles are drawn grey, a darker shade of it.
    for (let i = 0; i < 5; i++) {
      const x = 128 + rnd1("bloom-x", i) * 70;
      const y = 150 - rnd("bloom-y", i) * 90;
      const r = 26 + rnd("bloom-r", i) * 12;
      g.save();
      g.translate(x, y);
      g.rotate(rnd("bloom-a", i) * 2);
      const p = new Path2D();
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        p.moveTo(Math.cos(a) * r * 0.55 + r * 0.42, Math.sin(a) * r * 0.55);
        p.arc(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55, r * 0.42, 0, 7);
      }
      g.lineWidth = 9;
      g.strokeStyle = ink;
      g.stroke(p);
      g.fillStyle = "#ffffff";
      g.fill(p);
      g.beginPath();
      g.arc(0, 0, r * 0.3, 0, 7);
      g.fillStyle = "#8a8a8a";
      g.fill();
      g.restore();
    }
  } else if (kind === "needles") {
    const needles: [number, number, number, number, number][] = [];
    for (let i = 0; i < 17; i++) {
      const u = i / 16;
      for (const k of [-1, 1]) {
        const y = 244 - u * 200 + k * 5;
        const long = lerp(96, 46, u) * (0.75 + 0.4 * rnd("needle", i, k));
        const a = lerp(1.0, 0.45, u) + rnd1("needle-a", i, k) * 0.14;
        needles.push([128, y, 128 + k * Math.sin(a) * long, y - Math.cos(a) * long, i]);
      }
    }
    for (const pass of [0, 1]) {
      for (const [x0, y0, x1, y1, i] of needles) {
        g.beginPath();
        g.moveTo(x0, y0);
        g.lineTo(x1, y1);
        g.lineWidth = pass ? 7 : 14;
        g.strokeStyle = pass ? ["#ffffff", "#dfeadb", "#f3f8f0"][i % 3] : ink;
        g.stroke();
      }
      g.beginPath();
      g.moveTo(128, 252);
      g.lineTo(128, 40);
      g.lineWidth = pass ? 6 : 13;
      g.strokeStyle = pass ? "#e6eee0" : ink;
      g.stroke();
    }
  } else {
    const n = kind === "leaves" ? 13 : 15;
    const leaves = Array.from({ length: n }, (_, i) => {
      const u = (i + 0.5) / n;
      const a = rnd1("leaf-a", kind, i) * 0.5 + (i % 2 ? 1 : -1) * lerp(1.25, 0.1, u);
      const r = 46 + u * 108;
      return {
        x: 128 + Math.sin(a) * r * 0.62, y: 226 - u * 128 - Math.abs(Math.cos(a)) * 16, a: a * 0.95 + rnd1("leaf-t", kind, i) * 0.3,
        long: (kind === "leaves" ? 74 : 62) * (0.8 + 0.35 * rnd("leaf-l", kind, i)), wide: (kind === "leaves" ? 25 : 27) * (0.85 + 0.3 * rnd("leaf-w", kind, i)),
        tone: ["#ffffff", "#eff6ea", "#dae6d3", "#f8fcf4"][i % 4],
      };
    });
    for (const l of leaves) {
      g.save();
      g.translate(l.x, l.y);
      g.rotate(l.a);
      const p = new Path2D();
      p.moveTo(0, 14);
      p.bezierCurveTo(l.wide * 1.1, 2, l.wide * 1.05, -l.long * 0.62, 0, -l.long);
      p.bezierCurveTo(-l.wide * 1.05, -l.long * 0.62, -l.wide * 1.1, 2, 0, 14);
      g.lineWidth = 11;
      g.strokeStyle = ink;
      g.stroke(p);
      g.fillStyle = l.tone;
      g.fill(p);
      g.save();
      g.clip(p);
      g.fillStyle = "rgba(60,92,70,0.13)";
      g.fillRect(-l.wide * 1.4, -l.long, l.wide * 1.4, l.long + 20);
      g.restore();
      g.beginPath();
      g.moveTo(0, 8);
      g.lineTo(0, -l.long * 0.72);
      g.lineWidth = 3.5;
      g.strokeStyle = "rgba(56,84,60,0.55)";
      g.stroke();
      g.restore();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  drawings.set(kind, t);
  return t;
}

let barkDrawing: THREE.CanvasTexture | null = null;
function barkTexture() {
  if (barkDrawing) return barkDrawing;
  const c = document.createElement("canvas");
  // Along x: a branch's length.
  c.width = 512;
  c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, 512, 256);
  g.lineCap = "round";
  for (let i = 0; i < 120; i++) {
    const x = rnd("bark-x", i) * 512;
    const y = rnd("bark-y", i) * 256;
    const long = 50 + rnd("bark-l", i) * 130;
    // Drawn again at each side, so it joins round the trunk.
    for (const [dx, dy] of [[0, 0], [512, 0], [-512, 0], [0, 256], [0, -256]]) {
      g.beginPath();
      g.moveTo(x + dx, y + dy);
      g.bezierCurveTo(x + dx + long * 0.3, y + dy + rnd1("bark-a", i) * 9, x + dx + long * 0.7, y + dy + rnd1("bark-b", i) * 9, x + dx + long, y + dy + rnd1("bark-c", i) * 6);
      g.lineWidth = 2.5 + rnd("bark-w", i) * 3.5;
      g.strokeStyle = i % 3 === 0 ? "rgba(255,240,214,0.6)" : `rgba(60,32,34,${0.2 + 0.28 * rnd("bark-k", i)})`;
      g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  barkDrawing = t;
  return t;
}

/** A branch through `points`, as thick as `radius` says from 0 to 1. */
export function branch(points: Vec3[], radius: (u: number) => number, rings: number, sides: number) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const g = new THREE.TubeGeometry(curve, rings, 1, sides, false);
  const pos = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i <= rings; i++) {
    const mid = curve.getPointAt(i / rings);
    for (let j = 0; j <= sides; j++) {
      const n = i * (sides + 1) + j;
      v.fromBufferAttribute(pos, n).sub(mid).multiplyScalar(radius(i / rings)).add(mid);
      pos.setXYZ(n, v.x, v.y, v.z);
    }
  }
  g.computeVertexNormals();
  return g;
}

export function joined(parts: THREE.BufferGeometry[]) {
  const flat = parts.map((p) => (p.index ? p.toNonIndexed() : p));
  const out = new THREE.BufferGeometry();
  for (const [name, size] of [["position", 3], ["normal", 3], ["uv", 2]] as const) {
    const all = new Float32Array(flat.reduce((n, p) => n + p.attributes[name].count * size, 0));
    let from = 0;
    for (const p of flat) {
      all.set(p.attributes[name].array as Float32Array, from);
      from += p.attributes[name].count * size;
    }
    out.setAttribute(name, new THREE.BufferAttribute(all, size));
  }
  return out;
}

export type Blob = { at: Vec3; r: number; flat: number };
export type Spray = { at: THREE.Vector3; axis: THREE.Vector3; normal: THREE.Vector3; size: number; tone: string; seed: number };

/** Sprays all over the outside of some balls. */
export function sprayed(id: string, blobs: Blob[], n: number, size: number, color: string): Spray[] {
  const middle = new THREE.Vector3();
  for (const b of blobs) middle.add(new THREE.Vector3(...b.at));
  middle.divideScalar(blobs.length);
  const low = Math.min(...blobs.map((b) => b.at[1] - b.r * b.flat));
  const high = Math.max(...blobs.map((b) => b.at[1] + b.r * b.flat));
  const total = blobs.reduce((s, b) => s + b.r * b.r, 0);
  const out: Spray[] = [];
  blobs.forEach((b, bi) => {
    const mine = Math.round((n * b.r * b.r) / total);
    for (let i = 0; i < mine; i++) {
      // Evenly over the ball, then a little out of place.
      const y = 1 - (2 * (i + 0.5)) / mine;
      const a = i * 2.39996 + bi + rnd1(id, "a", bi, i) * 0.35;
      const s = Math.sqrt(Math.max(0, 1 - y * y));
      const dir = new THREE.Vector3(Math.cos(a) * s, y + rnd1(id, "y", bi, i) * 0.12, Math.sin(a) * s).normalize();
      const k = b.r * lerp(0.76, 1.04, rnd(id, "k", bi, i));
      const p = new THREE.Vector3(b.at[0] + dir.x * k, b.at[1] + dir.y * k * b.flat, b.at[2] + dir.z * k);
      if (blobs.some((o, oi) => oi !== bi && Math.hypot(p.x - o.at[0], (p.y - o.at[1]) / o.flat, p.z - o.at[2]) < o.r * 0.6)) continue;
      const round = p.clone().sub(middle).normalize();
      const normal = dir.clone().multiplyScalar(0.75).add(round.clone().multiplyScalar(0.55)).add(new THREE.Vector3(0, 0.3, 0)).normalize();
      const axis = dir.clone().multiplyScalar(0.9).add(new THREE.Vector3(rnd1(id, "ax", bi, i) * 0.5, 0.32 + rnd1(id, "ay", bi, i) * 0.4, rnd1(id, "az", bi, i) * 0.5)).normalize();
      const up = (p.y - low) / (high - low);
      out.push({ at: p, axis, normal, size: size * lerp(0.78, 1.2, rnd(id, "s", bi, i)), tone: shade(color, lerp(-0.04, 0.16, up) + rnd1(id, "t", bi, i) * 0.06), seed: rnd(id, "w", bi, i) * 9 });
    }
  });
  return out;
}

const CARD = new THREE.PlaneGeometry(1, 1, 1, 3).translate(0, 0.42, 0);

export function sprayGeometry(sprays: Spray[]) {
  const g = new THREE.InstancedBufferGeometry();
  g.index = CARD.index;
  g.setAttribute("position", CARD.attributes.position);
  g.setAttribute("normal", CARD.attributes.normal);
  g.setAttribute("uv", CARD.attributes.uv);
  const put = (name: string, size: number, of: (s: Spray) => number[]) => g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(sprays.flatMap(of)), size));
  put("aRoot", 3, (s) => [s.at.x, s.at.y, s.at.z]);
  put("aAxis", 3, (s) => [s.axis.x, s.axis.y, s.axis.z]);
  put("aNormal", 3, (s) => [s.normal.x, s.normal.y, s.normal.z]);
  put("aSize", 2, (s) => [s.size, s.seed]);
  const tone = new THREE.Color();
  put("color", 3, (s) => tone.set(s.tone).toArray());
  g.instanceCount = sprays.length;
  const box = new THREE.Box3();
  for (const s of sprays) box.expandByPoint(s.at);
  g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
  g.boundingSphere.radius *= 1.5;
  return g;
}

/**
 * Stands each card so that it points where its spray grows, as seen from whoever looks: the camera, or the sun
 * when it draws the shadows. Then the wind pushes it, more at its tip.
 */
export const STAND = /* glsl */ `
  mat3 turned = mat3(modelMatrix);
  float grown = length(turned[0]);
  vec3 rootW = (modelMatrix * vec4(aRoot, 1.0)).xyz;
  vec3 viewRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 viewUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 axisW = turned * aAxis / grown;
  vec2 seen = vec2(dot(axisW, viewRight), dot(axisW, viewUp) + 0.12);
  float shown = length(seen);
  seen /= max(shown, 1e-4);
  vec2 blow = windAt(rootW.xz + vec2(rootW.y * 0.6), aSize.y);
  float spin = blow.y * 0.16 + dot(vec3(windDir.x, 0.0, windDir.y), viewRight) * blow.x * 0.13;
  seen = vec2(seen.x * cos(spin) + seen.y * sin(spin), seen.y * cos(spin) - seen.x * sin(spin));
  vec3 alongW = viewRight * seen.x + viewUp * seen.y;
  vec3 acrossW = viewRight * seen.y - viewUp * seen.x;
  float far = aSize.x * grown;
  vec3 standing = rootW + acrossW * position.x * far + alongW * position.y * far * mix(0.72, 1.0, min(shown, 1.0));
  float tip = max(0.0, position.y);
  standing += vec3(windDir.x, -0.12, windDir.y) * blow.x * far * (0.16 + 0.22 * tip * tip) + viewUp * blow.y * far * 0.07;
  vec3 transformed = transpose(turned) * (standing - modelMatrix[3].xyz) / (grown * grown);`;

export const ATTRIBUTES = /* glsl */ `
attribute vec3 aRoot;
attribute vec3 aAxis;
attribute vec3 aNormal;
attribute vec2 aSize;
${GUST_GLSL}`;

export const Sprays: React.FC<{ geometry: THREE.BufferGeometry; kind: Kind }> = ({ geometry, kind }) => {
  const uniforms = useWindUniforms();
  const real = useWorldLook() === "real";
  const [material, depth] = useMemo(() => {
    // In the real look leaves take the sky's light and a little of the sun through them.
    const m = real
      ? new THREE.MeshStandardMaterial({ map: sprayTexture(kind), vertexColors: true, alphaTest: 0.5, alphaToCoverage: true, roughness: 0.75, emissive: "#29420f", emissiveIntensity: 0.35 })
      : new THREE.MeshToonMaterial({ map: sprayTexture(kind), gradientMap: toonRamp(), vertexColors: true, alphaTest: 0.5, alphaToCoverage: true });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", `#include <common>\n${ATTRIBUTES}`)
        .replace("#include <beginnormal_vertex>", "vec3 objectNormal = aNormal;")
        .replace("#include <begin_vertex>", STAND);
      smoothAlpha(sh);
    };
    const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: sprayTexture(kind), alphaTest: 0.5 });
    d.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = sh.vertexShader.replace("#include <common>", `#include <common>\n${ATTRIBUTES}`).replace("#include <begin_vertex>", STAND);
    };
    return [m, d] as const;
  }, [kind, uniforms, real]);
  useEffect(
    () => () => {
      material.dispose();
      depth.dispose();
    },
    [material, depth],
  );
  return <mesh geometry={geometry} material={material} customDepthMaterial={depth} layers={NO_INK} castShadow receiveShadow />;
};

export const Core: React.FC<{ geometry: THREE.BufferGeometry; color: string }> = ({ geometry, color }) => (
  // No ink: its lines would show between the leaves.
  <mesh geometry={geometry} layers={NO_INK} userData={{ set: true }} castShadow receiveShadow>
    <Toon color={color} />
  </mesh>
);

const ball = new THREE.IcosahedronGeometry(1, 3);
export const coreOf = (blobs: Blob[], k: number) =>
  joined(blobs.map((b) => ball.clone().scale(b.r * k, b.r * b.flat * k, b.r * k).translate(...(b.at as [number, number, number]))));

export function useBuilt<T extends Record<string, THREE.BufferGeometry>>(build: () => T, deps: React.DependencyList): T {
  const made = useMemo(build, deps);
  useEffect(() => () => Object.values(made).forEach((g) => g.dispose()), [made]);
  return made;
}

export const Bark: React.FC<{ geometry: THREE.BufferGeometry; color: string }> = ({ geometry, color }) => (
  <mesh geometry={geometry} castShadow receiveShadow>
    {useWorldLook() === "real" ? <meshStandardMaterial color={color} map={barkTexture()} roughness={0.9} /> : <meshToonMaterial color={color} map={barkTexture()} gradientMap={toonRamp()} />}
  </mesh>
);

type TreeProps = Place & { height?: number; color?: string; trunk?: string; seed?: number; sway?: number };

/** A leafy tree. In the real look a scanned tree, `seed` picking which and how it stands. */
export const Tree: React.FC<TreeProps> = (p) => (useWorldLook() === "real" ? <RealTree {...p} /> : <ToonTree {...p} />);

/** A drawn tree: bark, roots, branches and a crown of leaves. */
const ToonTree: React.FC<TreeProps> = ({
  height = 4.5, color = "#6db04a", trunk = "#8f5f40", seed = 1, sway = 1, ...place
}) => {
  const built = useBuilt(() => {
    const id = `tree${seed}`;
    const h = height;
    const blobs: Blob[] = [{ at: [rnd1(id, "cx") * 0.03 * h, 0.67 * h, 0], r: 0.21 * h, flat: 0.9 }];
    // Seven boughs of uneven reach and height, so the crown is not a clover from every side.
    for (let i = 0; i < 7; i++) {
      const a = ((i + rnd(id, "ra", i) * 0.6) / 7) * Math.PI * 2;
      const far = h * lerp(0.15, 0.25, rnd(id, "rf", i));
      blobs.push({ at: [Math.cos(a) * far, h * lerp(0.5, 0.66, rnd(id, "ry", i)), Math.sin(a) * far], r: h * lerp(0.11, 0.165, rnd(id, "rr", i)), flat: 0.84 });
    }
    for (let i = 0; i < 4; i++) {
      const a = ((i + rnd(id, "ta", i) * 0.7) / 4) * Math.PI * 2;
      const far = h * lerp(0.05, 0.13, rnd(id, "tf", i));
      blobs.push({ at: [Math.cos(a) * far, h * lerp(0.76, 0.87, rnd(id, "ty", i)), Math.sin(a) * far], r: h * lerp(0.1, 0.135, rnd(id, "tr", i)), flat: 0.9 });
    }
    const bend = [rnd1(id, "bx") * 0.035 * h, rnd1(id, "bz") * 0.03 * h];
    const wood = [branch([[0, -0.02 * h, 0], [bend[0] * 0.4, 0.14 * h, bend[1] * 0.3], [bend[0], 0.32 * h, bend[1]], [bend[0] * 0.5, 0.5 * h, 0], [0, 0.66 * h, 0]], (u) => h * (lerp(0.05, 0.022, u) + 0.03 * Math.max(0, 1 - u * 6) ** 2), 18, 12)];
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + rnd(id, "root", i);
      wood.push(branch([[0, 0.05 * h, 0], [Math.cos(a) * 0.05 * h, 0.022 * h, Math.sin(a) * 0.05 * h], [Math.cos(a) * 0.12 * h, -0.016 * h, Math.sin(a) * 0.12 * h]], (u) => h * lerp(0.03, 0.006, u), 6, 8));
    }
    // Limbs fork low enough to show under the crown, then climb into their bough.
    for (const b of blobs.slice(1, 8)) {
      const from = 0.27 + 0.1 * rnd(id, "bf", b.r);
      wood.push(branch([[bend[0], from * h, bend[1]], [b.at[0] * 0.5, (from * h + b.at[1]) / 2 - 0.03 * h, b.at[2] * 0.5], [b.at[0] * 0.9, b.at[1] - 0.02 * h, b.at[2] * 0.9]], (u) => h * lerp(0.024, 0.008, u), 10, 8));
    }
    // A fuller core and more leaves: the dark core showed through as holes.
    return { wood: joined(wood), core: coreOf(blobs, 0.68), leaves: sprayGeometry(sprayed(id, blobs, 1750, h * 0.1, color)) };
  }, [height, color, seed]);
  const wind = useWind(place, sway)(seed);
  return (
    <group {...at(place)}>
      <group rotation={[wind.z * 0.03 + wind.flutter * 0.004, 0, -wind.x * 0.03 + wind.flutter * 0.006]}>
        <Bark geometry={built.wood} color={trunk} />
        <Core geometry={built.core} color={shade(color, -0.2)} />
        <Sprays geometry={built.leaves} kind="leaves" />
      </group>
    </group>
  );
};

type PineProps = Place & { height?: number; color?: string; trunk?: string; seed?: number };

/** A conifer: tiers of boughs that hang from a trunk. In the real look, of photographed sprigs. */
export const Pine: React.FC<PineProps> = (p) => (useWorldLook() === "real" ? <RealPine {...p} /> : <ToonPine {...p} />);

const ToonPine: React.FC<PineProps> = ({ height = 5, color = "#4d8f5f", trunk = "#7d5238", seed = 1, ...place }) => {
  const built = useBuilt(() => {
    const id = `pine${seed}`;
    const h = height;
    const sprays: Spray[] = [];
    const tiers = 16;
    for (let i = 0; i < tiers; i++) {
      const u = i / (tiers - 1);
      const y = h * lerp(0.15, 0.95, u ** 0.92);
      const reach = h * lerp(0.27, 0.035, u ** 0.85) * (1 + 0.1 * rnd1(id, "reach", i));
      const boughs = Math.round(lerp(15, 6, u));
      for (let j = 0; j < boughs; j++) {
        const a = ((j + rnd(id, "ba", i, j) * 0.5) / boughs) * Math.PI * 2 + i * 0.7;
        const long = reach * (0.86 + 0.24 * rnd(id, "bl", i, j));
        const steps = Math.max(2, Math.round(lerp(5, 2, u)));
        for (let s = 0; s < steps; s++) {
          const v = (s + 0.35) / steps;
          const droop = -0.3 * v * v * long;
          for (const k of s === steps - 1 ? [0] : [-1, 1]) {
            const turn = a + k * 0.55;
            sprays.push({
              at: new THREE.Vector3(Math.cos(a) * long * v, y + droop, Math.sin(a) * long * v),
              axis: new THREE.Vector3(Math.cos(turn), -0.32 - 0.28 * v, Math.sin(turn)).normalize(),
              normal: new THREE.Vector3(Math.cos(a), 0.85, Math.sin(a)).normalize(),
              size: h * lerp(0.115, 0.075, u) * (0.85 + 0.3 * rnd(id, "bs", i, j, s)),
              tone: shade(color, lerp(-0.14, 0.12, v) + lerp(-0.03, 0.08, u) + rnd1(id, "bt", i, j, s) * 0.06),
              seed: rnd(id, "bw", i, j, s) * 9,
            });
          }
        }
      }
    }
    for (let j = 0; j < 5; j++) {
      const a = (j / 5) * Math.PI * 2;
      sprays.push({ at: new THREE.Vector3(0, h * 0.94, 0), axis: new THREE.Vector3(Math.cos(a) * 0.3, 1, Math.sin(a) * 0.3).normalize(), normal: new THREE.Vector3(Math.cos(a) * 0.6, 0.8, Math.sin(a) * 0.6).normalize(), size: h * 0.075, tone: shade(color, 0.1), seed: j });
    }
    const wood = branch([[0, -0.02 * h, 0], [rnd1(id, "px") * 0.01 * h, 0.3 * h, 0], [0, 0.95 * h, 0]], (u) => h * (lerp(0.04, 0.006, u) + 0.018 * Math.max(0, 1 - u * 8) ** 2), 14, 10);
    const core = joined([0, 1, 2].map((i) => new THREE.ConeGeometry(h * (0.12 - i * 0.034), h * 0.42, 12).translate(0, h * (0.36 + i * 0.2), 0)));
    return { wood, core, needles: sprayGeometry(sprays) };
  }, [height, color, seed]);
  const wind = useWind(place)(seed + height);
  return (
    <group {...at(place)}>
      <group rotation={[wind.z * 0.034 + wind.flutter * 0.004, 0, -wind.x * 0.034 + wind.flutter * 0.006]}>
        <Bark geometry={built.wood} color={trunk} />
        <Core geometry={built.core} color={shade(color, -0.3)} />
        <Sprays geometry={built.needles} kind="needles" />
      </group>
    </group>
  );
};

/** Sprays low on a plant grow out and up: pointing down they went through the ground and cut it off in a line. */
function offTheGround(sprays: Spray[], size: number) {
  return sprays
    .filter((s) => s.at.y > size * 0.07)
    .map((s) => {
      if (s.at.y < size * 0.32 && s.axis.y < 0.25) s.axis.setY(0.25).normalize();
      return s;
    });
}

type BushProps = Place & {
  size?: number;
  color?: string;
  seed?: number;
  /** The colour of its flowers: a rose or hydrangea bush. */
  flowers?: string;
  /** In the real look, which flowers: by default blues and violets are hydrangeas, the rest roses. */
  bloom?: Bloom;
};

/** A round garden bush. In the real look, of photographed leaves. */
export const Bush: React.FC<BushProps> = (p) => (useWorldLook() === "real" ? <RealBush {...p} /> : <ToonBush {...p} />);

const ToonBush: React.FC<BushProps> = ({
  size = 0.9, color = "#67a84a", seed = 1, flowers, ...place
}) => {
  const built = useBuilt(() => {
    const id = `bush${seed}`;
    const blobs: Blob[] = [{ at: [0, size * 0.36, 0], r: size * 0.46, flat: 0.86 }];
    const n = 5 + Math.round(rnd(id, "n") * 2);
    for (let i = 0; i < n; i++) {
      const a = ((i + rnd(id, "a", i) * 0.6) / n) * Math.PI * 2;
      const far = size * lerp(0.32, 0.5, rnd(id, "f", i));
      blobs.push({ at: [Math.cos(a) * far, size * lerp(0.24, 0.42, rnd(id, "y", i)), Math.sin(a) * far * 0.8], r: size * lerp(0.24, 0.36, rnd(id, "r", i)), flat: 0.82 });
    }
    const out: Record<string, THREE.BufferGeometry> = { core: coreOf(blobs, 0.64), leaves: sprayGeometry(offTheGround(sprayed(id, blobs, 760, size * 0.2, color), size)) };
    if (flowers) out.blooms = sprayGeometry(sprayed(`${id}f`, blobs.map((b) => ({ ...b, r: b.r * 1.06 })), 150, size * 0.27, flowers).filter((s) => s.at.y > size * 0.22));
    return out;
  }, [size, color, seed, flowers]);
  const wind = useWind(place)(seed);
  return (
    <group {...at(place)}>
      <group rotation={[wind.z * 0.04, 0, -wind.x * 0.04 + wind.flutter * 0.01]}>
        <Core geometry={built.core} color={shade(color, -0.2)} />
        <Sprays geometry={built.leaves} kind="bush" />
        {built.blooms ? <Sprays geometry={built.blooms} kind="blooms" /> : null}
      </group>
    </group>
  );
};

const tufts = new Map<string, THREE.CanvasTexture>();
/** A tuft of grass drawn in the kit's ink. White, so each one takes its own green. */
function tuftTexture(tall: boolean) {
  const key = String(tall);
  const had = tufts.get(key);
  if (had) return had;
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.lineJoin = g.lineCap = "round";
  // Blades fan out from a narrow root, so the tuft grows from a point instead of standing on a cut edge.
  const n = tall ? 11 : 9;
  const blades = Array.from({ length: n }, (_, i) => {
    const u = (i / (n - 1)) * 2 - 1 + rnd1("tuft-u", key, i) * 0.08;
    return {
      x: 128 + u * 20,
      tip: 128 + u * (tall ? 92 : 102) + rnd1("tuft-x", key, i) * 16,
      up: (tall ? 238 : 204) * (1 - 0.4 * Math.abs(u)) * (0.72 + 0.28 * rnd("tuft-y", key, i)),
      w: 11 + 5 * rnd("tuft-w", key, i),
      back: rnd("tuft-b", key, i) < 0.45,
    };
  }).sort((a, b) => Number(b.back) - Number(a.back));
  for (const b of blades) {
    const lean = b.tip - b.x;
    const p = new Path2D();
    p.moveTo(b.x - b.w, 262);
    p.quadraticCurveTo(b.x - b.w * 0.5 + lean * 0.2, 262 - b.up * 0.62, b.tip, 258 - b.up);
    p.quadraticCurveTo(b.x + b.w * 0.9 + lean * 0.38, 262 - b.up * 0.46, b.x + b.w, 262);
    p.closePath();
    g.lineWidth = 6;
    g.strokeStyle = "#4d6b4f";
    g.stroke(p);
    g.fillStyle = b.back ? "#dfe9d8" : "#ffffff";
    g.fill(p);
  }
  // Darker at the root, where the blades shade each other.
  g.globalCompositeOperation = "source-atop";
  const dark = g.createLinearGradient(0, 256, 0, 170);
  dark.addColorStop(0, "rgba(40,66,38,0.22)");
  dark.addColorStop(1, "rgba(40,66,38,0)");
  g.fillStyle = dark;
  g.fillRect(0, 150, 256, 106);
  g.globalCompositeOperation = "source-over";
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  tufts.set(key, t);
  return t;
}

const TUFT = (() => {
  const g = new THREE.PlaneGeometry(1, 1, 1, 5);
  g.translate(0, 0.5, 0);
  // Lit as the ground it grows from.
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return g;
})();

export type GrassProps = {
  /** Middle of the patch. */
  position?: Vec3;
  /** Metres, across and deep. */
  size?: readonly [number, number];
  /** Tufts per square metre (default 4). */
  density?: number;
  /** Metres (default 0.2). Over 0.35 it is tall grass. */
  height?: number;
  color?: string;
  seed?: number;
  /** Where none grows: a road, a house, where somebody stands. */
  clear?: (x: number, z: number) => boolean;
};

/** Tufts of grass that the wind crosses. In the real look, clumps of real blades. */
export const Grass: React.FC<GrassProps> = (p) => (useWorldLook() === "real" ? <RealGrass {...p} /> : <ToonGrass {...p} />);

/** Drawn tufts. They cost next to nothing: they move on the graphics card. */
const ToonGrass: React.FC<GrassProps> = ({ position = [0, 0, 0], size = [14, 10], density = 4, height = 0.2, color = "#7cc04f", seed = 1, clear }) => {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const max = Math.min(6000, Math.max(1, Math.round(size[0] * size[1] * density)));
  const tall = height > 0.35;
  const uniforms = useWindUniforms();
  const material = useMemo(() => {
    const m = new THREE.MeshToonMaterial({ map: tuftTexture(tall), gradientMap: toonRamp(), alphaTest: 0.5, alphaToCoverage: true });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", `#include <common>\n${GUST_GLSL}`)
        .replace("#include <begin_vertex>", /* glsl */ `
          vec3 root = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          vec2 facing = normalize(cameraPosition.xz - root.xz);
          vec2 blow = windAt(root.xz, root.x * 3.1 + root.z * 1.7);
          vec2 push = windDir * (blow.x * 0.5 + blow.y * 0.2);
          push *= 1.0 / (1.0 + 0.55 * length(push));
          float up = position.y * position.y;
          vec3 transformed = vec3(facing.y * position.x, position.y, -facing.x * position.x);
          transformed.xz += push * up;
          transformed.y -= min(0.6, dot(push, push) * 0.45) * up;`);
      smoothAlpha(sh);
    };
    return m;
  }, [tall, uniforms]);
  useEffect(() => () => material.dispose(), [material]);
  const [px, py, pz] = position;
  useLayoutEffect(() => {
    const im = mesh.current;
    if (!im) return;
    const m = new THREE.Matrix4();
    const tone = new THREE.Color();
    let n = 0;
    for (let i = 0; i < max; i++) {
      const x = px + (rnd("gx", seed, i) - 0.5) * size[0];
      const z = pz + (rnd("gz", seed, i) - 0.5) * size[1];
      if (clear?.(x, z)) continue;
      const k = height * (0.7 + 0.6 * rnd("gk", seed, i));
      const wide = k * (tall ? 0.8 : 1.15) * (0.85 + 0.3 * rnd("gf", seed, i));
      // A little sunk, so the root sits in the ground.
      m.makeScale(wide, k, wide).setPosition(x, py - k * 0.05, z);
      im.setMatrixAt(n, m);
      im.setColorAt(n, tone.set(shade(color, rnd1("gc", seed, i) * 0.1)));
      n++;
    }
    im.count = n;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
  }, [max, px, py, pz, size[0], size[1], height, tall, color, seed, clear, material]);
  return <instancedMesh ref={mesh} args={[TUFT, material, max]} layers={NO_INK} frustumCulled={false} receiveShadow />;
};
