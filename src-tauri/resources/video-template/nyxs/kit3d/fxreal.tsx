// The effects for the real look: soft smoke and dust that thin out instead of shrinking, glowing sparks
// stretched along their flight, a fireball that lights what is round it, solid glossy hearts. The cartoon
// ones in fx.tsx hand over to these when the world is real.
import { useFrame } from "@react-three/fiber";
import React, { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { clamp, pointAt, rnd, rnd1, smoother, type Point, type Vec3 } from "./math";
import { NO_INK } from "./pipeline";
import { useWorld } from "./World";

const life = (frame: number, at: number, over: number) => (frame < at || frame >= at + over ? -1 : (frame - at) / over);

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

/** A puff of smoke: many soft blobs in a round cloud, lighter on top where the sky lights it. */
function puffTexture(variant: number) {
  return canvasTexture(`puff${variant}`, 256, 256, (g) => {
    for (let i = 0; i < 70; i++) {
      const a = rnd("pa", variant, i) * Math.PI * 2;
      const r = Math.sqrt(rnd("pr", variant, i)) * 68;
      const x = 128 + Math.cos(a) * r;
      const y = 128 + Math.sin(a) * r;
      const s = 14 + rnd("ps", variant, i) * 30;
      const blob = g.createRadialGradient(x, y, 0, x, y, s);
      blob.addColorStop(0, `rgba(255,255,255,${0.24 + 0.22 * rnd("po", variant, i)})`);
      blob.addColorStop(0.6, `rgba(255,255,255,${0.12 + 0.1 * rnd("po", variant, i)})`);
      blob.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = blob;
      g.fillRect(x - s, y - s, s * 2, s * 2);
    }
    // Underneath, in its own shadow.
    g.globalCompositeOperation = "source-atop";
    const shade = g.createLinearGradient(0, 40, 0, 230);
    shade.addColorStop(0, "rgba(255,255,255,0)");
    shade.addColorStop(1, "rgba(70,70,80,0.45)");
    g.fillStyle = shade;
    g.fillRect(0, 0, 256, 256);
    // No square edge: it fades to nothing well inside the card.
    g.globalCompositeOperation = "destination-in";
    const edge = g.createRadialGradient(128, 128, 30, 128, 128, 126);
    edge.addColorStop(0, "rgba(0,0,0,1)");
    edge.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = edge;
    g.fillRect(0, 0, 256, 256);
  });
}

/** Glowing light: a hot core in a wide soft halo. */
function glowTexture() {
  return canvasTexture("glow", 128, 128, (g) => {
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, "rgba(255,255,255,1)");
    r.addColorStop(0.18, "rgba(255,255,255,0.85)");
    r.addColorStop(0.45, "rgba(255,255,255,0.25)");
    r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, 128, 128);
  });
}

/** A streak of light, long along y and thin across, brightest down its middle. */
function streakTexture() {
  return canvasTexture("streak", 32, 256, (g) => {
    for (let y = 0; y < 256; y++) {
      const along = Math.sin((y / 255) * Math.PI) ** 0.6;
      const row = g.createLinearGradient(0, 0, 32, 0);
      row.addColorStop(0, "rgba(255,255,255,0)");
      row.addColorStop(0.5, `rgba(255,255,255,${along})`);
      row.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = row;
      g.fillRect(0, y, 32, 1);
    }
  });
}

type Soft = { pos: Vec3; size: number; spin: number; alpha: number; color?: string };

/**
 * Soft cards that face the camera, each with its own opacity and colour, drawn back to front so smoke in
 * front covers smoke behind. `glow` adds light instead of covering.
 */
const SoftBits: React.FC<{ texture: THREE.Texture; color: string; bits: readonly Soft[]; max: number; glow?: boolean; lit?: boolean }> = ({ texture, color, bits, max, glow, lit = true }) => {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const { light } = useWorld();
  const geometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(1, 1);
    g.setAttribute("aAlpha", new THREE.InstancedBufferAttribute(new Float32Array(max), 1));
    return g;
  }, [max]);
  const material = useMemo(() => {
    const m = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending, fog: !glow });
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aAlpha;\nvarying float vAlpha;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvAlpha = aAlpha;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vAlpha;").replace("#include <map_fragment>", "#include <map_fragment>\ndiffuseColor.a *= vAlpha;");
    };
    return m;
  }, [texture, glow]);
  useEffect(() => () => {
    geometry.dispose();
    material.dispose();
  }, [geometry, material]);
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), q: new THREE.Quaternion(), z: new THREE.Quaternion(), p: new THREE.Vector3(), s: new THREE.Vector3(), axis: new THREE.Vector3(0, 0, 1), c: new THREE.Color(), sky: new THREE.Color() }), []);
  useFrame(({ camera }) => {
    const im = mesh.current;
    if (!im) return;
    // Smoke takes the light it is in: the sky's tint, as bright as the sun and sky together.
    const k = lit ? clamp((light.sunIntensity + light.ambientIntensity) / 2.6, 0.35, 1.15) : 1;
    tmp.sky.set(light.ambientSky);
    const order = bits.slice(0, max).map((b, i) => ({ b, i, d: camera.position.distanceToSquared(tmp.p.set(b.pos[0], b.pos[1], b.pos[2])) })).sort((a, b) => b.d - a.d);
    const alpha = geometry.getAttribute("aAlpha") as THREE.InstancedBufferAttribute;
    order.forEach(({ b }, n) => {
      tmp.q.copy(camera.quaternion).multiply(tmp.z.setFromAxisAngle(tmp.axis, b.spin));
      tmp.m.compose(tmp.p.set(b.pos[0], b.pos[1], b.pos[2]), tmp.q, tmp.s.setScalar(Math.max(0.0001, b.size)));
      im.setMatrixAt(n, tmp.m);
      tmp.c.set(b.color ?? color);
      if (lit) tmp.c.lerp(tmp.sky, 0.08).multiplyScalar(k);
      im.setColorAt(n, tmp.c);
      alpha.setX(n, clamp(b.alpha));
    });
    im.count = order.length;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    alpha.needsUpdate = true;
  }, -4);
  return <instancedMesh ref={mesh} args={[geometry, material, max]} layers={NO_INK} frustumCulled={false} renderOrder={glow ? 7 : 5} />;
};

type Hot = { head: Vec3; tail: Vec3; width: number; alpha: number; color: string };

/** Glowing streaks between two points, each facing the camera along its own line: a spark seen in motion. */
const Streaks: React.FC<{ bits: readonly Hot[]; max: number }> = ({ bits, max }) => {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const geometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(1, 1);
    g.setAttribute("aAlpha", new THREE.InstancedBufferAttribute(new Float32Array(max), 1));
    return g;
  }, [max]);
  const material = useMemo(() => {
    const m = new THREE.MeshBasicMaterial({ map: streakTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aAlpha;\nvarying float vAlpha;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvAlpha = aAlpha;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vAlpha;").replace("#include <map_fragment>", "#include <map_fragment>\ndiffuseColor.a *= vAlpha;");
    };
    return m;
  }, []);
  useEffect(() => () => {
    geometry.dispose();
    material.dispose();
  }, [geometry, material]);
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), q: new THREE.Quaternion(), z: new THREE.Quaternion(), h: new THREE.Vector3(), t: new THREE.Vector3(), mid: new THREE.Vector3(), s: new THREE.Vector3(), axis: new THREE.Vector3(0, 0, 1), c: new THREE.Color() }), []);
  useFrame(({ camera }) => {
    const im = mesh.current;
    if (!im) return;
    const alpha = geometry.getAttribute("aAlpha") as THREE.InstancedBufferAttribute;
    const n = Math.min(bits.length, max);
    for (let i = 0; i < n; i++) {
      const b = bits[i];
      tmp.h.set(...(b.head as [number, number, number]));
      tmp.t.set(...(b.tail as [number, number, number]));
      tmp.mid.copy(tmp.h).add(tmp.t).multiplyScalar(0.5);
      // The streak's line as the camera sees it, so the card turns to lie along it.
      const d = tmp.h.clone().sub(tmp.t).applyQuaternion(camera.quaternion.clone().invert());
      const along = Math.max(b.width * 1.5, Math.hypot(d.x, d.y));
      tmp.q.copy(camera.quaternion).multiply(tmp.z.setFromAxisAngle(tmp.axis, Math.atan2(d.y, d.x) - Math.PI / 2));
      tmp.m.compose(tmp.mid, tmp.q, tmp.s.set(b.width, along, 1));
      im.setMatrixAt(i, tmp.m);
      im.setColorAt(i, tmp.c.set(b.color).multiplyScalar(2.2));
      alpha.setX(i, clamp(b.alpha));
    }
    im.count = n;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    alpha.needsUpdate = true;
  }, -4);
  return <instancedMesh ref={mesh} args={[geometry, material, max]} layers={NO_INK} frustumCulled={false} renderOrder={8} />;
};

/** A spark cools as it flies: white, yellow, orange, then a dull red before it goes out. */
const cooling = (t: number) => (t < 0.15 ? "#fff6dc" : t < 0.4 ? "#ffd36a" : t < 0.7 ? "#ff8a2a" : "#c93a12");

/** Sparks: hot streaks that fly out, fall under gravity, cool and go out. */
function sparkBits(frame: number, at: number, over: number, p: Vec3, seed: number | string, count: number, power: number, size: number) {
  const bits: Hot[] = [];
  const s = (frame - at) / 30;
  if (s < 0) return bits;
  for (let i = 0; i < count; i++) {
    // Each lives its own time.
    const lives = over * (0.45 + 0.55 * rnd("rl", seed, i));
    const t = (frame - at) / lives;
    if (t >= 1) continue;
    const a = rnd("ra", seed, i) * Math.PI * 2;
    const v = power * (0.35 + 0.75 * rnd("rv", seed, i));
    const up = power * (0.3 + 1.0 * rnd("ru", seed, i));
    const at_ = (k: number): Vec3 => [p[0] + Math.cos(a) * v * k, Math.max(0.02, p[1] + up * k - 4.9 * k * k), p[2] + Math.sin(a) * v * k * 0.8];
    // The streak is the distance it covers in about a sixtieth of a second: fast early, short later.
    bits.push({ head: at_(s), tail: at_(Math.max(0, s - 0.035)), width: size * 0.09 * (0.6 + 0.8 * rnd("rw", seed, i)), alpha: 1 - smoother((t - 0.55) / 0.45), color: cooling(t) });
  }
  return bits;
}

export const RealSparks: React.FC<{ at: number; over?: number; position: Point; seed?: number | string; count?: number; power?: number; size?: number }> = ({ at, over = 30, position, seed = 1, count = 18, power = 2.6, size = 0.2 }) => {
  const { frame } = useWorld();
  const p = pointAt(position, at);
  const t = life(frame, at, over);
  const n = Math.round(count * 2.5);
  return (
    <>
      <Streaks bits={t >= 0 ? sparkBits(frame, at, over, p, seed, n, power * 1.1, size) : []} max={n} />
      {/* The sparks light what is round them, for the first moments. */}
      {t >= 0 && t < 0.5 ? <pointLight position={p as [number, number, number]} color="#ffae5a" intensity={18 * (1 - t * 2) ** 2} distance={5} decay={2} /> : null}
    </>
  );
};

/** Soft dust kicked up from the ground: it rolls out low, rises a little and thins away. */
export const RealDust: React.FC<{ at: number; over?: number; position: Point; seed?: number; size?: number; count?: number; color?: string; spread?: number }> = ({ at, over = 26, position, seed = 1, size = 0.5, count = 9, color = "#d9c7a6", spread = 1 }) => {
  const { frame } = useWorld();
  const long = over * 2.2;
  const t = life(frame, at, long);
  const n = count * 3;
  const bits: Soft[] = [];
  if (t >= 0) {
    const p = pointAt(position, at);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rnd1("rda", seed, i) * 0.5;
      const go = 1 - (1 - t) ** 3;
      const r = spread * (0.2 + 0.9 * rnd("rdr", seed, i)) * go;
      bits.push({
        pos: [p[0] + Math.cos(a) * r, p[1] + size * 0.2 + go * 0.45 * rnd("rdy", seed, i), p[2] + Math.sin(a) * r * 0.7],
        size: size * (0.7 + 0.8 * rnd("rds", seed, i)) * (0.5 + 1.1 * go),
        spin: rnd1("rdz", seed, i) * 3 + t * 0.4,
        alpha: 0.55 * Math.min(1, t * 10) * (1 - smoother(t)),
      });
    }
  }
  return <SoftBits texture={puffTexture(Number(seed) % 3)} color={color} bits={bits} max={n} />;
};

/** Smoke that keeps coming: puffs that rise, widen, drift with the wind and thin out. */
export const RealSmoke: React.FC<{ position: Point; from?: number; to?: number; size?: number; color?: string; rise?: number; wind?: number; seed?: number }> = ({ position, from = -1000, to = 1e9, size = 0.5, color = "#d6d4d2", rise = 2.4, wind = 0.5, seed = 1 }) => {
  const { frame } = useWorld();
  const every = 3;
  const over = 90;
  const bits: Soft[] = [];
  for (let f = Math.floor((frame - over) / every) * every; f <= frame; f += every) {
    if (f < from || f > to) continue;
    const t = life(frame, f, over);
    if (t < 0) continue;
    const p = pointAt(position, f);
    const k = rnd1("rsx", seed, f);
    bits.push({
      pos: [p[0] + wind * t * t * 1.4 + k * 0.14 * (1 + t * 4), p[1] + rise * t * (1.1 - 0.3 * t), p[2] + rnd1("rsz", seed, f) * 0.14 * (1 + t * 4)],
      size: size * (0.5 + 2.6 * Math.sqrt(t)),
      spin: rnd1("rss", seed, f) * 3 + t * 0.6 * Math.sign(k),
      alpha: 0.78 * Math.min(1, t * 9) * (1 - smoother(t)),
      color: lerpHex(color, "#8f8c8a", t * 0.35),
    });
  }
  return <SoftBits texture={puffTexture(Number(seed) % 3)} color={color} bits={bits} max={Math.ceil(over / every) + 2} />;
};

/** Dust left behind by something that moves fast: it hangs in the air and thins. */
export const RealTrail: React.FC<{ from: number; to: number; path: (frame: number) => Vec3; every?: number; size?: number; color?: string; seed?: number }> = ({ from, to, path, every = 4, size = 0.28, color = "#d9c7a6", seed = 1 }) => {
  const { frame } = useWorld();
  const over = 34;
  const step = Math.max(1, Math.round(every / 2));
  const bits: Soft[] = [];
  for (let f = from; f <= Math.min(to, frame); f += step) {
    const t = life(frame, f, over);
    if (t < 0) continue;
    const p = path(f);
    bits.push({
      pos: [p[0] + rnd1("rtx", seed, f) * 0.1, p[1] + size * 0.2 + t * 0.3, p[2] + rnd1("rtz", seed, f) * 0.1],
      size: size * (0.8 + 1.6 * Math.sqrt(t)),
      spin: rnd1("rts", seed, f) * 3,
      alpha: 0.5 * Math.min(1, t * 8) * (1 - smoother(t)),
    });
  }
  return <SoftBits texture={puffTexture(Number(seed) % 3)} color={color} bits={bits} max={Math.ceil(over / step) + 2} />;
};

/** An explosion: a fireball that flares and dies, dark smoke that billows out and up, sparks, and its light. */
export const RealBurst: React.FC<{ at: number; position: Point; seed?: number; size?: number }> = ({ at, position, seed = 1, size = 1.4 }) => {
  const { frame } = useWorld();
  const p = pointAt(position, at);
  const n = frame - at;
  if (n < 0 || n > 70) return null;
  const fire: Soft[] = [];
  const smoke: Soft[] = [];
  for (let i = 0; i < 22; i++) {
    const dir = new THREE.Vector3(rnd1("bfx", seed, i), rnd1("bfy", seed, i) * 0.7 + 0.25, rnd1("bfz", seed, i)).normalize();
    // Fire: out fast, hottest at first, gone in a third of a second.
    const tf = n / (11 + 9 * rnd("bfl", seed, i));
    if (tf < 1) {
      const go = 1 - (1 - tf) ** 2;
      fire.push({
        pos: [p[0] + dir.x * size * 0.4 * go, p[1] + dir.y * size * 0.4 * go + tf * size * 0.25, p[2] + dir.z * size * 0.4 * go],
        size: size * (0.25 + 0.45 * go) * (0.7 + 0.5 * rnd("bfs", seed, i)),
        spin: rnd1("bfr", seed, i) * 3,
        alpha: (1 - smoother(tf)) * 0.95,
        color: tf < 0.25 ? "#fff3c8" : tf < 0.55 ? "#ffb347" : "#e2561c",
      });
    }
    // Smoke: from inside the fire, rolling out and climbing, and staying a while.
    const ts = n / (48 + 20 * rnd("bsl", seed, i));
    if (ts < 1 && n > 2) {
      const go = 1 - (1 - ts) ** 3;
      smoke.push({
        pos: [p[0] + dir.x * size * 0.55 * go, p[1] + dir.y * size * 0.45 * go + ts * size * 0.9, p[2] + dir.z * size * 0.55 * go],
        size: size * (0.3 + 0.7 * go) * (0.8 + 0.4 * rnd("bss", seed, i)),
        spin: rnd1("bsr", seed, i) * 3 + ts,
        alpha: 0.95 * Math.min(1, (n - 2) / 4) * (1 - smoother((ts - 0.4) / 0.6)),
        color: ts < 0.1 ? "#5a3a28" : "#3d3833",
      });
    }
  }
  const flare = Math.max(0, 1 - n / 8);
  return (
    <>
      <SoftBits texture={puffTexture(Number(seed) % 3)} color="#4a4643" bits={smoke} max={22} />
      {/* Fire is turbulent: the same billows as the smoke, glowing, over a hot core. */}
      <SoftBits texture={puffTexture(Number(seed) % 3)} color="#ffb347" bits={fire} max={22} glow lit={false} />
      <SoftBits texture={glowTexture()} color="#ffd27a" bits={flare > 0 ? [{ pos: p, size: size * 0.8 * (0.6 + 0.4 * (1 - flare)), spin: 0, alpha: flare }] : []} max={1} glow lit={false} />
      <RealSparks at={at} over={26} position={p} seed={`${seed}b`} count={14} power={3.2} size={size * 0.25} />
      {flare > 0 ? <pointLight position={[p[0], p[1] + 0.2, p[2]]} color="#ffb060" intensity={70 * flare * flare} distance={size * 8} decay={2} /> : null}
    </>
  );
};

const solids = new Map<string, THREE.BufferGeometry>();
/** A heart, a star or a note made solid, about a unit across, rounded at its edges. */
function floaterGeometry(kind: "heart" | "note" | "star") {
  const had = solids.get(kind);
  if (had) return had;
  const s = new THREE.Shape();
  if (kind === "heart") {
    s.moveTo(0, -0.46);
    s.bezierCurveTo(-0.75, 0.05, -0.4, 0.6, 0, 0.23);
    s.bezierCurveTo(0.4, 0.6, 0.75, 0.05, 0, -0.46);
  } else if (kind === "star") {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
      const r = i % 2 ? 0.22 : 0.5;
      if (i) s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      else s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
  } else {
    s.absellipse(-0.14, -0.3, 0.17, 0.13, 0, Math.PI * 2, false, -0.3);
    const stem = new THREE.Shape();
    stem.moveTo(0.0, -0.3);
    stem.lineTo(0.07, -0.3);
    stem.lineTo(0.07, 0.42);
    stem.bezierCurveTo(0.28, 0.32, 0.32, 0.18, 0.26, 0.04);
    stem.bezierCurveTo(0.24, 0.16, 0.14, 0.24, 0.0, 0.26);
    stem.closePath();
    const g = joinGeometries([extruded(s), extruded(stem)]);
    solids.set(kind, g);
    return g;
  }
  const g = extruded(s);
  solids.set(kind, g);
  return g;
}

const extruded = (s: THREE.Shape) => new THREE.ExtrudeGeometry(s, { depth: 0.16, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.06, bevelSegments: 6, curveSegments: 28 }).translate(0, 0, -0.08);

function joinGeometries(parts: THREE.BufferGeometry[]) {
  const flat = parts.map((p) => (p.index ? p.toNonIndexed() : p));
  const out = new THREE.BufferGeometry();
  for (const name of ["position", "normal"] as const) {
    const all = new Float32Array(flat.reduce((n, p) => n + p.attributes[name].count * 3, 0));
    let o = 0;
    for (const p of flat) {
      all.set(p.attributes[name].array as Float32Array, o);
      o += p.attributes[name].count * 3;
    }
    out.setAttribute(name, new THREE.BufferAttribute(all, 3));
  }
  return out;
}

/** Solid glossy hearts, stars or notes that float up, sway and turn, then shrink away. */
export const RealFloaters: React.FC<{ kind?: "heart" | "note" | "star"; position: Point; from: number; to: number; color?: string; every?: number; size?: number; seed?: number }> = ({ kind = "heart", position, from, to, color = "#e8243f", every = 8, size = 0.28, seed = 1 }) => {
  const { frame } = useWorld();
  const over = 44;
  const geometry = floaterGeometry(kind);
  const items: React.ReactNode[] = [];
  for (let f = from; f <= Math.min(to, frame); f += every) {
    const t = life(frame, f, over);
    if (t < 0) continue;
    const p = pointAt(position, f);
    const k = rnd1("rfx", seed, f);
    const pop = t < 0.12 ? smoother(t / 0.12) * 1.12 : t < 0.2 ? 1.12 - 0.12 * smoother((t - 0.12) / 0.08) : 1;
    const s = size * 1.15 * pop * (1 - smoother((t - 0.75) / 0.25));
    items.push(
      <mesh
        key={f}
        geometry={geometry}
        position={[p[0] + k * 0.4 + Math.sin(t * 5 + k * 3) * 0.12, p[1] + t * 1.3, p[2] + 0.15]}
        rotation={[0.15 * Math.sin(t * 4 + k), Math.sin(t * 3.2 + k * 2) * 0.9, Math.sin(t * 6 + k) * 0.2]}
        scale={Math.max(0.0001, s)}
        castShadow
      >
        <meshPhysicalMaterial color={color} roughness={0.22} clearcoat={1} clearcoatRoughness={0.08} sheen={0.3} />
      </mesh>,
    );
  }
  return <>{items}</>;
}

function lerpHex(a: string, b: string, t: number) {
  return `#${new THREE.Color(a).lerp(new THREE.Color(b), clamp(t)).getHexString()}`;
}

/** Flames: tongues of fire that rise, flicker and cool from white to orange to red, with smoke over them, embers and their light. */
export const Fire: React.FC<{ position: Point; from?: number; to?: number; size?: number; smoke?: boolean; seed?: number }> = ({ position, from = -1000, to = 1e9, size = 0.6, smoke = true, seed = 1 }) => {
  const { frame } = useWorld();
  const p = pointAt(position, frame);
  const flames: Soft[] = [];
  const fumes: Soft[] = [];
  const over = 20;
  // A few tongues every frame, each living its own short time.
  for (let f = frame - over; f <= frame; f++) {
    if (f < from || f > to) continue;
    for (let j = 0; j < 3; j++) {
      const t = (frame - f) / (over * (0.6 + 0.4 * rnd("fl", seed, f, j)));
      if (t < 0 || t >= 1) continue;
      const a = rnd("fa", seed, f, j) * Math.PI * 2;
      const r = size * 0.28 * Math.sqrt(rnd("fr", seed, f, j)) * (1 - t * 0.7);
      // Licks side to side as it climbs.
      const sway = Math.sin(f * 0.5 + j * 2.1 + t * 6) * size * 0.06 * t;
      flames.push({
        pos: [p[0] + Math.cos(a) * r + sway, p[1] + size * 0.1 + t * size * 1.3 * (0.8 + 0.4 * rnd("fh", seed, f, j)), p[2] + Math.sin(a) * r * 0.6],
        size: size * (0.55 - 0.4 * t) * (0.8 + 0.4 * rnd("fs", seed, f, j)),
        spin: rnd1("fz", seed, f, j) * 0.6 + t * 1.5 * Math.sign(rnd1("fd", seed, f, j)),
        alpha: Math.min(1, t * 6) * (1 - smoother(t)) * 0.9,
        color: t < 0.2 ? "#fff1c2" : t < 0.45 ? "#ffb23e" : t < 0.7 ? "#f2641c" : "#b8320f",
      });
    }
  }
  if (smoke) {
    for (let f = Math.floor((frame - 70) / 4) * 4; f <= frame; f += 4) {
      if (f < from || f > to) continue;
      const t = (frame - f) / 70;
      if (t < 0 || t >= 1) continue;
      fumes.push({
        pos: [p[0] + rnd1("sx", seed, f) * size * 0.2 + t * t * size * 0.6, p[1] + size * 1.2 + t * size * 3.2, p[2] + rnd1("sz", seed, f) * size * 0.2],
        size: size * (0.5 + 1.8 * Math.sqrt(t)),
        spin: rnd1("ss", seed, f) * 3 + t,
        alpha: 0.35 * Math.min(1, t * 5) * (1 - smoother(t)),
        color: "#4d4844",
      });
    }
  }
  // Embers: specks that fly up out of the fire and go out.
  const embers: Hot[] = [];
  for (let f = Math.floor((frame - 40) / 5) * 5; f <= frame; f += 5) {
    if (f < from || f > to) continue;
    const t = (frame - f) / 40;
    if (t < 0 || t >= 1) continue;
    const s = t * 1.3;
    const at = (k: number): Vec3 => [p[0] + rnd1("ex", seed, f) * size * 0.5 * k + Math.sin(k * 7 + f) * 0.05, p[1] + size * 0.3 + k * size * 2.2, p[2] + rnd1("ez", seed, f) * size * 0.3 * k];
    embers.push({ head: at(s), tail: at(Math.max(0, s - 0.04)), width: size * 0.025, alpha: 1 - smoother(t), color: t < 0.5 ? "#ffcf70" : "#ff7a2a" });
  }
  const on = frame >= from && frame <= to;
  const flicker = 0.75 + 0.25 * Math.sin(frame * 1.7 + seed) * Math.sin(frame * 0.63 + seed * 2);
  return (
    <>
      {fumes.length ? <SoftBits texture={puffTexture(Number(seed) % 3)} color="#4d4844" bits={fumes} max={20} /> : null}
      <SoftBits texture={puffTexture((Number(seed) + 1) % 3)} color="#ffb23e" bits={flames} max={over * 3 + 3} glow lit={false} />
      {on ? <SoftBits texture={glowTexture()} color="#ff9a3a" bits={[{ pos: [p[0], p[1] + size * 0.35, p[2]], size: size * 2.2 * flicker, spin: 0, alpha: 0.35 }]} max={1} glow lit={false} /> : null}
      <Streaks bits={embers} max={10} />
      {on ? <pointLight position={[p[0], p[1] + size * 0.5, p[2]]} color="#ff9a45" intensity={26 * size * flicker} distance={size * 10} decay={2} /> : null}
    </>
  );
};

/** A campfire: crossed logs in a ring of stones, burning. */
export const Campfire: React.FC<{ position?: Vec3; size?: number; from?: number; to?: number; seed?: number }> = ({ position = [0, 0, 0], size = 0.6, from, to, seed = 1 }) => {
  const logs = useMemo(() => Array.from({ length: 5 }, (_, i) => ({ a: (i / 5) * Math.PI * 2 + rnd("la", seed, i) * 0.4, tilt: 0.35 + rnd("lt", seed, i) * 0.15 })), [seed]);
  const stones = useMemo(() => Array.from({ length: 11 }, (_, i) => ({ a: (i / 11) * Math.PI * 2, s: 0.75 + 0.5 * rnd("st", seed, i) })), [seed]);
  return (
    <group position={position as [number, number, number]}>
      {logs.map((l, i) => (
        <mesh key={i} position={[Math.cos(l.a) * size * 0.22, size * 0.12, Math.sin(l.a) * size * 0.22]} rotation={[0, -l.a, Math.PI / 2 - l.tilt]} castShadow receiveShadow>
          <cylinderGeometry args={[size * 0.06, size * 0.07, size * 0.75, 10]} />
          <meshStandardMaterial color={i % 2 ? "#5a3b24" : "#4a2f1c"} roughness={0.95} emissive="#ff5a10" emissiveIntensity={0.08} />
        </mesh>
      ))}
      {stones.map((s, i) => (
        <mesh key={`s${i}`} position={[Math.cos(s.a) * size * 0.6, size * 0.05, Math.sin(s.a) * size * 0.6]} scale={[size * 0.11 * s.s, size * 0.08 * s.s, size * 0.1 * s.s]} castShadow receiveShadow>
          <icosahedronGeometry args={[1, 1]} />
          <meshStandardMaterial color="#7d7872" roughness={0.9} flatShading />
        </mesh>
      ))}
      <Fire position={[0, size * 0.05, 0]} size={size} from={from} to={to} seed={seed} />
    </group>
  );
};

/** Steam: thin white wisps that rise slowly from something hot, curl and vanish. */
export const Steam: React.FC<{ position: Point; from?: number; to?: number; size?: number; seed?: number }> = ({ position, from = -1000, to = 1e9, size = 0.08, seed = 1 }) => {
  const { frame } = useWorld();
  const over = 50;
  const bits: Soft[] = [];
  for (let f = Math.floor((frame - over) / 2) * 2; f <= frame; f += 2) {
    if (f < from || f > to) continue;
    const t = (frame - f) / over;
    if (t < 0 || t >= 1) continue;
    const p = pointAt(position, f);
    const curl = Math.sin(t * 5 + f * 0.3) * size * 0.8 * t;
    bits.push({
      pos: [p[0] + curl, p[1] + t * size * 6, p[2] + Math.cos(t * 4 + f * 0.2) * size * 0.4 * t],
      size: size * (0.6 + 2.2 * t),
      spin: rnd1("vs", seed, f) * 3 + t * 2,
      alpha: 0.38 * Math.min(1, t * 6) * (1 - smoother(t)),
    });
  }
  return <SoftBits texture={puffTexture(Number(seed) % 3)} color="#ffffff" bits={bits} max={Math.ceil(over / 2) + 2} />;
};

let ringGeo: THREE.RingGeometry | null = null;

/** Something falls into water: a crown of spray, drops that fly up and fall back, a ring that spreads. */
export const Splash: React.FC<{ at: number; position: Point; size?: number; seed?: number }> = ({ at, position, size = 0.6, seed = 1 }) => {
  const { frame } = useWorld();
  const n = frame - at;
  if (n < 0 || n > 60) return null;
  const p = pointAt(position, at);
  const s = n / 30;
  const drops: Soft[] = [];
  const spray: Soft[] = [];
  for (let i = 0; i < 40; i++) {
    const a = rnd("wa", seed, i) * Math.PI * 2;
    const v = size * (0.6 + 1.2 * rnd("wv", seed, i));
    const up = size * (2.2 + 3.2 * rnd("wu", seed, i)) * (i < 8 ? 1.4 : 1);
    const y = p[1] + up * s - 4.9 * s * s;
    if (y < p[1] - 0.02) continue;
    drops.push({ pos: [p[0] + Math.cos(a) * v * s, y, p[2] + Math.sin(a) * v * s], size: size * 0.05 * (0.6 + 0.8 * rnd("ws", seed, i)), spin: 0, alpha: 0.9, color: "#eaf4fb" });
  }
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const t = n / 24;
    if (t >= 1) break;
    const r = size * (0.25 + 0.5 * t);
    spray.push({ pos: [p[0] + Math.cos(a) * r, p[1] + size * 0.35 * Math.sin(Math.PI * Math.min(1, t * 1.3)), p[2] + Math.sin(a) * r], size: size * (0.3 + 0.4 * t), spin: a, alpha: 0.7 * (1 - smoother(t)), color: "#f4f9fc" });
  }
  ringGeo ??= new THREE.RingGeometry(0.96, 1, 64).rotateX(-Math.PI / 2);
  const rings = [0, 8, 18].map((d) => (n - d) / 40).filter((t) => t > 0 && t < 1);
  return (
    <>
      <SoftBits texture={glowTexture()} color="#eaf4fb" bits={drops} max={40} />
      <SoftBits texture={puffTexture(Number(seed) % 3)} color="#f4f9fc" bits={spray} max={16} />
      {rings.map((t, i) => (
        <mesh key={i} geometry={ringGeo!} position={[p[0], p[1] + 0.01, p[2]]} scale={size * (0.4 + 2.4 * t)} layers={NO_INK}>
          <meshBasicMaterial color="#ffffff" transparent opacity={0.3 * (1 - t) ** 2} depthWrite={false} />
        </mesh>
      ))}
    </>
  );
};

/** A firework: a rocket climbs with its trail, bursts into a sphere of coloured sparks that fall and twinkle, and lights the scene. */
export const Fireworks: React.FC<{ at: number; position?: Point; height?: number; color?: string; size?: number; seed?: number }> = ({ at, position = [0, 0, 0], height = 14, color = "#ff4a6e", size = 5, seed = 1 }) => {
  const { frame } = useWorld();
  const n = frame - at;
  const climb = 26;
  if (n < 0 || n > climb + 75) return null;
  const p = pointAt(position, at);
  const top: Vec3 = [p[0], p[1] + height, p[2]];
  const streaks: Hot[] = [];
  if (n < climb) {
    const y = (k: number) => p[1] + height * (1 - (1 - k / climb) ** 2);
    streaks.push({ head: [p[0], y(n), p[2]], tail: [p[0], y(Math.max(0, n - 4)), p[2]], width: 0.06, alpha: 1, color: "#ffd9a0" });
  } else {
    const s = (n - climb) / 30;
    for (let i = 0; i < 90; i++) {
      const dir = new THREE.Vector3(rnd1("kx", seed, i), rnd1("ky", seed, i), rnd1("kz", seed, i)).normalize();
      const v = size * (0.85 + 0.3 * rnd("kv", seed, i));
      // Air slows them, gravity pulls them down.
      const k = (q: number) => (1 - Math.exp(-q * 2.2)) / 2.2;
      const at_ = (q: number): Vec3 => [top[0] + dir.x * v * k(q), top[1] + dir.y * v * k(q) - 2.2 * q * q, top[2] + dir.z * v * k(q)];
      const t = s / 2.4;
      const twinkle = t > 0.5 ? (Math.sin(n * 2.3 + i) > 0 ? 1 : 0.35) : 1;
      streaks.push({ head: at_(s), tail: at_(Math.max(0, s - 0.12)), width: 0.09, alpha: (1 - smoother((t - 0.45) / 0.55)) * twinkle, color: t < 0.12 ? "#ffffff" : color });
    }
  }
  const flash = n >= climb ? Math.max(0, 1 - (n - climb) / 25) : 0;
  return (
    <>
      <Streaks bits={streaks} max={90} />
      {flash > 0 ? <pointLight position={top as [number, number, number]} color={color} intensity={900 * flash * flash} distance={60} decay={2} /> : null}
    </>
  );
};

const MIST_VERT = /* glsl */ `
varying vec3 vWorld;
varying vec2 vLocal;
#include <fog_pars_vertex>
void main() {
  vLocal = position.xy;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vec4 mvPosition = viewMatrix * w;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const MIST_FRAG = /* glsl */ `
uniform vec3 color;
uniform float time;
uniform float seed;
uniform float layer;
uniform float strength;
uniform vec2 half_;
uniform vec2 drift;
varying vec3 vWorld;
varying vec2 vLocal;
#include <fog_pars_fragment>
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float n = 0.0; float a = 0.5;
  for (int i = 0; i < 5; i++) { n += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; }
  return n;
}
void main() {
  // Wisps that creep with the air, each layer at its own pace so the bank seems to roll.
  vec2 p = vWorld.xz * 0.22 + drift * time * (0.6 + 0.4 * layer) + seed * 7.0 + layer * 3.1;
  float n = fbm(p + 0.6 * fbm(p * 0.7 - time * 0.03));
  float thick = smoothstep(0.4, 0.85, n);
  // It thins out before the patch's edge, along a ragged line: never a square.
  vec2 e = abs(vLocal) / half_;
  float edge = 1.0 - smoothstep(0.55, 1.0, max(e.x, e.y) + 0.18 * (fbm(vWorld.xz * 0.35 + seed) - 0.5));
  // A layer seen at a glance is looked through for longer, as a real bank is; seen from above it stays thin.
  vec3 toCam = normalize(cameraPosition - vWorld);
  float through = clamp(0.3 / max(abs(toCam.y), 0.08), 1.0, 2.2);
  float a = thick * edge * strength * through;
  // Fades out near the lens instead of filling it.
  a *= smoothstep(0.4, 2.5, distance(cameraPosition, vWorld));
  gl_FragColor = vec4(color, clamp(a, 0.0, 0.85));
  #include <fog_fragment>
}`;

/**
 * Low mist lying on the ground: a bank of thin layers of drifting noise, densest at the bottom, that reads as one
 * soft blanket from the side and as torn wisps from above. `height` metres deep (default 1).
 */
export const Mist: React.FC<{ position?: Vec3; size?: readonly [number, number]; amount?: number; color?: string; seed?: number; height?: number }> = ({
  position = [0, 0, 0], size = [12, 8], amount = 1, color = "#e6ecef", seed = 1, height = 1,
}) => {
  const { frame, light, wind } = useWorld();
  const layers = 10;
  const materials = useMemo(
    () =>
      Array.from({ length: layers }, (_, i) =>
        new THREE.ShaderMaterial({
          vertexShader: MIST_VERT,
          fragmentShader: MIST_FRAG,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          fog: true,
          uniforms: THREE.UniformsUtils.merge([
            THREE.UniformsLib.fog,
            { color: { value: new THREE.Color() }, time: { value: 0 }, seed: { value: 0 }, layer: { value: i / layers }, strength: { value: 0 }, half_: { value: new THREE.Vector2() }, drift: { value: new THREE.Vector2() } },
          ]),
        }),
      ),
    [],
  );
  useEffect(() => () => materials.forEach((m) => m.dispose()), [materials]);
  const tint = useMemo(() => new THREE.Color(), []);
  useFrame(() => {
    // The mist takes the light it hangs in: the sky's tint, as bright as sun and sky together.
    tint.set(color).lerp(new THREE.Color(light.ambientSky), 0.15).multiplyScalar(clamp((light.sunIntensity + light.ambientIntensity) / 2.4, 0.3, 1.1));
    materials.forEach((m, i) => {
      const u = m.uniforms;
      u.color.value.copy(tint);
      u.time.value = frame / 30;
      u.seed.value = Number(seed);
      // Densest low down: the top layers are only its fraying edge.
      u.strength.value = (0.11 * amount * (1 - i / layers) ** 1.4) / Math.sqrt(layers / 10);
      u.half_.value.set(size[0] / 2, size[1] / 2);
      u.drift.value.set(0.04 + wind.dir[0] * wind.strength * 0.15, 0.015 + wind.dir[1] * wind.strength * 0.15);
    });
  }, -4);
  return (
    <group position={position as [number, number, number]}>
      {materials.map((m, i) => (
        <mesh key={i} material={m} rotation-x={-Math.PI / 2} position-y={0.04 + height * (i / (layers - 1)) ** 1.3} layers={NO_INK} renderOrder={4}>
          <planeGeometry args={[size[0], size[1]]} />
        </mesh>
      ))}
    </group>
  );
};
