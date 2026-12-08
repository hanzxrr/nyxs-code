// The real look's weather: rain of thin streaks (each drop as a camera at 1/50 s sees it), crowns of spray where it
// lands, puddles that mirror the world and ripple, storm clouds of lit soft masses under a grey ceiling, snow of soft
// flakes that blur near the lens, photographed autumn leaves that tumble, and motes of dust in the light. Like the
// drawn weather, everything is a pure function of the frame.
import { useFrame } from "@react-three/fiber";
import React, { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { mixHex } from "./light";
import { clamp, dist3, lerp, rnd, rnd1, type Vec3 } from "./math";
import { NO_INK } from "./pipeline";
import { loadTexture } from "./realism";
import { useLoaded } from "./stage";
import { DRY_GLSL, MAX_DRY, scattered, type Dry } from "./rainshared";
import { useWorld } from "./World";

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
  float speed = 9.0 * (0.85 + 0.3 * aDrop.w);
  float y = mod(aDrop.y * top - time * speed, top);
  vec3 p = vec3(center.x + (aDrop.x - 0.5) * range * 2.0, y, center.y + (aDrop.z - 0.5) * range * 2.0);
  p.xz += fall.xz / -fall.y * (top * 0.35 - y);
  vec3 along = normalize(fall);
  vec3 toCam = cameraPosition - p;
  float d = length(toCam);
  vec3 across = normalize(cross(along, toCam));
  // A drop is 2 mm across, but never thinner than about a pixel; the shutter stretches it along its fall.
  float w = 0.003 + 0.0011 * d;
  p += across * position.x * w + along * position.y * speed / 50.0;
  vWorld = p;
  vAlpha = smoothstep(0.6, 2.2, d) * (1.0 - smoothstep(range * 0.7, range * 1.05, d)) * (0.45 + 0.55 * aDrop.w) * clamp(1.6 / (0.6 + d * 0.12), 0.25, 1.0);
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
  if (sheltered(vWorld) || vWorld.y < 0.01) discard;
  float side = 1.0 - abs(vUv.x * 2.0 - 1.0);
  // Brighter at its head, a fading trail behind: the drop's own blur.
  float a = side * side * smoothstep(0.0, 0.85, vUv.y) * (1.0 - smoothstep(0.9, 1.0, vUv.y));
  gl_FragColor = vec4(tint, a * vAlpha * strength);
}`;

const CROWN_VERT = /* glsl */ `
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
varying float vSeed;
float hash(float n) { return fract(sin(n) * 43758.5453); }
void main() {
  vUv = uv;
  float beat = time * (2.0 + 1.2 * aDrop.w) + aDrop.y * 7.0;
  float turn = floor(beat);
  vLife = fract(beat) * 3.0;
  vSeed = hash(turn * 3.7 + aDrop.x * 17.0);
  vec2 at = vec2(hash(turn * 12.9898 + aDrop.x * 78.233), hash(turn * 39.346 + aDrop.z * 11.135)) - 0.5;
  vec3 root = vec3(center.x + at.x * range * 1.6, ground + 0.004, center.y + at.y * range * 1.6);
  float d = distance(cameraPosition, root);
  vec3 p = root;
  float size = 0.07 + 0.04 * aDrop.w;
  if (flat_ > 0.5) p += vec3(position.x, 0.0, -position.y) * size * 2.2;
  else {
    vec2 f = normalize(cameraPosition.xz - root.xz);
    p += vec3(f.y, 0.0, -f.x) * position.x * size + vec3(0.0, (position.y + 0.5) * size, 0.0);
  }
  vWorld = root + vec3(0.0, 0.03, 0.0);
  vAlpha = (1.0 - smoothstep(range * 0.45, range * 0.8, d)) * smoothstep(0.8, 2.0, d);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const CROWN_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorld;
varying float vLife;
varying float vAlpha;
varying float vSeed;
uniform vec3 tint;
uniform float strength;
uniform float flat_;
${DRY_GLSL}
void main() {
  if (vLife > 1.0 || sheltered(vWorld)) discard;
  vec2 q = vUv * 2.0 - 1.0;
  float a = 0.0;
  if (flat_ > 0.5) {
    // The ring the drop leaves on wet ground: thin, spreading, gone in a blink.
    float r = length(q);
    a = smoothstep(0.05, 0.0, abs(r - (0.1 + 0.85 * vLife))) * (1.0 - vLife) * 0.55;
  } else {
    // A crown: a thin rim that rises and falls back, and droplets thrown out of it.
    float rim = smoothstep(0.06, 0.0, abs(q.y + 1.0 - 1.1 * vLife * (1.0 - vLife) * 2.6 * (1.0 - q.x * q.x)));
    a = rim * step(abs(q.x), 0.55 * (0.3 + vLife)) * 0.4;
    for (int i = 0; i < 6; i++) {
      float k = (float(i) - 2.5) / 2.5 + (vSeed - 0.5) * 0.3;
      float rise = (1.0 - abs(k) * 0.5) * 2.4;
      vec2 c = vec2(k * vLife * 1.05, -1.0 + rise * vLife - 2.2 * vLife * vLife);
      a = max(a, 0.8 * smoothstep(0.06, 0.015, length(q - c)));
    }
    a *= 1.0 - vLife * vLife;
  }
  gl_FragColor = vec4(tint, a * vAlpha * strength);
}`;

/** Rain as a camera sees it: thin streaks, more seen against the dark, with crowns and rings where it lands. */
export const RealRain: React.FC<{ amount?: number; range?: number; ground?: number | null; dry?: readonly Dry[]; seed?: number }> = ({ amount = 1, range = 14, ground = 0, dry = [], seed = 1 }) => {
  const { frame, camera, light, wind, flash } = useWorld();
  const n = Math.max(1, Math.round(8000 * Math.min(amount, 3)));
  const drops = useMemo(() => scattered(n, seed), [n, seed]);
  const hits = useMemo(() => scattered(Math.max(1, Math.round(n / 5)), seed + 7), [n, seed]);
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
    return [make(DROP_VERT, DROP_FRAG, 0), make(CROWN_VERT, CROWN_FRAG, 1), make(CROWN_VERT, CROWN_FRAG, 0)] as const;
  }, [shared]);
  useEffect(() => () => materials.forEach((m) => m.dispose()), [materials]);
  useEffect(() => () => drops.dispose(), [drops]);
  useEffect(() => () => hits.dispose(), [hits]);
  useFrame(() => {
    shared.time.value = frame / 30;
    shared.range.value = range;
    shared.top.value = range;
    shared.center.value.set(Math.round(camera.look[0] / 4) * 4, Math.round(lerp(camera.look[2], camera.pos[2], 0.35) / 4) * 4);
    shared.fall.value.set(wind.dir[0] * wind.strength * 0.45, -1, wind.dir[1] * wind.strength * 0.45);
    shared.ground.value = ground ?? 0;
    // Drops take the sky's light: pale grey, near white in a lightning.
    shared.tint.value.set(mixHex(light.horizon, "#ffffff", 0.6 + 0.35 * flash)).multiplyScalar(0.8 + 0.8 * flash + 0.25 * Math.min(1, light.ambientIntensity / 2));
    shared.strength.value = 0.85;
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

const MIRROR_VERT = /* glsl */ `
uniform mat4 textureMatrix;
varying vec4 vProj;
varying vec2 vUv;
varying vec3 vWorld;
void main() {
  vUv = uv;
  vProj = textureMatrix * vec4(position, 1.0);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const MIRROR_FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec3 color;
uniform vec3 deep;
uniform float time;
uniform float rain;
uniform float seed;
uniform vec2 size;
varying vec4 vProj;
varying vec2 vUv;
varying vec3 vWorld;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  vec2 q = vUv * 2.0 - 1.0;
  float a = atan(q.y, q.x);
  float edge = 0.8 + 0.09 * sin(a * 3.0 + seed) + 0.06 * sin(a * 5.0 + seed * 2.3) + 0.035 * sin(a * 8.0 - seed);
  float r = length(q) / edge;
  if (r > 1.0) discard;
  vec2 m = q * size;
  // Rings of the drops: each bends the surface as it spreads, which shifts what the water mirrors.
  vec2 bend = vec2(0.0);
  float shine = 0.0;
  for (int i = 0; i < 40; i++) {
    float fi = float(i) + seed * 3.0;
    float beat = time * (1.6 + 0.9 * hash(vec2(fi, 1.0))) + hash(vec2(fi, 2.0)) * 5.0;
    float turn = floor(beat);
    float life = fract(beat);
    vec2 c = (vec2(hash(vec2(fi, turn)), hash(vec2(turn, fi))) * 2.0 - 1.0) * size * 0.75;
    vec2 off = m - c;
    float dist = length(off);
    float ring = dist - life * 0.13;
    float wave = sin(ring * 160.0) * exp(-ring * ring * 4000.0) * (1.0 - life) * (1.0 - life) * rain;
    bend += off / max(dist, 1e-3) * wave * 0.008;
    shine += max(wave, 0.0) * 0.06;
  }
  vec3 toCam = normalize(cameraPosition - vWorld);
  float cosT = clamp(toCam.y, 0.0, 1.0);
  // Water mirrors little looking down into it and nearly all at a glance.
  float fres = 0.04 + 0.96 * pow(1.0 - cosT, 5.0);
  fres = max(fres, 0.35);
  vec4 pr = vProj;
  pr.xy += bend * pr.w;
  vec3 mirrored = texture2DProj(tDiffuse, pr).rgb;
  vec3 c = mix(deep, mirrored, fres) + vec3(shine) * color;
  // The rim, where it is shallow and the wet ground shows.
  c = mix(c, deep * 0.8, smoothstep(0.86, 1.0, r) * 0.6);
  gl_FragColor = vec4(c, smoothstep(1.0, 0.93, r));
  #include <colorspace_fragment>
}`;

/** A puddle that truly mirrors the world above it, broken by the rings of the rain. */
export const RealPuddle: React.FC<{ position?: Vec3; size?: readonly [number, number]; turn?: number; rain?: number; seed?: number }> = ({ position = [0, 0, 0], size = [1.6, 1], turn = 0, rain = 1, seed = 1 }) => {
  const { frame, light } = useWorld();
  const mirror = useMemo(() => {
    const r = new Reflector(new THREE.PlaneGeometry(size[0], size[1]), {
      textureWidth: 1024,
      textureHeight: 1024,
      clipBias: 0.003,
      multisample: 4,
      shader: {
        name: "NyxsPuddle",
        uniforms: {
          color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null },
          deep: { value: new THREE.Color() }, time: { value: 0 }, rain: { value: 1 }, seed: { value: 1 }, size: { value: new THREE.Vector2() },
        },
        vertexShader: MIRROR_VERT,
        fragmentShader: MIRROR_FRAG,
      },
    });
    const m = r.material as THREE.ShaderMaterial;
    m.transparent = true;
    m.depthWrite = false;
    m.polygonOffset = true;
    m.polygonOffsetFactor = -3;
    m.polygonOffsetUnits = -3;
    // The mirror's camera sees what the frame's camera sees: the kit draws most of a real world on its own layer.
    const before = r.onBeforeRender;
    r.onBeforeRender = function (renderer, scene, camera, ...rest) {
      r.getReflectionCamera(camera).layers.mask = camera.layers.mask;
      before.call(r, renderer, scene, camera, ...rest);
    };
    r.layers.set(NO_INK);
    r.renderOrder = 1;
    return r;
  }, [size[0], size[1]]);
  useEffect(() => () => mirror.dispose(), [mirror]);
  useFrame(() => {
    const u = (mirror.material as THREE.ShaderMaterial).uniforms;
    u.color.value.set("#ffffff").multiplyScalar(0.6);
    u.deep.value.set(mixHex(light.ambientGround, "#1a1816", 0.75));
    u.time.value = frame / 30;
    u.rain.value = rain;
    u.seed.value = seed * 1.7;
    u.size.value.set(size[0] / 2, size[1] / 2);
  }, -4);
  return <primitive object={mirror} position={[position[0], position[1] + 0.012, position[2]]} rotation={[-Math.PI / 2, 0, (turn * Math.PI) / 180]} />;
};

const drawn = new Map<string, THREE.CanvasTexture>();
function canvasTexture(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const had = drawn.get(key);
  if (had) return had;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  drawn.set(key, t);
  return t;
}

/** A lump of cloud: many soft blobs, lit from above and grey underneath. */
function cloudPuff(variant: number) {
  return canvasTexture(`cloudpuff${variant}`, 256, 256, (g) => {
    for (let i = 0; i < 90; i++) {
      const a = rnd("cpa", variant, i) * Math.PI * 2;
      const r = Math.sqrt(rnd("cpr", variant, i)) * 70;
      const x = 128 + Math.cos(a) * r;
      const y = 128 + Math.sin(a) * r * 0.8;
      const s = 12 + rnd("cps", variant, i) * 34;
      const blob = g.createRadialGradient(x, y, 0, x, y, s);
      blob.addColorStop(0, `rgba(255,255,255,${0.2 + 0.2 * rnd("cpo", variant, i)})`);
      blob.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = blob;
      g.fillRect(x - s, y - s, s * 2, s * 2);
    }
    g.globalCompositeOperation = "source-atop";
    const shade = g.createLinearGradient(0, 50, 0, 220);
    shade.addColorStop(0, "rgba(255,255,255,0)");
    shade.addColorStop(1, "rgba(60,64,74,0.7)");
    g.fillStyle = shade;
    g.fillRect(0, 0, 256, 256);
    g.globalCompositeOperation = "destination-in";
    const edge = g.createRadialGradient(128, 128, 30, 128, 128, 126);
    edge.addColorStop(0, "rgba(0,0,0,1)");
    edge.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = edge;
    g.fillRect(0, 0, 256, 256);
  });
}

type Soft = { pos: Vec3; size: number; spin: number; alpha: number; color: THREE.Color; stretch?: number };

/** Soft cards facing the camera, each its own colour and opacity, drawn back to front. */
const SoftCards: React.FC<{ texture: THREE.Texture; bits: readonly Soft[]; max: number; glow?: boolean; fog?: boolean; order?: number }> = ({ texture, bits, max, glow, fog = true, order = 5 }) => {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const geometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(1, 1);
    g.setAttribute("aAlpha", new THREE.InstancedBufferAttribute(new Float32Array(max), 1));
    return g;
  }, [max]);
  const material = useMemo(() => {
    const m = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending, fog });
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aAlpha;\nvarying float vAlpha;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvAlpha = aAlpha;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vAlpha;").replace("#include <map_fragment>", "#include <map_fragment>\ndiffuseColor.a *= vAlpha;");
    };
    m.customProgramCacheKey = () => `nyxs-soft-${glow ? 1 : 0}-${fog ? 1 : 0}`;
    return m;
  }, [texture, glow, fog]);
  useEffect(() => () => {
    geometry.dispose();
    material.dispose();
  }, [geometry, material]);
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), q: new THREE.Quaternion(), z: new THREE.Quaternion(), p: new THREE.Vector3(), s: new THREE.Vector3(), axis: new THREE.Vector3(0, 0, 1) }), []);
  useFrame(({ camera }) => {
    const im = mesh.current;
    if (!im) return;
    const order = bits.slice(0, max).map((b) => ({ b, d: camera.position.distanceToSquared(tmp.p.set(b.pos[0], b.pos[1], b.pos[2])) })).sort((a, b) => b.d - a.d);
    const alpha = geometry.getAttribute("aAlpha") as THREE.InstancedBufferAttribute;
    order.forEach(({ b }, n) => {
      tmp.q.copy(camera.quaternion).multiply(tmp.z.setFromAxisAngle(tmp.axis, b.spin));
      tmp.m.compose(tmp.p.set(b.pos[0], b.pos[1], b.pos[2]), tmp.q, tmp.s.set(b.size, b.size * (b.stretch ?? 1), 1));
      im.setMatrixAt(n, tmp.m);
      im.setColorAt(n, b.color);
      alpha.setX(n, clamp(b.alpha));
    });
    im.count = order.length;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    alpha.needsUpdate = true;
  }, -4);
  return <instancedMesh ref={mesh} args={[geometry, material, max]} layers={NO_INK} frustumCulled={false} renderOrder={order} />;
};

const DOME_FRAG = /* glsl */ `
varying vec3 vDir;
uniform vec3 top;
uniform vec3 low;
uniform float time;
uniform float cover;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec3 d = normalize(vDir);
  if (d.y < -0.05) discard;
  // The underside of a cloud deck, seen in perspective: its lumps shrink towards the horizon.
  vec2 p = d.xz / max(d.y + 0.08, 0.02) * 1.4 + vec2(time * 0.02, time * 0.006);
  float n = 0.0;
  float a = 0.55;
  for (int i = 0; i < 5; i++) { n += a * noise(p); p *= 2.1; a *= 0.5; }
  vec3 c = mix(low, top, smoothstep(0.0, 0.6, d.y)) * (0.75 + 0.5 * n);
  gl_FragColor = vec4(c, cover * smoothstep(-0.05, 0.08, d.y));
}`;

/** A ceiling of storm cloud over the whole sky, under the soft masses: no blue shows through a storm. */
const Overcast: React.FC<{ top: string; low: string; cover: number }> = ({ top, low, cover }) => {
  const { camera, frame } = useWorld();
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: "varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: DOME_FRAG,
        side: THREE.BackSide,
        transparent: true,
        depthWrite: false,
        fog: false,
        uniforms: { top: { value: new THREE.Color() }, low: { value: new THREE.Color() }, time: { value: 0 }, cover: { value: 1 } },
      }),
    [],
  );
  useEffect(() => () => material.dispose(), [material]);
  useFrame(() => {
    material.uniforms.top.value.set(top);
    material.uniforms.low.value.set(low);
    material.uniforms.time.value = frame / 30;
    material.uniforms.cover.value = cover;
  }, -4);
  return (
    <mesh material={material} layers={NO_INK} renderOrder={-99} position={camera.pos as [number, number, number]} frustumCulled={false}>
      <sphereGeometry args={[580, 48, 24]} />
    </mesh>
  );
};

/** Storm clouds: a grey ceiling and heavy lit masses drifting with the wind, flaring in the lightning. */
export const RealStormClouds: React.FC<{ amount?: number; height?: number; color?: string; seed?: number }> = ({ amount = 1, height = 26, color, seed = 1 }) => {
  const { frame, light, wind, flash, camera } = useWorld();
  const base = new THREE.Color(color ?? mixHex(light.skyTop, "#4a505c", 0.5));
  const lit = new THREE.Color(mixHex(light.horizon, "#dfe4ff", 0.5 * flash));
  const n = Math.round(14 * amount);
  const bits: Soft[] = [];
  const drift = frame * (0.02 + 0.05 * wind.strength) * (wind.dir[0] >= 0 ? 1 : -1);
  const toward = [camera.look[0] - camera.pos[0], camera.look[2] - camera.pos[2]];
  const l = Math.hypot(toward[0], toward[1]) || 1;
  for (let i = 0; i < n; i++) {
    const row = i % 3;
    const far = 70 + row * 30 + rnd("sc-f", seed, i) * 20;
    const across = (((i + rnd("sc-x", seed, i) * 0.8) / n - 0.5) * 2.4 * far + drift + 400) % 800 - 400;
    const cx = camera.pos[0] + (toward[0] / l) * far - (toward[1] / l) * across;
    const cz = camera.pos[2] + (toward[1] / l) * far + (toward[0] / l) * across;
    const cy = height + row * 6 + rnd1("sc-y", seed, i) * 4;
    const big = lerp(16, 30, rnd("sc-s", seed, i));
    for (let k = 0; k < 44; k++) {
      const u = rnd("sc-pu", seed, i, k);
      const a = rnd("sc-pa", seed, i, k) * Math.PI * 2;
      const r = Math.sqrt(rnd("sc-pr", seed, i, k));
      const y = (u - 0.35) * big * 0.35;
      const up = clamp(0.5 + y / (big * 0.3));
      bits.push({
        pos: [cx + Math.cos(a) * r * big, cy + y, cz + Math.sin(a) * r * big * 0.6],
        size: big * lerp(0.3, 0.6, rnd("sc-ps", seed, i, k)),
        spin: rnd1("sc-sp", seed, i, k) * 3,
        alpha: 0.7 + 0.3 * rnd("sc-al", seed, i, k),
        // Dark undersides, paler tops, all of it white for an instant in a lightning.
        color: base.clone().lerp(lit, 0.15 + 0.35 * up).multiplyScalar(0.7 + 0.5 * up + 1.6 * flash),
      });
    }
  }
  const ceiling = mixHex(light.skyTop, "#3b414d", 0.5);
  return (
    <>
      <Overcast top={mixHex(ceiling, "#e8ecff", 0.5 * flash)} low={mixHex(light.horizon, "#7c8594", 0.5)} cover={clamp(0.6 + 0.4 * amount)} />
      <SoftCards texture={cloudPuff(seed % 3)} bits={bits} max={bits.length} fog={false} order={-50} />
    </>
  );
};

function flakeTexture() {
  return canvasTexture("flake", 64, 64, (g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, "rgba(255,255,255,1)");
    r.addColorStop(0.35, "rgba(255,255,255,0.85)");
    r.addColorStop(0.7, "rgba(255,255,255,0.25)");
    r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
  });
}

/** Snow: soft flakes that tumble down and drift; those near the lens are large and out of focus. */
const RealSnow: React.FC<{ amount: number; range: number; seed: number; color?: string }> = ({ amount, range, seed, color }) => {
  const { frame, camera, light, wind } = useWorld();
  const n = Math.round(3000 * amount);
  const s = frame / 30;
  const top = range * 0.9;
  const cx = Math.round(camera.look[0] / range) * range;
  const cz = Math.round(camera.look[2] / range) * range;
  // Snow is brighter than the overcast it falls from: it takes the light of the whole sky.
  const lit = new THREE.Color(color ?? "#ffffff").multiplyScalar(clamp((light.sunIntensity * 0.4 + light.ambientIntensity) / 1.2, 0.9, 1.25));
  const bits: Soft[] = [];
  for (let i = 0; i < n; i++) {
    const k = rnd("sn-k", seed, i);
    const speed = 0.9 * (0.7 + 0.6 * k);
    const y = (((rnd("sn-y", seed, i) * top - s * speed) % top) + top) % top;
    const blow = wind.strength * 1.5 * (top - y);
    const pos: Vec3 = [
      cx + rnd1("sn-x", seed, i) * range + Math.sin(s * (0.7 + k) + k * 9) * 0.35 + wind.dir[0] * blow,
      y,
      cz + rnd1("sn-z", seed, i) * range + Math.cos(s * 0.8 + k * 7) * 0.25 + wind.dir[1] * blow,
    ];
    const d = dist3(pos, camera.pos);
    // Within 1.5 m a flake is out of focus: bigger and fainter, never a blot.
    const near = clamp((1.8 - d) / 1.2);
    bits.push({ pos, size: (0.022 + 0.02 * k) * (1 + near * 3) + d * 0.0035, spin: 0, alpha: (1 - near * 0.65) * clamp((d - 0.4) / 0.6), color: lit, stretch: 1.2 });
  }
  return <SoftCards texture={flakeTexture()} bits={bits} max={n} order={6} />;
};

/** Motes of dust or pollen hanging in the light: tiny, slow, glinting as they turn. */
const RealMotes: React.FC<{ amount: number; range: number; seed: number; color?: string }> = ({ amount, range, seed, color }) => {
  const { frame, camera, light } = useWorld();
  const n = Math.round(160 * amount);
  const s = frame / 30;
  const r = range * 0.5;
  const base = new THREE.Color(color ?? "#fff1c8").multiplyScalar(0.6 + 0.5 * Math.min(1, light.sunIntensity / 2));
  const bits: Soft[] = [];
  for (let i = 0; i < n; i++) {
    const k = rnd("mo-k", seed, i);
    const pos: Vec3 = [
      camera.look[0] + rnd1("mo-x", seed, i) * r + Math.sin(s * 0.3 * (0.5 + k) + k * 9) * 0.3,
      0.3 + rnd("mo-y", seed, i) * r * 0.5 + Math.sin(s * 0.21 + k * 5) * 0.2 + s * 0.02 * (k - 0.3),
      camera.look[2] + rnd1("mo-z", seed, i) * r + Math.cos(s * 0.27 * (0.5 + k) + k * 7) * 0.3,
    ];
    const glint = 0.35 + 0.65 * Math.max(0, Math.sin(s * (2 + 3 * k) + k * 40)) ** 3;
    const d = dist3(pos, camera.pos);
    bits.push({ pos, size: 0.014 + 0.004 * d, spin: 0, alpha: glint * clamp((d - 0.5) / 1), color: base });
  }
  return <SoftCards texture={flakeTexture()} bits={bits} max={n} glow order={7} />;
};

const LEAF = new THREE.PlaneGeometry(1, 1, 2, 2);
const AUTUMN = ["#ffffff", "#ffd2a8", "#ff9f80", "#fff0a0", "#e8b070", "#ffc090"];

/** Photographed maple leaves in autumn colours that tumble, flutter and drift down. */
const RealLeaves: React.FC<{ amount: number; range: number; seed: number; color?: string }> = ({ amount, range, seed, color }) => {
  const { frame, camera, wind } = useWorld();
  const t = useLoaded("maple_autumn", () => Promise.all([loadTexture("media/plantsreal/maple_autumn.png", true), loadTexture("media/plantsreal/maple_leaf_nor.png", false)]));
  const n = Math.round(60 * amount);
  const mesh = useRef<THREE.InstancedMesh>(null);
  const material = useMemo(() => {
    if (!t) return null;
    const [c, nm] = t.map((x) => {
      const u = x.clone();
      u.wrapS = u.wrapT = THREE.ClampToEdgeWrapping;
      u.needsUpdate = true;
      return u;
    });
    return new THREE.MeshStandardMaterial({ map: c, normalMap: nm, alphaTest: 0.5, alphaToCoverage: true, roughness: 0.75, side: THREE.DoubleSide });
  }, [t]);
  useEffect(() => () => material?.dispose(), [material]);
  const colors = useMemo(() => Array.from({ length: n }, (_, i) => new THREE.Color(color ?? AUTUMN[Math.floor(rnd("lf-c", seed, i) * AUTUMN.length)])), [n, seed, color]);
  const s = frame / 30;
  const top = range * 0.9;
  const cx = Math.round(camera.look[0] / range) * range;
  const cz = Math.round(camera.look[2] / range) * range;
  useLayoutEffect(() => {
    const im = mesh.current;
    if (!im) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const v = new THREE.Vector3();
    const sc = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const k = rnd("lf-k", seed, i);
      const speed = 0.8 * (0.7 + 0.6 * k);
      const y = (((rnd("lf-y", seed, i) * top - s * speed) % top) + top) % top;
      const blow = wind.strength * 2 * (top - y);
      // A falling leaf swings from side to side like a pendulum and turns over as it goes.
      const swing = Math.sin(s * (1.6 + k) + k * 11);
      v.set(cx + rnd1("lf-x", seed, i) * range + swing * 0.5 + wind.dir[0] * blow, y, cz + rnd1("lf-z", seed, i) * range + Math.cos(s * (1.1 + k) + k * 5) * 0.3 + wind.dir[1] * blow);
      e.set(-Math.PI / 2 + swing * 0.9 + s * (0.6 + k) * (k > 0.5 ? 1 : -1), s * (0.4 + k) + k * 20, swing * 0.6);
      const size = 0.15 * (0.75 + 0.5 * rnd("lf-s", seed, i));
      im.setMatrixAt(i, m.compose(v, q.setFromEuler(e), sc.set(size, size, size)));
      im.setColorAt(i, colors[i]);
    }
    im.count = n;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
  });
  return material ? <instancedMesh ref={mesh} args={[LEAF, material, Math.max(1, n)]} layers={NO_INK} castShadow receiveShadow frustumCulled={false} /> : null;
};

/** Snow, falling leaves or motes, real. */
export const RealFlakes: React.FC<{ kind: "snow" | "leaves" | "motes"; amount?: number; range?: number; seed?: number; color?: string }> = ({ kind, amount = 1, range = 12, seed = 1, color }) =>
  kind === "snow" ? <RealSnow amount={amount} range={range} seed={seed} color={color} /> : kind === "leaves" ? <RealLeaves amount={amount} range={range} seed={seed} color={color} /> : <RealMotes amount={amount} range={range} seed={seed} color={color} />;
