// The real look's flowers, cacti, palms and potted plants. Nothing free and scanned exists for most of them, so they
// are the kit's own shapes at their real size: petals of a soft physical material with sheen, leaves cut from
// photographs (ambientCG, CC0), cacti with real spines on their ridges, a palm of photographed bark and leaflets,
// and a scanned clay pot (Poly Haven, CC0).
import React, { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { cactusParts, flowerParts, FLOWER_COLOR, FLOWER_HEIGHT, mergedUv, painted, STEM, type Areole, type CactusKind, type FlowerKind, type Part, type PotPlant } from "./flora";
import { lerp, rnd, rnd1, type Vec3 } from "./math";
import { NO_INK } from "./pipeline";
import { branch, useBuilt, useWind } from "./plants";
import { Leaning, PhotoBark, RealBush, media, useMaps, useScan } from "./plantsreal";
import { shade } from "./puppet";
import { at, type Place } from "./stage";

/** Flower heads at their real size: a little over, as a camera's eye forgives, never the cartoon's double. */
const REAL_HEAD: Record<FlowerKind, number> = { daisy: 1.2, tulip: 1.4, sunflower: 1.05, rose: 1.45, lavender: 1, poppy: 1.35 };

/** A leaf cut from a photograph: a card along +x from its base, cupped across and drooping at its tip. */
function leafCard(long: number, wide: number, curl: number) {
  // The photographed leaf fills 0.8 of the card's height and nearly all its width.
  const g = new THREE.PlaneGeometry(1, 1, 2, 8);
  const p = g.attributes.position;
  const L = long / 0.8;
  // The photo's leaf is broad: a narrow one squeezed into it looked like a sliver of green.
  const w = Math.max(wide * 1.5, long * 0.3);
  for (let i = 0; i < p.count; i++) {
    const across = p.getX(i);
    const along = p.getY(i) + 0.5;
    p.setXYZ(i, along * L - long * 0.08, -curl * along * along * long * 0.35 + (across * 2) ** 2 * w * 0.14, across * w);
  }
  g.computeVertexNormals();
  return g;
}

/** Petals and stems: soft, with the velvet sheen petals have against the light. */
const PetalSkin: React.FC = () => <meshPhysicalMaterial vertexColors roughness={0.6} sheen={0.5} sheenRoughness={0.5} sheenColor="#ffffff" side={THREE.DoubleSide} />;

/** Leaves cut from a photograph, tinted. */
const PhotoLeaves: React.FC<{ geometry: THREE.BufferGeometry; tint?: string }> = ({ geometry, tint = "#c9d9b4" }) => {
  const maps = useMaps("media/plantsreal/lance_leaf.png", "media/plantsreal/lance_leaf_nor.png");
  return maps ? (
    <mesh geometry={geometry} castShadow receiveShadow layers={NO_INK}>
      <meshStandardMaterial map={maps.map} normalMap={maps.normalMap ?? null} color={tint} alphaTest={0.5} alphaToCoverage roughness={0.7} side={THREE.DoubleSide} />
    </mesh>
  ) : null;
};

export const RealFlower: React.FC<Place & { kind?: FlowerKind; color?: string; height?: number; seed?: number }> = ({ kind = "daisy", color, height, seed = 1, ...place }) => {
  const h = height ?? FLOWER_HEIGHT[kind];
  const c = color ?? FLOWER_COLOR[kind];
  const built = useBuilt(() => {
    const cards: THREE.BufferGeometry[] = [];
    // Stems in a living green, not the drawing's bright one.
    const stems = new Set([STEM, shade(STEM, 0.1), shade(STEM, -0.05)]);
    const parts = flowerParts(kind, h, c, `${kind}${seed}`, { big: REAL_HEAD[kind], cards, leafCard }).map(([g, col]): Part => [g, stems.has(col) ? "#4d6a33" : col]);
    // Daisies and poppies keep a rosette of leaves at their foot.
    if (kind === "daisy" || kind === "poppy" || kind === "sunflower") {
      const n = kind === "sunflower" ? 0 : 5;
      for (let l = 0; l < n; l++) {
        const g = leafCard(h * 0.3 * (0.8 + 0.3 * rnd(kind, seed, "rl", l)), h * 0.07, 0.5);
        g.rotateZ(0.5 + 0.3 * rnd(kind, seed, "rz", l));
        g.rotateY((l / n) * Math.PI * 2 + rnd(kind, seed, "ry", l));
        cards.push(g.translate(0, 0.005, 0));
      }
    }
    return { body: painted(parts), leaves: mergedUv(cards) };
  }, [kind, h, c, seed]);
  const wind = useWind(place)(seed);
  const give = kind === "sunflower" ? 0.05 : 0.14;
  return (
    <group {...at(place)}>
      <group rotation={[wind.z * give + wind.flutter * 0.02, 0, -wind.x * give + wind.flutter * 0.03]}>
        <mesh geometry={built.body} castShadow receiveShadow layers={NO_INK}>
          <PetalSkin />
        </mesh>
        <PhotoLeaves geometry={built.leaves} tint={kind === "lavender" ? "#b8c4a8" : "#c9d9b4"} />
      </group>
    </group>
  );
};

const skins = new Map<string, THREE.CanvasTexture>();
/** A cactus's waxy skin: its green with faint streaks along the ridges and mottles, no drawn spines. */
function waxSkin(color: string) {
  const had = skins.get(color);
  if (had) return had;
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d")!;
  g.fillStyle = color;
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 260; i++) {
    const y = rnd("wx-y", i) * 512;
    g.strokeStyle = `rgba(${rnd("wx-c", i) < 0.5 ? "20,40,20" : "230,240,200"},${0.04 + 0.05 * rnd("wx-a", i)})`;
    g.lineWidth = 2 + 6 * rnd("wx-w", i);
    g.beginPath();
    const x = rnd("wx-x", i) * 512;
    g.moveTo(x, y);
    g.lineTo(x + 60 + 160 * rnd("wx-l", i), y + rnd1("wx-d", i) * 4);
    g.stroke();
  }
  for (let i = 0; i < 90; i++) {
    const x = rnd("wm-x", i) * 512;
    const y = rnd("wm-y", i) * 512;
    const r = 6 + 22 * rnd("wm-r", i);
    const blot = g.createRadialGradient(x, y, 0, x, y, r);
    blot.addColorStop(0, `rgba(${rnd("wm-c", i) < 0.6 ? "60,70,30" : "200,210,150"},0.08)`);
    blot.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = blot;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  skins.set(color, t);
  return t;
}

const SPINE = new THREE.ConeGeometry(0.5, 1, 4).translate(0, 0.5, 0);
const WOOL = new THREE.SphereGeometry(1, 8, 6).scale(1, 0.45, 1);

/** Spines in stars at each areole on a bed of pale wool: one out, the rest spread round it and leaning out. */
const Spines: React.FC<{ areoles: Areole[]; long: number; count: number; color?: string; seed: number }> = ({ areoles, long, count, color = "#efe3c4", seed }) => {
  const spines = useRef<THREE.InstancedMesh>(null);
  const wool = useRef<THREE.InstancedMesh>(null);
  const total = areoles.length * count;
  useLayoutEffect(() => {
    const sp = spines.current;
    const wl = wool.current;
    if (!sp || !wl) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const t1 = new THREE.Vector3();
    const t2 = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const s = new THREE.Vector3();
    let n = 0;
    areoles.forEach((a, i) => {
      const nrm = a.normal.clone().normalize();
      t1.crossVectors(nrm, Math.abs(nrm.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : up).normalize();
      t2.crossVectors(nrm, t1).normalize();
      const w = long * 0.09;
      m.compose(a.at, q.setFromUnitVectors(up, nrm), s.set(w, w, w));
      wl.setMatrixAt(i, m);
      for (let k = 0; k < count; k++) {
        const ang = (k / count) * Math.PI * 2 + rnd("sa", seed, i);
        const outw = k === 0 ? 1 : 0.45 + 0.25 * rnd("so", seed, i, k);
        dir.copy(nrm).multiplyScalar(outw).addScaledVector(t1, k === 0 ? 0 : Math.cos(ang)).addScaledVector(t2, k === 0 ? 0 : Math.sin(ang)).normalize();
        const len = long * (k === 0 ? 1.15 : 0.6 + 0.4 * rnd("sl", seed, i, k));
        m.compose(a.at, q.setFromUnitVectors(up, dir), s.set(long * 0.045, len, long * 0.045));
        sp.setMatrixAt(n++, m);
      }
    });
    sp.count = n;
    wl.count = areoles.length;
    sp.instanceMatrix.needsUpdate = true;
    wl.instanceMatrix.needsUpdate = true;
    sp.computeBoundingSphere();
    wl.computeBoundingSphere();
  }, [areoles, long, count, seed]);
  return (
    <>
      <instancedMesh ref={spines} args={[SPINE, undefined, Math.max(1, total)]} layers={NO_INK} castShadow>
        <meshStandardMaterial color={color} roughness={0.45} />
      </instancedMesh>
      <instancedMesh ref={wool} args={[WOOL, undefined, Math.max(1, areoles.length)]} layers={NO_INK}>
        <meshStandardMaterial color="#d8cfb8" roughness={1} />
      </instancedMesh>
    </>
  );
};

/** A desert cactus with a waxy skin and real spines. */
export const RealCactus: React.FC<Place & { kind?: CactusKind; height?: number; color?: string; flowers?: string; seed?: number }> = ({
  kind = "saguaro", height, color = "#4d6a44", flowers = "#f26aa0", seed = 1, ...place
}) => {
  const h = height ?? (kind === "saguaro" ? 3.2 : kind === "barrel" ? 0.55 : 1.3);
  const { built, areoles } = useMemo(() => {
    const spots: Areole[] = [];
    return { built: cactusParts(kind, h, flowers, seed, spots), areoles: spots };
  }, [kind, h, flowers, seed]);
  useEffect(() => () => Object.values(built).forEach((g) => g.dispose()), [built]);
  const skin = useMemo(() => {
    const t = waxSkin(shade(color, -0.08)).clone();
    // The streaks run up the stem: along its length on a saguaro, round the ball on a barrel.
    t.repeat.set(kind === "barrel" ? 1 : 0.5, kind === "barrel" ? 2 : 1);
    t.needsUpdate = true;
    return t;
  }, [color, kind]);
  const long = kind === "saguaro" ? 0.045 : kind === "barrel" ? 0.03 : 0.018;
  return (
    <Leaning place={place} give={0.004} seed={seed}>
      <mesh geometry={built.uvBody} castShadow receiveShadow layers={NO_INK}>
        <meshPhysicalMaterial map={skin} roughness={0.72} clearcoat={0.12} clearcoatRoughness={0.65} />
      </mesh>
      <Spines areoles={areoles} long={long * Math.min(1.6, Math.max(0.6, h / (kind === "saguaro" ? 3.2 : kind === "barrel" ? 0.55 : 1.3)))} count={kind === "pricklyPear" ? 3 : kind === "barrel" ? 7 : 6} color={kind === "barrel" ? "#e9c78a" : undefined} seed={seed} />
      {built.flowers ? (
        <mesh geometry={built.flowers} castShadow receiveShadow layers={NO_INK}>
          <PetalSkin />
        </mesh>
      ) : null}
    </Leaning>
  );
};

/** A palm leaflet cut from a photograph, from `base` along `way`, `long` by `wide`, flat across `across`. */
type Fronds = { pos: number[]; uv: number[]; color: number[] };

/** A palm leaflet cut from a photograph, from `base` along `way`, bowing down towards its tip, `long` by `wide`. */
function leaflet(base: THREE.Vector3, way: THREE.Vector3, across: THREE.Vector3, long: number, wide: number, tint: THREE.Color, out: Fronds) {
  const L = long / 0.8;
  const steps = 3;
  const at = (v: number) => base.clone().addScaledVector(way, -long * 0.08 + v * L).add(new THREE.Vector3(0, -0.28 * v * v * L, 0));
  for (let k = 0; k < steps; k++) {
    const v0 = k / steps;
    const v1 = (k + 1) / steps;
    const p0 = at(v0);
    const p1 = at(v1);
    const a0 = p0.clone().addScaledVector(across, -wide / 2);
    const a1 = p0.clone().addScaledVector(across, wide / 2);
    const b0 = p1.clone().addScaledVector(across, -wide / 2);
    const b1 = p1.clone().addScaledVector(across, wide / 2);
    out.pos.push(...a0.toArray(), ...a1.toArray(), ...b1.toArray(), ...a0.toArray(), ...b1.toArray(), ...b0.toArray());
    out.uv.push(0, v0, 1, v0, 1, v1, 0, v0, 1, v1, 0, v1);
    for (let i = 0; i < 6; i++) out.color.push(tint.r, tint.g, tint.b);
  }
}

const GREENS = ["#3f5a22", "#4c6a28", "#56722c", "#45602a", "#5e7a34"];
const DRY = ["#7a5a30", "#8c6a3a", "#6e5230", "#9a7a48"];

/** One frond: a rib that arches out and droops, with leaflets hanging from both sides in a V. */
function realFrond(a: number, long: number, lift: number, id: string, out: Fronds, ribs: THREE.BufferGeometry[], dry = false) {
  const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
  const side = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
  const rib = (t: number) => dir.clone().multiplyScalar(long * t).add(new THREE.Vector3(0, long * (lift * t - (lift + 0.55) * t * t), 0));
  ribs.push(branch([0, 0.25, 0.5, 0.75, 1].map((t) => rib(t).toArray() as unknown as Vec3), (u) => long * lerp(0.014, 0.003, u), 16, 5));
  const n = 34;
  for (let i = 2; i < n; i++) {
    const t = i / n;
    const p = rib(t);
    const next = rib(Math.min(1, t + 0.02)).sub(p).normalize();
    const len = long * 0.38 * Math.max(0.16, Math.sin(Math.PI * (0.1 + 0.86 * t))) ** 0.7 * (0.85 + 0.3 * rnd(id, "lf", i));
    const base = new THREE.Color((dry ? DRY : GREENS)[Math.floor(rnd(id, "fc") * (dry ? DRY : GREENS).length)]);
    for (const s of [-1, 1]) {
      // Both rows leave the rib upward and hang: seen along the frond they make a V, not a flat sheet.
      const way = side.clone().multiplyScalar(s * 0.62).add(new THREE.Vector3(0, 0.12 - (dry ? 0.9 : 0.55) * t, 0)).addScaledVector(next, 0.5).normalize();
      // Each leaflet is turned on its edge a little, as a real one is folded along its middle.
      const across = new THREE.Vector3().crossVectors(way, next).normalize().lerp(new THREE.Vector3().crossVectors(way, new THREE.Vector3(0, 1, 0)).normalize(), 0.55).normalize();
      const tint = base.clone().multiplyScalar(0.8 + 0.4 * rnd(id, "lt", i, s)).lerp(new THREE.Color("#a08a50"), t > 0.85 && !dry ? 0.35 * rnd(id, "tip", i, s) : 0);
      leaflet(p, way, across, len, len * 0.15, tint, out);
    }
  }
}

/** A coconut palm: a leaning ringed trunk of photographed bark, arching fronds of photographed leaflets, coconuts. */
export const RealPalm: React.FC<Place & { height?: number; color?: string; trunk?: string; lean?: number; coconuts?: boolean; seed?: number }> = ({
  height = 6, lean = 1, coconuts = true, seed = 1, ...place
}) => {
  const built = useBuilt(() => {
    const id = `rpalm${seed}`;
    const h = height;
    const bend = h * 0.12 * lean;
    const top = new THREE.Vector3(bend, h, 0);
    // Rings where old fronds fell: the trunk swells and narrows along it.
    const wood = branch([[0, -0.05, 0], [bend * 0.05, h * 0.3, 0], [bend * 0.35, h * 0.65, 0], top.toArray() as unknown as Vec3], (u) => h * (lerp(0.028, 0.021, u) + 0.016 * Math.max(0, 1 - u * 7) ** 2) * (1 + 0.05 * Math.sin(u * h * 9 * Math.PI)), 120, 16);
    const leaves: Fronds = { pos: [], uv: [], color: [] };
    const ribs: THREE.BufferGeometry[] = [];
    const n = 13;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + rnd(id, "fa", k) * 0.4;
      const young = k % 3 === 0;
      const start = leaves.pos.length;
      const r0 = ribs.length;
      realFrond(a, h * (young ? 0.36 : 0.45) * (0.9 + 0.2 * rnd(id, "fl", k)), young ? 0.95 : 0.3 + 0.35 * rnd(id, "lift", k), `${id}${k}`, leaves, ribs);
      for (let i = start; i < leaves.pos.length; i += 3) {
        leaves.pos[i] += top.x;
        leaves.pos[i + 1] += top.y;
        leaves.pos[i + 2] += top.z;
      }
      for (let i = r0; i < ribs.length; i++) ribs[i].translate(top.x, top.y, top.z);
    }
    // Old fronds, dry and brown, hang down along the trunk under the crown.
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + rnd(id, "da", k) * 0.8 + 0.4;
      const start = leaves.pos.length;
      const r0 = ribs.length;
      realFrond(a, h * 0.34 * (0.9 + 0.2 * rnd(id, "dl", k)), -1.1, `${id}d${k}`, leaves, ribs, true);
      for (let i = start; i < leaves.pos.length; i += 3) {
        leaves.pos[i] += top.x;
        leaves.pos[i + 1] += top.y - h * 0.03;
        leaves.pos[i + 2] += top.z;
      }
      for (let i = r0; i < ribs.length; i++) ribs[i].translate(top.x, top.y - h * 0.03, top.z);
    }
    const fronds = new THREE.BufferGeometry();
    fronds.setAttribute("position", new THREE.Float32BufferAttribute(leaves.pos, 3));
    fronds.setAttribute("uv", new THREE.Float32BufferAttribute(leaves.uv, 2));
    fronds.setAttribute("color", new THREE.Float32BufferAttribute(leaves.color, 3));
    fronds.computeVertexNormals();
    const nuts: Part[] = [];
    if (coconuts) {
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + 0.3;
        nuts.push([new THREE.SphereGeometry(h * 0.024, 18, 12).scale(1, 1.12, 1).translate(top.x + Math.cos(a) * h * 0.03, top.y - h * 0.035 - (k % 2) * h * 0.016, top.z + Math.sin(a) * h * 0.03), k % 3 ? "#6b5a2c" : "#7a8a36"]);
      }
    }
    nuts.push([new THREE.SphereGeometry(h * 0.034, 16, 12).scale(1, 1.3, 1).translate(top.x, top.y - h * 0.01, top.z), "#6a5238"]);
    return { wood, fronds, ribs: mergedUv(ribs), nuts: painted(nuts) };
  }, [height, lean, coconuts, seed]);
  const maps = useMaps("media/plantsreal/lance_leaf.png", "media/plantsreal/lance_leaf_nor.png");
  const leafMaterial = useMemo(() => {
    if (!maps) return null;
    const m = new THREE.MeshStandardMaterial({ map: maps.map, normalMap: maps.normalMap ?? null, vertexColors: true, alphaTest: 0.5, alphaToCoverage: true, roughness: 0.55, side: THREE.DoubleSide });
    // The photo gives the leaf's veins and edge; each leaflet's own colour gives its green or brown.
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace(
        "#include <map_fragment>",
        "vec4 texelColor = texture2D(map, vMapUv);\ndiffuseColor *= vec4(vec3(dot(texelColor.rgb, vec3(0.3, 0.59, 0.11)) * 2.6), texelColor.a);",
      );
    };
    m.customProgramCacheKey = () => "nyxs-palm-leaf";
    return m;
  }, [maps]);
  useEffect(() => () => leafMaterial?.dispose(), [leafMaterial]);
  return (
    <Leaning place={place} give={0.02} seed={seed}>
      <PhotoBark geometry={built.wood} folder="bark003" tint="#b9ab98" tile={[6, 1]} />
      <mesh geometry={built.ribs} castShadow receiveShadow layers={NO_INK}>
        <meshStandardMaterial color="#6f7440" roughness={0.75} />
      </mesh>
      {leafMaterial ? <mesh geometry={built.fronds} material={leafMaterial} castShadow receiveShadow layers={NO_INK} /> : null}
      <mesh geometry={built.nuts} castShadow receiveShadow layers={NO_INK}>
        <meshPhysicalMaterial vertexColors roughness={0.55} clearcoat={0.2} />
      </mesh>
    </Leaning>
  );
};

/** A plant in a scanned clay pot: flowers, tulips or a cactus growing from its soil, or a scanned house plant. */
export const RealPottedPlant: React.FC<Place & { plant?: PotPlant; size?: number; pot?: string; color?: string; seed?: number }> = ({ plant = "flowers", size = 0.3, color, seed = 1, ...place }) => {
  if (plant === "leafy") return <HousePlant size={size} seed={seed} place={place} />;
  return <ClayPot size={size} seed={seed} plant={plant} color={color} place={place} />;
};

/** A house plant scanned with its own pot (Poly Haven): `seed` picks which. */
const HousePlant: React.FC<{ size: number; seed: number; place: Place }> = ({ size, seed, place }) => {
  const scan = useScan({ src: media(seed % 2 ? "potted_plant_02" : "potted_plant_01") }, { height: size * (seed % 2 ? 2.3 : 2.6) }, 0.01);
  return scan ? (
    <Leaning place={{ ...place, turn: (place.turn ?? 0) + rnd("pot-turn", seed) * 360 }} give={0.01} seed={seed}>
      <primitive object={scan} />
    </Leaning>
  ) : null;
};

const ClayPot: React.FC<{ size: number; seed: number; plant: PotPlant; color?: string; place: Place }> = ({ size, seed, plant, color, place }) => {
  const pot = useScan({ src: media("planter_pot_clay") }, { height: size }, 0);
  const across = (pot?.userData.size as number[] | undefined)?.[0] ?? size * 1.1;
  const top = size * 0.93;
  const soil = across * 0.42;
  const kids: React.ReactNode[] = [];
  if (plant === "cactus") kids.push(<RealCactus key="c" kind="barrel" height={size * 0.95} seed={seed} position={[0, top - size * 0.08, 0]} />);
  else {
    const kind: FlowerKind = plant === "tulips" ? "tulip" : "daisy";
    const n = plant === "tulips" ? 5 : 9;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + seed;
      const r = i === 0 ? 0 : soil * (0.45 + 0.3 * rnd("pp-r", seed, i));
      kids.push(
        <RealFlower
          key={i}
          kind={kind}
          seed={seed * 10 + i}
          color={color ?? (kind === "tulip" ? ["#e8384f", "#f7c325", "#f06ba8", "#f28a2e"][i % 4] : undefined)}
          height={size * (kind === "tulip" ? 1.15 : 0.85) * (0.85 + 0.3 * rnd("pp", seed, i))}
          position={[Math.cos(a) * r, top, Math.sin(a) * r]}
          turn={i * 70}
        />,
      );
    }
  }
  // Daisies grow from a mound of their own leaves.
  if (plant === "flowers") kids.push(<RealBush key="m" size={soil * 1.05} seed={seed + 3} position={[0, top - size * 0.04, 0]} />);
  return (
    <group {...at(place)}>
      {pot ? <primitive object={pot} /> : null}
      <mesh rotation-x={-Math.PI / 2} position-y={top} receiveShadow>
        <circleGeometry args={[soil, 32]} />
        <meshStandardMaterial color="#3a2a1f" roughness={1} />
      </mesh>
      {kids}
    </group>
  );
};

