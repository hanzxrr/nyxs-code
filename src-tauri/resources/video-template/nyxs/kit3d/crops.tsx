// Fields: ripe wheat, maize and tall meadow grass, hundreds of thousands of stalks that the wind crosses on the graphics
// card and that can be laid flat in circles, rings and paths (a crop circle, a trampled lane). Stalks are thin, so
// they are kept out of the ink: inked, each one got an outline as wide as itself and read as a plank.
import { useFrame } from "@react-three/fiber";
import React, { useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import { rnd } from "./math";
import { NO_INK } from "./pipeline";
import { GUST_GLSL } from "./wind";
import { useWorld } from "./World";

export type CropKind = "wheat" | "corn" | "grass";

/**
 * Something laid in the field, pressed over frames `from`..`to`. A circle (centre `c`, radius `r`) is pressed from the
 * middle outward and swirled (`turn` its way round); a `ring` only between two radii; a `bar` is a straight path `r`
 * either side of the line from `c` to `bar`, laid along it.
 */
export type Laid = { c: readonly [number, number]; r: number; from: number; to: number; turn?: 1 | -1; ring?: readonly [number, number]; bar?: readonly [number, number] };

type Build = { pos: number[]; col: number[]; idx: number[] };

/** A flat strip across `a`, `w` either side, from y0 to y1, its two ends coloured c0 and c1; `bend` pushes its top out along `a + π/2`. */
function strip(b: Build, w: number, y0: number, y1: number, a: number, c0: THREE.Color, c1: THREE.Color, out = 0, out0 = 0) {
  const n = b.pos.length / 3;
  const dx = Math.cos(a) * w;
  const dz = Math.sin(a) * w;
  const ox = -Math.sin(a);
  const oz = Math.cos(a);
  b.pos.push(-dx + ox * out0, y0, -dz + oz * out0, dx + ox * out0, y0, dz + oz * out0, dx + ox * out, y1, dz + oz * out, -dx + ox * out, y1, -dz + oz * out);
  b.col.push(c0.r, c0.g, c0.b, c0.r, c0.g, c0.b, c1.r, c1.g, c1.b, c1.r, c1.g, c1.b);
  b.idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
}

/** A leaf that leaves the stem at `y0` and arches out and down along `a`, `long` metres, `wide` at its widest. */
function arching(b: Build, y0: number, a: number, long: number, wide: number, c0: THREE.Color, c1: THREE.Color, rise = 0.6) {
  const steps = 5;
  const ox = Math.cos(a);
  const oz = Math.sin(a);
  const sx = -oz;
  const sz = ox;
  const at = (t: number) => ({ x: ox * long * t, y: y0 + long * (rise * t - (rise + 0.35) * t * t), z: oz * long * t });
  for (let k = 0; k < steps; k++) {
    const n = b.pos.length / 3;
    const t0 = k / steps;
    const t1 = (k + 1) / steps;
    const p0 = at(t0);
    const p1 = at(t1);
    const w0 = wide * Math.sin(Math.PI * (0.15 + 0.85 * t0)) * 0.5;
    const w1 = wide * Math.sin(Math.PI * (0.15 + 0.85 * t1)) * 0.5;
    const ca = c0.clone().lerp(c1, t0);
    const cb = c0.clone().lerp(c1, t1);
    b.pos.push(p0.x - sx * w0, p0.y, p0.z - sz * w0, p0.x + sx * w0, p0.y, p0.z + sz * w0, p1.x + sx * w1, p1.y, p1.z + sz * w1, p1.x - sx * w1, p1.y, p1.z - sz * w1);
    b.col.push(ca.r, ca.g, ca.b, ca.r, ca.g, ca.b, cb.r, cb.g, cb.b, cb.r, cb.g, cb.b);
    b.idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
}

/** One plant of each kind, 1 tall (it is scaled to its height), standing at the origin. */
function plantGeometry(kind: CropKind) {
  const b: Build = { pos: [], col: [], idx: [] };
  const C = (hex: string) => new THREE.Color(hex);
  if (kind === "wheat") {
    // Real measures for a 1 m stalk: a stem 3 mm across, an ear 1 cm wide and 8 cm long, awns beyond it.
    const stem = C("#b89a52");
    const root = C("#5b4a26");
    const ear = C("#e0bd6a");
    const awn = ear.clone().multiplyScalar(0.85);
    for (const a of [0, Math.PI / 2]) {
      strip(b, 0.0016, 0, 0.9, a, root, stem);
      strip(b, 0.0035, 0.9, 0.93, a, ear, ear);
      strip(b, 0.005, 0.93, 0.97, a, ear, ear);
      strip(b, 0.0035, 0.97, 0.995, a, ear, ear);
      strip(b, 0.0006, 0.995, 1.07, a, awn, awn);
    }
  } else if (kind === "corn") {
    // Maize 1 tall: a stem 2 cm thick, long leaves arching from its nodes, a tassel on top and a cob in its husk.
    const stem = C("#6f8a3a");
    const root = C("#4a5a26");
    const leaf = C("#5d7a30");
    const tip = C("#9aa04e");
    for (const a of [0, Math.PI / 3, (2 * Math.PI) / 3]) strip(b, 0.009, 0, 0.92, a, root, stem);
    for (let k = 0; k < 9; k++) {
      const y = 0.12 + k * 0.085;
      arching(b, y, k * 2.6, 0.38 - k * 0.022, 0.055, leaf, tip, 0.55);
    }
    // Tassel: thin spikes that spread from the top.
    const tassel = C("#c8b46a");
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      strip(b, 0.0025, 0.9, 1.04 - (k % 2) * 0.03, a, tassel, tassel, 0.06 * (k % 3 ? 1 : 0.4));
    }
    // The cob in its husk, leaning out from the stem half way up.
    const husk = C("#86a046");
    const silk = C("#b07a40");
    for (const a of [0.3, 0.3 + Math.PI / 2]) {
      strip(b, 0.022, 0.48, 0.62, a, husk, husk, 0.07, 0.015);
      strip(b, 0.004, 0.62, 0.66, a, silk, silk, 0.085, 0.07);
    }
  } else {
    // A clump of meadow grass: blades of uneven height that bow out, a few gone to seed.
    const base = C("#4f6a2c");
    const top = C("#8fa04e");
    const dry = C("#b9a868");
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2 + rnd("gc", k) * 0.6;
      const h = 0.65 + 0.35 * rnd("gh", k);
      strip(b, 0.004, 0, h, a + Math.PI / 2, base, k % 3 === 0 ? dry : top, 0.12 * h, 0.01);
    }
    const seed = C("#a89058");
    for (let k = 0; k < 2; k++) {
      const a = k * 1.7;
      strip(b, 0.0012, 0, 1, a, base, seed, 0.05);
      strip(b, 0.006, 0.88, 1.02, a, seed, seed, 0.05, 0.045);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(b.col, 3));
  g.setIndex(b.idx);
  g.computeVertexNormals();
  return g;
}

/** Each kind's stalks a square metre, height in metres, and how stiff it is in the wind. */
const KIND = {
  wheat: { density: 150, height: 0.95, sway: 0.22, lean: 0.12 },
  corn: { density: 7, height: 2.3, sway: 0.08, lean: 0.06 },
  grass: { density: 40, height: 0.75, sway: 0.35, lean: 0.25 },
} as const;

type Stalk = { x: number; z: number; h: number; lean: number; yaw: number; tint: number };

/** How far a stalk is pressed (0 standing .. 1 flat) on a frame, and which way it lies. */
function pressed(s: Stalk, laid: readonly Laid[], frame: number): { k: number; dir: number } {
  for (const c of laid) {
    if (c.bar) {
      const ax = c.bar[0] - c.c[0];
      const az = c.bar[1] - c.c[1];
      const l = Math.hypot(ax, az) || 1;
      const u = ((s.x - c.c[0]) * ax + (s.z - c.c[1]) * az) / l;
      const v = Math.abs((s.x - c.c[0]) * (az / l) - (s.z - c.c[1]) * (ax / l));
      if (u < 0 || u > l || v > c.r) continue;
      const k = Math.max(0, Math.min(1, (frame - (c.from + (u / l) * (c.to - c.from))) / 4));
      if (k <= 0) continue;
      return { k, dir: Math.atan2(az, ax) + 0.15 * Math.sin(s.x * 13 + s.z * 7) };
    }
    const dx = s.x - c.c[0];
    const dz = s.z - c.c[1];
    const d = Math.hypot(dx, dz);
    const inside = c.ring ? d >= c.ring[0] && d <= c.ring[1] : d <= c.r;
    if (!inside) continue;
    const share = c.ring ? (d - c.ring[0]) / Math.max(0.01, c.ring[1] - c.ring[0]) : d / c.r;
    // Pressed from the middle outward; each stalk goes down over a few frames, as the plank comes round.
    const k = Math.max(0, Math.min(1, (frame - (c.from + share * (c.to - c.from))) / 4));
    if (k <= 0) continue;
    return { k, dir: Math.atan2(dz, dx) + (c.turn ?? 1) * (Math.PI / 2 - 0.25) };
  }
  return { k: 0, dir: 0 };
}

const near = (s: Stalk, c: Laid) =>
  c.bar ? Math.min(Math.hypot(s.x - c.c[0], s.z - c.c[1]), Math.hypot(s.x - c.bar[0], s.z - c.bar[1])) <= Math.hypot(c.bar[0] - c.c[0], c.bar[1] - c.c[1]) + c.r : Math.hypot(s.x - c.c[0], s.z - c.c[1]) <= (c.ring ? c.ring[1] : c.r) + 0.05;

export type CropProps = {
  kind?: CropKind;
  /** Middle of the field. */
  position?: readonly [number, number, number];
  /** Metres, across (x) and deep (z). */
  size: readonly [number, number];
  /** Stalks a square metre (wheat 150, maize 7, grass clumps 40). Over 300,000 in all it is thinned. */
  density?: number;
  /**
   * Metres (wheat 0.95, maize 2.3, grass 0.75). The kit's people have short legs: ripe wheat hides them to the chest,
   * so for a field people walk in, 0.6 shows them from the waist.
   */
  height?: number;
  laid?: readonly Laid[];
  /** Multiplies the crop's colour: greener young wheat, a paler dry field. */
  tint?: string;
  seed?: number;
  /** Strips with nothing growing, along z: [x from, x to] (tramlines, a lane). */
  tramlines?: readonly (readonly [number, number])[];
  /** Where nothing grows: under a house, a road. */
  clear?: (x: number, z: number) => boolean;
};

/** A field of wheat, maize or tall grass, crossed by the wind, that can be laid flat in circles and paths. */
export const Crop: React.FC<CropProps> = ({ kind = "wheat", position = [0, 0, 0], size, density, height, laid = [], tint = "#ffffff", seed = 1, tramlines = [], clear }) => {
  const { frame, wind } = useWorld();
  const spec = KIND[kind];
  const per = density ?? spec.density;
  const tall = height ?? spec.height;
  const geometry = useMemo(() => plantGeometry(kind), [kind]);
  const stalks = useMemo(() => {
    const n = Math.min(300000, Math.round(size[0] * size[1] * per));
    const out: Stalk[] = [];
    for (let i = 0; i < n; i++) {
      const x = position[0] + (rnd("wx", seed, i) - 0.5) * size[0];
      const z = position[2] + (rnd("wz", seed, i) - 0.5) * size[1];
      if (tramlines.some(([a, b]) => x >= a && x <= b) || clear?.(x, z)) continue;
      out.push({ x, z, h: tall * (0.85 + 0.3 * rnd("wh", seed, i)), lean: spec.lean * (rnd("wl", seed, i) - 0.5), yaw: rnd("wy", seed, i) * Math.PI * 2, tint: 0.82 + 0.3 * rnd("wt", seed, i) });
    }
    return out;
  }, [kind, size[0], size[1], per, tall, seed, position[0], position[2], tramlines.length, clear]);
  // Only stalks inside a shape ever change on the processor; the rest are set once and the wind moves them on the
  // graphics card (300,000 matrices a frame cost a third of a second).
  const touched = useMemo(() => stalks.flatMap((s, i) => (laid.some((c) => near(s, c)) ? [i] : [])), [stalks, laid]);
  const { mesh, material, stand } = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide, color: tint });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.windTime = { value: 0 };
      sh.uniforms.windStrength = { value: 0 };
      sh.uniforms.windDir = { value: new THREE.Vector2(1, 0) };
      sh.uniforms.sway = { value: spec.sway };
      m.userData.shader = sh;
      sh.vertexShader = sh.vertexShader.replace("void main() {", `${GUST_GLSL}\nuniform float sway;\nattribute float aStand;\nvoid main() {`).replace(
        "#include <project_vertex>",
        /* glsl */ `vec4 mvPosition = instanceMatrix * vec4(transformed, 1.0);
        vec4 root = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec2 gs = windAt(root.xz, root.x * 3.1 + root.z * 1.7);
        float up = clamp(position.y, 0.0, 1.2);
        float tall = (instanceMatrix * vec4(0.0, 1.0, 0.0, 0.0)).y;
        mvPosition.xz += windDir * (gs.x * sway + gs.y * sway * 0.25) * up * up * tall * aStand;
        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;`,
      );
    };
    m.customProgramCacheKey = () => "nyxs-crop";
    const g = geometry.clone();
    const standing = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, stalks.length)).fill(1), 1);
    g.setAttribute("aStand", standing);
    const inst = new THREE.InstancedMesh(g, m, Math.max(1, stalks.length));
    inst.count = stalks.length;
    // Maize is tall enough to shade the field and the people in it; thin wheat and grass only take shadows.
    inst.castShadow = kind === "corn";
    inst.receiveShadow = true;
    inst.frustumCulled = false;
    inst.layers.set(NO_INK);
    const c = new THREE.Color();
    const mat = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const v = new THREE.Vector3();
    const sc = new THREE.Vector3();
    stalks.forEach((s, i) => {
      inst.setColorAt(i, c.setScalar(s.tint));
      q.setFromEuler(e.set(s.lean, s.yaw, s.lean * 0.5, "YXZ"));
      // Wheat is drawn at its real thickness whatever its height; the others grow thicker as they grow taller.
      const w = kind === "wheat" ? 1 : s.h;
      inst.setMatrixAt(i, mat.compose(v.set(s.x, position[1], s.z), q, sc.set(w, s.h, w)));
    });
    return { mesh: inst, material: m, stand: standing };
  }, [geometry, stalks, tint, kind, position[1]]);
  useLayoutEffect(
    () => () => {
      mesh.geometry.dispose();
      mesh.dispose();
      material.dispose();
    },
    [mesh, material],
  );
  useFrame(() => {
    const sh = material.userData.shader as { uniforms: Record<string, { value: unknown }> } | undefined;
    if (!sh) return;
    sh.uniforms.windTime.value = frame / 30;
    sh.uniforms.windStrength.value = wind.strength;
    (sh.uniforms.windDir.value as THREE.Vector2).set(wind.dir[0], wind.dir[1]);
  }, -5);
  useLayoutEffect(() => {
    if (!touched.length) return;
    const mat = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const lay = new THREE.Quaternion();
    const X = new THREE.Vector3(1, 0, 0);
    const v = new THREE.Vector3();
    const sc = new THREE.Vector3();
    for (const i of touched) {
      const s = stalks[i];
      const p = pressed(s, laid, frame);
      if (p.k > 0) {
        // Bent at the foot and laid down along `dir`, the ear a hand above the ground.
        q.setFromEuler(e.set(0, -p.dir + Math.PI / 2, 0, "YXZ"));
        q.multiply(lay.setFromAxisAngle(X, (Math.PI / 2 - 0.12) * p.k));
      } else q.setFromEuler(e.set(s.lean, s.yaw, s.lean * 0.5, "YXZ"));
      const w = kind === "wheat" ? 1 : s.h;
      mesh.setMatrixAt(i, mat.compose(v.set(s.x, position[1], s.z), q, sc.set(w, s.h, w)));
      stand.setX(i, 1 - p.k);
    }
    mesh.instanceMatrix.needsUpdate = true;
    stand.needsUpdate = true;
  }, [frame, mesh, stalks, laid, touched, kind]);
  return <primitive object={mesh} />;
};
