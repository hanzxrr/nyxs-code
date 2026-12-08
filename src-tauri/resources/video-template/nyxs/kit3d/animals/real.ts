// The "real" look of animals: the same bones and muscles, with hair grown in shells over the skin, glossy eyes,
// a wet nose and physical materials that take the light of the sky. Used when the world's look is "real".
import * as THREE from "three";
import type { Vec3 } from "../math";
import type { Eye } from "./body";
import type { Joint, Skin } from "./mesh";

/** How an animal's hair grows. Lengths in metres of the animal as built (before `size`). */
export type FurSpec = {
  /** Length of hair by the start of a bone's name; the first that matches wins, "" for the rest. */
  length: readonly (readonly [string, number])[];
  /** Strands per metre, across. */
  density: number;
  /** How much the hair lies along the body: 0 stands straight out. */
  comb: number;
  /** How far the tips stand off the skin, in lengths of hair (default 1): lying hair stands off little. */
  stand?: number;
  /** Shells of hair over the skin. */
  shells: number;
  /** How dark the hair is at its root, in the shade of the rest (0 black .. 1 as the tips). */
  root: number;
  /** Locks a metre: hair gathers in them and they end at their own length. */
  clump: number;
  roughness: number;
  /** Sheen colour multiplier over the coat: the soft shine along hair. */
  sheen: number;
  /** Places with no hair, in bind space: eyes, nose, lips. */
  bare?: readonly { at: Vec3; r: number; soft?: number }[];
  /** Short and fine on a face, as on a dog's muzzle: places where hair is this much as long. */
  short?: readonly { at: Vec3; r: number; k: number }[];
  /** A bird's body: overlapping feathers this many a metre, their tips lighter (+) or darker (-). */
  plumage?: { scale: number; edge: number };
};

const GLSL_COMMON = /* glsl */ `
float rfHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
vec3 rfHash3(vec3 p) { return vec3(rfHash(p), rfHash(p + 19.19), rfHash(p + 47.37)); }
float rfNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(rfHash(i), rfHash(i + vec3(1, 0, 0)), f.x), mix(rfHash(i + vec3(0, 1, 0)), rfHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(rfHash(i + vec3(0, 0, 1)), rfHash(i + vec3(1, 0, 1)), f.x), mix(rfHash(i + vec3(0, 1, 1)), rfHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}`;

/** One shell of hair: 0 is the skin under the hair, up to 1 its longest tips. */
function furShellMaterial(spec: FurSpec, shell: number) {
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: spec.roughness,
    metalness: 0,
    sheen: 1,
    sheenRoughness: 0.55,
    sheenColor: new THREE.Color(spec.sheen, spec.sheen, spec.sheen),
    specularIntensity: 0.35,
  });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.furShell = { value: shell };
    sh.uniforms.furComb = { value: spec.comb };
    sh.uniforms.furStand = { value: spec.stand ?? 1 };
    sh.uniforms.furDensity = { value: spec.density };
    sh.uniforms.furClump = { value: spec.clump };
    sh.uniforms.furRoot = { value: spec.root };
    sh.uniforms.featherScale = { value: spec.plumage?.scale ?? 0 };
    sh.uniforms.featherEdge = { value: spec.plumage?.edge ?? 0 };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 aFlow;\nattribute float aFur;\nuniform float furShell;\nuniform float furComb;\nuniform float furStand;\nvarying vec3 vBase;\nvarying vec3 vLies;\nvarying float vFur;")
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `#include <begin_vertex>
        vBase = position;
        vLies = aFlow;
        vFur = aFur;
        // The skin sits under the hair; the tips go out and lie back along the body.
        transformed += normal * (aFur * furShell * furStand - 0.4 * min(aFur * furStand, 0.01)) + aFlow * aFur * furComb * furShell * furShell;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform float furShell;\nuniform float furDensity;\nuniform float furClump;\nuniform float furRoot;\nuniform float featherScale;\nuniform float featherEdge;\nvarying vec3 vBase;\nvarying vec3 vLies;\nvarying float vFur;\n${GLSL_COMMON}`)
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
        {
          // Hair gathers in locks: towards its tip a strand leans to the middle of its lock, so locks end in points.
          float t = furShell;
          vec3 lq = vBase * furClump;
          vec3 lb = floor(lq - 0.5);
          float ld = 9.0;
          vec3 lockAt = vBase;
          vec3 lockCell = lb;
          for (int i = 0; i <= 1; i++) for (int j = 0; j <= 1; j++) for (int k = 0; k <= 1; k++) {
            vec3 cc = lb + vec3(float(i), float(j), float(k));
            vec3 p = cc + rfHash3(cc + 11.0) * 0.7 + 0.15;
            float d = length(lq - p);
            if (d < ld) { ld = d; lockAt = p / furClump; lockCell = cc; }
          }
          vec3 at = mix(vBase, lockAt, clamp(t * t * 0.85, 0.0, 0.85));
          // Strands live in cells along the skin; each has its own length and tone.
          // A turned, warped grid: an even one shows rings where the skin runs along its planes.
          const mat3 turned = mat3(0.7071, 0.4082, -0.5774, -0.7071, 0.4082, -0.5774, 0.0, 0.8165, 0.5774);
          vec3 g = turned * (at * furDensity) + (vec3(rfNoise(at * 140.0), rfNoise(at * 140.0 + 9.1), rfNoise(at * 140.0 + 4.7)) - 0.5) * 2.5;
          vec3 cell = floor(g);
          vec3 off = fract(g) - (rfHash3(cell) * 0.5 + 0.25);
          float lock = rfHash(lockCell + 5.0);
          float tall = mix(0.55, 1.0, rfHash(cell + 7.1)) * mix(0.65, 1.1, lock) * (1.0 - 0.35 * smoothstep(0.35, 0.0, ld));
          if (t > 0.0) {
            if (vFur < 0.0006 || t > tall) discard;
            if (length(off) > 0.62 * (1.0 - 0.8 * t / tall)) discard;
          }
          float hairy = smoothstep(0.0006, 0.004, vFur);
          float depth = mix(furRoot, 1.0, smoothstep(0.0, 0.85, t / tall));
          // Strands differ little; whole locks catch the light a little differently, as combed hair does.
          float tone = 0.95 + 0.1 * rfHash(cell + 3.3) + 0.16 * (lock - 0.5);
          diffuseColor.rgb *= mix(1.0, depth * tone, hairy);
          #ifdef NYXS_PLUMAGE
          {
            // Feathers lie over each other like tiles, longer than wide, each a little its own tone.
            vec3 lies = normalize(vLies + vec3(0.0, 0.0, 1e-4));
            float al = dot(vBase, lies);
            vec3 q = (vBase - lies * al) * featherScale + lies * al * featherScale * 0.62;
            vec3 base = floor(q);
            float f1 = 9.0;
            float f2 = 9.0;
            vec3 near = vec3(0.0);
            vec3 nearCell = vec3(0.0);
            for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) for (int k = -1; k <= 1; k++) {
              vec3 cc = base + vec3(float(i), float(j), float(k));
              vec3 p = cc + rfHash3(cc) * 0.8 + 0.1;
              float d = length(q - p);
              if (d < f1) { f2 = f1; f1 = d; near = p; nearCell = cc; } else if (d < f2) f2 = d;
            }
            float tip = smoothstep(-0.05, 0.42, dot(q - near, lies));
            float seam = 1.0 - smoothstep(0.0, 0.12, f2 - f1);
            vec3 col = diffuseColor.rgb * (0.94 + 0.12 * rfHash(nearCell + 2.7));
            col = featherEdge > 0.0 ? mix(col, col * 0.35 + vec3(0.62, 0.55, 0.45) * 0.65, tip * featherEdge) : col * (1.0 + featherEdge * tip);
            col *= 1.0 - 0.16 * seam * (1.0 - tip);
            diffuseColor.rgb = col;
          }
          #endif
        }`,
      );
  };
  if (spec.plumage) m.defines = { NYXS_PLUMAGE: "" };
  // Same code for every shell: one program, a uniform apart.
  m.customProgramCacheKey = () => (spec.plumage ? "nyxs-real-plumage" : "nyxs-real-fur");
  return m;
}

/** Bare skin: a nose, the inside of a mouth, a bill or feet. */
export function wetMaterial(roughness = 0.5) {
  return new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness, clearcoat: 0.35, clearcoatRoughness: 0.35, metalness: 0 });
}

/** How long the hair is at each point of a skin, from the bones it follows and the bare places. */
function furLengths(skin: Skin, joints: readonly Joint[], spec: FurSpec, scale: number): Float32Array {
  const count = skin.positions.length / 3;
  const out = new Float32Array(count);
  const byBone = joints.map((j) => (spec.length.find(([p]) => j.name.startsWith(p)) ?? spec.length.find(([p]) => p === "") ?? ["", 0])[1] * scale);
  for (let i = 0; i < count; i++) {
    let len = 0;
    for (let q = 0; q < 4; q++) len += skin.skinWeight[i * 4 + q] * byBone[skin.skinIndex[i * 4 + q]];
    const x = skin.positions[i * 3];
    const y = skin.positions[i * 3 + 1];
    const z = skin.positions[i * 3 + 2];
    for (const b of spec.bare ?? []) {
      const d = Math.hypot(x - b.at[0], y - b.at[1], z - b.at[2]);
      const soft = b.soft ?? b.r * 0.8;
      len *= Math.min(1, Math.max(0, (d - b.r) / soft));
    }
    for (const s of spec.short ?? []) {
      const d = Math.hypot(x - s.at[0], y - s.at[1], z - s.at[2]);
      const t = Math.min(1, Math.max(0, d / s.r));
      len *= s.k + (1 - s.k) * t * t;
    }
    // Pink is skin: a tongue, lips, the inside of an ear.
    const r = skin.colors[i * 3];
    const g = skin.colors[i * 3 + 1];
    const bl = skin.colors[i * 3 + 2];
    if (r > 0.6 && r > g * 1.3 && bl > g * 0.85) len = 0;
    out[i] = len;
  }
  return out;
}

function geometryOf(s: Skin, fur?: Float32Array) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(s.positions, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(s.normals, 3));
  const linear = new Float32Array(s.colors.length);
  const tone = new THREE.Color();
  for (let i = 0; i < s.colors.length; i += 3) tone.setRGB(s.colors[i], s.colors[i + 1], s.colors[i + 2], THREE.SRGBColorSpace).toArray(linear, i);
  g.setAttribute("color", new THREE.BufferAttribute(linear, 3));
  g.setAttribute("aFlow", new THREE.BufferAttribute(s.flow, 3));
  g.setAttribute("aFur", new THREE.BufferAttribute(fur ?? new Float32Array(s.positions.length / 3), 1));
  g.setAttribute("skinIndex", new THREE.BufferAttribute(s.skinIndex, 4));
  g.setAttribute("skinWeight", new THREE.BufferAttribute(s.skinWeight, 4));
  g.setIndex(new THREE.BufferAttribute(s.index, 1));
  return g;
}

function skinned(root: THREE.Group, skeleton: THREE.Skeleton, g: THREE.BufferGeometry, m: THREE.Material, shadow: boolean) {
  const mesh = new THREE.SkinnedMesh(g, m);
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  root.add(mesh);
  mesh.bind(skeleton, new THREE.Matrix4());
  return mesh;
}

/**
 * A skin with hair: the skin itself (it casts the shadow) and `spec.shells` shells over it. `bare` parts
 * (a nose) get the wet material. Returns what has to be thrown away later.
 */
export function furredMeshes(root: THREE.Group, skeleton: THREE.Skeleton, joints: readonly Joint[], parts: readonly { skin: Skin; bare?: boolean }[], spec: FurSpec, scale = 1, wetRoughness = 0.5) {
  const out: { dispose: () => void }[] = [];
  const shells = Array.from({ length: spec.shells + 1 }, (_, i) => furShellMaterial(spec, i / spec.shells));
  const wet = wetMaterial(wetRoughness);
  out.push(wet, ...shells);
  for (const p of parts) {
    if (p.bare) {
      const g = geometryOf(p.skin);
      skinned(root, skeleton, g, wet, true);
      out.push(g);
      continue;
    }
    const g = geometryOf(p.skin, furLengths(p.skin, joints, spec, scale));
    shells.forEach((m, i) => {
      const mesh = skinned(root, skeleton, g, m, i === 0);
      // Outer shells after inner ones: fewer pixels drawn twice.
      mesh.renderOrder = i;
    });
    out.push(g);
  }
  return out;
}

const eyeDrawings = new Map<string, THREE.CanvasTexture>();
/** An eye as photographed: fibres in the iris, a dark ring round it, a deep pupil. */
function realEyeTexture(e: Eye) {
  const key = `${e.iris}|${e.pupil}|${e.white}`;
  const had = eyeDrawings.get(key);
  if (had) return had;
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 512;
  const g = c.getContext("2d")!;
  g.fillStyle = e.white;
  g.fillRect(0, 0, 1024, 512);
  const cx = 512;
  const cy = 256;
  const r = 168;
  const iris = new THREE.Color(e.iris);
  const hex = (k: number) => `#${iris.clone().multiplyScalar(k).getHexString()}`;
  const grad = g.createRadialGradient(cx, cy, 10, cx, cy, r);
  grad.addColorStop(0, hex(0.55));
  grad.addColorStop(0.35, hex(1.05));
  grad.addColorStop(0.75, hex(0.92));
  grad.addColorStop(0.93, hex(0.6));
  grad.addColorStop(1, hex(0.25));
  g.fillStyle = grad;
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.fill();
  // Fibres out from the pupil.
  for (let i = 0; i < 520; i++) {
    const a = (i / 520) * Math.PI * 2 + Math.sin(i * 12.9898) * 0.02;
    const from = r * (0.3 + 0.1 * Math.abs(Math.sin(i * 78.233)));
    const to = r * (0.75 + 0.22 * Math.abs(Math.sin(i * 39.425)));
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * from, cy + Math.sin(a) * from);
    g.lineTo(cx + Math.cos(a) * to, cy + Math.sin(a) * to);
    g.lineWidth = 1.2 + Math.abs(Math.sin(i * 3.1)) * 1.6;
    g.strokeStyle = i % 3 ? `rgba(255,240,210,${0.06 + 0.06 * Math.abs(Math.sin(i))})` : "rgba(0,0,0,0.14)";
    g.stroke();
  }
  // The limbal ring and the soft edge into the white.
  g.lineWidth = 14;
  g.strokeStyle = "rgba(10,6,4,0.55)";
  g.beginPath();
  g.arc(cx, cy, r - 5, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = "#050304";
  g.beginPath();
  if (e.pupil === "slit") g.ellipse(cx, cy, 20, r * 0.82, 0, 0, Math.PI * 2);
  else g.arc(cx, cy, r * 0.42, 0, Math.PI * 2);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  eyeDrawings.set(key, t);
  return t;
}

/**
 * Two eyes behind a clear wet cornea, with lids of the colour of the rim around them. Same sockets and
 * same `{ eye, lid }` as the drawn ones, so the animal moves them the same way.
 */
export function realEyes(head: THREE.Object3D, h: Vec3, e: Eye, rim: string, dispose: { dispose: () => void }[], size = 1) {
  const r = e.r * size;
  const ball = new THREE.SphereGeometry(r, 40, 28);
  const eyeMat = new THREE.MeshPhysicalMaterial({ map: realEyeTexture(e), roughness: 0.45, clearcoat: 1, clearcoatRoughness: 0.02, specularIntensity: 1, ior: 1.38, envMapIntensity: 1.4 });
  const lidGeo = new THREE.SphereGeometry(r * 1.1, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  const lidMat = new THREE.MeshStandardMaterial({ color: rim, roughness: 0.55, side: THREE.DoubleSide });
  // The rim of the lids round the eye: it seats the eye in the face.
  const ringGeo = new THREE.TorusGeometry(r * 0.93, r * 0.2, 10, 40);
  dispose.push(ball, eyeMat, lidGeo, lidMat, ringGeo);
  return [1, -1].map((k) => {
    const socket = new THREE.Group();
    socket.position.set(e.at[0] * k - h[0], e.at[1] - h[1], e.at[2] - h[2]);
    socket.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(e.out[0] * k, e.out[1], e.out[2]).normalize());
    const eye = new THREE.Group();
    const b = new THREE.Mesh(ball, eyeMat);
    b.rotation.y = -Math.PI / 2;
    eye.add(b);
    const lid = new THREE.Mesh(lidGeo, lidMat);
    const ring = new THREE.Mesh(ringGeo, lidMat);
    ring.position.z = r * 0.42;
    ring.scale.set(1.08, 0.86, 1);
    socket.add(eye, lid, ring);
    head.add(socket);
    return { eye, lid };
  });
}

let featherDrawing: THREE.CanvasTexture | null = null;
/** A real flight feather from its root (bottom) to its tip: a shaft, fine barbs, a darker inner vane, a ragged edge. */
export function realFeatherTexture() {
  if (featherDrawing) return featherDrawing;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 512;
  const g = c.getContext("2d")!;
  const p = new Path2D();
  p.moveTo(56, 510);
  p.bezierCurveTo(14, 470, 6, 170, 26, 70);
  p.bezierCurveTo(36, 26, 56, 8, 66, 8);
  p.bezierCurveTo(100, 20, 124, 120, 122, 250);
  p.bezierCurveTo(121, 380, 104, 470, 72, 510);
  p.closePath();
  g.save();
  g.clip(p);
  const shade = g.createLinearGradient(0, 0, 128, 0);
  shade.addColorStop(0, "#d9d9d9");
  shade.addColorStop(0.48, "#f2f2f2");
  shade.addColorStop(0.52, "#c4c4c4");
  shade.addColorStop(1, "#e4e4e4");
  g.fillStyle = shade;
  g.fillRect(0, 0, 128, 512);
  // Barbs: many fine lines out and up from the shaft, a few apart from the rest.
  let gap = 0;
  for (let i = 0; i < 260; i++) {
    const y = 506 - i * 1.95;
    for (const k of [-1, 1]) {
      if ((i * 7 + (k > 0 ? 3 : 0)) % 53 === 0) gap = 3;
      if (gap > 0) {
        gap -= 0.5;
        continue;
      }
      g.beginPath();
      g.moveTo(64, y);
      g.quadraticCurveTo(64 + k * 26, y - 10, 64 + k * 70, y - 46);
      g.lineWidth = 0.9;
      g.strokeStyle = i % 2 ? "rgba(0,0,0,0.13)" : "rgba(255,255,255,0.18)";
      g.stroke();
    }
  }
  // The inner vane lies under the next feather: darker. One edge is in the shadow of its neighbour.
  const under = g.createLinearGradient(0, 0, 128, 0);
  under.addColorStop(0, "rgba(0,0,0,0.42)");
  under.addColorStop(0.3, "rgba(0,0,0,0.16)");
  under.addColorStop(0.5, "rgba(0,0,0,0)");
  under.addColorStop(0.9, "rgba(0,0,0,0)");
  under.addColorStop(1, "rgba(0,0,0,0.25)");
  g.fillStyle = under;
  g.fillRect(0, 0, 128, 512);
  const tip = g.createLinearGradient(0, 0, 0, 512);
  tip.addColorStop(0, "rgba(0,0,0,0.12)");
  tip.addColorStop(0.08, "rgba(0,0,0,0)");
  tip.addColorStop(0.75, "rgba(0,0,0,0)");
  tip.addColorStop(1, "rgba(0,0,0,0.35)");
  g.fillStyle = tip;
  g.fillRect(0, 0, 128, 512);
  // The root is downy and pale.
  const down = g.createLinearGradient(0, 512, 0, 380);
  down.addColorStop(0, "rgba(255,255,255,0.25)");
  down.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = down;
  g.fillRect(0, 380, 128, 132);
  g.restore();
  // The shaft.
  g.beginPath();
  g.moveTo(64, 512);
  g.quadraticCurveTo(66, 260, 64, 14);
  g.lineWidth = 3;
  g.strokeStyle = "rgba(245,240,232,0.85)";
  g.stroke();
  featherDrawing = new THREE.CanvasTexture(c);
  featherDrawing.colorSpace = THREE.SRGBColorSpace;
  featherDrawing.anisotropy = 8;
  return featherDrawing;
}
