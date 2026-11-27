import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { MeshSurfaceSampler } from "three/examples/jsm/math/MeshSurfaceSampler.js";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { MascotShape, ThreadMascot } from "@/lib/projects/types";
import { EYES, EYE_LINE, hash } from "./critterSpec";

// The creatures of the user's FuzzyCritterFooter design (geometry, fur shaders, strand cards and
// the trimming around the eyes copied as they are), without the footer around them. Loaded with
// import() only: three.js stays out of the app's first bundle.

const FUR_VERT =
  "attribute vec3 aRoot;attribute vec3 aNrm;attribute vec4 aHair;" +
  "uniform float uTime,uWind,uJolt,uStroke;uniform vec3 uHand;" +
  "varying float vS;varying float vTint;varying vec3 vN;" +
  "void main(){" +
  "float s=position.y;float s2=s*s;vec3 n=normalize(aNrm);" +
  "vec3 ref=abs(n.y)<0.9?vec3(0.,1.,0.):vec3(1.,0.,0.);" +
  "vec3 u=normalize(cross(n,ref));vec3 v=cross(n,u);" +
  "float cs=cos(aHair.x),sn=sin(aHair.x);vec3 side=u*cs+v*sn;vec3 lean=v*cs-u*sn;" +
  "float len=aHair.y;" +
  "vec3 p=aRoot+side*position.x+n*s*len+lean*aHair.z*s2*len;" +
  "float sway=0.7*sin(uTime*1.1+dot(aRoot,vec3(1.6,1.2,1.4)))+0.3*sin(uTime*1.7+dot(aRoot,vec3(-2.,2.5,.6)));" +
  "vec3 wd=normalize(vec3(1.,0.,.45));wd-=n*dot(wd,n);" +
  "p+=wd*(sway*uWind*s2*len*.55);" +
  "p+=side*(sin(uTime*32.+aHair.w*40.)*uJolt*s2*len*.45);" +
  "vec3 off=aRoot-uHand;float f=uStroke*smoothstep(.42,0.,length(off));" +
  "vec3 tang=off-n*dot(off,n);tang=length(tang)>1e-4?normalize(tang):side;" +
  "p+=tang*(f*s2*len*1.5)-n*(f*s*len*.35);" +
  "vS=s;vTint=aHair.w;vN=normalize(mat3(modelMatrix)*n);" +
  "gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}";

const FUR_FRAG =
  "uniform vec3 uRoot,uMid,uTip,uSun;varying float vS;varying float vTint;varying vec3 vN;" +
  "void main(){" +
  "vec3 c=mix(uRoot,uMid,smoothstep(0.,.45,vS));c=mix(c,uTip,smoothstep(.5,1.,vS));" +
  "c*=.94+vTint*.12;" +
  "float lit=max(dot(normalize(vN),normalize(uSun)),0.)*.32+.8;" +
  "c*=lit*mix(.86,1.,smoothstep(0.,.5,vS));" +
  "gl_FragColor=vec4(c,1.);}";

/** Darken toward black by k, in display (sRGB) terms */
function darker(hex: string, k: number) {
  const s = { r: 0, g: 0, b: 0 };
  new THREE.Color(hex).getRGB(s, THREE.SRGBColorSpace);
  return new THREE.Color().setRGB(s.r * (1 - k), s.g * (1 - k), s.b * (1 - k), THREE.SRGBColorSpace);
}

function puffUp(outline: THREE.Shape) {
  const g = new THREE.ExtrudeGeometry(outline, { depth: 0.3, bevelEnabled: true, bevelThickness: 0.14, bevelSize: 0.1, bevelSegments: 6, curveSegments: 24 });
  g.center();
  return smooth(g);
}

function smooth(g: THREE.BufferGeometry) {
  g.deleteAttribute("normal");
  g.deleteAttribute("uv");
  const m = mergeVertices(g, 1e-3);
  m.computeVertexNormals();
  g.dispose();
  return m;
}

function polar(radius: (t: number) => number, sx = 1, sy = 1, steps = 180) {
  const s = new THREE.Shape();
  for (let k = 0; k <= steps; k++) {
    const t = (k / steps) * Math.PI * 2;
    const r = radius(t);
    const x = Math.cos(t + Math.PI / 2) * r * sx, y = Math.sin(t + Math.PI / 2) * r * sy;
    if (k) s.lineTo(x, y);
    else s.moveTo(x, y);
  }
  return s;
}

function bodyGeometry(shape: MascotShape): THREE.BufferGeometry {
  if (shape === "cube") return new RoundedBoxGeometry(1, 1, 1, 8, 0.24);
  if (shape === "cloud") return puffUp(polar((t) => 0.5 + 0.055 * Math.cos(5 * t + 0.6) + 0.03 * Math.cos(3 * t + 1.4)));
  if (shape === "flower") return puffUp(polar((t) => 0.47 + 0.15 * Math.cos(5 * t)));
  if (shape === "puff") {
    const s = new THREE.Shape();
    for (let k = 0; k <= 200; k++) {
      const t = (k / 200) * Math.PI * 2;
      const top = Math.min(1, Math.max(0, Math.sin(t) * 1.6)); // bumps only along the top
      const r = 0.46 + 0.08 * Math.cos(6 * t + Math.PI) * top;
      const x = Math.cos(t) * r * 1.32, y = Math.sin(t) * r * 0.82;
      if (k) s.lineTo(x, y);
      else s.moveTo(x, y);
    }
    return puffUp(s);
  }
  if (shape === "bean") {
    const s = new THREE.Shape(), half = 0.64, rad = 0.36;
    s.moveTo(-half + rad, -rad);
    s.lineTo(half - rad, -rad * 0.92);
    s.absarc(half - rad, 0, rad * 0.97, -Math.PI / 2, Math.PI / 2, false);
    s.lineTo(-half + rad, rad);
    s.absarc(-half + rad, 0, rad, Math.PI / 2, (Math.PI * 3) / 2, false);
    return puffUp(s);
  }
  // rounded triangle: each corner replaced by a quadratic through the vertex
  const pts = [[0, 0.6], [-0.66, -0.46], [0.66, -0.46]], cut = 0.16, s = new THREE.Shape();
  pts.forEach((p, k) => {
    const prev = pts[(k + 2) % 3], next = pts[(k + 1) % 3];
    const lp = Math.hypot(prev[0] - p[0], prev[1] - p[1]), ln = Math.hypot(next[0] - p[0], next[1] - p[1]);
    const a = [p[0] + ((prev[0] - p[0]) * cut) / lp, p[1] + ((prev[1] - p[1]) * cut) / lp];
    const b = [p[0] + ((next[0] - p[0]) * cut) / ln, p[1] + ((next[1] - p[1]) * cut) / ln];
    if (k) s.lineTo(a[0], a[1]);
    else s.moveTo(a[0], a[1]);
    s.quadraticCurveTo(p[0], p[1], b[0], b[1]);
  });
  s.closePath();
  return puffUp(s);
}

/** One tapered card per strand: 5 segments, root at y=0, tip at y=1 */
function strandCard() {
  const segs = 5, pos: number[] = [], idx: number[] = [];
  for (let k = 0; k <= segs; k++) {
    const t = k / segs, half = 0.019 * Math.pow(1 - t, 0.85) + 0.0008;
    pos.push(-half, t, 0, half, t, 0);
  }
  for (let k = 0; k < segs; k++) {
    const a = k * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  return { pos, idx };
}

/** The bodies, built once per shape: every creature of that shape shares one. */
const bodies = new Map<MascotShape, THREE.BufferGeometry>();
function bodyOf(shape: MascotShape) {
  let g = bodies.get(shape);
  if (!g) {
    g = bodyGeometry(shape);
    g.computeBoundingBox();
    bodies.set(shape, g);
  }
  return g;
}

/** A small seeded random, so a mascot's fur lies the same way every time it is drawn. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TILT = 0.16;
const YAW = -0.14;
/** Fur reach past the body (longest strand, curled), in body units. */
const FUR = 0.17;

/** Half the extent of a body turned by its resting tilt and yaw, the larger of across and up. */
function halfExtent(geo: THREE.BufferGeometry) {
  const pos = geo.getAttribute("position"), v = new THREE.Vector3(), turn = new THREE.Euler(TILT, YAW, 0);
  let x = 0, y = 0;
  for (let k = 0; k < pos.count; k++) {
    v.fromBufferAttribute(pos, k).applyEuler(turn);
    x = Math.max(x, Math.abs(v.x));
    y = Math.max(y, Math.abs(v.y));
  }
  return Math.max(x, y) + FUR;
}

export interface Critter {
  /** Scaled to fit a camera from -1 to 1 on both axes. */
  root: THREE.Group;
  inner: THREE.Group;
  eyes: THREE.Group[];
  pupils: THREE.Mesh[];
  time: { value: number };
  wind: { value: number };
  dispose: () => void;
}

/** One creature, as the footer builds it: body, sampled fur with the strands near the eyes
 *  trimmed so the eyes sit in a dip, and the two white pills. */
export function buildCritter(spec: ThreadMascot, strands: number): Critter {
  const geo = bodyOf(spec.shape);
  const front = geo.boundingBox ? geo.boundingBox.max.z : 0.3;
  const coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(spec.colors[0]) });
  const core = new THREE.Mesh(geo, coreMat);
  const [er, el, tilt, gap] = EYES[spec.eyes];
  const eyeY = EYE_LINE[spec.shape];
  const clear = er + el / 2 + 0.09;
  const i = spec.shape.length * 7 + spec.eyes.length;

  const sampler = new MeshSurfaceSampler(core);
  // In three's sampler but missing from @types/three: a seeded source keeps the fur the same.
  (sampler as unknown as { setRandomGenerator: (f: () => number) => void }).setRandomGenerator(seeded(strands * 31 + i));
  sampler.build();
  const roots = new Float32Array(strands * 3), nrms = new Float32Array(strands * 3), hair = new Float32Array(strands * 4);
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let s = 0; s < strands; s++) {
    const seed = s * 7.13 + i * 97;
    sampler.sample(p, n);
    n.normalize();
    let len = 0.15 * (0.86 + hash(seed + 3.1) * 0.28);
    if (n.z > 0.4 && p.z > front - 0.2) {
      const d = Math.min(Math.hypot(p.x - gap, p.y - eyeY), Math.hypot(p.x + gap, p.y - eyeY));
      if (d < clear) len *= 0.08 + 0.92 * (d / clear) ** 2;
    }
    const bend = n.z > 0.55 ? (0.42 + hash(seed + 7.9) * 0.36) * Math.min(1, len / 0.12) : (hash(seed + 7.9) - 0.5) * 0.38;
    roots.set([p.x, p.y, p.z], s * 3);
    nrms.set([n.x, n.y, n.z], s * 3);
    hair.set([hash(seed + 5.3) * Math.PI * 2, len, bend, hash(seed + 9.2)], s * 4);
  }
  const card = strandCard();
  const fg = new THREE.InstancedBufferGeometry();
  fg.setAttribute("position", new THREE.Float32BufferAttribute(card.pos, 3));
  fg.setIndex(card.idx);
  fg.setAttribute("aRoot", new THREE.InstancedBufferAttribute(roots, 3));
  fg.setAttribute("aNrm", new THREE.InstancedBufferAttribute(nrms, 3));
  fg.setAttribute("aHair", new THREE.InstancedBufferAttribute(hair, 4));
  fg.instanceCount = strands;
  const time = { value: 0 };
  const wind = { value: 0 };
  // ShaderMaterial skips the output transform, so hand it display-space colours
  const disp = (c: THREE.Color) => c.clone().convertLinearToSRGB();
  const furMat = new THREE.ShaderMaterial({
    vertexShader: FUR_VERT,
    fragmentShader: FUR_FRAG,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: time,
      uWind: wind,
      uSun: { value: new THREE.Vector3(0.4, 1, 0.8) },
      uRoot: { value: disp(darker(spec.colors[0], 0.2)) },
      uMid: { value: disp(new THREE.Color(spec.colors[0])) },
      uTip: { value: disp(new THREE.Color(spec.colors[1])) },
      uJolt: { value: 0 },
      uStroke: { value: 0 },
      uHand: { value: new THREE.Vector3(9, 9, 9) },
    },
  });
  const fur = new THREE.Mesh(fg, furMat);
  fur.frustumCulled = false;

  const face = new THREE.Group();
  face.position.set(0, eyeY, front + 0.13);
  const pill = new THREE.CapsuleGeometry(er, el, 6, 16);
  const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const eyes: THREE.Group[] = [], pupils: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    const lid = new THREE.Group();
    lid.position.x = side * gap;
    const m = new THREE.Mesh(pill, white);
    m.rotation.z = -tilt;
    m.scale.z = 0.45;
    lid.add(m);
    face.add(lid);
    eyes.push(lid);
    pupils.push(m);
  }
  const inner = new THREE.Group();
  inner.add(core, fur, face);
  inner.rotation.set(TILT, YAW, 0);
  const root = new THREE.Group();
  root.add(inner);
  root.scale.setScalar(0.96 / halfExtent(geo));
  return {
    root,
    inner,
    eyes,
    pupils,
    time,
    wind,
    dispose: () => {
      // The body geometry is shared by every creature of its shape and stays.
      coreMat.dispose();
      fg.dispose();
      furMat.dispose();
      pill.dispose();
      white.dispose();
    },
  };
}

const camera = () => {
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, -10, 10);
  cam.position.z = 5;
  return cam;
};

let shared: { gl: THREE.WebGLRenderer; lost: boolean } | null = null;

/** The one renderer the small avatars share, off screen: a WebView only has a few WebGL
 *  contexts, so a list of threads never makes one per row. */
function sharedRenderer(): THREE.WebGLRenderer | null {
  if (shared && !shared.lost) return shared.gl;
  try {
    const gl = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true, powerPreference: "low-power" });
    gl.setPixelRatio(1);
    gl.setClearColor(0x000000, 0);
    const entry = { gl, lost: false };
    gl.domElement.addEventListener("webglcontextlost", () => { entry.lost = true; });
    shared = entry;
    return gl;
  } catch {
    return null;
  }
}

/** A still picture of the mascot, `px` pixels square, as a PNG data URL; null without WebGL. */
export function renderMascot(spec: ThreadMascot, px: number, strands: number): string | null {
  const gl = sharedRenderer();
  if (!gl) return null;
  const critter = buildCritter(spec, strands);
  const scene = new THREE.Scene();
  scene.add(critter.root);
  try {
    gl.setSize(px, px, false);
    gl.render(scene, camera());
    return gl.domElement.toDataURL("image/png");
  } finally {
    critter.dispose();
  }
}

/** A small animated mascot: a 2D canvas the animator copies each frame into. */
export interface MascotSlot {
  canvas: HTMLCanvasElement;
  spec: ThreadMascot;
  /** CSS pixels. */
  size: number;
  /** Offsets its breeze and blinks, so a list doesn't sway in step. */
  seed: number;
  /** Called once, after its first frame is on its canvas. */
  onReady?: () => void;
}

interface SlotState {
  slot: MascotSlot;
  ctx: CanvasRenderingContext2D;
  critter: Critter;
  visible: boolean;
  ready: boolean;
  blinkAt: number;
  blink: number;
}

/** The small mascots' animator: ONE WebGL renderer draws every visible one in turn and copies
 *  each frame to its row's 2D canvas (2D canvases don't use up WebGL contexts), ~30 times a
 *  second, paused while the page is hidden. */
const animator = (() => {
  const SIDE = 160;
  const slots = new Set<SlotState>();
  let gl: THREE.WebGLRenderer | null = null;
  let lost = false;
  const scene = new THREE.Scene();
  const cam = camera();
  let raf = 0, last = 0, time = 0;
  let hx = 0, hy = 0, aware = false;
  const move = (e: PointerEvent) => {
    hx = e.clientX;
    hy = e.clientY;
    aware = true;
  };
  const leave = () => { aware = false; };
  const io = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver((entries) => {
    for (const en of entries) for (const s of slots) if (s.slot.canvas === en.target) s.visible = en.isIntersecting;
  });

  const renderer = () => {
    if (gl && !lost) return gl;
    try {
      gl = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
      lost = false;
      gl.setPixelRatio(1);
      gl.setClearColor(0x000000, 0);
      gl.setSize(SIDE, SIDE, false);
      gl.domElement.addEventListener("webglcontextlost", () => { lost = true; });
      return gl;
    } catch {
      return null;
    }
  };

  const draw = (s: SlotState, r: THREE.WebGLRenderer, dt: number) => {
    const c = s.critter;
    const t = time + s.slot.seed * 7;
    c.time.value = t;
    if (s.blink < 0 && time > s.blinkAt) s.blink = 0;
    let lid = 1;
    if (s.blink >= 0) {
      s.blink += dt / 0.15;
      lid = 1 - Math.sin(Math.min(1, s.blink) * Math.PI) * 0.9;
      if (s.blink >= 1) { s.blink = -1; s.blinkAt = time + 2 + Math.random() * 4; }
    }
    c.eyes.forEach((g) => (g.scale.y = lid));
    const rect = s.slot.canvas.getBoundingClientRect();
    const dx = aware ? hx - (rect.left + rect.width / 2) : 0, dy = aware ? rect.top + rect.height / 2 - hy : 0, dist = Math.hypot(dx, dy) || 1;
    const reach = aware ? Math.min(1, dist / 220) : 0;
    const gx = (dx / dist) * reach, gy = (dy / dist) * reach;
    c.pupils.forEach((m) => {
      m.position.x += (gx * 0.035 - m.position.x) * Math.min(1, dt * 14);
      m.position.y += (gy * 0.035 - m.position.y) * Math.min(1, dt * 14);
    });
    c.inner.rotation.x = TILT - gy * 0.12;
    c.inner.rotation.y = YAW + gx * 0.18;
    c.root.scale.y = c.root.scale.x * (1 + Math.sin(t * 2) * 0.015);
    // Drawn in the bottom-left corner of the shared canvas at twice the slot's pixels (the fine
    // fur grains at 1:1), then scaled down into the slot before the next one.
    const px = s.slot.canvas.width;
    const rp = Math.min(SIDE, px * 2);
    scene.add(c.root);
    r.setViewport(0, 0, rp, rp);
    r.render(scene, cam);
    scene.remove(c.root);
    s.ctx.clearRect(0, 0, px, px);
    s.ctx.drawImage(r.domElement, 0, SIDE - rp, rp, rp, 0, 0, px, px);
    if (!s.ready) {
      s.ready = true;
      s.slot.onReady?.();
    }
  };

  const frame = (now: number) => {
    raf = 0;
    if (!slots.size) return;
    raf = requestAnimationFrame(frame);
    if (document.hidden || now - last < 33) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    time += dt;
    const r = renderer();
    if (!r) return;
    for (const s of slots) if (s.visible || !s.ready) draw(s, r, dt);
  };

  return {
    attach(slot: MascotSlot): (() => void) | null {
      if (!renderer()) return null;
      const ctx = slot.canvas.getContext("2d");
      if (!ctx) return null;
      const px = Math.min(SIDE / 2, Math.round(slot.size * Math.min(2, window.devicePixelRatio || 1)));
      slot.canvas.width = slot.canvas.height = px;
      ctx.imageSmoothingQuality = "high";
      const critter = buildCritter(slot.spec, 4500);
      critter.wind.value = 1;
      const state: SlotState = { slot, ctx, critter, visible: true, ready: false, blinkAt: time + 1 + slot.seed * 5, blink: -1 };
      slots.add(state);
      io?.observe(slot.canvas);
      if (slots.size === 1) {
        window.addEventListener("pointermove", move);
        document.documentElement.addEventListener("pointerleave", leave);
      }
      if (!raf) {
        last = 0;
        raf = requestAnimationFrame(frame);
      }
      return () => {
        slots.delete(state);
        io?.unobserve(slot.canvas);
        critter.dispose();
        if (!slots.size) {
          cancelAnimationFrame(raf);
          raf = 0;
          window.removeEventListener("pointermove", move);
          document.documentElement.removeEventListener("pointerleave", leave);
        }
      };
    },
  };
})();

/** Animates a small mascot on its canvas through the shared animator; returns its detach, or
 *  null without WebGL (the still picture stays). */
export function animateMascot(slot: MascotSlot): (() => void) | null {
  return animator.attach(slot);
}

export interface LiveCritter {
  set: (spec: ThreadMascot) => void;
  dispose: () => void;
}

/** A creature alive on its own canvas: breeze in the fur, a blink every 2–6 s and eyes that
 *  follow the pointer, as in the footer. With `still` (reduced motion) it is drawn once and
 *  stays. Null without WebGL. `dispose` frees the context. */
export function liveCritter(canvas: HTMLCanvasElement, size: number, still: boolean): LiveCritter | null {
  let gl: THREE.WebGLRenderer;
  try {
    gl = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch {
    return null;
  }
  gl.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  gl.setClearColor(0x000000, 0);
  gl.setSize(size, size, false);
  const scene = new THREE.Scene();
  const cam = camera();
  let critter: Critter | null = null;
  let raf = 0, last = performance.now(), time = 0;
  let blinkAt = 1 + Math.random() * 3, blink = -1;
  let hx = 0, hy = 0, aware = false;

  const draw = () => gl.render(scene, cam);
  const frame = (now: number) => {
    raf = 0;
    if (!critter) return;
    const dt = Math.min(0.033, (now - last) / 1000);
    last = now;
    time += dt;
    critter.time.value = time;
    // blink every 2–6 s, 150 ms
    if (blink < 0 && time > blinkAt) blink = 0;
    let lid = 1;
    if (blink >= 0) {
      blink += dt / 0.15;
      lid = 1 - Math.sin(Math.min(1, blink) * Math.PI) * 0.9;
      if (blink >= 1) { blink = -1; blinkAt = time + 2 + Math.random() * 4; }
    }
    critter.eyes.forEach((g) => (g.scale.y = lid));
    // eyes follow the pointer, from wherever it is on the screen
    const r = canvas.getBoundingClientRect();
    const dx = aware ? hx - (r.left + r.width / 2) : 0, dy = aware ? r.top + r.height / 2 - hy : 0, dist = Math.hypot(dx, dy) || 1;
    const reach = aware ? Math.min(1, dist / 220) : 0;
    const gx = (dx / dist) * reach, gy = (dy / dist) * reach;
    const range = 0.035;
    critter.pupils.forEach((m) => {
      m.position.x += (gx * range - m.position.x) * Math.min(1, dt * 14);
      m.position.y += (gy * range - m.position.y) * Math.min(1, dt * 14);
    });
    critter.inner.rotation.x = TILT - gy * 0.12;
    critter.inner.rotation.y = YAW + gx * 0.18;
    const breath = 1 + Math.sin(time * 2) * 0.015;
    critter.root.scale.y = critter.root.scale.x * breath;
    draw();
    raf = requestAnimationFrame(frame);
  };
  const move = (e: PointerEvent) => {
    hx = e.clientX;
    hy = e.clientY;
    aware = true;
  };
  const leave = () => { aware = false; };
  if (!still) {
    window.addEventListener("pointermove", move);
    document.documentElement.addEventListener("pointerleave", leave);
  }

  return {
    set: (spec) => {
      if (critter) {
        scene.remove(critter.root);
        critter.dispose();
      }
      critter = buildCritter(spec, 9000);
      critter.wind.value = still ? 0 : 1;
      scene.add(critter.root);
      if (still) draw();
      else if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    },
    dispose: () => {
      cancelAnimationFrame(raf);
      raf = 0;
      window.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", leave);
      critter?.dispose();
      critter = null;
      gl.dispose();
      gl.forceContextLoss();
    },
  };
}
