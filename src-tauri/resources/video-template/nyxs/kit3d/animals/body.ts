// What every animal is drawn with: its bones, its skin, its eyes.
import * as THREE from "three";
import { rnd, rnd1, smoother, type Vec3 } from "../math";
import { NO_INK } from "../pipeline";
import { shade } from "../puppet";
import type { Joint, Skin } from "./mesh";

export type Eye = { at: Vec3; r: number; /** Where it looks at rest. */ out: Vec3; iris: string; pupil: "round" | "slit"; white: string };

let ramp: THREE.DataTexture | null = null;
/** Softer than the set's: a round body turns little by little. */
export function bodyRamp() {
  if (ramp) return ramp;
  const n = 64;
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const t = smoother(((i + 0.5) / n - 0.44) / 0.26);
    data.fill(Math.round(255 * t), i * 4, i * 4 + 3);
    data[i * 4 + 3] = 255;
  }
  ramp = new THREE.DataTexture(data, n, 1);
  ramp.minFilter = ramp.magFilter = THREE.LinearFilter;
  ramp.needsUpdate = true;
  return ramp;
}

const FUR_GLSL = /* glsl */ `
varying vec3 vBind;
varying vec3 vFlow;
uniform float furFine;
uniform float furStrength;
float furHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float furNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(furHash(i), furHash(i + vec3(1, 0, 0)), f.x), mix(furHash(i + vec3(0, 1, 0)), furHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(furHash(i + vec3(0, 0, 1)), furHash(i + vec3(1, 0, 1)), f.x), mix(furHash(i + vec3(0, 1, 1)), furHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}`;

export function furMaterial(fine: number, strength: number) {
  const m = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: bodyRamp() });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.furFine = { value: fine };
    sh.uniforms.furStrength = { value: strength };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 aFlow;\nvarying vec3 vBind;\nvarying vec3 vFlow;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvBind = position;\nvFlow = aFlow;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\n${FUR_GLSL}`).replace(
      "#include <color_fragment>",
      /* glsl */ `#include <color_fragment>
      {
        vec3 lies = normalize(vFlow + vec3(0.0, 0.0, 1e-4));
        float along = dot(vBind, lies);
        vec3 q = (vBind - lies * along) * furFine + lies * along * furFine * 0.17;
        float a = furNoise(q);
        float b = furNoise(q * 0.47 + 7.3);
        float hair = smoothstep(0.52, 0.86, a) - 0.55 * smoothstep(0.5, 0.14, a);
        diffuseColor.rgb *= 1.0 - furStrength * hair - furStrength * 0.55 * (b - 0.5);
      }`,
    );
  };
  return m;
}

const eyeDrawings = new Map<string, THREE.CanvasTexture>();
function eyeTexture(e: Eye) {
  const key = `${e.iris}|${e.pupil}|${e.white}`;
  const had = eyeDrawings.get(key);
  if (had) return had;
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = e.white;
  g.fillRect(0, 0, 512, 256);
  // The middle of the picture looks ahead. A sphere's map is twice as wide as tall.
  const r = e.pupil === "slit" ? 84 : 80;
  const grad = g.createRadialGradient(256, 128, 6, 256, 128, r);
  grad.addColorStop(0, shade(e.iris, -0.35));
  grad.addColorStop(0.6, e.iris);
  grad.addColorStop(0.86, shade(e.iris, 0.18));
  grad.addColorStop(1, shade(e.iris, -0.6));
  g.fillStyle = grad;
  g.beginPath();
  g.arc(256, 128, r, 0, 7);
  g.fill();
  g.lineWidth = 7;
  g.strokeStyle = "#1c1214";
  g.stroke();
  g.fillStyle = "#0d090b";
  g.beginPath();
  if (e.pupil === "slit") g.ellipse(256, 128, 17, 66, 0, 0, 7);
  else g.arc(256, 128, 47, 0, 7);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  eyeDrawings.set(key, t);
  return t;
}

let featherDrawing: THREE.CanvasTexture | null = null;
/** A feather from its root (bottom) to its tip. */
export function featherTexture() {
  if (featherDrawing) return featherDrawing;
  const c = document.createElement("canvas");
  c.width = 96;
  c.height = 256;
  const g = c.getContext("2d")!;
  const p = new Path2D();
  p.moveTo(40, 254);
  p.bezierCurveTo(4, 226, 2, 90, 20, 40);
  p.bezierCurveTo(28, 14, 44, 5, 52, 5);
  p.bezierCurveTo(80, 12, 94, 70, 92, 130);
  p.bezierCurveTo(91, 190, 80, 236, 56, 254);
  p.closePath();
  g.fillStyle = "#ffffff";
  g.fill(p);
  g.save();
  g.clip(p);
  for (let i = 0; i < 34; i++) {
    const y = 250 - i * 7.6;
    for (const k of [-1, 1]) {
      g.beginPath();
      g.moveTo(48, y);
      g.quadraticCurveTo(48 + k * 24, y - 10, 48 + k * 56, y - 40 - rnd1("barb", i, k) * 6);
      g.lineWidth = 1.4 + rnd("barb-w", i, k) * 1.8;
      g.strokeStyle = i % 3 ? "rgba(30,24,40,0.16)" : "rgba(255,255,255,0.5)";
      g.stroke();
    }
  }
  g.fillStyle = "rgba(30,24,40,0.14)";
  g.fillRect(50, 0, 60, 256);
  g.lineWidth = 9;
  g.strokeStyle = "rgba(26,20,30,0.8)";
  g.stroke(p);
  g.restore();
  g.beginPath();
  g.moveTo(48, 256);
  g.quadraticCurveTo(50, 120, 50, 14);
  g.lineWidth = 4;
  g.strokeStyle = "rgba(40,32,40,0.55)";
  g.stroke();
  featherDrawing = new THREE.CanvasTexture(c);
  featherDrawing.colorSpace = THREE.SRGBColorSpace;
  featherDrawing.anisotropy = 4;
  return featherDrawing;
}

export function makeSkeleton(joints: readonly Joint[]) {
  const at = new Map(joints.map((j) => [j.name, j.at]));
  const bones = new Map<string, THREE.Bone>();
  const root = new THREE.Group();
  const list = joints.map((j) => {
    const b = new THREE.Bone();
    b.name = j.name;
    const from = j.parent ? at.get(j.parent)! : [0, 0, 0];
    b.position.set(j.at[0] - from[0], j.at[1] - from[1], j.at[2] - from[2]);
    b.rotation.order = "YXZ";
    bones.set(j.name, b);
    (j.parent ? bones.get(j.parent)! : root).add(b);
    return b;
  });
  root.updateMatrixWorld(true);
  return { root, bones, skeleton: new THREE.Skeleton(list) };
}

/** The skins on their bones. Returns what has to be thrown away later. */
export function skinnedMeshes(root: THREE.Group, skeleton: THREE.Skeleton, skins: readonly Skin[], material: THREE.Material) {
  return skins.map((s) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(s.positions, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(s.normals, 3));
    const linear = new Float32Array(s.colors.length);
    const tone = new THREE.Color();
    for (let i = 0; i < s.colors.length; i += 3) tone.setRGB(s.colors[i], s.colors[i + 1], s.colors[i + 2], THREE.SRGBColorSpace).toArray(linear, i);
    g.setAttribute("color", new THREE.BufferAttribute(linear, 3));
    g.setAttribute("aFlow", new THREE.BufferAttribute(s.flow, 3));
    g.setAttribute("skinIndex", new THREE.BufferAttribute(s.skinIndex, 4));
    g.setAttribute("skinWeight", new THREE.BufferAttribute(s.skinWeight, 4));
    g.setIndex(new THREE.BufferAttribute(s.index, 1));
    const m = new THREE.SkinnedMesh(g, material);
    m.castShadow = m.receiveShadow = true;
    m.frustumCulled = false;
    root.add(m);
    m.bind(skeleton, new THREE.Matrix4());
    return g;
  });
}

/** Two balls that look out, with a shine and a lid that comes down over each. */
export function makeEyes(head: THREE.Object3D, h: Vec3, e: Eye, skin: string, dispose: { dispose: () => void }[]) {
  const ball = new THREE.SphereGeometry(e.r, 28, 20);
  const eyeMat = new THREE.MeshToonMaterial({ map: eyeTexture(e), gradientMap: bodyRamp(), emissive: "#ffffff", emissiveMap: eyeTexture(e), emissiveIntensity: 0.22 });
  const shineMat = new THREE.MeshBasicMaterial({ color: "#ffffff" });
  const shine = new THREE.SphereGeometry(e.r * 0.2, 10, 8);
  const lidGeo = new THREE.SphereGeometry(e.r * 1.12, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  const lidMat = new THREE.MeshToonMaterial({ color: shade(skin, -0.22), gradientMap: bodyRamp(), side: THREE.DoubleSide });
  dispose.push(ball, eyeMat, shineMat, shine, lidGeo, lidMat);
  return [1, -1].map((k) => {
    const socket = new THREE.Group();
    socket.position.set(e.at[0] * k - h[0], e.at[1] - h[1], e.at[2] - h[2]);
    socket.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(e.out[0] * k, e.out[1], e.out[2]).normalize());
    const eye = new THREE.Group();
    const b = new THREE.Mesh(ball, eyeMat);
    // The middle of a sphere's map looks to +x, and the pupil has to look ahead.
    b.rotation.y = -Math.PI / 2;
    eye.add(b);
    const s = new THREE.Mesh(shine, shineMat);
    s.position.set(-e.r * 0.28, e.r * 0.34, e.r * 0.83);
    const lid = new THREE.Mesh(lidGeo, lidMat);
    socket.add(eye, s, lid);
    for (const o of [b, s, lid]) o.layers.set(NO_INK);
    head.add(socket);
    return { eye, lid };
  });
}
