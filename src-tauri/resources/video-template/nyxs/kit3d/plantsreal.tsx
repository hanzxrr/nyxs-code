// The real look's trees, pines, bushes and grass. Trees are scanned models (Poly Haven, CC0); pines and garden
// bushes are the kit's crowns of cards with photographed sprigs and leaves on them (ambientCG, CC0), because no
// free scan is a full pine or a round bush at a size a render can carry. Everything moves with the world's wind:
// the whole plant leans by its matrix (so its shadow leans too) and the leaves flutter on the graphics card.
import React, { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { builtOnce } from "./built";
import { copyMap } from "./maps";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { lerp, rnd, rnd1 } from "./math";
import { NO_INK } from "./pipeline";
import { ATTRIBUTES, STAND, branch, coreOf, joined, sprayGeometry, sprayed, useBuilt, useWind, useWindUniforms, type Blob, type Spray } from "./plants";
import { loadTexture } from "./realism";
import { at, useLoaded, type Place } from "./stage";
import { GUST_GLSL } from "./wind";
import { kitMedia } from "./library";

const url = (src: string) => (kitMedia(src));

const files = new Map<string, Promise<THREE.Group>>();
export function loadGltf(src: string) {
  let p = files.get(src);
  if (!p) {
    p = new GLTFLoader().loadAsync(url(src)).then((g) => g.scene);
    files.set(src, p);
  }
  return p;
}

/** Folders of scanned plants under the project's `media/`, each a `<name>/<name>.gltf`. */
export const media = (name: string) => `media/${name}/${name}.gltf`;

type Uniforms = ReturnType<typeof useWindUniforms>;

/** Leaves tremble a few centimetres, more in gusts. Their shadow keeps still: too small to be seen. */
function flutter(material: THREE.Material, uniforms: Uniforms, amount: number) {
  const m = material.clone();
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms, { uFlutter: { value: amount } });
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>\n${GUST_GLSL}\nuniform float uFlutter;`)
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec4 fw = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
        #else
          vec4 fw = modelMatrix * vec4(transformed, 1.0);
        #endif
        vec2 fb = windAt(fw.xz, fw.x * 1.3 + fw.z * 0.7);
        float ph = windTime * 6.3 + dot(fw.xyz, vec3(2.3, 1.7, 3.1));
        transformed += vec3(sin(ph), 0.6 * sin(ph * 1.3 + 1.0), cos(ph * 0.9)) * uFlutter * (0.25 + fb.x + abs(fb.y));`,
      );
  };
  m.customProgramCacheKey = () => "nyxs-flutter";
  return m;
}

const isLeaf = (m: THREE.Material) => /leaf|leaves|twig|needle|frond|branches/i.test(m.name) || (m as THREE.MeshStandardMaterial).alphaTest > 0 || m.transparent;

export type Scan = {
  src: string;
  /** Which of the file's top nodes is the plant: files often hold a few variants side by side. */
  part?: number;
  /** Centimetres of ground under it that came with the scan, cut off by sinking it. */
  sink?: number;
};

/**
 * A scanned plant, standing at the origin: `height` metres tall, or `width` metres across. Its leaves flutter
 * `flutter` metres in a gust.
 */
export function useScan(scan: Scan, size: { height?: number; width?: number }, flutterBy = 0.025) {
  const original = useLoaded(`${scan.src}#${scan.part ?? "all"}`, () => loadGltf(scan.src));
  const uniforms = useWindUniforms();
  return useMemo(() => {
    if (!original) return null;
    original.updateMatrixWorld(true);
    const picked = scan.part === undefined ? [original] : [original.children[scan.part % original.children.length]];
    const plant = new THREE.Group();
    for (const root of picked) {
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const copy = new THREE.Mesh(mesh.geometry, mesh.material);
        copy.applyMatrix4(mesh.matrixWorld);
        copy.castShadow = copy.receiveShadow = true;
        copy.layers.set(0);
        copy.layers.enable(NO_INK);
        plant.add(copy);
      });
    }
    const box = new THREE.Box3().setFromObject(plant);
    const s = box.getSize(new THREE.Vector3());
    const k = size.height ? size.height / s.y : size.width ? size.width / Math.max(s.x, s.z) : 1;
    // Flutter is in the model's own units.
    const swapped = new Map<THREE.Material, THREE.Material>();
    plant.children.forEach((o) => {
      const mesh = o as THREE.Mesh;
      const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((mat) => {
        if (!isLeaf(mat)) return mat;
        let f = swapped.get(mat);
        if (!f) swapped.set(mat, (f = flutter(mat, uniforms, flutterBy / k)));
        return f;
      });
      mesh.material = Array.isArray(mesh.material) ? mats : mats[0];
    });
    const holder = new THREE.Group();
    holder.add(plant);
    plant.position.set(-(box.min.x + s.x / 2), -box.min.y - (scan.sink ?? 0) / 100 / k, -(box.min.z + s.z / 2));
    holder.scale.setScalar(k);
    holder.userData.size = [s.x * k, s.y * k, s.z * k];
    return holder;
  }, [original, scan.part, scan.sink, size.height, size.width, uniforms, flutterBy]);
}

/** The leaning with the wind of a whole plant, by its matrix: its shadow leans with it. */
export function Leaning({ place, give, seed, children }: { place: Place; give: number; seed: number; children: React.ReactNode }) {
  const w = useWind(place)(seed);
  return (
    <group {...at(place)}>
      <group rotation={[w.z * give + w.flutter * give * 0.12, 0, -w.x * give + w.flutter * give * 0.18]}>{children}</group>
    </group>
  );
}

const TREES: Scan[] = [{ src: media("island_tree_02"), sink: 12 }, { src: media("island_tree_01"), sink: 16 }];

/** A scanned tree: `seed` picks which and how it is turned. */
export const RealTree: React.FC<Place & { height?: number; color?: string; trunk?: string; seed?: number; sway?: number }> = ({ height = 4.5, seed = 1, sway = 1, ...place }) => (
  <ScannedTree scan={TREES[Math.abs(Math.round(seed)) % TREES.length]} height={height} seed={seed} sway={sway} place={place} />
);

const ScannedTree: React.FC<{ scan: Scan; height: number; seed: number; sway: number; place: Place }> = ({ scan, height, seed, sway, place }) => {
  const model = useScan(scan, { height }, 0.035);
  const turn = (place.turn ?? 0) + rnd("tree-turn", seed) * 360;
  return model ? (
    <Leaning place={{ ...place, turn }} give={0.022 * sway} seed={seed}>
      <primitive object={model} />
    </Leaning>
  ) : null;
};

type Maps = { map: THREE.Texture; normalMap?: THREE.Texture };
export function useMaps(color: string, normal?: string): Maps | null {
  const t = useLoaded(`maps ${color}`, () => Promise.all([loadTexture(color, true), normal ? loadTexture(normal, false) : Promise.resolve(null)]));
  return useMemo(() => {
    if (!t) return null;
    const [c, n] = t.map((x) => {
      if (!x) return null;
      return copyMap(x, (u) => {
        u.wrapS = u.wrapT = THREE.ClampToEdgeWrapping;
      });
    });
    return { map: c!, normalMap: n ?? undefined };
  }, [t]);
}

/** Cards of photographed leaves standing where their sprays grow, lit as one crown, each moved by the wind. */
export const PhotoSprays: React.FC<{ geometry: THREE.BufferGeometry; texture: string; normal?: string; translucent?: string }> = ({ geometry, texture, normal, translucent = "#2c4a12" }) => {
  const uniforms = useWindUniforms();
  const maps = useMaps(texture, normal);
  const [material, depth] = useMemo(() => {
    if (!maps) return [null, null] as const;
    // The sun through the leaves: a little of their own green in the shade, as a backlit crown has.
    const m = new THREE.MeshStandardMaterial({ map: maps.map, normalMap: maps.normalMap ?? null, vertexColors: true, alphaTest: 0.45, alphaToCoverage: true, roughness: 0.88, emissive: translucent, emissiveIntensity: 0.12, side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", `#include <common>\n${ATTRIBUTES}`)
        .replace("#include <beginnormal_vertex>", "vec3 objectNormal = aNormal;")
        .replace("#include <begin_vertex>", STAND);
    };
    m.customProgramCacheKey = () => "nyxs-photo-sprays";
    const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: maps.map, alphaTest: 0.45 });
    d.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = sh.vertexShader.replace("#include <common>", `#include <common>\n${ATTRIBUTES}`).replace("#include <begin_vertex>", STAND);
    };
    return [m, d] as const;
  }, [maps, uniforms, translucent]);
  useEffect(() => () => {
    material?.dispose();
    depth?.dispose();
  }, [material, depth]);
  return material ? <mesh geometry={geometry} material={material} customDepthMaterial={depth!} layers={NO_INK} castShadow receiveShadow /> : null;
};

/** Photographed bark, `tile` metres a copy round and along. */
export const PhotoBark: React.FC<{ geometry: THREE.BufferGeometry; tint?: string; folder?: string; tile?: [number, number] }> = ({ geometry, tint = "#ffffff", folder = "bark012", tile = [2, 3] }) => {
  const t = useLoaded(`bark ${folder}`, () =>
    Promise.all([loadTexture(`media/${folder}/${folder === "bark012" ? "Bark012" : "Bark003"}_1K-JPG_Color.jpg`, true), loadTexture(`media/${folder}/${folder === "bark012" ? "Bark012" : "Bark003"}_1K-JPG_NormalGL.jpg`, false)]),
  );
  const material = useMemo(() => {
    if (!t) return null;
    const [c, n] = t.map((x) => copyMap(x, (u) => u.repeat.set(tile[0], tile[1])));
    return new THREE.MeshStandardMaterial({ map: c, normalMap: n, color: tint, roughness: 0.95 });
  }, [t, tint, tile[0], tile[1]]);
  useEffect(() => () => material?.dispose(), [material]);
  return material ? <mesh geometry={geometry} material={material} castShadow receiveShadow /> : null;
};

/** The dark inside of a crown, where no light gets: without it the sky shows through the leaves. */
const Shade: React.FC<{ geometry: THREE.BufferGeometry; color: string }> = ({ geometry, color }) => (
  <mesh geometry={geometry} layers={NO_INK} castShadow receiveShadow>
    <meshStandardMaterial color={color} roughness={1} />
  </mesh>
);

/** White cards with a little brightness each: the photo gives the colour, these only vary it. */
const toned = (sprays: Spray[], id: string, tint: string, from = 0.5, to = 1) => {
  const base = new THREE.Color(tint);
  const lowest = Math.min(...sprays.map((s) => s.at.y));
  const highest = Math.max(...sprays.map((s) => s.at.y));
  return sprays.map((s, i) => {
    // Darker low in the crown and inside it, lit on top, as a real crown shades itself.
    const up = (s.at.y - lowest) / Math.max(1e-3, highest - lowest);
    const k = lerp(from, to, 0.55 * rnd(id, "tone", i) + 0.45 * up);
    return { ...s, tone: `#${base.clone().multiplyScalar(k).getHexString()}` };
  });
};

type Card = { at: THREE.Vector3; along: THREE.Vector3; roll: number; long: number; tone: number };

/** Cards fixed in the world: base at their origin, growing along `along`, turned `roll` about it. */
function cardMatrices(cards: Card[], wide: number) {
  const m = new THREE.Matrix4();
  const up = new THREE.Vector3(0, 1, 0);
  const side = new THREE.Vector3();
  const face = new THREE.Vector3();
  const x = new THREE.Vector3();
  const z = new THREE.Vector3();
  return cards.map((c) => {
    side.crossVectors(up, c.along);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    side.normalize();
    face.crossVectors(side, c.along).normalize();
    x.copy(side).multiplyScalar(Math.cos(c.roll)).addScaledVector(face, Math.sin(c.roll));
    z.crossVectors(x, c.along).normalize();
    m.makeBasis(x.multiplyScalar(c.long * wide), c.along.clone().multiplyScalar(c.long), z).setPosition(c.at);
    return m.clone();
  });
}

const SPRIG = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);

/** Photographed sprigs fixed along their boughs, as a real conifer's branches are: they turn with the tree, not to the lens. */
const Sprigs: React.FC<{ cards: Card[]; texture: string; normal?: string; tint: string; wide: number }> = ({ cards, texture, normal, tint, wide }) => {
  const maps = useMaps(texture, normal);
  const uniforms = useWindUniforms();
  const mesh = useRef<THREE.InstancedMesh>(null);
  const material = useMemo(() => {
    if (!maps) return null;
    const m = new THREE.MeshStandardMaterial({ map: maps.map, normalMap: maps.normalMap ?? null, alphaTest: 0.5, alphaToCoverage: true, roughness: 0.85, side: THREE.DoubleSide, emissive: "#10220a", emissiveIntensity: 0.15 });
    return flutter(m, uniforms, 0.012);
  }, [maps, uniforms]);
  useEffect(() => () => material?.dispose(), [material]);
  useLayoutEffect(() => {
    const im = mesh.current;
    if (!im) return;
    const base = new THREE.Color(tint);
    const c = new THREE.Color();
    cardMatrices(cards, wide).forEach((m, i) => {
      im.setMatrixAt(i, m);
      im.setColorAt(i, c.copy(base).multiplyScalar(cards[i].tone));
    });
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
  }, [cards, tint, wide, material]);
  return material ? <instancedMesh ref={mesh} args={[SPRIG, material, cards.length]} layers={NO_INK} castShadow receiveShadow /> : null;
};

/** A conifer: tiers of drooping boughs clothed in photographed sprigs, on a barked trunk. */
export const RealPine: React.FC<Place & { height?: number; color?: string; trunk?: string; seed?: number }> = ({ height = 5, color, seed = 1, ...place }) => {
  // The same pine every time it mounts: built once (built.ts), so a cut to it doesn't stop the shot before.
  const built = useMemo(() => builtOnce(`realpine|${height}|${seed}`, () => {
    const id = `rpine${seed}`;
    const h = height;
    const cards: Card[] = [];
    const boughs: THREE.BufferGeometry[] = [];
    const tiers = 17;
    for (let i = 0; i < tiers; i++) {
      const u = i / (tiers - 1);
      const y = h * lerp(0.14, 0.93, u ** 0.95);
      const reach = h * lerp(0.27, 0.05, u ** 0.9) * (1 + 0.14 * rnd1(id, "reach", i));
      const n = Math.round(lerp(9, 4, u));
      for (let j = 0; j < n; j++) {
        const a = ((j + rnd(id, "ba", i, j) * 0.6) / n) * Math.PI * 2 + i * 1.1;
        const long = reach * (0.8 + 0.3 * rnd(id, "bl", i, j));
        const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
        const lift = lerp(0.05, 0.35, u) + rnd1(id, "lift", i, j) * 0.08;
        // A bough rises a little from the trunk and hangs towards its tip.
        const point = (t: number) => out.clone().multiplyScalar(long * t).add(new THREE.Vector3(0, y + long * (lift * t - 0.32 * t * t), 0));
        boughs.push(branch([0, 0.33, 0.66, 1].map((t) => point(t).toArray() as [number, number, number]), (t) => h * lerp(0.0045, 0.0012, t), 6, 5));
        const steps = Math.max(4, Math.round(lerp(13, 4, u)));
        for (let s = 0; s < steps; s++) {
          const t = lerp(0.18, 1, s / (steps - 1));
          const p = point(t);
          const dir = point(Math.min(1, t + 0.05)).sub(point(Math.max(0, t - 0.05))).normalize();
          const sideways = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
          // Darker inside the crown, where the sky doesn't reach.
          const tone = lerp(0.45, 1, t) * lerp(0.8, 1.05, u) * (0.9 + 0.2 * rnd(id, "tone", i, j, s));
          const piece = Math.max(h * 0.05, long * lerp(0.62, 0.42, t)) * (0.85 + 0.3 * rnd(id, "len", i, j, s));
          for (const k of s === steps - 1 ? [0] : s % 2 ? [-1, 1] : [-1, 0.35, 1]) {
            const spread = k * lerp(0.9, 0.55, t) + rnd1(id, "sp", i, j, s, k) * 0.2;
            const along = dir.clone().multiplyScalar(Math.cos(spread)).addScaledVector(sideways, Math.sin(spread)).add(new THREE.Vector3(0, -0.12 - 0.2 * t, 0)).normalize();
            cards.push({ at: p, along, roll: rnd1(id, "roll", i, j, s, k) * 1.2, long: piece, tone });
          }
        }
      }
    }
    // The leader at the top.
    for (let k = 0; k < 4; k++) cards.push({ at: new THREE.Vector3(0, h * 0.9, 0), along: new THREE.Vector3(Math.cos(k * 1.6) * 0.15, 1, Math.sin(k * 1.6) * 0.15).normalize(), roll: k * 0.8, long: h * 0.11, tone: 1 });
    const trunk = branch([[0, -0.02 * h, 0], [rnd1(id, "px") * 0.01 * h, 0.3 * h, 0], [0, 0.95 * h, 0]], (t) => h * (lerp(0.028, 0.002, t ** 0.8) + 0.014 * Math.max(0, 1 - t * 8) ** 2), 14, 10);
    return { cards, trunk, boughs: joined(boughs) };
  }), [height, seed]);
  return (
    <Leaning place={place} give={0.028} seed={seed + height}>
      <PhotoBark geometry={built.trunk} tint="#a8988a" tile={[1, 3]} />
      <PhotoBark geometry={built.boughs} tint="#8a7a6c" tile={[1, 1]} />
      <Sprigs cards={built.cards} texture="media/plantsreal/conifer_sprig.png" normal="media/plantsreal/conifer_sprig_nor.png" tint={color ? new THREE.Color(color).lerp(new THREE.Color("#9aa894"), 0.6).getStyle() : "#9aa894"} wide={0.55} />
    </Leaning>
  );
};

export type Bloom = "rose" | "hydrangea";

/** A garden bush: a round crown of photographed leaves; with `flowers`, roses or hydrangea heads on it. */
export const RealBush: React.FC<Place & { size?: number; color?: string; seed?: number; flowers?: string; bloom?: Bloom }> = ({ size = 0.9, seed = 1, flowers, bloom, ...place }) => {
  const blobs = useMemo(() => {
    const id = `rbush${seed}`;
    const out: Blob[] = [{ at: [0, size * 0.4, 0], r: size * 0.46, flat: 0.86 }];
    const n = 5 + Math.round(rnd(id, "n") * 2);
    for (let i = 0; i < n; i++) {
      const a = ((i + rnd(id, "a", i) * 0.6) / n) * Math.PI * 2;
      const far = size * lerp(0.32, 0.5, rnd(id, "f", i));
      out.push({ at: [Math.cos(a) * far, size * lerp(0.28, 0.46, rnd(id, "y", i)), Math.sin(a) * far * 0.8], r: size * lerp(0.24, 0.36, rnd(id, "r", i)), flat: 0.82 });
    }
    return out;
  }, [size, seed]);
  const built = useBuilt(() => {
    const id = `rbush${seed}`;
    const leaves = toned(
      sprayed(id, blobs, 950, size * 0.3, "#ffffff")
        .filter((s) => s.at.y > size * 0.05)
        .map((s) => {
          if (s.at.y < size * 0.3 && s.axis.y < 0.25) s.axis.setY(0.25).normalize();
          return s;
        }),
      id,
      "#93a676",
      0.4,
      1,
    );
    const out: Record<string, THREE.BufferGeometry> = { core: coreOf(blobs, 0.7), leaves: sprayGeometry(leaves) };
    // Stems showing at the foot, where the crown lifts off the ground.
    const stems = Array.from({ length: 6 }, (_, i) => {
      const a = (i / 6) * Math.PI * 2 + rnd(id, "st", i);
      return branch([[0, -0.02, 0], [Math.cos(a) * size * 0.12, size * 0.12, Math.sin(a) * size * 0.12], [Math.cos(a) * size * 0.22, size * 0.3, Math.sin(a) * size * 0.22]], (u) => size * lerp(0.02, 0.008, u), 6, 6);
    });
    out.stems = joined(stems);
    return out;
  }, [blobs]);
  return (
    <Leaning place={place} give={0.035} seed={seed}>
      <PhotoBark geometry={built.stems} tint="#9a8a7a" tile={[1, 1]} />
      <Shade geometry={built.core} color="#25361a" />
      <PhotoSprays geometry={built.leaves} texture="media/plantsreal/bush_spray.png" />
      {flowers ? <Blooms blobs={blobs} size={size} color={flowers} kind={bloom ?? bloomOf(flowers)} seed={seed} /> : null}
    </Leaning>
  );
};

/** Blue, violet and pale pinks are hydrangea colours; reds, deep pinks, whites and yellows are roses. */
function bloomOf(color: string): Bloom {
  const hsl = { h: 0, s: 0, l: 0 };
  new THREE.Color(color).getHSL(hsl);
  return hsl.h > 0.5 && hsl.h < 0.85 ? "hydrangea" : "rose";
}

/** One rose head: rings of cupped petals, tight in the middle. Lies along +y, 1 across. */
function roseHead() {
  const parts: THREE.BufferGeometry[] = [];
  const rings = [[3, 0.18, 2.4, 1.5, 0.0], [5, 0.28, 2.0, 1.25, 0.25], [6, 0.38, 1.8, 1.0, 0.5], [7, 0.48, 1.65, 0.8, 0.85]] as const;
  rings.forEach(([n, r, cup, tall, splay], ri) => {
    for (let k = 0; k < n; k++) {
      const g = new THREE.SphereGeometry(r, 10, 8, -((Math.PI * 2) / n + 0.5) / 2, (Math.PI * 2) / n + 0.5, 0, cup);
      g.rotateX(Math.PI).scale(1, tall, 1).translate(0, r * tall, 0);
      g.rotateZ(splay + rnd1("rose", ri, k) * 0.1);
      g.rotateY((k / n) * Math.PI * 2 + ri * 0.6);
      parts.push(g.toNonIndexed());
    }
  });
  return parts;
}

/** A hydrangea head: a dome of separate four-petal florets, each its own shade, with a dark eye. 1 across. */
function hydrangeaHead() {
  const parts: THREE.BufferGeometry[] = [];
  const n = 70;
  const tone = (g: THREE.BufferGeometry, k: number) => {
    g.setAttribute("color", new THREE.Float32BufferAttribute(new Array(g.attributes.position.count * 3).fill(k), 3));
    return g;
  };
  for (let i = 0; i < n; i++) {
    const y = 1 - (i + 0.5) / n;
    if (y < -0.2) continue;
    const a = i * 2.39996;
    const r = Math.sqrt(1 - y * y);
    const dir = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r).normalize();
    const k = 0.5 + 0.45 * rnd("hyd", i);
    const floret: THREE.BufferGeometry[] = [];
    for (let p = 0; p < 4; p++) {
      // A broad petal, pointed at its tip, a little apart from its neighbours.
      const g = new THREE.SphereGeometry(1, 8, 4).scale(0.05, 0.008, 0.04).translate(0.058, 0, 0);
      g.rotateZ(0.18).rotateY((p / 4) * Math.PI * 2 + rnd("hyd-t", i) * 1.5);
      floret.push(tone(g.toNonIndexed(), k * (0.92 + 0.16 * rnd("hyd-p", i, p))));
    }
    floret.push(tone(new THREE.SphereGeometry(0.012, 6, 4).toNonIndexed(), 0.35));
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().add(new THREE.Vector3(rnd1("hyd-x", i), 0, rnd1("hyd-z", i)).multiplyScalar(0.25)).normalize());
    const at = dir.clone().multiplyScalar(0.44 + 0.04 * rnd("hyd-r", i)).add(new THREE.Vector3(0, 0.08, 0));
    const m = new THREE.Matrix4().compose(at, q, new THREE.Vector3(1, 1, 1).multiplyScalar(0.9 + 0.3 * rnd("hyd-s", i)));
    for (const g of floret) parts.push(g.applyMatrix4(m));
  }
  return parts;
}

const bloomGeometry = new Map<Bloom, THREE.BufferGeometry>();
function bloomShape(kind: Bloom) {
  let g = bloomGeometry.get(kind);
  if (!g) {
    const parts = (kind === "rose" ? roseHead() : hydrangeaHead()).map((p) => {
      if (!p.attributes.uv) p.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(p.attributes.position.count * 2), 2));
      if (!p.attributes.color) p.setAttribute("color", new THREE.Float32BufferAttribute(new Array(p.attributes.position.count * 3).fill(1), 3));
      return p;
    });
    g = joined(parts);
    let from = 0;
    const color = new Float32Array(g.attributes.position.count * 3);
    for (const p of parts) {
      color.set(p.attributes.color.array as Float32Array, from);
      from += p.attributes.color.count * 3;
    }
    g.setAttribute("color", new THREE.BufferAttribute(color, 3));
    g.computeVertexNormals();
    bloomGeometry.set(kind, g);
  }
  return g;
}

/** Flower heads over the outside of a crown, facing out and up, each its own shade of the colour. */
const Blooms: React.FC<{ blobs: Blob[]; size: number; color: string; kind: Bloom; seed: number }> = ({ blobs, size, color, kind, seed }) => {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const spots = useMemo(() => sprayed(`bloom${seed}`, blobs.map((b) => ({ ...b, r: b.r * 1.02 })), kind === "rose" ? 70 : 30, 1, color).filter((s) => s.at.y > size * 0.3), [blobs, size, seed, kind, color]);
  useLayoutEffect(() => {
    const im = mesh.current;
    if (!im) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const c = new THREE.Color();
    const base = new THREE.Color(color);
    spots.forEach((s, i) => {
      const out = s.at.clone().sub(new THREE.Vector3(0, size * 0.3, 0)).normalize().add(new THREE.Vector3(0, 0.5, 0)).normalize();
      q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), out);
      const k = (kind === "rose" ? 0.085 : 0.2) * (0.8 + 0.4 * rnd("bk", seed, i)) * Math.min(1.4, size / 0.9 + 0.2);
      m.compose(s.at, q, new THREE.Vector3(k, k, k));
      im.setMatrixAt(i, m);
      im.setColorAt(i, c.copy(base).offsetHSL(rnd1("bh", seed, i) * (kind === "rose" ? 0.02 : 0.05), 0, rnd1("bl", seed, i) * 0.07 - (kind === "rose" ? 0 : 0.08)));
    });
    im.count = spots.length;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
  }, [spots, color, kind, size, seed]);
  return (
    <instancedMesh ref={mesh} args={[bloomShape(kind), undefined, Math.max(1, spots.length)]} layers={NO_INK} castShadow receiveShadow frustumCulled={false}>
      <meshPhysicalMaterial vertexColors roughness={0.7} sheen={kind === "rose" ? 0.5 : 0.15} sheenRoughness={0.6} sheenColor="#ffffff" side={THREE.DoubleSide} />
    </instancedMesh>
  );
};

const BLADE = (() => {
  // A blade of grass: narrowing to a point and bowing over, a little twisted.
  const g = new THREE.BufferGeometry();
  const pts: number[] = [];
  const idx: number[] = [];
  const rows = 5;
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const w = 0.5 * (1 - t) ** 0.7;
    const bow = 0.35 * t * t;
    const tw = t * 0.5;
    pts.push(-w * Math.cos(tw), t, bow - w * Math.sin(tw), w * Math.cos(tw), t, bow + w * Math.sin(tw));
  }
  for (let i = 0; i < rows; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
})();

/** Real blades of grass in clumps, with dry ones among them and dark roots; `clear` keeps places bare. */
export const RealGrass: React.FC<{ position?: [number, number, number] | readonly [number, number, number]; size?: readonly [number, number]; density?: number; height?: number; color?: string; seed?: number; clear?: (x: number, z: number) => boolean }> = ({
  position = [0, 0, 0], size = [14, 10], density = 4, height = 0.2, color, seed = 1, clear,
}) => {
  const tall = height > 0.35;
  // A drawn tuft stands for a clump of blades: dense enough to read as a meadow, not single sticks.
  const perM2 = Math.min(1600, Math.max(250, density * (tall ? 70 : 110)));
  const count = Math.min(160000, Math.round(size[0] * size[1] * perM2));
  const uniforms = useWindUniforms();
  const base = color ?? (tall ? "#667a3e" : "#4a6a2e");
  const material = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.7, side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms);
      // Bent in the patch's space, after the blade is placed: its own turn and squash don't skew the wind.
      sh.vertexShader = sh.vertexShader.replace("void main() {", `${GUST_GLSL}\nvarying float vUp;\nvoid main() {`).replace(
        "#include <project_vertex>",
        /* glsl */ `vUp = position.y;
        vec4 mvPosition = instanceMatrix * vec4(transformed, 1.0);
        vec4 gw = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec2 gs = windAt(gw.xz, gw.x * 3.1 + gw.z * 1.7);
        float tall = (instanceMatrix * vec4(0.0, 1.0, 0.0, 0.0)).y;
        float bend = (gs.x * 0.6 + gs.y * 0.3) * tall * position.y * position.y;
        mvPosition.xz += windDir * bend;
        mvPosition.y -= 0.4 * bend * bend / max(tall, 0.01);
        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;`,
      );
      sh.fragmentShader = sh.fragmentShader
        .replace("void main() {", "varying float vUp;\nvoid main() {")
        .replace("#include <color_fragment>", "#include <color_fragment>\n diffuseColor.rgb *= mix(0.28, 1.12, smoothstep(0.0, 1.0, vUp));");
    };
    m.customProgramCacheKey = () => "nyxs-real-grass";
    return m;
  }, [uniforms]);
  useEffect(() => () => material.dispose(), [material]);
  const mesh = useRef<THREE.InstancedMesh>(null);
  const [px, py, pz] = position;
  // A place passes `clear` written inline, a new function every frame: as a dependency it laid out every blade
  // again (and sent them all to the card) at each frame, the editor at 20 frames a second (agloe, 2026-12-09).
  // The lawn follows its code, not its identity; the newest one is read when it is laid out.
  const clearNow = useRef(clear);
  clearNow.current = clear;
  const clearCode = clear ? String(clear) : "";
  useLayoutEffect(() => {
    const im = mesh.current;
    if (!im) return;
    const clear = clearNow.current;
    const green = new THREE.Color(base);
    const dry = new THREE.Color(tall ? "#b4a061" : "#9c9a52");
    const c = new THREE.Color();
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const v = new THREE.Vector3();
    const s = new THREE.Vector3();
    let n = 0;
    const clumps = Math.ceil(count / 9);
    for (let k = 0; k < clumps && n < count; k++) {
      const cx = px + (rnd("cgx", seed, k) - 0.5) * size[0];
      const cz = pz + (rnd("cgz", seed, k) - 0.5) * size[1];
      for (let j = 0; j < 9 && n < count; j++) {
        const x = cx + rnd1("gbx", seed, k, j) * 0.05;
        const z = cz + rnd1("gbz", seed, k, j) * 0.05;
        if (clear?.(x, z)) continue;
        const h = height * (0.55 + 0.9 * rnd("gbh", seed, k, j));
        const w = (tall ? 0.009 : 0.012) + 0.008 * rnd("gbw", seed, k, j);
        e.set(rnd1("gbt", seed, k, j) * 0.35, rnd("gby", seed, k, j) * Math.PI * 2, rnd1("gbz2", seed, k, j) * 0.2);
        m.compose(v.set(x, py, z), q.setFromEuler(e), s.set(w, h, w * 3));
        im.setMatrixAt(n, m);
        const d = rnd("gbd", seed, k, j);
        c.copy(green).lerp(dry, d < (tall ? 0.22 : 0.07) ? 0.55 + 0.4 * rnd("gbd2", seed, k, j) : 0).offsetHSL(rnd1("gbc", seed, k, j) * 0.02, rnd1("gbs", seed, k, j) * 0.06, rnd1("gbl", seed, k, j) * 0.07);
        im.setColorAt(n, c);
        n++;
      }
    }
    im.count = n;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
  }, [count, px, py, pz, size[0], size[1], height, tall, base, seed, clearCode]);
  return <instancedMesh ref={mesh} args={[BLADE, material, count]} layers={NO_INK} frustumCulled={false} receiveShadow />;
};
