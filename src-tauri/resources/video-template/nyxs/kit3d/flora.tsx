// Flowers, cacti, palms and potted plants. Each one is a few solids joined into one mesh painted by vertex, so
// it gets the kit's ink outline and a whole bed of them stays cheap.
import React from "react";
import * as THREE from "three";
import { lerp, rnd, rnd1, type Vec3 } from "./math";
import { branch, Bush, Grass, useBuilt, useWind } from "./plants";
import { shade } from "./puppet";
import { at, toonRamp, type Place } from "./stage";
import { RealCactus, RealFlower, RealPalm, RealPottedPlant } from "./florareal";
import { useWorldLook } from "./World";

export type Part = readonly [THREE.BufferGeometry, string];

/** Solids joined into one geometry, each painted its colour. */
export function painted(parts: Part[]) {
  const flat = parts.map(([g]) => (g.index ? g.toNonIndexed() : g));
  const count = flat.reduce((n, g) => n + g.attributes.position.count, 0);
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const c = new THREE.Color();
  let o = 0;
  flat.forEach((g, i) => {
    pos.set(g.attributes.position.array as Float32Array, o * 3);
    nor.set(g.attributes.normal.array as Float32Array, o * 3);
    c.set(parts[i][1]);
    for (let k = 0; k < g.attributes.position.count; k++) col.set([c.r, c.g, c.b], (o + k) * 3);
    o += g.attributes.position.count;
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  out.setAttribute("color", new THREE.BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}

/** The kit's two-tone paint for plant parts, with their colours in the vertices or a drawn skin. */
const Skin: React.FC<{ map?: THREE.Texture; vertexColors?: boolean; color?: string; side?: THREE.Side }> = ({ map, vertexColors, color = "#ffffff", side = THREE.FrontSide }) =>
  useWorldLook() === "real" ? (
    <meshStandardMaterial color={color} map={map ?? null} vertexColors={vertexColors} side={side} roughness={0.8} />
  ) : (
    <meshToonMaterial color={color} map={map ?? null} vertexColors={vertexColors} side={side} gradientMap={toonRamp()} />
  );

const Painted: React.FC<{ geometry: THREE.BufferGeometry; side?: THREE.Side }> = ({ geometry, side = THREE.DoubleSide }) => (
  <mesh geometry={geometry} castShadow receiveShadow>
    <Skin vertexColors side={side} />
  </mesh>
);

export const turnY = (g: THREE.BufferGeometry, a: number) => g.applyMatrix4(new THREE.Matrix4().makeRotationY(a));
export const turnX = (g: THREE.BufferGeometry, a: number) => g.applyMatrix4(new THREE.Matrix4().makeRotationX(a));
export const turnZ = (g: THREE.BufferGeometry, a: number) => g.applyMatrix4(new THREE.Matrix4().makeRotationZ(a));

/** A pointed leaf along +x from its base, `long` by `wide`, flat in the xz plane and as thick as `thick`. */
export function leaf(long: number, wide: number, thick = wide * 0.16, curl = 0.25) {
  const g = new THREE.SphereGeometry(1, 16, 10);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    // The sphere already narrows as √(1-x²); once more makes the ends pointed.
    const k = Math.sqrt(Math.max(0, 1 - x * x));
    const z = p.getZ(i) * k * wide * 0.5;
    const along = (x + 1) / 2;
    // Its sides cup up a little and its tip droops.
    const y = p.getY(i) * k * thick * 0.5 + (Math.abs(z) / (wide * 0.5)) ** 2 * wide * 0.18 - curl * along * along * long * 0.35;
    p.setXYZ(i, along * long, y, z);
  }
  g.computeVertexNormals();
  return g;
}

/** One cup-shaped petal: a wedge of a sphere from its bottom point, `wide` radians round and closing past `cup`. */
export function petalShell(r: number, wide: number, cup: number, tall = 1.3, open = 1, flare = 0) {
  const g = new THREE.SphereGeometry(r, 16, 12, -wide / 2, wide, 0, cup);
  // From the bottom pole up, not the top one down.
  turnX(g, Math.PI);
  g.scale(open, tall, open).translate(0, r * tall, 0);
  if (flare) {
    // The lip turns back outwards, as a rose petal's does.
    const p = g.attributes.position;
    let top = 0;
    for (let i = 0; i < p.count; i++) top = Math.max(top, p.getY(i));
    for (let i = 0; i < p.count; i++) {
      const k = 1 + flare * (p.getY(i) / top) ** 3;
      p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * k);
    }
    g.computeVertexNormals();
  }
  return g;
}

/** A flat petal or ray, from the middle out along +x. */
function ray(from: number, long: number, wide: number, lift: number) {
  const g = new THREE.SphereGeometry(1, 10, 6);
  g.scale(long / 2, wide * 0.12, wide / 2).translate(from + long / 2, 0, 0);
  const p = g.attributes.position;
  // Rays rise a little towards their tips, like a real daisy's.
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + ((p.getX(i) - from) / long) * lift);
  g.computeVertexNormals();
  return g;
}

export type FlowerKind = "daisy" | "tulip" | "sunflower" | "rose" | "lavender" | "poppy";

export const FLOWER_COLOR: Record<FlowerKind, string> = { daisy: "#ffffff", tulip: "#e8384f", sunflower: "#f7c325", rose: "#d81f3c", lavender: "#8a6ad1", poppy: "#ef4b2b" };
export const FLOWER_HEIGHT: Record<FlowerKind, number> = { daisy: 0.32, tulip: 0.42, sunflower: 1.7, rose: 0.55, lavender: 0.5, poppy: 0.45 };
export const STEM = "#4f8f3a";
const HEAD_SCALE: Record<FlowerKind, number> = { daisy: 1.9, tulip: 1.6, sunflower: 1.35, rose: 2.1, lavender: 1, poppy: 1.7 };

/**
 * A flower's parts, standing at the origin with its head at `h`. `big` scales the head; with `cards` the
 * leaves are made by `leafCard` and go there instead, for a photographed leaf.
 */
export function flowerParts(kind: FlowerKind, h: number, color: string, id: string, opts: { big?: number; cards?: THREE.BufferGeometry[]; leafCard?: (long: number, wide: number, curl: number) => THREE.BufferGeometry } = {}): Part[] {
  const parts: Part[] = [];
  const leafOf = (long: number, wide: number, thick: number, curl: number) => (opts.leafCard ? opts.leafCard(long, wide, curl) : leaf(long, wide, thick, curl));
  const put = (g: THREE.BufferGeometry, c: string) => (opts.cards && opts.leafCard ? opts.cards.push(g) : parts.push([g, c]));
  const leafy = shade(STEM, 0.1);
  if (kind === "lavender") {
    // A clump of thin stems, each topped with a spike of buds.
    for (let s = 0; s < 9; s++) {
      const a = (s / 9) * Math.PI * 2 + rnd(id, "la", s);
      const lean = 0.08 + 0.1 * rnd(id, "ll", s);
      const top = h * (0.8 + 0.25 * rnd(id, "lh", s));
      const tip: Vec3 = [Math.cos(a) * lean * top, top, Math.sin(a) * lean * top];
      parts.push([branch([[0, -0.01, 0], [tip[0] * 0.3, top * 0.5, tip[2] * 0.3], tip], () => 0.0035, 8, 5), STEM]);
      for (let b = 0; b < 11; b++) {
        const u = b / 10;
        const bud = new THREE.SphereGeometry(0.009 * (1 - u * 0.4), 7, 5).scale(1, 1.5, 1);
        const y = top - 0.11 + u * 0.11;
        const around = b * 2.1;
        bud.translate(tip[0] * (y / top) + Math.cos(around) * 0.006, y, tip[2] * (y / top) + Math.sin(around) * 0.006);
        parts.push([bud, shade(color, rnd1(id, "lb", s, b) * 0.12)]);
      }
    }
    for (let l = 0; l < 6; l++) put(turnY(turnZ(leafOf(0.12, 0.012, 0.004, 0.1), 0.9), (l / 6) * Math.PI * 2), shade(STEM, -0.05));
    return parts;
  }
  // The stem bends a little, and the head faces up and out.
  const sway = [rnd1(id, "sx") * 0.04 * h, rnd1(id, "sz") * 0.04 * h];
  const head: Vec3 = [sway[0], h, sway[1]];
  const thick = kind === "sunflower" ? 0.018 : 0.0062;
  parts.push([branch([[0, -0.01, 0], [sway[0] * 0.2, h * 0.45, sway[1] * 0.2], [sway[0] * 0.8, h * 0.85, sway[1] * 0.8], head], (u) => thick * lerp(1.15, 0.85, u), 14, 6), STEM]);
  // Leaves along the stem, in turn round it.
  const leaves = kind === "sunflower" ? 7 : kind === "tulip" ? 2 : kind === "rose" ? 5 : 3;
  for (let l = 0; l < leaves; l++) {
    const u = kind === "tulip" ? 0.05 + l * 0.12 : lerp(0.15, 0.7, l / Math.max(1, leaves - 1));
    const long = kind === "sunflower" ? lerp(0.24, 0.14, u) : kind === "tulip" ? h * 0.55 : kind === "rose" ? 0.055 : h * 0.28;
    const wide = kind === "sunflower" ? long * 0.75 : kind === "tulip" ? long * 0.22 : kind === "rose" ? long * 0.6 : long * 0.24;
    const g = leafOf(long, wide, wide * 0.12, kind === "tulip" ? 0.6 : 0.35);
    turnZ(g, kind === "tulip" ? 1.15 : 0.45);
    turnY(g, l * 2.4 + rnd(id, "lr", l));
    g.translate(sway[0] * u, h * u, sway[1] * u);
    put(g, l % 2 ? leafy : STEM);
  }
  const flower: Part[] = [];
  if (kind === "tulip") {
    // Six cupped petals in two rings, closed near the top.
    for (let k = 0; k < 6; k++) flower.push([turnY(petalShell(0.028, 1.5, 2.05, 1.6, k < 3 ? 1 : 1.07), (k * Math.PI) / 3 + (k < 3 ? 0 : Math.PI / 6)), shade(color, k < 3 ? 0.04 : -0.06)]);
  } else if (kind === "rose") {
    // Rings of petals: tight and closed in the middle, open outside.
    // Each ring wider, lower and more open than the one inside it, every petal splayed its own way.
    const rings = [[3, 0.01, 2.4, 1.7, 0.05, 0], [4, 0.014, 2.05, 1.45, 0.18, 0.08], [5, 0.018, 1.85, 1.22, 0.3, 0.2], [5, 0.022, 1.7, 1.05, 0.45, 0.36]] as const;
    rings.forEach(([n, r, cup, tall, flare, splay], ri) => {
      for (let k = 0; k < n; k++) {
        const g = petalShell(r, (Math.PI * 2) / n + 0.35, cup, tall, 1, flare);
        turnZ(g, splay + rnd1(id, "rs", ri, k) * 0.12);
        flower.push([turnY(g, (k / n) * Math.PI * 2 + ri * 0.7), shade(color, -0.14 + ri * 0.06)]);
      }
    });
    for (let k = 0; k < 5; k++) flower.push([turnY(turnZ(leaf(0.018, 0.009, 0.002, -0.2), -0.6), (k / 5) * Math.PI * 2), STEM]);
  } else if (kind === "poppy") {
    for (let k = 0; k < 4; k++) flower.push([turnY(petalShell(0.04, 1.9, 1.45, 0.8, 1.15), (k * Math.PI) / 2 + 0.3), shade(color, k % 2 ? 0 : -0.08)]);
    flower.push([new THREE.SphereGeometry(0.011, 10, 8).scale(1, 0.8, 1).translate(0, 0.018, 0), "#2a2a33"]);
  } else {
    // Daisy and sunflower: a ring or two of flat rays round a domed middle.
    const big = kind === "sunflower";
    const middle = big ? 0.075 : 0.014;
    const rings = big ? [[24, 0.085, 0.03, 0], [22, 0.07, 0.03, 0.14]] : [[16, 0.028, 0.009, 0]];
    for (const [n, long, wide, off] of rings) {
      for (let k = 0; k < n; k++) {
        const g = ray(middle * 0.85, long * (0.9 + 0.2 * rnd(id, "rl", k, off)), wide, long * 0.18);
        g.translate(0, -off * 0.05, 0);
        flower.push([turnY(g, (k / n) * Math.PI * 2 + off), shade(color, rnd1(id, "rt", k, off) * 0.06 - off * 0.3)]);
      }
    }
    flower.push([new THREE.SphereGeometry(middle, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, big ? 0.35 : 0.6, 1), big ? "#6b3d1f" : "#f2b51c"]);
    if (big) flower.push([new THREE.SphereGeometry(middle * 0.6, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.3, 1).translate(0, middle * 0.06, 0), "#3f2412"]);
    // The green cup under the head.
    flower.push([new THREE.SphereGeometry(middle * 0.9, 14, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1, 0.55, 1), STEM]);
  }
  // Heads turn to the light: open flowers tilt forward, a sunflower nearly faces you.
  const tilt = kind === "sunflower" ? 1.1 : kind === "daisy" || kind === "poppy" ? 0.45 : 0.12;
  const turn = rnd1(id, "ht") * 0.6;
  // Heads drawn larger than life, as the kit draws hands and faces: at a real size they vanish on their stems.
  const big = opts.big ?? HEAD_SCALE[kind];
  for (const [g, c] of flower) {
    g.scale(big, big, big);
    turnX(g, tilt);
    turnY(g, turn);
    g.translate(...head);
    parts.push([g, c]);
  }
  return parts;
}

type FlowerProps = Place & { kind?: FlowerKind; color?: string; height?: number; seed?: number };

/** One flower on its stem. Leave `height` and `color` out for the kind's own. */
export const Flower: React.FC<FlowerProps> = (p) => (useWorldLook() === "real" ? <RealFlower {...p} /> : <ToonFlower {...p} />);

const ToonFlower: React.FC<FlowerProps> = ({ kind = "daisy", color, height, seed = 1, ...place }) => {
  const h = height ?? FLOWER_HEIGHT[kind];
  const c = color ?? FLOWER_COLOR[kind];
  const built = useBuilt(() => ({ g: painted(flowerParts(kind, h, c, `${kind}${seed}`)) }), [kind, h, c, seed]);
  const wind = useWind(place)(seed);
  const give = kind === "sunflower" ? 0.05 : 0.14;
  return (
    <group {...at(place)}>
      <group rotation={[wind.z * give + wind.flutter * 0.02, 0, -wind.x * give + wind.flutter * 0.03]}>
        <Painted geometry={built.g} />
      </group>
    </group>
  );
};

export const BED_COLORS: Record<FlowerKind, string[]> = {
  daisy: ["#ffffff", "#fff3c4", "#f6c7e0"],
  tulip: ["#e8384f", "#f7c325", "#f06ba8", "#f28a2e", "#ffffff", "#8b3fb8"],
  sunflower: ["#f7c325"],
  rose: ["#d81f3c", "#f4a6b8", "#ffffff", "#f7d35a"],
  lavender: ["#8a6ad1", "#9c7be0"],
  poppy: ["#ef4b2b", "#f28a2e"],
};

/** A patch of mixed flowers in grass. */
export const FlowerBed: React.FC<{ position?: Vec3; size?: readonly [number, number]; kinds?: FlowerKind[]; count?: number; seed?: number; grass?: boolean }> = ({
  position = [0, 0, 0], size = [2, 1.4], kinds = ["tulip", "daisy", "poppy", "lavender"], count = 64, seed = 1, grass = true,
}) => (
  <group position={position as [number, number, number]}>
    {Array.from({ length: count }, (_, i) => {
      const kind = kinds[Math.floor(rnd("bk", seed, i) * kinds.length)];
      const colors = BED_COLORS[kind];
      return (
        <Flower
          key={i}
          kind={kind}
          seed={seed * 100 + i}
          color={colors[Math.floor(rnd("bc", seed, i) * colors.length)]}
          height={FLOWER_HEIGHT[kind] * (0.6 + 0.35 * rnd("bh", seed, i))}
          position={[(rnd("bx", seed, i) - 0.5) * size[0], 0, (rnd("bz", seed, i) - 0.5) * size[1]]}
          turn={rnd("bt", seed, i) * 360}
        />
      );
    })}
    {grass ? <Grass size={[size[0] * 1.1, size[1] * 1.1]} density={22} height={0.16} seed={seed} /> : null}
  </group>
);

const skins = new Map<string, THREE.CanvasTexture>();
/**
 * A cactus skin: `ribs` ridges with a row of spines on each and a dark groove between. The colour is drawn in,
 * so the pale spines show on the green. Ridges run along the canvas's x; `around` says which way they go round.
 */
function cactusSkin(color: string, ribs: number, around: "x" | "y", scatter = false) {
  const key = `${color}|${ribs}|${around}|${scatter}`;
  const had = skins.get(key);
  if (had) return had;
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d")!;
  g.fillStyle = color;
  g.fillRect(0, 0, 512, 512);
  g.lineCap = "round";
  const spine = (x: number, y: number, s: number) => {
    g.fillStyle = shade(color, -0.35);
    g.beginPath();
    g.arc(x, y, s * 1.3, 0, 7);
    g.fill();
    g.strokeStyle = "#f6f0d2";
    g.lineWidth = s * 0.55;
    for (let k = 0; k < 4; k++) {
      const a = k * 1.57 + 0.4;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * s * 3, y + Math.sin(a) * s * 3);
      g.stroke();
    }
  };
  if (scatter) {
    for (let i = 0; i < 46; i++) spine(rnd("cs-x", i) * 512, rnd("cs-y", i) * 512, 3.2);
  } else {
    // Grooves between ridges, then a spine every so often along each ridge.
    for (let k = 0; k < ribs; k++) {
      const v = ((k + 0.5) / ribs) * 512;
      const gr = g.createLinearGradient(0, v - 512 / ribs / 2, 0, v + 512 / ribs / 2);
      gr.addColorStop(0, "rgba(0,0,0,0)");
      gr.addColorStop(0.5, "rgba(20,40,20,0.28)");
      gr.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = gr;
      g.fillRect(0, v - 512 / ribs / 2, 512, 512 / ribs);
    }
    for (let k = 0; k < ribs; k++) {
      const v = (k / ribs) * 512;
      for (let s = 0; s < 5; s++) for (const dv of [0, 512]) spine(((s + 0.5 + (k % 2) * 0.5) / 5) * 512, v + dv - (v + dv > 512 ? 512 : 0), 3.4);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  if (around === "x") {
    t.rotation = Math.PI / 2;
    t.center.set(0.5, 0.5);
  }
  skins.set(key, t);
  return t;
}

/** A tube through `points` with ridges round it, closing in a dome at its top. */
/** A spot on a cactus where spines grow: on a ridge, facing out. */
export type Areole = { at: THREE.Vector3; normal: THREE.Vector3 };

export function ribbed(points: Vec3[], radius: number, ribs: number, depth = 0.12, rings = 40, areoles?: Areole[]) {
  const sides = ribs * 6;
  const g = branch(points, (u) => {
    // Rounded end: the last part closes like a dome.
    const dome = 0.82;
    return radius * (u < dome ? 1 : Math.sqrt(Math.max(0, 1 - ((u - dome) / (1 - dome)) ** 2)) * 0.98 + 0.02);
  }, rings, sides);
  const pos = g.attributes.position;
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const v = new THREE.Vector3();
  for (let i = 0; i <= rings; i++) {
    const mid = curve.getPointAt(i / rings);
    for (let j = 0; j <= sides; j++) {
      const n = i * (sides + 1) + j;
      // Round ridges, sharp grooves.
      const ridge = 1 - depth + depth * (0.5 + 0.5 * Math.cos((j / sides) * Math.PI * 2 * ribs)) ** 0.6;
      v.fromBufferAttribute(pos, n).sub(mid).multiplyScalar(ridge).add(mid);
      pos.setXYZ(n, v.x, v.y, v.z);
    }
  }
  // Spines as far apart along the stem on a long trunk as on a short arm.
  const uv = g.attributes.uv;
  const along = curve.getLength() / (radius * 4);
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * along);
  g.computeVertexNormals();
  if (areoles) {
    // On every ridge's crest, a ring in three, as far apart up a long trunk as on a short arm.
    const nor = g.attributes.normal;
    const every = Math.max(1, Math.round(rings / (along * 2.2)));
    for (let i = 1; i < rings - 1; i += every)
      for (let j = 0; j < sides; j += 6) {
        const n = i * (sides + 1) + j;
        areoles.push({ at: new THREE.Vector3().fromBufferAttribute(pos, n), normal: new THREE.Vector3().fromBufferAttribute(nor, n) });
      }
  }
  return g;
}

export type CactusKind = "saguaro" | "barrel" | "pricklyPear";

/** A cactus's body (one skin, with uv) and its flowers. `areoles`, if given, gets where its spines grow. */
export function cactusParts(kind: CactusKind, h: number, flowers: string, seed: number, areoles?: Areole[]) {
  const id = `cactus${kind}${seed}`;
  const out: Record<string, THREE.BufferGeometry> = {};
  if (kind === "saguaro") {
    const r = h * 0.075;
    const body = [ribbed([[0, -0.1, 0], [rnd1(id, "bx") * r * 0.2, h * 0.5, 0], [0, h, 0]], r, 12, 0.12, 48, areoles)];
    // Two or three arms that leave sideways, turn up and grow alongside.
    const arms = 2 + Math.round(rnd(id, "arms"));
    for (let a = 0; a < arms; a++) {
      // Right, left, then one to the back.
      const ang = (a === 2 ? -Math.PI / 2 : a % 2 ? Math.PI : 0) + rnd1(id, "aa", a) * 0.45;
      const y0 = h * lerp(0.32, 0.55, rnd(id, "ay", a));
      const reach = r * (2.3 + rnd(id, "ao", a));
      const top = Math.min(h * 0.92, y0 + h * lerp(0.2, 0.36, rnd(id, "at", a)));
      const p = (k: number, y: number): Vec3 => [Math.cos(ang) * k, y, Math.sin(ang) * k];
      body.push(ribbed([p(r * 0.3, y0), p(reach * 0.7, y0 + r * 0.2), p(reach, y0 + r * 1.3), p(reach, (y0 + top) / 2), p(reach * 0.98, top)], r * 0.66, 10, 0.12, 30, areoles));
    }
    out.uvBody = mergedUv(body);
  } else if (kind === "barrel") {
    // 100 round, so each of the 20 crests falls on a column of vertices.
    const g = new THREE.SphereGeometry(h * 0.55, 100, 40);
    const p = g.attributes.position;
    const uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const ridge = 0.88 + 0.12 * (0.5 + 0.5 * Math.cos(uv.getX(i) * Math.PI * 2 * 20)) ** 0.6;
      // Taller than wide, flat at the bottom.
      p.setXYZ(i, p.getX(i) * ridge, Math.max(p.getY(i) * 0.95, -h * 0.35) * ridge, p.getZ(i) * ridge);
    }
    g.computeVertexNormals();
    g.translate(0, h * 0.42, 0);
    if (areoles) {
      const nor = g.attributes.normal;
      for (let row = 3; row < 34; row += 2)
        for (let col = 0; col < 100; col += 5) {
          const n = row * 101 + col;
          if (p.getY(n) < h * 0.1) continue;
          areoles.push({ at: new THREE.Vector3().fromBufferAttribute(p, n), normal: new THREE.Vector3().fromBufferAttribute(nor, n) });
        }
    }
    out.uvBody = g;
    const crown: Part[] = [];
    const n = 7;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + rnd(id, "fa", k);
      const f: Part[] = [];
      for (let q = 0; q < 6; q++) f.push([turnY(petalShell(h * 0.05, 1.3, 1.7, 1.2, 1.25), (q * Math.PI) / 3), shade(flowers, q % 2 ? 0 : -0.1)]);
      f.push([new THREE.SphereGeometry(h * 0.016, 8, 6).translate(0, h * 0.04, 0), "#f7d35a"]);
      for (const [g2, c] of f) {
        turnZ(g2, 0.35);
        turnY(g2, -a);
        g2.translate(Math.cos(a) * h * 0.13, h * 0.9, Math.sin(a) * h * 0.13);
        crown.push([g2, c]);
      }
    }
    out.flowers = painted(crown);
  } else {
    // Pads grow from the edges of the pads below, each turned its own way.
    const pads: { at: THREE.Vector3; turn: number; tilt: number; s: number }[] = [];
    const grow = (from: THREE.Vector3, turn: number, tilt: number, s: number, depth: number, n: number) => {
      const up = new THREE.Vector3(Math.sin(tilt), Math.cos(tilt), 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), turn);
      const mid = from.clone().addScaledVector(up, h * 0.2 * s);
      pads.push({ at: mid, turn, tilt, s });
      if (depth === 0) return;
      for (let k = 0; k < n; k++) {
        const side = n === 1 ? rnd1(id, "ps", depth, k) * 0.5 : (k - (n - 1) / 2) * 0.9;
        const edge = mid.clone().addScaledVector(up, h * 0.16 * s).add(new THREE.Vector3(Math.cos(turn) * side * h * 0.1 * s, 0, -Math.sin(turn) * side * h * 0.1 * s));
        grow(edge, turn + rnd1(id, "pt", depth, k) * 0.9, tilt * 0.4 + side * 0.55, s * 0.85, depth - 1, depth > 1 ? 2 : 1 + Math.round(rnd(id, "pn", depth, k)));
      }
    };
    grow(new THREE.Vector3(0, -0.02, 0), rnd(id, "t0"), 0, 1, 2, 2);
    const solids = pads.map((pd, pi) => {
      const g = new THREE.SphereGeometry(1, 28, 20);
      // Spots in rows over both faces, not round the rim.
      const spots = areoles ? Array.from({ length: g.attributes.position.count }, (_, n) => n).filter((n) => Math.abs(g.attributes.position.getZ(n)) > 0.45 && (Math.floor(n / 29) + (n % 29)) % 3 === 0 && rnd(id, "sp", pi, n) < 0.8) : [];
      g.scale(h * 0.13 * pd.s, h * 0.2 * pd.s, h * 0.03 * pd.s);
      turnZ(g, -pd.tilt);
      turnY(g, pd.turn);
      g.translate(pd.at.x, pd.at.y, pd.at.z);
      g.computeVertexNormals();
      for (const n of spots) areoles!.push({ at: new THREE.Vector3().fromBufferAttribute(g.attributes.position, n), normal: new THREE.Vector3().fromBufferAttribute(g.attributes.normal, n) });
      return g;
    });
    out.uvBody = mergedUv(solids);
    // Red fruit and yellow flowers along the top edges of the highest pads.
    const extra: Part[] = [];
    pads.filter((pd) => pd.s < 0.8).forEach((pd, i) => {
      for (let k = 0; k < 2; k++) {
        const tip = new THREE.Vector3((k - 0.5) * h * 0.11 * pd.s, h * 0.2 * pd.s * 0.92, 0).applyAxisAngle(new THREE.Vector3(0, 0, 1), -pd.tilt).applyAxisAngle(new THREE.Vector3(0, 1, 0), pd.turn).add(pd.at);
        if ((i + k) % 3 === 0) {
          for (let q = 0; q < 5; q++) {
            const g = turnY(petalShell(h * 0.03, 1.5, 1.6, 1, 1.2), (q / 5) * Math.PI * 2);
            extra.push([g.translate(tip.x, tip.y, tip.z), shade("#f7cf3a", q % 2 ? 0 : -0.08)]);
          }
        } else extra.push([new THREE.SphereGeometry(h * 0.026, 12, 8).scale(1, 1.35, 1).translate(tip.x, tip.y + h * 0.02, tip.z), "#b8324f"]);
      }
    });
    if (extra.length) out.flowers = painted(extra);
  }
  return out;
}

type CactusProps = Place & { kind?: CactusKind; height?: number; color?: string; flowers?: string; seed?: number };

/** A desert cactus: a tall saguaro with arms, a round barrel cactus with flowers on top, or a prickly pear of pads. */
export const Cactus: React.FC<CactusProps> = (p) => (useWorldLook() === "real" ? <RealCactus {...p} /> : <ToonCactus {...p} />);

const ToonCactus: React.FC<CactusProps> = ({
  kind = "saguaro", height, color = "#4f9a4a", flowers = "#f26aa0", seed = 1, ...place
}) => {
  const h = height ?? (kind === "saguaro" ? 3.2 : kind === "barrel" ? 0.55 : 1.3);
  const built = useBuilt(() => cactusParts(kind, h, flowers, seed), [kind, h, flowers, seed]);
  const skin = kind === "saguaro" ? cactusSkin(color, 12, "y") : kind === "barrel" ? cactusSkin(color, 20, "x") : cactusSkin(color, 0, "y", true);
  const wind = useWind(place, 0.3)(seed);
  return (
    <group {...at(place)}>
      <group rotation={[wind.z * 0.01, 0, -wind.x * 0.01]}>
        <mesh geometry={built.uvBody} castShadow receiveShadow>
          <Skin map={skin} />
        </mesh>
        {built.flowers ? <Painted geometry={built.flowers} /> : null}
      </group>
    </group>
  );
};

/** Solids joined keeping their uv, for one drawn skin. */
export function mergedUv(parts: THREE.BufferGeometry[]) {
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
  out.computeBoundingSphere();
  return out;
}

let palmRings: THREE.CanvasTexture | null = null;
/** A palm trunk's skin: the scars of old fronds in overlapping rings. Along x is up the trunk. */
function palmTexture() {
  if (palmRings) return palmRings;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4; i++) {
    const x = i * 64;
    // Each ring is a row of scales, darker at their lower lip.
    for (let k = 0; k < 8; k++) {
      const y = k * 32 + (i % 2) * 16;
      g.beginPath();
      g.moveTo(x + 4, y - 18);
      g.quadraticCurveTo(x + 58, y, x + 4, y + 18);
      g.lineWidth = 5;
      g.strokeStyle = "rgba(70,44,30,0.55)";
      g.stroke();
      g.beginPath();
      g.moveTo(x + 14, y - 10);
      g.quadraticCurveTo(x + 40, y, x + 14, y + 10);
      g.lineWidth = 3;
      g.strokeStyle = "rgba(255,236,200,0.5)";
      g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  palmRings = t;
  return t;
}

/** One palm frond from the crown along `a`: a rib that arches out and droops, with leaflets hanging in a V. */
function frond(a: number, long: number, lift: number, id: string, color: string): Part[] {
  const out: Part[] = [];
  const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
  const side = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
  const rib = (t: number) => dir.clone().multiplyScalar(long * t).add(new THREE.Vector3(0, long * (lift * t - (lift + 0.55) * t * t), 0));
  const ribPoints: Vec3[] = [0, 0.25, 0.5, 0.75, 1].map((t) => rib(t).toArray() as unknown as Vec3);
  out.push([branch(ribPoints, (u) => long * lerp(0.016, 0.004, u), 16, 5), shade(color, -0.25)]);
  const pos: number[] = [];
  const n = 26;
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const p = rib(t);
    const next = rib(Math.min(1, t + 0.02)).sub(p).normalize();
    // Short at the base, longest a third of the way out, and still there at the tip.
    const len = long * 0.36 * Math.max(0.14, Math.sin(Math.PI * (0.1 + 0.86 * t))) ** 0.7 * (0.85 + 0.3 * rnd(id, "lf", i));
    for (const s of [-1, 1]) {
      // Out to the side, hanging, and a little towards the tip.
      const way = side.clone().multiplyScalar(s * 0.85).add(new THREE.Vector3(0, -0.32 - 0.3 * t, 0)).addScaledVector(next, 0.45).normalize();
      const tip = p.clone().addScaledVector(way, len);
      const w = next.clone().multiplyScalar(long * 0.024);
      const a0 = p.clone().sub(w);
      const a1 = p.clone().add(w);
            // Widest a third of the way out, like a real leaflet.
      const mid0 = a0.clone().lerp(tip, 0.35).addScaledVector(next, -long * 0.006);
      const mid1 = a1.clone().lerp(tip, 0.35).addScaledVector(next, long * 0.016);
      const tris = [[a0, a1, mid1], [a0, mid1, mid0], [mid0, mid1, tip]];
      // Both windings, both lit from above: seen from below a leaflet is the same green, not black.
      for (const [x, y, z] of tris) pos.push(...x.toArray(), ...y.toArray(), ...z.toArray(), ...x.toArray(), ...z.toArray(), ...y.toArray());
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
  const up = new THREE.Vector3(Math.cos(a) * 0.35, 1, Math.sin(a) * 0.35).normalize();
  g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(pos.length).map((_, i) => up.getComponent(i % 3)), 3));
  out.push([g, shade(color, rnd1(id, "fc") * 0.08)]);
  return out;
}

type PalmProps = Place & { height?: number; color?: string; trunk?: string; lean?: number; coconuts?: boolean; seed?: number };

/** A coconut palm: a leaning ringed trunk, a crown of arching fronds and a bunch of coconuts. */
export const Palm: React.FC<PalmProps> = (p) => (useWorldLook() === "real" ? <RealPalm {...p} /> : <ToonPalm {...p} />);

const ToonPalm: React.FC<PalmProps> = ({
  height = 6, color = "#6cbf4a", trunk = "#a7845e", lean = 1, coconuts = true, seed = 1, ...place
}) => {
  const built = useBuilt(() => {
    const id = `palm${seed}`;
    const h = height;
    const bend = h * 0.12 * lean;
    const top: Vec3 = [bend, h, 0];
    const wood = branch([[0, -0.05, 0], [bend * 0.05, h * 0.3, 0], [bend * 0.35, h * 0.65, 0], top], (u) => h * (lerp(0.03, 0.022, u) + 0.016 * Math.max(0, 1 - u * 7) ** 2), 30, 14);
    const crown: Part[] = [];
    const n = 11;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + rnd(id, "fa", k) * 0.4;
      const young = k % 3 === 0;
      for (const [g, c] of frond(a, h * (young ? 0.34 : 0.42) * (0.9 + 0.2 * rnd(id, "fl", k)), young ? 0.75 : 0.4, `${id}${k}`, color)) crown.push([g.translate(...top), c]);
    }
    if (coconuts) {
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2 + 0.3;
        crown.push([new THREE.SphereGeometry(h * 0.024, 14, 10).scale(1, 1.1, 1).translate(top[0] + Math.cos(a) * h * 0.028, top[1] - h * 0.035 - (k % 2) * h * 0.015, top[2] + Math.sin(a) * h * 0.028), k % 2 ? "#7a5232" : "#8d6a3a"]);
      }
    }
    // The swelling where the fronds leave.
    crown.push([new THREE.SphereGeometry(h * 0.032, 14, 10).scale(1, 1.3, 1).translate(top[0], top[1] - h * 0.01, top[2]), shade(trunk, -0.1)]);
    return { wood, crown: painted(crown) };
  }, [height, color, trunk, lean, coconuts, seed]);
  const wind = useWind(place)(seed);
  const tex = palmTexture();
  return (
    <group {...at(place)}>
      <group rotation={[wind.z * 0.02, 0, -wind.x * 0.02 + wind.flutter * 0.004]}>
        <mesh geometry={built.wood} castShadow receiveShadow>
          <Skin map={tex} color={trunk} />
        </mesh>
        <group rotation={[wind.z * 0.03 + wind.flutter * 0.006, 0, -wind.x * 0.03]}>
          <Painted geometry={built.crown} side={THREE.FrontSide} />
        </group>
      </group>
    </group>
  );
};

export type PotPlant = "flowers" | "leafy" | "cactus" | "tulips";

type PottedPlantProps = Place & { plant?: PotPlant; size?: number; pot?: string; color?: string; seed?: number };

/** A terracotta pot with something growing in it. `size` is the pot's height in metres. */
export const PottedPlant: React.FC<PottedPlantProps> = (p) => (useWorldLook() === "real" ? <RealPottedPlant {...p} /> : <ToonPottedPlant {...p} />);

const ToonPottedPlant: React.FC<PottedPlantProps> = ({
  plant = "flowers", size = 0.3, pot = "#c4683f", color, seed = 1, ...place
}) => {
  const built = useBuilt(() => {
    const s = size;
    // The pot's outline from its foot to its rim and back down inside to the soil.
    const profile = [[0, 0], [s * 0.33, 0], [s * 0.36, s * 0.04], [s * 0.45, s * 0.8], [s * 0.5, s * 0.8], [s * 0.51, s * 0.84], [s * 0.5, s * 1], [s * 0.45, s * 1], [s * 0.43, s * 0.88]].map(([x, y]) => new THREE.Vector2(x, y));
    const body = new THREE.LatheGeometry(profile, 36);
    const soil = new THREE.CircleGeometry(s * 0.43, 30).rotateX(-Math.PI / 2).translate(0, s * 0.88, 0);
    return { pot: painted([[body, pot], [new THREE.CylinderGeometry(s * 0.5, s * 0.5, s * 0.004, 36).translate(0, s * 0.8, 0), shade(pot, -0.2)], [soil, "#4a2f22"]]) };
  }, [size, pot]);
  const top = size * 0.88;
  const kids: React.ReactNode[] = [];
  if (plant === "leafy") kids.push(<Bush key="b" size={size * 1.1} seed={seed} color={color ?? "#5ea544"} position={[0, top - size * 0.05, 0]} />);
  else if (plant === "cactus") kids.push(<Cactus key="c" kind="barrel" height={size * 0.95} seed={seed} position={[0, top - size * 0.08, 0]} />);
  else {
    const kind: FlowerKind = plant === "tulips" ? "tulip" : "daisy";
    const n = plant === "tulips" ? 5 : 7;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + seed;
      const r = i === 0 ? 0 : size * 0.22;
      kids.push(
        <Flower key={i} kind={kind} seed={seed * 10 + i} color={color ?? (kind === "tulip" ? BED_COLORS.tulip[i % 4] : undefined)} height={size * (kind === "tulip" ? 1.25 : 1) * (0.85 + 0.3 * rnd("pp", seed, i))} position={[Math.cos(a) * r, top, Math.sin(a) * r]} turn={i * 70} />,
      );
    }
  }
  return (
    <group {...at(place)}>
      <Painted geometry={built.pot} />
      {kids}
    </group>
  );
};
