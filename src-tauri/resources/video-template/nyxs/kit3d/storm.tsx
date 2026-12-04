// Rain, puddles, storm clouds and lightning. Everything is a pure function of the frame; the drops and their
// splashes live on the graphics card.
import { useFrame } from "@react-three/fiber";
import React, { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { CameraState } from "./camera";
import { mixHex } from "./light";
import { flickerAt, type Strike } from "./lightning";
import { lerp, rnd, rnd1, type Vec3 } from "./math";
import { NO_INK } from "./pipeline";
import { Cloud } from "./stage";
import { useWorld } from "./World";

const bolts = new Map<string, THREE.CanvasTexture>();
function boltTexture(seed: string) {
  const had = bolts.get(seed);
  if (had) return had;
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 1024;
  const g = c.getContext("2d")!;
  g.lineCap = g.lineJoin = "round";
  type Line = { pts: [number, number][]; w: number };
  const lines: Line[] = [];
  /** Broken again and again at its middle. */
  const crack = (id: string, from: [number, number], to: [number, number], sway: number, steps: number): [number, number][] => {
    let pts: [number, number][] = [from, to];
    for (let s = 0; s < steps; s++) {
      const next: [number, number][] = [pts[0]];
      for (let i = 1; i < pts.length; i++) {
        const [ax, ay] = pts[i - 1];
        const [bx, by] = pts[i];
        next.push([(ax + bx) / 2 + rnd1(seed, id, s, i, "x") * sway * 0.5 ** s, (ay + by) / 2 + rnd1(seed, id, s, i, "y") * sway * 0.22 * 0.5 ** s], pts[i]);
      }
      pts = next;
    }
    return pts;
  };
  const main = crack("main", [256 + rnd1(seed, "top") * 60, 0], [256 + rnd1(seed, "end") * 90, 1016], 150, 6);
  lines.push({ pts: main, w: 9 });
  for (let i = 0; i < 6; i++) {
    const at = main[Math.floor(main.length * lerp(0.14, 0.74, (i + rnd(seed, "fork", i)) / 6))];
    const k = rnd(seed, "side", i) < 0.5 ? -1 : 1;
    const to: [number, number] = [at[0] + k * lerp(70, 180, rnd(seed, "fx", i)), at[1] + lerp(90, 270, rnd(seed, "fy", i))];
    const fork = crack(`fork${i}`, at, to, 64, 5);
    lines.push({ pts: fork, w: 4.5 });
    const twig = fork[Math.floor(fork.length * 0.5)];
    lines.push({ pts: crack(`twig${i}`, twig, [twig[0] - k * 46, twig[1] + 96], 34, 4), w: 2.6 });
  }
  const trace = (l: Line, width: number, color: string, blur: number) => {
    g.shadowColor = color;
    g.shadowBlur = blur;
    g.strokeStyle = color;
    for (let i = 1; i < l.pts.length; i++) {
      g.beginPath();
      g.moveTo(...l.pts[i - 1]);
      g.lineTo(...l.pts[i]);
      // Thinner towards its end.
      g.lineWidth = width * lerp(1, 0.4, i / l.pts.length);
      g.stroke();
    }
  };
  for (const l of lines) trace(l, l.w * 2.4, "rgba(120,140,255,0.35)", 44);
  for (const l of lines) trace(l, l.w * 1.2, "rgba(190,200,255,0.8)", 18);
  for (const l of lines) trace(l, l.w * 0.8, "#ffffff", 6);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  bolts.set(seed, t);
  return t;
}

/** The bolts of the strikes. `cameraOf` gives the camera of a frame: a bolt stays where it fell. */
export const Bolts: React.FC<{ strikes: readonly Strike[]; cameraOf: (frame: number) => CameraState }> = ({ strikes, cameraOf }) => {
  const { frame } = useWorld();
  return (
    <>
      {strikes.map((s, i) => {
        const since = frame - s.at;
        if (s.bolt === false || since < 0 || since > 8) return null;
        const cam = cameraOf(s.at);
        const far = s.distance ?? 110;
        const fx = cam.look[0] - cam.pos[0];
        const fz = cam.look[2] - cam.pos[2];
        const l = Math.hypot(fx, fz) || 1;
        // How wide the picture is there, for a tall phone screen; on a wide one it stays nearer the middle.
        const across = (s.x ?? rnd1("bolt-x", s.at, i) * 0.8) * far * Math.tan((cam.fov * Math.PI) / 360) * 0.62;
        const pos: Vec3 = [cam.pos[0] + (fx / l) * far - (fz / l) * across, 0, cam.pos[2] + (fz / l) * far + (fx / l) * across];
        const high = far * 0.62;
        return (
          <mesh key={`${s.at}|${i}`} position={[pos[0], high / 2 - 1, pos[2]]} rotation-y={Math.atan2(-fx, -fz)} layers={NO_INK} renderOrder={4}>
            <planeGeometry args={[high / 2, high]} />
            <meshBasicMaterial map={boltTexture(`${s.at}|${i}`)} color={[2.1, 2.1, 2.3]} transparent opacity={Math.min(1, flickerAt(since) * 1.3)} blending={THREE.AdditiveBlending} depthWrite={false} fog={false} toneMapped={false} />
          </mesh>
        );
      })}
    </>
  );
};

/** A place where no rain falls: under a roof, a porch or an umbrella. */
export type Dry = { at: readonly [number, number]; size: readonly [number, number]; height: number };
const MAX_DRY = 4;

const DRY_GLSL = /* glsl */ `
uniform vec4 dry[${MAX_DRY}];
uniform float dryTop[${MAX_DRY}];
bool sheltered(vec3 p) {
  for (int i = 0; i < ${MAX_DRY}; i++) if (p.y < dryTop[i] && abs(p.x - dry[i].x) < dry[i].z && abs(p.z - dry[i].y) < dry[i].w) return true;
  return false;
}`;

const DROP_VERT = /* glsl */ `
attribute vec4 aDrop;
uniform float time;
uniform float range;
uniform float top;
uniform vec2 center;
uniform vec3 fall;
varying vec2 vUv;
varying vec3 vWorld;
varying float vAlpha;
void main() {
  vUv = uv;
  float speed = 10.5 * (0.8 + 0.45 * aDrop.w);
  float y = mod(aDrop.y * top - time * speed, top);
  // It comes down along the slant, so a change of wind turns the rain and doesn't drag it.
  vec3 p = vec3(center.x + (aDrop.x - 0.5) * range * 2.0, y, center.y + (aDrop.z - 0.5) * range * 2.0);
  p.xz += fall.xz / -fall.y * (top * 0.35 - y);
  vec3 along = normalize(fall);
  vec3 toCam = cameraPosition - p;
  float d = length(toCam);
  vec3 across = normalize(cross(along, toCam));
  float w = 0.005 + 0.0011 * d;
  p += across * position.x * w + along * position.y * (0.36 + 0.3 * aDrop.w);
  vWorld = p;
  vAlpha = smoothstep(1.2, 3.4, d) * (1.0 - smoothstep(range * 0.75, range * 1.05, d)) * (0.5 + 0.5 * aDrop.w);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const DROP_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorld;
varying float vAlpha;
uniform vec3 tint;
uniform float strength;
${DRY_GLSL}
void main() {
  if (sheltered(vWorld) || vWorld.y < 0.02) discard;
  float side = 1.0 - abs(vUv.x * 2.0 - 1.0);
  float a = smoothstep(0.0, 0.7, side) * smoothstep(0.0, 0.25, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
  gl_FragColor = vec4(tint, a * vAlpha * strength);
}`;

const SPLASH_VERT = /* glsl */ `
attribute vec4 aDrop;
uniform float time;
uniform float range;
uniform float ground;
uniform vec2 center;
uniform float flat_;
varying vec2 vUv;
varying vec3 vWorld;
varying float vLife;
varying float vAlpha;
float hash(float n) { return fract(sin(n) * 43758.5453); }
void main() {
  vUv = uv;
  float beat = time * (1.5 + aDrop.w) + aDrop.y * 7.0;
  float turn = floor(beat);
  vLife = fract(beat) * 2.1;
  vec2 at = vec2(hash(turn * 12.9898 + aDrop.x * 78.233), hash(turn * 39.346 + aDrop.z * 11.135)) - 0.5;
  vec3 root = vec3(center.x + at.x * range * 1.7, ground + 0.02, center.y + at.y * range * 1.7);
  float d = distance(cameraPosition, root);
  vec3 p = root;
  float size = 0.15 + 0.09 * aDrop.w;
  if (flat_ > 0.5) p += vec3(position.x, 0.0, -position.y) * size * 1.5;
  else {
    vec2 f = normalize(cameraPosition.xz - root.xz);
    p += vec3(f.y, 0.0, -f.x) * position.x * size + vec3(0.0, (position.y + 0.5) * size, 0.0);
  }
  vWorld = root + vec3(0.0, 0.05, 0.0);
  vAlpha = (1.0 - smoothstep(range * 0.5, range * 0.8, d)) * smoothstep(1.0, 2.4, d);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const SPLASH_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorld;
varying float vLife;
varying float vAlpha;
uniform vec3 tint;
uniform float strength;
uniform float flat_;
${DRY_GLSL}
void main() {
  if (vLife > 1.0 || sheltered(vWorld)) discard;
  vec2 q = vUv * 2.0 - 1.0;
  float a = 0.0;
  if (flat_ > 0.5) {
    float r = length(q);
    a = smoothstep(0.1, 0.0, abs(r - (0.12 + 0.8 * vLife))) * (1.0 - vLife) * 0.7;
  } else {
    for (int i = 0; i < 4; i++) {
      float k = float(i) - 1.5;
      vec2 c = vec2(k * 0.5 * vLife * 1.1, -0.9 + (1.5 - abs(k) * 0.35) * 2.2 * vLife * (1.0 - vLife) * 1.25);
      a = max(a, smoothstep(0.17, 0.08, length(q - c)));
    }
    a *= 1.0 - vLife * vLife;
  }
  gl_FragColor = vec4(tint, a * vAlpha * strength);
}`;

const QUAD = new THREE.PlaneGeometry(1, 1);

function scattered(n: number, seed: number) {
  const g = new THREE.InstancedBufferGeometry();
  g.index = QUAD.index;
  g.setAttribute("position", QUAD.attributes.position);
  g.setAttribute("uv", QUAD.attributes.uv);
  const at = new Float32Array(n * 4);
  for (let i = 0; i < n * 4; i++) at[i] = rnd("rain", seed, i);
  g.setAttribute("aDrop", new THREE.InstancedBufferAttribute(at, 4));
  g.instanceCount = n;
  return g;
}

export type RainProps = {
  /** 0.4 a drizzle, 1 rain (default), 2 a downpour. */
  amount?: number;
  /** Metres around what the camera looks at (default 14). */
  range?: number;
  /** Height of the ground, for the splashes; `null` has none. */
  ground?: number | null;
  dry?: readonly Dry[];
  seed?: number;
};

/** Rain that leans with the wind and splashes on the ground. */
export const Rain: React.FC<RainProps> = ({ amount = 1, range = 14, ground = 0, dry = [], seed = 1 }) => {
  const { frame, camera, light, wind, flash } = useWorld();
  const n = Math.max(1, Math.round(2600 * Math.min(amount, 3)));
  const drops = useMemo(() => scattered(n, seed), [n, seed]);
  const hits = useMemo(() => scattered(Math.max(1, Math.round(n / 7)), seed + 7), [n, seed]);
  const shared = useMemo(
    () => ({
      time: { value: 0 }, range: { value: 14 }, top: { value: 14 }, center: { value: new THREE.Vector2() }, fall: { value: new THREE.Vector3(0, -1, 0) }, ground: { value: 0 },
      tint: { value: new THREE.Color() }, strength: { value: 0.5 }, dry: { value: Array.from({ length: MAX_DRY }, () => new THREE.Vector4()) }, dryTop: { value: new Array<number>(MAX_DRY).fill(-99) },
    }),
    [],
  );
  const materials = useMemo(() => {
    const make = (vertexShader: string, fragmentShader: string, flat: number) =>
      new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: { ...shared, flat_: { value: flat } }, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    return [make(DROP_VERT, DROP_FRAG, 0), make(SPLASH_VERT, SPLASH_FRAG, 1), make(SPLASH_VERT, SPLASH_FRAG, 0)] as const;
  }, [shared]);
  useEffect(() => () => materials.forEach((m) => m.dispose()), [materials]);
  useEffect(() => () => drops.dispose(), [drops]);
  useEffect(() => () => hits.dispose(), [hits]);
  useFrame(() => {
    shared.time.value = frame / 30;
    shared.range.value = range;
    shared.top.value = range;
    // A box fixed in the world, not on the camera: the drops don't travel with it.
    shared.center.value.set(Math.round(camera.look[0] / 4) * 4, Math.round(lerp(camera.look[2], camera.pos[2], 0.35) / 4) * 4);
    shared.fall.value.set(wind.dir[0] * wind.strength * 0.5, -1, wind.dir[1] * wind.strength * 0.5);
    shared.ground.value = ground ?? 0;
    shared.tint.value.set(mixHex(light.horizon, "#ffffff", 0.55 + 0.3 * flash)).multiplyScalar(0.75 + 0.35 * flash + 0.2 * Math.min(1, light.ambientIntensity / 2));
    shared.strength.value = 0.62;
    for (let i = 0; i < MAX_DRY; i++) {
      const s = dry[i];
      shared.dry.value[i].set(s?.at[0] ?? 0, s?.at[1] ?? 0, (s?.size[0] ?? 0) / 2, (s?.size[1] ?? 0) / 2);
      shared.dryTop.value[i] = s?.height ?? -99;
    }
  }, -4);
  return (
    <>
      <mesh geometry={drops} material={materials[0]} layers={NO_INK} frustumCulled={false} renderOrder={7} />
      {ground === null ? null : (
        <>
          <mesh geometry={hits} material={materials[1]} layers={NO_INK} frustumCulled={false} renderOrder={6} />
          <mesh geometry={hits} material={materials[2]} layers={NO_INK} frustumCulled={false} renderOrder={6} />
        </>
      )}
    </>
  );
};

const PUDDLE_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorld;
uniform vec3 sky;
uniform vec3 deep;
uniform float time;
uniform float rain;
uniform float seed;
uniform vec2 size;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  vec2 q = vUv * 2.0 - 1.0;
  float a = atan(q.y, q.x);
  float edge = 0.8 + 0.09 * sin(a * 3.0 + seed) + 0.06 * sin(a * 5.0 + seed * 2.3) + 0.035 * sin(a * 8.0 - seed);
  float r = length(q) / edge;
  if (r > 1.0) discard;
  vec3 toCam = normalize(cameraPosition - vWorld);
  float glance = 1.0 - toCam.y;
  vec2 m = q * size;
  float wave = 0.0;
  for (int i = 0; i < 9; i++) {
    float fi = float(i) + seed * 3.0;
    float beat = time * (0.9 + 0.5 * hash(vec2(fi, 1.0))) + hash(vec2(fi, 2.0)) * 5.0;
    float turn = floor(beat);
    float life = fract(beat);
    vec2 c = (vec2(hash(vec2(fi, turn)), hash(vec2(turn, fi))) * 2.0 - 1.0) * size * 0.72;
    float ring = length(m - c) - life * 0.42;
    wave += smoothstep(0.035, 0.0, abs(ring)) * (1.0 - life);
  }
  vec3 c = mix(deep, sky, clamp(0.3 + glance * 0.75 + 0.08 * sin(m.x * 5.0 + m.y * 9.0 + time * 1.3), 0.0, 1.0));
  c = mix(c, vec3(1.0), min(1.0, wave) * 0.5 * rain);
  c = mix(c, deep * 0.35, smoothstep(0.9, 0.97, r));
  gl_FragColor = vec4(c, smoothstep(1.0, 0.94, r) * 0.9);
}`;

const PUDDLE_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorld;
void main() {
  vUv = uv;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

/** A puddle that takes the colour of the sky, with the rings of the rain. */
export const Puddle: React.FC<{ position?: Vec3; size?: readonly [number, number]; turn?: number; /** 0..1 rings of drops (default 1). */ rain?: number; seed?: number }> = ({ position = [0, 0, 0], size = [1.6, 1], turn = 0, rain = 1, seed = 1 }) => {
  const { frame, light } = useWorld();
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: PUDDLE_VERT, fragmentShader: PUDDLE_FRAG, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
        uniforms: { sky: { value: new THREE.Color() }, deep: { value: new THREE.Color() }, time: { value: 0 }, rain: { value: 1 }, seed: { value: 1 }, size: { value: new THREE.Vector2() } },
      }),
    [],
  );
  useEffect(() => () => material.dispose(), [material]);
  useFrame(() => {
    const u = material.uniforms;
    u.sky.value.set(mixHex(light.skyMid, light.horizon, 0.5));
    u.deep.value.set(mixHex(light.skyTop, "#2a2733", 0.5));
    u.time.value = frame / 30;
    u.rain.value = rain;
    u.seed.value = seed * 1.7;
    u.size.value.set(size[0] / 2, size[1] / 2);
  }, -4);
  return (
    <mesh position={[position[0], position[1] + 0.022, position[2]]} rotation={[-Math.PI / 2, 0, (turn * Math.PI) / 180]} material={material} layers={NO_INK} renderOrder={1}>
      <planeGeometry args={[size[0], size[1]]} />
    </mesh>
  );
};

/** A roof of dark clouds that goes with the wind and lights up with the lightning. */
export const StormClouds: React.FC<{ amount?: number; height?: number; color?: string; seed?: number }> = ({ amount = 1, height = 26, color, seed = 1 }) => {
  const { light, wind, flash } = useWorld();
  const tone = color ?? mixHex(mixHex(light.skyTop, "#3a4152", 0.55), "#dfe4ff", 0.45 * flash);
  const n = Math.round(16 * amount);
  return (
    <>
      {Array.from({ length: n }, (_, i) => {
        const row = i % 3;
        return (
          <Cloud
            key={i}
            seed={seed * 40 + i}
            size={lerp(20, 32, rnd("storm-s", seed, i))}
            drift={0.01 + 0.02 * wind.strength * wind.dir[0] * (1 + row * 0.2)}
            color={mixHex(tone, "#1d2130", 0.16 * row)}
            position={[((i + rnd("storm-x", seed, i) * 0.8) / n - 0.5) * 190, height + row * 8 + rnd1("storm-y", seed, i) * 4, -62 - row * 14]}
          />
        );
      })}
    </>
  );
};
