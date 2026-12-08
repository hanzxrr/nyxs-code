// Geometry and pictures for fruit and vegetables (produce.tsx): organic shapes grown from a sphere with
// noise, skins painted on canvases (an orange's pores, a tomato's gloss, a watermelon's stripes), and a
// knife: `cut` splits any mesh along a plane and closes it with a flat face whose flesh is drawn in
// polar coordinates (distance from the core, angle around it), so segments, seeds and rind fall where
// they would on a real cut, whatever the plane.
import * as THREE from "three";

// ------------------------------------------------------------------------------------------------ noise

function hash(x: number, y: number, z: number, s: number) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

/** Smooth value noise, 0..1. */
export function noise3(x: number, y: number, z: number, seed = 0) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const f = (t: number) => t * t * (3 - 2 * t);
  const u = f(x - xi);
  const v = f(y - yi);
  const w = f(z - zi);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (dx: number, dy: number, dz: number) => hash(xi + dx, yi + dy, zi + dz, seed);
  return l(
    l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v),
    l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v),
    w,
  );
}

/** Fractal noise, about -1..1. */
export function fbm(x: number, y: number, z: number, seed = 0, octaves = 4) {
  let a = 0;
  let amp = 0.5;
  let f = 1;
  for (let i = 0; i < octaves; i++) {
    a += amp * (noise3(x * f, y * f, z * f, seed + i * 17) * 2 - 1);
    f *= 2.03;
    amp *= 0.5;
  }
  return a;
}

/** A seeded random 0..1. */
export const rand = (...k: number[]) => hash(Math.round(k[0] * 1000), Math.round((k[1] ?? 0) * 1000), Math.round((k[2] ?? 0) * 1000), Math.round((k[3] ?? 0) * 1000));

// --------------------------------------------------------------------------------------------- shapes

/**
 * A sphere (radius 1, axis y, UVs wrapped around y) whose every point is moved by `shape`: it gets the
 * unit direction and the sphere's u (around) and v (0 bottom, 1 top), and returns the new position.
 */
export function blob(shape: (d: THREE.Vector3, u: number, v: number) => THREE.Vector3, w = 72, h = 48) {
  const g = new THREE.SphereGeometry(1, w, h);
  const pos = g.attributes.position;
  const uv = g.attributes.uv;
  const d = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    d.fromBufferAttribute(pos, i).normalize();
    const p = shape(d.clone(), uv.getX(i), uv.getY(i));
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  g.computeVertexNormals();
  return smoothSeams(g);
}

/** Vertices that share a place (a sphere's seam and poles) share one normal: no crease shows there. */
export function smoothSeams(g: THREE.BufferGeometry) {
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  const groups = new Map<string, number[]>();
  for (let i = 0; i < pos.count; i++) {
    const k = `${pos.getX(i).toFixed(5)},${pos.getY(i).toFixed(5)},${pos.getZ(i).toFixed(5)}`;
    const list = groups.get(k);
    if (list) list.push(i);
    else groups.set(k, [i]);
  }
  const n = new THREE.Vector3();
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    n.set(0, 0, 0);
    for (const i of list) n.x += nor.getX(i), n.y += nor.getY(i), n.z += nor.getZ(i);
    n.normalize();
    for (const i of list) nor.setXYZ(i, n.x, n.y, n.z);
  }
  return g;
}

/** A lathe from (radius, y) points, around y, UVs u around and v along. */
export function lathe(points: [number, number][], segments = 48) {
  const g = new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(Math.max(r, 1e-4), y)), segments);
  g.computeVertexNormals();
  return smoothSeams(g);
}

/** A leaf: a tapered blade `length` long and `width` wide along +y from its base, curved back by `bend`. */
export function leaf(length: number, width: number, bend: number, o: { segs?: number; tip?: number; ruffle?: number; seed?: number; cup?: number } = {}) {
  const segs = o.segs ?? 10;
  const g = new THREE.PlaneGeometry(1, 1, 6, segs);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const t = pos.getY(i) + 0.5;
    // Widest a third of the way up, to a point.
    const half = Math.sin(Math.PI * Math.pow(t, o.tip ?? 0.7)) * width * 0.5;
    const along = t * length;
    const out = bend * t * t * length;
    const wave = (o.ruffle ?? 0) * Math.sin(t * 22 + (o.seed ?? 0)) * Math.abs(x) * 2 * t;
    pos.setXYZ(i, x * 2 * half, along - out * 0.25, out + wave + (o.cup ?? 0) * (x * 2) ** 2 * half);
  }
  g.computeVertexNormals();
  return g;
}

/** Bakes each part's matrix into its geometry and merges them: one mesh, one draw. */
export function merged(parts: { g: THREE.BufferGeometry; m: THREE.Matrix4 }[]) {
  const geos = parts.map(({ g, m }) => {
    const c = (g.index ? g.toNonIndexed() : g.clone()).applyMatrix4(m);
    if (!c.attributes.uv) c.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(c.attributes.position.count * 2), 2));
    for (const k of Object.keys(c.attributes)) if (!["position", "normal", "uv"].includes(k)) c.deleteAttribute(k);
    return c;
  });
  const count = geos.reduce((n, g) => n + g.attributes.position.count, 0);
  const out = new THREE.BufferGeometry();
  for (const name of ["position", "normal", "uv"] as const) {
    const size = name === "uv" ? 2 : 3;
    const arr = new Float32Array(count * size);
    let o = 0;
    for (const g of geos) {
      arr.set(g.attributes[name].array as Float32Array, o);
      o += g.attributes[name].count * size;
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  geos.forEach((g) => g.dispose());
  return out;
}

/** A placement: `r` is [tilt about x, turn about y, roll about z], the turn applied last (a ring of leaves each tilted the same way). */
export const mat4 = (p: [number, number, number] = [0, 0, 0], r: [number, number, number] = [0, 0, 0], s: number | [number, number, number] = 1) =>
  new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0], r[1], r[2], "YXZ")), typeof s === "number" ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s));

// ------------------------------------------------------------------------------------------- pictures

export type Paint = (g: CanvasRenderingContext2D, w: number, h: number) => void;

export function canvasTexture(w: number, h: number, paint: Paint, color = true, wrap = true) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  paint(c.getContext("2d")!, w, h);
  const t = new THREE.CanvasTexture(c);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** A normal map from a height picture (white is high). */
export function normalTexture(w: number, h: number, paint: Paint, strength = 2) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  g.fillStyle = "#808080";
  g.fillRect(0, 0, w, h);
  paint(g, w, h);
  const src = g.getImageData(0, 0, w, h).data;
  const out = g.createImageData(w, h);
  const H = (x: number, y: number) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dx = (H(x + 1, y) - H(x - 1, y)) * strength;
      const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * w + x) * 4;
      out.data[i] = (-dx / len) * 127 + 128;
      out.data[i + 1] = (dy / len) * 127 + 128;
      out.data[i + 2] = (1 / len) * 127 + 128;
      out.data[i + 3] = 255;
    }
  g.putImageData(out, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Mottles a filled picture: soft blotches lighter and darker, `n` of them. */
export function mottle(g: CanvasRenderingContext2D, w: number, h: number, n: number, size: number, light: string, dark: string, alpha = 0.18, seed = 1) {
  for (let i = 0; i < n; i++) {
    const x = rand(i, seed, 1) * w;
    const y = rand(i, seed, 2) * h;
    const r = size * (0.4 + rand(i, seed, 3));
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    const col = rand(i, seed, 4) > 0.5 ? light : dark;
    grad.addColorStop(0, col);
    grad.addColorStop(1, "rgba(0,0,0,0)");
    g.globalAlpha = alpha * rand(i, seed, 5);
    g.fillStyle = grad;
    for (const dx of [-w, 0, w]) {
      g.save();
      g.translate(dx, 0);
      g.fillRect(x - r, y - r, r * 2, r * 2);
      g.restore();
    }
  }
  g.globalAlpha = 1;
}

/** Dots: pores, seeds, specks. */
export function dots(g: CanvasRenderingContext2D, w: number, h: number, n: number, r: [number, number], color: string, seed = 2, alpha: [number, number] = [0.5, 1]) {
  g.fillStyle = color;
  for (let i = 0; i < n; i++) {
    g.globalAlpha = alpha[0] + (alpha[1] - alpha[0]) * rand(i, seed, 1);
    g.beginPath();
    g.arc(rand(i, seed, 2) * w, rand(i, seed, 3) * h, r[0] + (r[1] - r[0]) * rand(i, seed, 4), 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;
}

// ---------------------------------------------------------------------------------------------- knife

/**
 * Cuts a mesh: keeps what lies on the side of the plane `normal · p <= offset`, and returns the flat
 * face the cut leaves (its outline filled), facing +normal. Positions, normals and UVs are carried.
 */
export function cut(g: THREE.BufferGeometry, normal: THREE.Vector3, offset = 0) {
  const src = g.index ? g.toNonIndexed() : g;
  const P = src.attributes.position as THREE.BufferAttribute;
  const N = src.attributes.normal as THREE.BufferAttribute | undefined;
  const U = src.attributes.uv as THREE.BufferAttribute | undefined;
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const segs: [THREE.Vector3, THREE.Vector3][] = [];
  type V = { p: THREE.Vector3; n: THREE.Vector3; t: THREE.Vector2; s: number };
  const at = (i: number): V => {
    const p = new THREE.Vector3().fromBufferAttribute(P, i);
    return { p, n: N ? new THREE.Vector3().fromBufferAttribute(N, i) : new THREE.Vector3(0, 1, 0), t: U ? new THREE.Vector2().fromBufferAttribute(U, i) : new THREE.Vector2(), s: normal.dot(p) - offset };
  };
  const lerpV = (a: V, b: V): V => {
    const k = a.s / (a.s - b.s);
    return { p: a.p.clone().lerp(b.p, k), n: a.n.clone().lerp(b.n, k).normalize(), t: a.t.clone().lerp(b.t, k), s: 0 };
  };
  const push = (v: V) => {
    pos.push(v.p.x, v.p.y, v.p.z);
    nor.push(v.n.x, v.n.y, v.n.z);
    uv.push(v.t.x, v.t.y);
  };
  for (let i = 0; i < P.count; i += 3) {
    const tri = [at(i), at(i + 1), at(i + 2)];
    const out: V[] = [];
    const cuts: THREE.Vector3[] = [];
    for (let k = 0; k < 3; k++) {
      const a = tri[k];
      const b = tri[(k + 1) % 3];
      if (a.s <= 0) out.push(a);
      if ((a.s <= 0) !== (b.s <= 0)) {
        const m = lerpV(a, b);
        out.push(m);
        cuts.push(m.p);
      }
    }
    for (let k = 1; k + 1 < out.length; k++) {
      push(out[0]);
      push(out[k]);
      push(out[k + 1]);
    }
    if (cuts.length === 2) segs.push([cuts[0], cuts[1]]);
  }
  const kept = new THREE.BufferGeometry();
  kept.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  kept.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  kept.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  return { kept, face: capFace(segs, normal, offset) };
}

/** Joins the cut's segments into closed outlines and fills them. */
function capFace(segs: [THREE.Vector3, THREE.Vector3][], normal: THREE.Vector3, offset: number) {
  const key = (p: THREE.Vector3) => `${Math.round(p.x * 1e5)},${Math.round(p.y * 1e5)},${Math.round(p.z * 1e5)}`;
  const next = new Map<string, { to: THREE.Vector3; used: boolean; i: number }[]>();
  segs.forEach(([a, b], i) => {
    for (const [p, q] of [[a, b], [b, a]] as const) {
      const k = key(p);
      const list = next.get(k) ?? [];
      list.push({ to: q, used: false, i });
      next.set(k, list);
    }
  });
  const used = new Set<number>();
  const loops: THREE.Vector3[][] = [];
  segs.forEach(([a, b], i) => {
    if (used.has(i)) return;
    used.add(i);
    const loop = [a, b];
    let cur = b;
    for (let guard = 0; guard < segs.length; guard++) {
      const step = (next.get(key(cur)) ?? []).find((e) => !used.has(e.i));
      if (!step) break;
      used.add(step.i);
      cur = step.to;
      if (key(cur) === key(loop[0])) break;
      loop.push(cur);
    }
    if (loop.length > 2) loops.push(loop);
  });
  // A frame on the plane: u, v across it, normal out of it.
  const n = normal.clone().normalize();
  const u = new THREE.Vector3(1, 0, 0);
  if (Math.abs(n.dot(u)) > 0.9) u.set(0, 1, 0);
  u.sub(n.clone().multiplyScalar(n.dot(u))).normalize();
  const v = new THREE.Vector3().crossVectors(n, u);
  const flat = loops.map((l) => l.map((p) => new THREE.Vector2(p.dot(u), p.dot(v))));
  const area = (l: THREE.Vector2[]) => Math.abs(THREE.ShapeUtils.area(l));
  flat.sort((a, b) => area(b) - area(a));
  const inside = (p: THREE.Vector2, l: THREE.Vector2[]) => {
    let c = false;
    for (let i = 0, j = l.length - 1; i < l.length; j = i++) {
      if (l[i].y > p.y !== l[j].y > p.y && p.x < ((l[j].x - l[i].x) * (p.y - l[i].y)) / (l[j].y - l[i].y) + l[i].x) c = !c;
    }
    return c;
  };
  const shapes: THREE.Shape[] = [];
  for (const l of flat) {
    if (area(l) < 1e-8) continue;
    const host = shapes.find((s) => inside(l[0], s.getPoints()));
    if (host) host.holes.push(new THREE.Path(l));
    else shapes.push(new THREE.Shape(l));
  }
  const face = new THREE.ShapeGeometry(shapes);
  const fp = face.attributes.position;
  for (let i = 0; i < fp.count; i++) {
    const p = u.clone().multiplyScalar(fp.getX(i)).addScaledVector(v, fp.getY(i)).addScaledVector(n, offset);
    fp.setXYZ(i, p.x, p.y, p.z);
  }
  const fn = face.attributes.normal;
  for (let i = 0; i < fn.count; i++) fn.setXYZ(i, n.x, n.y, n.z);
  return face;
}

/** Keeps where each point of a cut face was in the whole fruit, before the half is turned to rest: the flesh is looked up from it. */
export function markFruit(g: THREE.BufferGeometry) {
  g.setAttribute("fruit", (g.attributes.position as THREE.BufferAttribute).clone());
  return g;
}

/**
 * The flesh on a cut face (its points marked with `markFruit`). `map` is drawn in polar coordinates: x the
 * distance from the core (0) to the skin (1), y the angle around the fruit's axis.
 */
export function fleshMaterial(map: THREE.Texture, half: THREE.Vector3, center: THREE.Vector3, axis: "y" | "z", o: { roughness?: number; clearcoat?: number; sheen?: number } = {}) {
  const m = new THREE.MeshPhysicalMaterial({ map, roughness: o.roughness ?? 0.5, clearcoat: o.clearcoat ?? 0.2, clearcoatRoughness: 0.3, sheen: o.sheen ?? 0, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uHalf = { value: half };
    sh.uniforms.uCenter = { value: center };
    sh.vertexShader = sh.vertexShader
      .replace("void main() {", "attribute vec3 fruit;\nvarying vec3 vFruit;\nvoid main() {")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n  vFruit = fruit;");
    sh.fragmentShader = sh.fragmentShader
      .replace("void main() {", "varying vec3 vFruit;\nuniform vec3 uHalf;\nuniform vec3 uCenter;\nvoid main() {")
      .replace(
        "#include <map_fragment>",
        `vec3 fq = (vFruit - uCenter) / uHalf;
        float fd = clamp(length(fq), 0.0, 0.999);
        float fa = ${axis === "y" ? "atan(fq.z, fq.x)" : "atan(fq.y, fq.x)"} / 6.2831853 + 0.5;
        diffuseColor *= texture2D(map, vec2(fd, fa));`,
      );
  };
  m.customProgramCacheKey = () => `nyxs-flesh-${axis}`;
  return m;
}
