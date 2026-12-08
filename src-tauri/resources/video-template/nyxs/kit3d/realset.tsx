// The set pieces of stage.tsx in the kit's "real" look (`<World look="real">`): photographed surfaces
// (colour, relief and roughness, all CC0 from Poly Haven), models made in a 3D program for the things
// a photo can't fake (a barrel, a chair, a rock) and physical materials. Each piece keeps the props and
// the measures of its drawn twin, so a scene changes look without moving anything.
import { useFrame } from "@react-three/fiber";
import React, { useEffect, useMemo } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { rnd, rnd1, type Vec3 } from "./math";
import { DEFAULT_COLOR, type Paint } from "./paint";
import { NO_INK } from "./pipeline";
import { mixHex } from "./light";
import { shade } from "./puppet";
import { metreUV } from "./realhome";
import { at, Halo, useLoaded, type HouseProps, type Place, type RoomProps } from "./stage";
import { useWorld } from "./World";
import { SHUTTER, SHUTTER_GAP, shutterWidths } from "./facade";
import { SEAT } from "./place";
import { kitMedia } from "./library";

const url = (src: string) => (kitMedia(src));

// ---------------------------------------------------------------- photographed surfaces

type Photo = {
  /** Folder in media/ with diff.jpg, nor.jpg and rough.jpg. */
  dir: string;
  /** Metres one copy of the photo covers. */
  metres: number;
  /** Mean colour of the photo: a colour asked of a paintable surface is reached from it. */
  base: string;
  /** The colour is what the scene asks (paint, plaster); the photo gives only its shading. */
  paintable?: boolean;
  /** Only the relief and roughness of the photo; the colour is the scene's. */
  plain?: boolean;
  normal?: number;
  /** The default look when no colour is asked: a photo a little off from the kit's idea of it. */
  tint?: string;
  /** Pile and fibre: the photo's light and dark show through the asked colour, with a fabric's sheen. */
  fabric?: boolean;
  /** Made in code instead of photographed: colour, normal and roughness maps. */
  made?: () => THREE.Texture[];
};

/** The photographed twin of each painted texture. Water has none: it is a moving mirror (see `waterMaterial`). */
export const PHOTOS: Record<Exclude<Paint, "water">, Photo> = {
  grass: { dir: "leafy_grass", metres: 2, base: "#978359", tint: "#a9cf7f" },
  dirt: { dir: "dirt", metres: 2, base: "#63523e", tint: "#c2b3a0" },
  sand: { dir: "sand_01", metres: 1.5, base: "#a5956f" },
  snow: { dir: "snow_02", metres: 2, base: "#a5a5a7", tint: "#f4f7fc" },
  cobble: { dir: "cobblestone_floor_01", metres: 1, base: "#8e826d" },
  brick: { dir: "red_brick", metres: 1.4, base: "#8e6650" },
  stone: { dir: "stone_wall", metres: 2, base: "#a2917a" },
  planks: { dir: "wood_planks", metres: 1.5, base: "#785838" },
  plaster: { dir: "painted_plaster_wall", metres: 2, base: "#b7b4b0", paintable: true, normal: 0.6 },
  // No photo of floor tiles in the library: they are drawn (see `glazedTiles`).
  tiles: { dir: "made:tiles", metres: 1.2, base: "#e6e1d6", paintable: true, made: () => glazedTiles() },
  roof: { dir: "clay_roof_tiles_02", metres: 2.5, base: "#914f2a" },
  carpet: { dir: "dirty_carpet", metres: 0.6, base: "#342e24", paintable: true, plain: true, fabric: true, normal: 1.6, tint: "#5c3a3c" },
  wood: { dir: "oak_veneer_01", metres: 1.83, base: "#a17e57" },
  asphalt: { dir: "asphalt_02", metres: 3, base: "#56544f" },
  leaves: { dir: "forest_leaves_02", metres: 3, base: "#8d703a" },
};

/** A painted surface with no texture asked: the faint relief of a wall's paint. */
const PAINTED: Photo = { dir: "painted_plaster_wall", metres: 2, base: "#b7b4b0", paintable: true, plain: true, normal: 0.35 };
/** Painted wood: boards, doors, shutters, pickets. */
const PAINTED_WOOD: Photo = { dir: "white_planks_clean", metres: 1.8, base: "#b4a69d", paintable: true };

const linear = (hex: string) => new THREE.Color(hex);

/** The multiplier that turns the photo into the asked colour. */
function tintFor(photo: Photo, kind: Paint | null, color?: string) {
  if (!color && photo.paintable && kind) color = photo.tint ?? DEFAULT_COLOR[kind];
  // A dyed fibre never comes out as bright as a painted colour.
  if (color && photo.fabric) color = mixHex(color, "#6f6a66", 0.25);
  if (!color) return linear(photo.tint ?? "#ffffff");
  if (photo.plain) return linear(color);
  const from = linear(photo.paintable || !kind ? photo.base : DEFAULT_COLOR[kind]);
  const to = linear(color);
  const k = (a: number, b: number) => Math.min(2.6, b / Math.max(a, 0.004));
  return new THREE.Color(k(from.r, to.r), k(from.g, to.g), k(from.b, to.b));
}

const textures = new Map<string, Promise<THREE.Texture>>();
export function loadTexture(src: string, color: boolean) {
  const key = `${src}|${color}`;
  let p = textures.get(key);
  if (!p) {
    p = new THREE.TextureLoader().loadAsync(url(src)).then((t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 16;
      if (color) t.colorSpace = THREE.SRGBColorSpace;
      return t;
    });
    textures.set(key, p);
  }
  return p;
}

const photoFiles = (photo: Photo) =>
  photo.dir === "asphalt_02"
    ? ["media/asphalt_02_diff_2k.jpg", "media/asphalt_02_nor_gl_2k.jpg", "media/asphalt_02_rough_2k.jpg"]
    : [`media/${photo.dir}/diff.jpg`, `media/${photo.dir}/nor.jpg`, `media/${photo.dir}/rough.jpg`];

/** The three maps of a photo, holding the render until they arrive. */
function usePhotoMaps(photo: Photo | null) {
  const files = photo && !photo.made ? photoFiles(photo) : null;
  return useLoaded(`photo ${photo?.dir ?? "none"}`, async () =>
    photo?.made ? photo.made() : files ? Promise.all([loadTexture(files[0], true), loadTexture(files[1], false), loadTexture(files[2], false)]) : null,
  );
}

export type PhotoOptions = {
  /** Copies across and up the surface (UVs 0..1); or omit when the geometry's UVs are already in copies. */
  repeat?: readonly [number, number];
  upright?: boolean;
  glow?: number;
  /** Breaks the photo's repeat over a big floor with a slow change of brightness. */
  wide?: boolean;
  roughness?: number;
};

/** Turns a photo into a material: `repeat` copies, the asked colour, relief and roughness. */
function makePhotoMaterial(maps: THREE.Texture[] | null, photo: Photo, kind: Paint | null, color: string | undefined, o: PhotoOptions) {
  const set = (t: THREE.Texture | undefined) => {
    if (!t) return null;
    const u = t.clone();
    u.repeat.set(o.repeat?.[0] ?? 1, o.repeat?.[1] ?? 1);
    if (o.upright) u.rotation = Math.PI / 2;
    u.needsUpdate = true;
    return u;
  };
  const m = new THREE.MeshStandardMaterial({
    map: photo.plain ? null : set(maps?.[0]),
    normalMap: set(maps?.[1]),
    roughnessMap: set(maps?.[2]),
    roughness: o.roughness ?? 1,
    metalness: 0,
    color: tintFor(photo, kind, color),
  });
  m.normalScale.setScalar(photo.normal ?? 1);
  if (photo.fabric && maps) return fabric(m, set(maps[0])!, photo);
  if (o.glow) {
    m.emissive.set(color ?? "#ffffff");
    m.emissiveIntensity = o.glow;
  }
  if (o.wide && m.map) wide(m);
  return m;
}

/** Carpet: the photo's tufts darken and lighten the asked colour, and the pile catches light at a slant. */
function fabric(m: THREE.MeshStandardMaterial, tufts: THREE.Texture, photo: Photo) {
  const f = new THREE.MeshPhysicalMaterial({ color: m.color, normalMap: m.normalMap, normalScale: m.normalScale, roughnessMap: m.roughnessMap, roughness: 1, map: tufts, sheen: 0.6, sheenRoughness: 0.7 });
  f.sheenColor.copy(m.color);
  m.dispose();
  const base = new THREE.Color(photo.base);
  const luma = (base.r + base.g + base.b) / 3;
  f.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      "#include <map_fragment>",
      `vec2 big = vMapUv * 0.11;
      float pick = smoothstep(-0.25, 0.25, sin(big.x * 2.1 + sin(big.y * 1.7)) * sin(big.y * 2.3 + sin(big.x * 1.3)));
      vec4 tuft = mix(texture2D(map, vMapUv), texture2D(map, mat2(0.6, -0.8, 0.8, 0.6) * vMapUv * 0.93 + vec2(0.37, 0.61)), pick);
      float wear = 0.85 + 0.3 * dot(texture2D(map, vMapUv * 0.071 + vec2(0.2, 0.5)).rgb, vec3(0.3333)) / ${luma.toFixed(4)};
      diffuseColor.rgb *= clamp(dot(tuft.rgb, vec3(0.3333)) / ${luma.toFixed(4)}, 0.25, 2.0) * clamp(wear, 0.8, 1.25);`,
    );
  };
  f.customProgramCacheKey = () => "nyxs-fabric";
  return f;
}

/** A second, slow look at the photo darkens and lightens big patches, so a lawn of 400 m doesn't read as a grid. */
function wide(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      "#include <map_fragment>",
      `#include <map_fragment>
      // Patches of the floor take the photo turned and shifted: no copy lines up with the next.
      vec2 big = vMapUv * 0.11;
      float pick = sin(big.x * 2.1 + sin(big.y * 1.7)) * sin(big.y * 2.3 + sin(big.x * 1.3));
      vec2 turned = mat2(0.6, -0.8, 0.8, 0.6) * vMapUv * 0.93 + vec2(0.37, 0.61);
      vec4 other = texture2D(map, turned);
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb / max(sampledDiffuseColor.rgb, vec3(0.001)) * other.rgb, smoothstep(-0.25, 0.25, pick));
      vec3 farA = texture2D(map, vMapUv * 0.083 + vec2(0.31, 0.17)).rgb;
      float patchy = dot(farA, vec3(0.33));
      diffuseColor.rgb *= clamp(0.75 + patchy * 0.6, 0.8, 1.2);`,
    );
  };
  m.customProgramCacheKey = () => "nyxs-wide-photo";
}

/** The photographed material for a painted texture (or a plain painted one with `kind` null). Null until it loads. */
export function usePhotoMaterial(kind: Paint | null, color: string | undefined, o: PhotoOptions = {}) {
  const photo = kind === "water" ? null : kind ? PHOTOS[kind] : PAINTED;
  const maps = usePhotoMaps(photo);
  const m = useMemo(
    () => (kind === "water" ? waterMaterial(color) : photo && maps ? makePhotoMaterial(maps, photo, kind, color, o) : null),
    [maps, kind, color, o.repeat?.[0], o.repeat?.[1], o.upright, o.glow, o.wide, o.roughness],
  );
  useEffect(() => () => m?.dispose(), [m]);
  return m;
}

function usePainted(photo: Photo, color: string | undefined, roughness?: number) {
  const maps = usePhotoMaps(photo);
  const m = useMemo(() => (maps ? makePhotoMaterial(maps, photo, null, color, { roughness }) : null), [maps, photo, color, roughness]);
  useEffect(() => () => m?.dispose(), [m]);
  return m;
}

/** Metres one copy of the photo of `kind` covers. */
export const photoMetres = (kind: Paint | null) => (kind === null ? PAINTED.metres : kind === "water" ? 6 : PHOTOS[kind].metres);

/**
 * Toon's real twin, for a mesh made elsewhere: the photo of `paint` with the drawn texture's `repeat`
 * (copies of `tile` metres, 2 by default) brought to the photo's real size.
 */
export const PhotoToon: React.FC<{ paint: Paint; color?: string; repeat?: readonly [number, number]; upright?: boolean; glow?: number; tile?: number; attach?: string } & Record<string, unknown>> = ({
  paint: kind, color, repeat = [1, 1], upright, glow, tile = 2, attach, ...rest
}) => {
  const k = tile / photoMetres(kind);
  const m = usePhotoMaterial(kind, color, { repeat: [repeat[0] * k, repeat[1] * k], upright, glow });
  return m ? <primitive object={m} attach={attach ?? "material"} {...rest} /> : <meshStandardMaterial attach={attach ?? "material"} color={color ?? DEFAULT_COLOR[kind]} />;
};

let tilesMade: THREE.Texture[] | null = null;
/**
 * Glazed ceramic tiles, 30 cm square, four by four on one copy (1.2 m): each tile a hair off in tone, a grout
 * joint sunk between them, glaze shiny and grout matt. Drawn once.
 */
function glazedTiles() {
  if (tilesMade) return tilesMade;
  const n = 512;
  const count = 4;
  const cell = n / count;
  const joint = 5;
  const height = new Float32Array(n * n);
  const colour = document.createElement("canvas");
  colour.width = colour.height = n;
  const g = colour.getContext("2d")!;
  g.fillStyle = "#a39d93";
  g.fillRect(0, 0, n, n);
  for (let r = 0; r < count; r++)
    for (let k = 0; k < count; k++) {
      const v = rnd1("tile", r, k) * 0.035;
      g.fillStyle = shade("#e6e1d6", v);
      g.fillRect(k * cell + joint / 2, r * cell + joint / 2, cell - joint, cell - joint);
      // A faint cloud in the glaze.
      for (let i = 0; i < 6; i++) {
        g.globalAlpha = 0.04;
        g.fillStyle = i % 2 ? "#ffffff" : "#b8b0a2";
        g.beginPath();
        g.ellipse(k * cell + rnd("tx", r, k, i) * cell, r * cell + rnd("ty", r, k, i) * cell, 10 + 30 * rnd("tr", r, k, i), 8 + 20 * rnd("tq", r, k, i), 0, 0, 7);
        g.fill();
      }
      g.globalAlpha = 1;
    }
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const dx = Math.min(x % cell, cell - (x % cell));
      const dy = Math.min(y % cell, cell - (y % cell));
      const e = Math.min(dx, dy) - joint / 2;
      // Flat glaze, a rounded edge falling into the joint.
      height[y * n + x] = e <= 0 ? 0 : Math.min(1, e / 4) ** 0.5;
    }
  const normal = document.createElement("canvas");
  normal.width = normal.height = n;
  const rough = document.createElement("canvas");
  rough.width = rough.height = n;
  const ni = normal.getContext("2d")!.createImageData(n, n);
  const ri = rough.getContext("2d")!.createImageData(n, n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const hx = height[y * n + ((x + 1) % n)] - height[y * n + ((x - 1 + n) % n)];
      const hy = height[((y + 1) % n) * n + x] - height[((y - 1 + n) % n) * n + x];
      const v = new THREE.Vector3(-hx * 1.5, hy * 1.5, 1).normalize();
      const i = (y * n + x) * 4;
      ni.data[i] = (v.x * 0.5 + 0.5) * 255;
      ni.data[i + 1] = (v.y * 0.5 + 0.5) * 255;
      ni.data[i + 2] = (v.z * 0.5 + 0.5) * 255;
      ni.data[i + 3] = 255;
      ri.data[i] = ri.data[i + 1] = ri.data[i + 2] = height[y * n + x] > 0.5 ? 30 : 235;
      ri.data[i + 3] = 255;
    }
  normal.getContext("2d")!.putImageData(ni, 0, 0);
  rough.getContext("2d")!.putImageData(ri, 0, 0);
  tilesMade = [colour, normal, rough].map((c, i) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 16;
    if (i === 0) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
  return tilesMade;
}

// ---------------------------------------------------------------- water

let waterNormals: THREE.CanvasTexture | null = null;
/** A tileable normal map of small waves, drawn once from a few sums of sines. */
function waterNormalMap() {
  if (waterNormals) return waterNormals;
  const n = 256;
  const h = new Float32Array(n * n);
  const waves = Array.from({ length: 14 }, (_, i) => ({
    kx: Math.round(rnd1("wkx", i) * (2 + i)), ky: Math.round(rnd1("wky", i) * (2 + i)) || 1, a: 1 / (1 + i * 0.5), p: rnd("wp", i) * 6.28,
  }));
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let v = 0;
      for (const w of waves) v += w.a * Math.sin(((w.kx * x + w.ky * y) / n) * Math.PI * 2 + w.p);
      h[y * n + x] = v;
    }
  const c = document.createElement("canvas");
  c.width = c.height = n;
  const g = c.getContext("2d")!;
  const img = g.createImageData(n, n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const dx = h[y * n + ((x + 1) % n)] - h[y * n + ((x - 1 + n) % n)];
      const dy = h[((y + 1) % n) * n + x] - h[((y - 1 + n) % n) * n + x];
      const v = new THREE.Vector3(-dx * 0.9, -dy * 0.9, 1).normalize();
      const i = (y * n + x) * 4;
      img.data[i] = (v.x * 0.5 + 0.5) * 255;
      img.data[i + 1] = (v.y * 0.5 + 0.5) * 255;
      img.data[i + 2] = (v.z * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  waterNormals = new THREE.CanvasTexture(c);
  waterNormals.wrapS = waterNormals.wrapT = THREE.RepeatWrapping;
  return waterNormals;
}

/** Deep water that mirrors the sky: its colour shows straight down, the sky at a slant. */
function waterMaterial(color = "#2f8fc4", repeat: readonly [number, number] = [4, 4]) {
  const nm = waterNormalMap().clone();
  nm.repeat.set(repeat[0], repeat[1]);
  nm.needsUpdate = true;
  const deep = new THREE.Color(mixHex(color, "#0b2530", 0.72));
  return new THREE.MeshPhysicalMaterial({ color: deep, roughness: 0.06, metalness: 0, normalMap: nm, normalScale: new THREE.Vector2(0.35, 0.35), clearcoat: 1, clearcoatRoughness: 0.03, ior: 1.33, specularIntensity: 1, envMapIntensity: 1.2 });
}

/** Water that fades into a bank of wet sand at its edges (`shore`, by default), so it never ends on a straight line. */
export const RealWater: React.FC<Place & { size?: readonly [number, number]; color?: string; speed?: number; shore?: boolean }> = ({ size = [30, 30], color = "#2f8fc4", speed = 1, shore = true, ...place }) => {
  const { frame } = useWorld();
  const m = useMemo(() => waterMaterial(color, [size[0] / 5, size[1] / 5]), [color, size[0], size[1]]);
  // A second, finer layer of waves moving the other way: the surface never repeats as one sheet.
  const fine = useMemo(() => {
    const t = waterNormalMap().clone();
    t.repeat.set(size[0] / 1.7, size[1] / 1.7);
    t.needsUpdate = true;
    return t;
  }, [size[0], size[1]]);
  useEffect(() => () => { m.dispose(); fine.dispose(); }, [m, fine]);
  useEffect(() => {
    m.clearcoatNormalMap = fine;
    m.clearcoatNormalScale = new THREE.Vector2(0.25, 0.25);
    m.needsUpdate = true;
  }, [m, fine]);
  useFrame(() => {
    m.normalMap!.offset.set(frame * 0.0009 * speed, frame * 0.0004 * speed);
    fine.offset.set(-frame * 0.0016 * speed, frame * 0.0011 * speed);
  }, -5);
  const fade = useMemo(() => shoreEdge(size[0], size[1], Math.min(1.4, Math.min(size[0], size[1]) * 0.12), 3), [size[0], size[1]]);
  const bank = useMemo(() => shoreEdge(size[0] + 3, size[1] + 3, 1.6, 7), [size[0], size[1]]);
  useEffect(() => {
    m.alphaMap = fade;
    m.transparent = true;
    m.depthWrite = false;
    m.needsUpdate = true;
  }, [m, fade]);
  return (
    <group {...at(place)}>
      {shore ? <PhotoPlane kind="sand" color="#a08a66" size={[size[0] + 3, size[1] + 3]} metres={photoMetres("sand")} y={0.02} edge={bank} /> : null}
      <mesh rotation-x={-Math.PI / 2} position-y={0.03} receiveShadow material={m} renderOrder={2}>
        <planeGeometry args={[size[0], size[1]]} />
      </mesh>
    </group>
  );
};

const shores = new Map<string, THREE.CanvasTexture>();
/** Alpha for a pond: solid inside, fading out over `fray` metres along a wandering edge, its corners rounded. */
function shoreEdge(w: number, l: number, fray: number, seed: number) {
  const key = `${w.toFixed(1)}|${l.toFixed(1)}|${fray.toFixed(2)}|${seed}`;
  let t = shores.get(key);
  if (t) return t;
  const n = 512;
  const c = document.createElement("canvas");
  c.width = c.height = n;
  const g = c.getContext("2d")!;
  const img = g.createImageData(n, n);
  const corner = Math.min(w, l) * 0.3;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const px = ((x + 0.5) / n - 0.5) * w;
      const pz = ((y + 0.5) / n - 0.5) * l;
      // Distance inside a rounded rectangle, in metres.
      const qx = Math.abs(px) - (w / 2 - corner);
      const qz = Math.abs(pz) - (l / 2 - corner);
      const inside = corner - (Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0));
      const wob = 0.5 * Math.sin(px * 0.7 + seed) + 0.35 * Math.sin(pz * 0.9 - seed * 2) + 0.25 * Math.sin((px + pz) * 2.1 + seed);
      const k = Math.min(1, Math.max(0, (inside - fray * 0.6 * (1 + wob)) / fray + 0.5));
      const i = (y * n + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255 * k * k * (3 - 2 * k);
      img.data[i + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  t = new THREE.CanvasTexture(c);
  shores.set(key, t);
  return t;
}

// ---------------------------------------------------------------- simple shapes

type Shape = Place & { color?: string; paint?: Paint; glow?: number; tile?: number; noShadow?: boolean };
const shadows = (p: { noShadow?: boolean }) => ({ castShadow: !p.noShadow, receiveShadow: !p.noShadow });

/** A box with softened edges whose texture keeps its real size on every face. */
export const RealBlock: React.FC<Shape & { size?: Vec3; roughness?: number }> = ({ size = [1, 1, 1], color, paint: kind, glow, noShadow, roughness, ...place }) => {
  const [w, h, d] = size;
  const m = usePhotoMaterial(kind ?? null, color ?? (kind ? undefined : "#d9c9b0"), { glow, roughness: roughness ?? (kind ? 1 : 0.7) });
  const g = useMemo(() => {
    const r = Math.min(0.012, Math.min(w, h, d) * 0.12);
    const b = r > 0.002 ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d);
    b.translate(0, h / 2, 0);
    return metreUV(b, photoMetres(kind ?? null), undefined, kind === "planks" || kind === "wood");
  }, [w, h, d, kind]);
  useEffect(() => () => g.dispose(), [g]);
  return m ? (
    <group {...at(place)}>
      <mesh geometry={g} material={m} {...shadows({ noShadow })} />
    </group>
  ) : null;
};

/** Weathered timber, the grain running up: a post that was never painted. */
const TIMBER: Photo = { dir: "rough_wood", metres: 0.6, base: "#8b8172", tint: "#c9b79c" };

/** A sawn timber post, grey with weather, its top cut to a blunt point and worn round. */
const WoodenPost: React.FC<Shape & { radius?: number; topRadius?: number; height?: number }> = ({ radius = 0.1, topRadius = radius, height = 1, noShadow, ...place }) => {
  const maps = usePhotoMaps(TIMBER);
  const m = useMemo(() => (maps ? makePhotoMaterial(maps, TIMBER, null, undefined, { repeat: [1, height / TIMBER.metres] }) : null), [maps, height]);
  const end = useMemo(() => (maps ? makePhotoMaterial(maps, TIMBER, null, "#7d7466", { repeat: [1, 0.3] }) : null), [maps]);
  useEffect(() => () => { m?.dispose(); end?.dispose(); }, [m, end]);
  const cap = Math.min(topRadius * 0.9, height * 0.2);
  return m && end ? (
    <group {...at(place)}>
      <mesh position-y={(height - cap) / 2} material={m} {...shadows({ noShadow })}>
        <cylinderGeometry args={[topRadius, radius, height - cap, 9]} />
      </mesh>
      <mesh position-y={height - cap / 2} material={end} {...shadows({ noShadow })}>
        <cylinderGeometry args={[topRadius * 0.35, topRadius, cap, 9]} />
      </mesh>
      <Contact size={[radius * 5, radius * 5]} strength={0.45} />
    </group>
  ) : null;
};

/** A cylinder or cone; asked a colour, painted metal; with neither colour nor texture, a weathered wooden post. */
export const RealPost: React.FC<Shape & { radius?: number; topRadius?: number; height?: number; sides?: number }> = (p) =>
  !p.paint && !p.color ? <WoodenPost {...p} /> : <ShapedPost {...p} />;

const ShapedPost: React.FC<Shape & { radius?: number; topRadius?: number; height?: number; sides?: number }> = ({
  radius = 0.1, topRadius = radius, height = 1, sides = 20, color, paint: kind, glow, noShadow, ...place
}) => {
  const metres = photoMetres(kind ?? null);
  const m = usePhotoMaterial(kind ?? null, color ?? (kind ? undefined : "#d9c9b0"), {
    repeat: [Math.max(1, Math.round((radius * 6.28) / metres)), height / metres], glow, roughness: kind ? 1 : 0.45, upright: kind === "wood" || kind === "planks",
  });
  return m ? (
    <group {...at(place)}>
      <mesh position-y={height / 2} material={m} {...shadows({ noShadow })}>
        <cylinderGeometry args={[topRadius, radius, height, Math.max(sides, 24)]} />
      </mesh>
    </group>
  ) : null;
};

/** A rubber ball with a fine grain and a soft sheen; with `paint`, a ball of that stuff. */
export const RealBall: React.FC<Shape & { radius?: number }> = ({ radius = 0.5, color = "#e2533f", paint: kind, glow, noShadow, ...place }) => {
  const grain = usePhotoMaps(PAINTED);
  const photo = usePhotoMaterial(kind ?? null, color, { repeat: [(radius * 6.28) / photoMetres(kind ?? null), (radius * 3.14) / photoMetres(kind ?? null)], glow });
  const rubber = useMemo(() => {
    if (!grain) return null;
    const n = grain[1].clone();
    n.repeat.set(radius * 9, radius * 4.5);
    n.needsUpdate = true;
    const m = new THREE.MeshPhysicalMaterial({ color, roughness: 0.55, normalMap: n, normalScale: new THREE.Vector2(0.6, 0.6), clearcoat: 0.35, clearcoatRoughness: 0.35, sheen: 0.2, sheenRoughness: 0.6 });
    if (glow) {
      m.emissive.set(color);
      m.emissiveIntensity = glow;
    }
    return m;
  }, [grain, color, radius, glow]);
  useEffect(() => () => rubber?.dispose(), [rubber]);
  const m = kind ? photo : rubber;
  return m ? (
    <group {...at(place)}>
      <mesh position-y={radius} material={m} {...shadows({ noShadow })}>
        <sphereGeometry args={[radius, 64, 48]} />
      </mesh>
    </group>
  ) : null;
};

/** The floor of the world: a photographed ground that doesn't show its repeat. */
export const RealGround: React.FC<{ paint?: Paint; color?: string; size?: number; tile?: number; y?: number }> = ({ paint: kind = "grass", color, size = 400, y = 0 }) => {
  if (kind === "water") return <RealWater size={[size, size]} color={color} position={[0, y - 0.03, 0]} shore={false} />;
  const metres = photoMetres(kind);
  return <PhotoPlane kind={kind} color={color} size={[size, size]} metres={metres} y={y} wide />;
};

const PhotoPlane: React.FC<{ kind: Paint; color?: string; size: readonly [number, number]; metres: number; y: number; wide?: boolean; edge?: THREE.Texture | null }> = ({ kind, color, size, metres, y, wide: isWide, edge }) => {
  const m = usePhotoMaterial(kind, color, { repeat: [size[0] / metres, size[1] / metres], wide: isWide });
  const mat = useMemo(() => {
    if (!m) return null;
    if (!edge) return m;
    const c = m.clone();
    c.onBeforeCompile = m.onBeforeCompile;
    c.alphaMap = edge;
    c.transparent = true;
    c.depthWrite = false;
    c.polygonOffset = true;
    c.polygonOffsetFactor = -1;
    c.polygonOffsetUnits = -1;
    return c;
  }, [m, edge]);
  useEffect(() => () => { if (mat && mat !== m) mat.dispose(); }, [mat, m]);
  return mat ? (
    <mesh rotation-x={-Math.PI / 2} position-y={y} receiveShadow material={mat} renderOrder={edge ? 1 : 0}>
      <planeGeometry args={[size[0], size[1]]} />
    </mesh>
  ) : null;
};

const edges = new Map<string, THREE.CanvasTexture>();
/** The ragged sides of a trodden path: opaque in the middle, frayed into the ground at both edges. */
function frayedEdge(width: number, length: number) {
  const key = `${width.toFixed(2)}|${length.toFixed(1)}`;
  let t = edges.get(key);
  if (t) return t;
  const W = 128;
  const H = 1024;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  const img = g.createImageData(W, H);
  const fray = Math.min(0.35, 0.28 / width);
  for (let y = 0; y < H; y++) {
    const s = (y / H) * length;
    const wob = (k: number) => 0.5 * Math.sin(s * 1.3 + k) + 0.3 * Math.sin(s * 3.7 + k * 2) + 0.2 * Math.sin(s * 9.1 + k * 3);
    const l = fray * (0.9 + 0.7 * wob(1));
    const r = fray * (0.9 + 0.7 * wob(4));
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W;
      const grit = rnd("fe", x, y) * 0.35;
      const a = Math.min(1, Math.max(0, Math.min(u / l, (1 - u) / r) - grit + 0.15));
      const i = (y * W + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = a * 255;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  t = new THREE.CanvasTexture(c);
  edges.set(key, t);
  return t;
}

const SOFT: Paint[] = ["dirt", "sand", "snow", "leaves", "grass"];

/** A flat strip on the ground; a path of earth, sand or snow frays into what is around it. */
export const RealStrip: React.FC<Place & { size?: readonly [number, number]; paint?: Paint; color?: string; tile?: number }> = ({ size = [3, 30], paint: kind = "dirt", color, ...place }) => {
  const edge = useMemo(() => (SOFT.includes(kind) ? frayedEdge(size[0], size[1]) : null), [kind, size[0], size[1]]);
  return (
    <group {...at(place)}>
      {kind === "water" ? (
        <RealWater size={size} color={color} shore={false} />
      ) : (
        <PhotoPlane kind={kind} color={color} size={size} metres={photoMetres(kind)} y={0.015} edge={edge} />
      )}
    </group>
  );
};

// ---------------------------------------------------------------- models

const models = new Map<string, Promise<THREE.Group>>();
function loadModel(src: string) {
  let p = models.get(src);
  if (!p) {
    p = new GLTFLoader().loadAsync(url(src)).then((g) => g.scene);
    models.set(src, p);
  }
  return p;
}

/** A model from media/<name>/<name>.gltf, stood on the ground and centred, measures taken from its box. */
function useFitted(name: string, fit: (size: THREE.Vector3, model: THREE.Object3D) => THREE.Vector3, o: { front?: number; tint?: string; deps?: unknown[] } = {}) {
  const src = `media/${name}/${name}.gltf`;
  const original = useLoaded(src, () => loadModel(src));
  return useMemo(() => {
    if (!original) return null;
    const m = original.clone(true);
    m.traverse((x) => {
      const mesh = x as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (o.tint) {
        const c = (mesh.material as THREE.MeshStandardMaterial).clone();
        c.color.multiply(new THREE.Color(o.tint));
        mesh.material = c;
      }
    });
    m.rotation.y = ((o.front ?? 0) * Math.PI) / 180;
    m.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(m);
    const size = box.getSize(new THREE.Vector3());
    const holder = new THREE.Group();
    const inner = new THREE.Group();
    inner.add(m);
    m.position.set(-(box.min.x + size.x / 2), -box.min.y, -(box.min.z + size.z / 2));
    holder.add(inner);
    inner.scale.copy(fit(size, inner));
    return holder;
  }, [original, o.front, o.tint, ...(o.deps ?? [])]);
}

let blob: THREE.CanvasTexture | null = null;
function blobTexture() {
  if (blob) return blob;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(64, 64, 6, 64, 64, 64);
  r.addColorStop(0, "rgba(0,0,0,1)");
  r.addColorStop(0.55, "rgba(0,0,0,0.7)");
  r.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  blob = new THREE.CanvasTexture(c);
  return blob;
}

/** The dark on the ground right under a thing, where no sky reaches. */
export const Contact: React.FC<{ size: readonly [number, number]; strength?: number }> = ({ size, strength = 0.6 }) => (
  <mesh rotation-x={-Math.PI / 2} position-y={0.02} renderOrder={2} layers={NO_INK}>
    <planeGeometry args={[size[0], size[1]]} />
    <meshBasicMaterial map={blobTexture()} color="#000000" transparent opacity={strength} depthWrite={false} polygonOffset polygonOffsetFactor={-4} polygonOffsetUnits={-4} />
  </mesh>
);

const uniform = (k: number) => new THREE.Vector3(k, k, k);

export const RealBarrel: React.FC<Place & { height?: number; color?: string }> = ({ height = 1, color, ...place }) => {
  const model = useFitted("wine_barrel_01", (s) => uniform(height / s.y), { tint: color && color !== "#a5673a" ? tintFor(PHOTOS.planks, "planks", color).getHexString().replace(/^/, "#") : undefined, deps: [height] });
  return model ? (
    <group {...at(place)}>
      <primitive object={model} />
      <Contact size={[height * 0.95, height * 0.95]} />
    </group>
  ) : null;
};

/** A crate of sawn boards inside a frame of stouter battens, the way it's nailed together. */
export const RealCrate: React.FC<Place & { size?: number; color?: string }> = ({ size = 0.8, color = "#b98048", ...place }) => {
  const boards = usePhotoMaterial("planks", color);
  const battens = usePhotoMaterial("planks", shade(color, -0.12));
  const b = size * 0.12;
  if (!boards || !battens) return null;
  const m = photoMetres("planks");
  return (
    <group {...at(place)}>
      <Piece p={[0, b * 0.2, 0]} size={[size * 0.94, size * 0.94, size * 0.94]} m={boards} tile={m} across />
      {[-1, 1].flatMap((x) => [-1, 1].map((z) => <Piece key={`${x}${z}`} p={[x * (size / 2 - b / 2), 0, z * (size / 2 - b / 2)]} size={[b, size, b]} m={battens} tile={m} />))}
      {[0, size - b].flatMap((y) => [-1, 1].flatMap((k) => [
        <Piece key={`x${y}${k}`} p={[0, y, k * (size / 2 - b / 2)]} size={[size, b, b]} m={battens} tile={m} across />,
        <Piece key={`z${y}${k}`} p={[k * (size / 2 - b / 2), y, 0]} size={[b, b, size]} m={battens} tile={m} across />,
      ]))}
      <Contact size={[size * 1.25, size * 1.25]} />
    </group>
  );
};

/** The table model stretched to the asked [width, height, depth]: its top is at `height`, where things are put. */
export const RealTable: React.FC<Place & { size?: Vec3; color?: string }> = ({ size = [1.8, 0.8, 1], color, ...place }) => {
  const [w, h, d] = size;
  const model = useFitted("WoodenTable_01", (s) => new THREE.Vector3(w / s.x, h / s.y, d / s.z), { tint: color && color !== "#9a6236" ? tintFor(PHOTOS.wood, "wood", color).getHexString().replace(/^/, "#") : undefined, deps: [w, h, d] });
  return model ? (
    <group {...at(place)}>
      <primitive object={model} />
      <Contact size={[w * 1.1, d * 1.15]} strength={0.45} />
    </group>
  ) : null;
};

const down = new THREE.Raycaster();
/** Height of the seat's top in the model, felt by a ray falling a little in front of the middle. */
function seatTop(model: THREE.Object3D, size: THREE.Vector3) {
  model.updateMatrixWorld(true);
  down.set(new THREE.Vector3(0, size.y * 2, size.z * 0.12), new THREE.Vector3(0, -1, 0));
  const hit = down.intersectObject(model, true)[0];
  return hit ? hit.point.y : size.y * 0.45;
}

/** A painted wooden kitchen chair, sized so its seat's top is at `seat`: where the kit sits people. */
export const RealChair: React.FC<Place & { color?: string; seat?: number }> = ({ color, seat = SEAT, ...place }) => {
  // A chair painted white in its photo: the asked colour is its paint.
  const model = useFitted("painted_wooden_chair_01", (s, inner) => uniform(seat / seatTop(inner, s)), { tint: color ?? "#9a6236", deps: [seat] });
  return model ? (
    <group {...at(place)}>
      <primitive object={model} />
      <Contact size={[0.6, 0.6]} strength={0.4} />
    </group>
  ) : null;
};

const ROCKS = ["boulder_01", "namaqualand_boulder_02", "rock_07", "rock_09", "stone_01"];

/** A scanned rock; `seed` picks which and turns it. `size` is its longest side. */
export const RealRock: React.FC<Place & { size?: number; color?: string; seed?: number }> = ({ size = 0.6, color, seed = 1, ...place }) => {
  const name = ROCKS[Math.abs(Math.round(seed) - 1) % ROCKS.length];
  // The drawn rock is about 1.5 sizes across: the scanned one is made as big.
  const model = useFitted(name, (s) => uniform((size * 1.5) / Math.max(s.x, s.z)), { front: rnd("rockturn", seed) * 360, tint: color && color !== "#9a95a0" ? tintFor({ dir: "", metres: 1, base: "#9a95a0" }, null, color).getHexString().replace(/^/, "#") : undefined, deps: [size] });
  return model ? (
    <group {...at(place)}>
      <group position-y={-size * 0.05}>
        <primitive object={model} />
      </group>
      <Contact size={[size * 1.7, size * 1.7]} strength={0.5} />
    </group>
  ) : null;
};

/** A cast-iron street lamp; at night its glass lights, it throws light and glows. */
export const RealLamp: React.FC<Place & { height?: number; color?: string; light?: string; reach?: number }> = ({ height = 3.2, light: tone = "#ffc870", reach = 9, ...place }) => {
  const { light } = useWorld();
  const on = light.lamps;
  const model = useFitted("street_lamp_01", (s) => uniform((height + 0.64) / s.y), { deps: [height] });
  useEffect(() => {
    model?.traverse((x) => {
      const mesh = x as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (!/glass|bulb/.test(mat.name)) return;
      if (!mesh.userData.own) {
        mesh.material = mat.clone();
        mesh.userData.own = true;
        mesh.castShadow = false;
      }
      const own = mesh.material as THREE.MeshStandardMaterial;
      own.emissive.set(tone);
      own.emissiveIntensity = on * (/bulb/.test(mat.name) ? 6 : 2.2);
    });
  }, [model, on, tone]);
  return model ? (
    <group {...at(place)}>
      <primitive object={model} />
      <Contact size={[0.7, 0.7]} strength={0.5} />
      {on > 0.02 ? (
        <>
          <pointLight position={[0, height + 0.1, 0.3]} color={tone} intensity={on * 9} distance={reach} decay={1.5} />
          <Halo position={[0, height + 0.25, 0]} color={tone} size={1.4} strength={on * 0.6} />
        </>
      ) : null}
    </group>
  ) : null;
};

// ---------------------------------------------------------------- built pieces

/** A box at `p` (its bottom centre) with metre UVs, for the built pieces. */
const Piece: React.FC<{ p: readonly [number, number, number]; size: readonly [number, number, number]; m: THREE.Material | null; tile?: number; rot?: readonly [number, number, number]; shadow?: boolean; across?: boolean; round?: number }> = ({
  p, size, m, tile = 2, rot = [0, 0, 0], shadow = true, across = false, round = 0.008,
}) => {
  const g = useMemo(() => {
    const r = Math.min(round, Math.min(...size) * 0.2);
    const b = r > 0.002 ? new RoundedBoxGeometry(size[0], size[1], size[2], 2, r) : new THREE.BoxGeometry(size[0], size[1], size[2]);
    b.translate(0, size[1] / 2, 0);
    return metreUV(b, tile, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)), across);
  }, [size[0], size[1], size[2], tile, rot[0], rot[1], rot[2], across, round]);
  useEffect(() => () => g.dispose(), [g]);
  return m ? <mesh geometry={g} material={m} position={p as [number, number, number]} rotation={rot as [number, number, number]} castShadow={shadow} receiveShadow /> : null;
};

/** A white picket fence of painted boards with pointed tops, on two rails and stouter posts. */
export const RealFence: React.FC<Place & { length?: number; height?: number; color?: string }> = ({ length = 6, height = 0.9, color = "#f4ead6", ...place }) => {
  const wood = usePainted(PAINTED_WOOD, color, 0.8);
  const rail = usePainted(PAINTED_WOOD, shade(color, -0.06), 0.8);
  const picket = useMemo(() => {
    const s = new THREE.Shape();
    const w = 0.085;
    s.moveTo(-w, 0);
    s.lineTo(w, 0);
    s.lineTo(w, height - 0.1);
    s.lineTo(0, height);
    s.lineTo(-w, height - 0.1);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.022, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 1 });
    return metreUV(g, PAINTED_WOOD.metres, undefined, true);
  }, [height]);
  useEffect(() => () => picket.dispose(), [picket]);
  const n = Math.max(2, Math.round(length / 0.21));
  const posts = Math.max(1, Math.round(length / 2.2));
  return wood && rail ? (
    <group {...at(place)}>
      {[0.25, 0.7].map((k) => <Piece key={k} p={[0, height * k, -0.01]} size={[length, 0.085, 0.04]} m={rail} tile={PAINTED_WOOD.metres} across />)}
      {Array.from({ length: posts + 1 }, (_, i) => (
        <Piece key={`p${i}`} p={[-length / 2 + (length * i) / posts, 0, -0.06]} size={[0.09, height * 0.95, 0.09]} m={rail} tile={PAINTED_WOOD.metres} />
      ))}
      {Array.from({ length: n + 1 }, (_, i) => {
        const k = 1 + 0.025 * rnd1("pk", i);
        return <mesh key={i} geometry={picket} material={wood} position={[-length / 2 + (length * i) / n, 0, 0.012]} scale={[1, k, 1]} rotation-z={0.012 * rnd1("pt", i)} castShadow receiveShadow />;
      })}
      <Contact size={[length + 0.3, 0.35]} strength={0.3} />
    </group>
  ) : null;
};

/** A board with words, painted on wood, on a wooden post. */
export const RealSign: React.FC<Place & { text: string; width?: number; color?: string; ink?: string; fontFamily?: string; fontWeight?: number; post?: boolean; height?: number }> = ({
  text, width = 1.8, color = "#f6e2b0", ink = "#3a2030", fontFamily = "system-ui, sans-serif", fontWeight = 800, post = true, height = 1.3, ...place
}) => {
  const lines = text.split("\n");
  const boardH = width * (0.22 + 0.24 * lines.length);
  const ready = useLoaded(`font ${fontFamily}`, async () => {
    await document.fonts.load(`${fontWeight} 40px ${fontFamily}`).catch(() => undefined);
    await document.fonts.ready;
    return true;
  });
  const maps = usePhotoMaps(PAINTED_WOOD);
  const oak = usePhotoMaterial("wood", "#8a6440", { repeat: [1, 1] });
  const face = useMemo(() => {
    if (!maps) return null;
    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = Math.round((1024 * boardH) / width);
    const g = c.getContext("2d")!;
    g.fillStyle = color;
    g.fillRect(0, 0, c.width, c.height);
    // A little wear: the paint is lighter where the sun took it.
    for (let i = 0; i < 40; i++) {
      g.globalAlpha = 0.05;
      g.fillStyle = i % 2 ? "#ffffff" : "#000000";
      g.beginPath();
      g.ellipse(rnd("sw", i) * c.width, rnd("sh", i) * c.height, 40 + 120 * rnd("sr", i), 20 + 50 * rnd("sq", i), 0, 0, 7);
      g.fill();
    }
    g.globalAlpha = 1;
    g.strokeStyle = shade(ink, 0.2);
    g.lineWidth = 12;
    g.strokeRect(30, 30, c.width - 60, c.height - 60);
    g.fillStyle = ink;
    g.textAlign = "center";
    g.textBaseline = "middle";
    const lh = (c.height - 90) / lines.length;
    let px = lh * 0.86;
    g.font = `${fontWeight} ${px}px ${fontFamily}`;
    const widest = Math.max(...lines.map((l) => g.measureText(l).width), 1);
    px = Math.min(px, (px * (c.width - 130)) / widest);
    g.font = `${fontWeight} ${px}px ${fontFamily}`;
    lines.forEach((l, i) => g.fillText(l, c.width / 2, 45 + lh * (i + 0.53)));
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    const n = maps[1].clone();
    n.repeat.set(width / PAINTED_WOOD.metres, boardH / PAINTED_WOOD.metres);
    n.rotation = Math.PI / 2;
    n.needsUpdate = true;
    return new THREE.MeshStandardMaterial({ map: t, normalMap: n, roughness: 0.75 });
  }, [maps, text, color, ink, fontFamily, fontWeight, boardH, width, ready]);
  const edge = usePainted(PAINTED_WOOD, shade(color, -0.25), 0.8);
  useEffect(() => () => { face?.map?.dispose(); face?.dispose(); }, [face]);
  const y = post ? height : 0;
  const box = useMemo(() => metreUV(new THREE.BoxGeometry(width, boardH, 0.05), PAINTED_WOOD.metres, undefined, true), [width, boardH]);
  useEffect(() => () => box.dispose(), [box]);
  if (!face || !edge || !oak) return null;
  return (
    <group {...at(place)}>
      {post ? (
        <>
          <Piece p={[0, 0, -0.075]} size={[0.1, height + boardH * 0.75, 0.1]} m={oak} tile={1} />
          <Contact size={[0.45, 0.45]} strength={0.45} />
        </>
      ) : null}
      <mesh geometry={box} position={[0, y + boardH / 2, 0]} castShadow receiveShadow material={edge} />
      <mesh position={[0, y + boardH / 2, 0.0255]} material={face} receiveShadow>
        <planeGeometry args={[width - 0.01, boardH - 0.01]} />
      </mesh>
    </group>
  );
};

/** A window with glass that lights up at night, a sill, painted frame and wooden shutters. */
const RealPane: React.FC<{ position: Vec3; size: readonly [number, number]; frame: THREE.Material; sill: THREE.Material; shutters?: THREE.Material | null; widths?: readonly [number, number]; lit: boolean; glass: THREE.MeshPhysicalMaterial; litGlass: THREE.MeshStandardMaterial }> = ({
  position, size, frame, sill, shutters, widths = [SHUTTER, SHUTTER], lit, glass, litGlass,
}) => {
  const [w, h] = size;
  return (
    <group position={position as [number, number, number]}>
      <Piece p={[0, -h / 2 - 0.1, 0]} size={[w + 0.2, h + 0.2, 0.08]} m={frame} tile={1.8} />
      <Piece p={[0, -h / 2, 0.05]} size={[w, h, 0.02]} m={lit ? litGlass : glass} shadow={false} round={0} />
      <Piece p={[0, -h / 2, 0.07]} size={[0.05, h, 0.03]} m={frame} tile={1.8} />
      <Piece p={[0, -0.025, 0.07]} size={[w, 0.05, 0.03]} m={frame} tile={1.8} />
      <Piece p={[0, -h / 2 - 0.17, 0.08]} size={[w + 0.34, 0.07, 0.24]} m={sill} tile={1} />
      {shutters
        ? ([-1, 1] as const).map((k, i) => {
            const sw = widths[i];
            return sw > 0 ? (
              <group key={k} position={[k * (w / 2 + SHUTTER_GAP + sw / 2), -h / 2 - 0.05, 0.04]}>
                <Piece p={[0, 0, 0]} size={[sw, h + 0.1, 0.04]} m={shutters} tile={1.8} across />
                {Array.from({ length: 8 }, (_, j) => <Piece key={j} p={[0, 0.08 + j * ((h - 0.06) / 8), 0.025]} size={[sw - 0.06, 0.025, 0.02]} m={shutters} tile={1.8} round={0.004} />)}
              </group>
            ) : null;
          })
        : null}
    </group>
  );
};

/** A gabled house in real materials: stone base, plaster or brick walls, clay tiles, glass windows. */
export const RealHouse: React.FC<HouseProps> = ({
  size = [5, 3.6, 5], wall = "#f2dcae", wallPaint = "plaster", roof = "#c2523c", door = "#3f6f8f", trim = "#fff3dc", shutters = "#4f8a7a", chimney = true, floors = 1, ...place
}) => {
  const { light } = useWorld();
  const [w, h, d] = size;
  const rise = w * 0.42;
  const over = 0.45;
  const slope = Math.hypot(w / 2 + over, rise * ((w / 2 + over) / (w / 2)));
  const angle = Math.atan2(rise, w / 2);
  const wallKind = wallPaint === "water" ? "plaster" : wallPaint;
  const walls = usePhotoMaterial(wallKind, wall);
  const roofM = usePhotoMaterial("roof", roof, { upright: true });
  const base = usePhotoMaterial("stone", "#a39c98");
  const brick = usePhotoMaterial("brick", "#b0553f");
  const trimM = usePainted(PAINTED_WOOD, trim, 0.6);
  const doorM = usePainted(PAINTED_WOOD, door, 0.5);
  const shutterM = usePainted(PAINTED_WOOD, shutters, 0.6);
  const step = usePhotoMaterial(null, "#b3aca6", { roughness: 0.9 });
  const glassy = useMemo(
    () => ({
      glass: new THREE.MeshPhysicalMaterial({ color: "#1d2834", roughness: 0.04, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.02 }),
      lit: new THREE.MeshStandardMaterial({ color: "#3a3020", emissive: "#ffcf7a", emissiveIntensity: 0, roughness: 0.1 }),
      brass: new THREE.MeshStandardMaterial({ color: "#c9a14a", metalness: 1, roughness: 0.3 }),
    }),
    [],
  );
  glassy.lit.emissiveIntensity = light.lamps * 1.6;
  useEffect(() => () => Object.values(glassy).forEach((m) => m.dispose()), [glassy]);
  const shell = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, 0);
    s.lineTo(w / 2, 0);
    s.lineTo(w / 2, h);
    s.lineTo(0, h + rise);
    s.lineTo(-w / 2, h);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false });
    g.translate(0, 0, -d / 2);
    return metreUV(g, photoMetres(wallKind));
  }, [w, h, rise, d, wallKind]);
  useEffect(() => () => shell.dispose(), [shell]);
  const fh = h / floors;
  const cols = w > 4 ? [-1, 1] : [-1];
  if (!walls || !roofM || !base || !brick || !trimM || !doorM || !shutterM || !step) return null;
  const pane = (key: string, p: Vec3, sz: readonly [number, number], lit: boolean, widths?: readonly [number, number], withShutters = true) => (
    <RealPane key={key} position={p} size={sz} frame={trimM} sill={step} shutters={withShutters ? shutterM : null} widths={widths} lit={lit && light.lamps > 0.02} glass={glassy.glass} litGlass={glassy.lit} />
  );
  return (
    <group {...at(place)}>
      <Piece p={[0, 0, 0]} size={[w + 0.14, 0.45, d + 0.14]} m={base} tile={photoMetres("stone")} />
      <mesh geometry={shell} material={walls} castShadow receiveShadow />
      {[-1, 1].map((k) => (
        <group key={k} position={[0, h + rise + 0.06, 0]} rotation-z={-k * angle}>
          <Piece p={[(k * slope) / 2, -0.09, 0]} size={[slope, 0.14, d + over * 2]} m={roofM} tile={photoMetres("roof")} round={0.02} />
          <Piece p={[k * slope, -0.16, 0]} size={[0.05, 0.2, d + over * 2]} m={trimM} tile={1.8} />
        </group>
      ))}
      <Piece p={[0, h + rise + 0.04, 0]} size={[0.24, 0.12, d + over * 2 + 0.02]} m={roofM} tile={photoMetres("roof")} round={0.05} />
      {chimney ? (
        <>
          <Piece p={[w * 0.26, h + rise * 0.3, -d * 0.2]} size={[0.7, rise * 0.95, 0.7]} m={brick} tile={photoMetres("brick")} />
          <Piece p={[w * 0.26, h + rise * 1.25, -d * 0.2]} size={[0.82, 0.1, 0.82]} m={step} tile={1} />
        </>
      ) : null}
      <group position={[0, 0, d / 2]}>
        <Piece p={[0, -0.02, 0.03]} size={[1.28, 2.2, 0.1]} m={trimM} tile={1.8} />
        <Piece p={[0, -0.02, 0.08]} size={[1.02, 2.06, 0.06]} m={doorM} tile={1.8} across />
        {[0.35, 1.2].flatMap((y) => [-1, 1].map((k) => <Piece key={`${y}${k}`} p={[k * 0.22, y, 0.115]} size={[0.32, 0.65, 0.02]} m={doorM} tile={1.8} />))}
        <mesh position={[0.36, 1.0, 0.16]} material={glassy.brass}><sphereGeometry args={[0.045, 16, 12]} /></mesh>
        <Piece p={[0, 0, 0.32]} size={[1.7, 0.16, 0.62]} m={step} tile={1} />
        {Array.from({ length: floors }, (_, i) => {
          const ks = i === 0 ? cols : [...cols, 0];
          const widths = shutterWidths([...ks.map((k) => ({ x: k * w * 0.32, half: 0.39 })), ...(i === 0 ? [{ x: 0, half: 0.64, shutters: false }] : [])], w / 2);
          return ks.map((k, j) => pane(`${i}${k}`, [k * w * 0.32, fh * i + Math.max(1.5, fh * 0.55), 0], [0.78, 1.0], rnd("lit", i, k, w) > 0.2, widths[j]));
        })}
        {floors === 1 ? pane("attic", [0, h + rise * 0.34, 0], [0.6, 0.6], true, undefined, false) : null}
      </group>
      <Contact size={[w + 1.4, d + 1.4]} strength={0.35} />
    </group>
  );
};

/** An open room in real materials: its floor, walls and skirting, and glass in its window. */
export const RealRoom: React.FC<RoomProps & { children?: React.ReactNode }> = ({ size = [8, 4.4, 7], wall = "#e9b98a", wallPaint = "plaster", floor = "planks", floorColor, window: win = true, ceiling = true, lamp = true, ...place }) => {
  const { light } = useWorld();
  const [w, h, d] = size;
  const t = 0.2;
  const ww = d * 0.34;
  const wh = h * 0.42;
  const wy = h * 0.34;
  const wallKind = wallPaint === "water" ? "plaster" : wallPaint;
  const glass = useMemo(() => new THREE.MeshPhysicalMaterial({ color: "#ffffff", roughness: 0.02, transmission: 1, thickness: 0.01, ior: 1.5, transparent: true, opacity: 0.25 }), []);
  useEffect(() => () => glass.dispose(), [glass]);
  const floorKind = floor === "planks" ? "wood" : floor;
  return (
    <group {...at(place)}>
      <PhotoPlane kind={floorKind} color={floor === "planks" ? floorColor ?? "#8f5b34" : floorColor} size={[w, d]} metres={photoMetres(floorKind)} y={0.012} />
      <RealBlock position={[0, 0, -d / 2 - t / 2]} size={[w + t * 2, h, t]} color={wall} paint={wallKind} />
      <RealBlock position={[-w / 2 - t / 2, 0, 0]} size={[t, h, d]} color={shade(wall, -0.04)} paint={wallKind} />
      {win ? (
        <group position={[w / 2 + t / 2, 0, 0]}>
          <RealBlock size={[t, wy, d]} color={wall} paint={wallKind} />
          <RealBlock position={[0, wy + wh, 0]} size={[t, h - wy - wh, d]} color={wall} paint={wallKind} />
          {[-1, 1].map((k) => <RealBlock key={k} position={[0, wy, (k * (d + ww)) / 4]} size={[t, wh, (d - ww) / 2]} color={wall} paint={wallKind} />)}
          <RealBlock position={[-0.02, wy - 0.06, 0]} size={[t + 0.3, 0.1, ww + 0.3]} color="#f4efe6" roughness={0.5} />
          <RealBlock position={[0, wy, 0]} size={[0.07, wh, 0.07]} color="#f4efe6" roughness={0.5} />
          <RealBlock position={[0, wy + wh / 2, 0]} size={[0.07, 0.07, ww]} color="#f4efe6" roughness={0.5} />
          <mesh position={[0, wy + wh / 2, 0]} rotation-y={Math.PI / 2} material={glass}>
            <planeGeometry args={[ww, wh]} />
          </mesh>
        </group>
      ) : (
        <RealBlock position={[w / 2 + t / 2, 0, 0]} size={[t, h, d]} color={shade(wall, 0.03)} paint={wallKind} />
      )}
      <RealBlock position={[0, 0, -d / 2 + 0.03]} size={[w, 0.14, 0.03]} color="#f4efe6" roughness={0.45} />
      <RealBlock position={[-w / 2 + 0.03, 0, 0]} size={[0.03, 0.14, d]} color="#f4efe6" roughness={0.45} />
      {ceiling ? (
        <>
          <RealBlock position={[0, h, -t / 2]} size={[w + t * 2, 0.16, d + t]} color="#efebe4" paint="plaster" />
          {/* Cornice where the walls meet the ceiling. */}
          <RealBlock position={[0, h - 0.08, -d / 2 + 0.04]} size={[w, 0.08, 0.08]} color="#f4efe6" roughness={0.45} />
          <RealBlock position={[-w / 2 + 0.04, h - 0.08, 0]} size={[0.08, 0.08, d]} color="#f4efe6" roughness={0.45} />
          {lamp ? <Pendant position={[0, h, 0]} drop={Math.min(0.9, h * 0.25)} on={0.35 + 0.65 * light.lamps} reach={Math.max(w, d) * 1.6} /> : null}
        </>
      ) : null}
    </group>
  );
};

/** A lamp hanging from the ceiling on its cord: a metal shade, a bulb that glows, light thrown down into the room. */
const Pendant: React.FC<{ position: Vec3; drop: number; on: number; reach: number; color?: string; tone?: string }> = ({ position, drop, on, reach, color = "#2e3a36", tone = "#ffd9a0" }) => {
  const m = useMemo(
    () => ({
      cord: new THREE.MeshStandardMaterial({ color: "#1b1b1b", roughness: 0.6 }),
      shade: new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.6, side: THREE.DoubleSide }),
      bulb: new THREE.MeshStandardMaterial({ color: "#fff6e0", emissive: tone, emissiveIntensity: 0, roughness: 0.2 }),
    }),
    [color, tone],
  );
  m.bulb.emissiveIntensity = on * 4;
  useEffect(() => () => Object.values(m).forEach((x) => x.dispose()), [m]);
  return (
    <group position={position as [number, number, number]}>
      <mesh position-y={-0.02} material={m.shade}><cylinderGeometry args={[0.06, 0.06, 0.04, 20]} /></mesh>
      <mesh position-y={-drop / 2} material={m.cord}><cylinderGeometry args={[0.005, 0.005, drop, 6]} /></mesh>
      <mesh position-y={-drop - 0.08} material={m.shade} castShadow><cylinderGeometry args={[0.04, 0.22, 0.18, 32, 1, true]} /></mesh>
      <mesh position-y={-drop - 0.15} material={m.bulb}><sphereGeometry args={[0.05, 16, 12]} /></mesh>
      <pointLight position={[0, -drop - 0.25, 0]} color={tone} intensity={on * 9} distance={reach} decay={1.6} />
    </group>
  );
};

// ---------------------------------------------------------------- far away and up high

/** A ridge of real land on the horizon: grass and rock, the sun on its slopes, haze over it. */
export const RealHills: React.FC<{ distance?: number; width?: number; height?: number; color?: string; seed?: number }> = ({ distance = 90, width = 260, height = 14, color, seed = 1 }) => {
  const land = useLoaded("hills land", () => Promise.all([loadTexture("media/aerial_grass_rock_diff_2k.jpg", true), loadTexture("media/aerial_grass_rock_nor_gl_2k.jpg", false)]));
  const geometry = useMemo(() => {
    const depth = 60;
    const g = new THREE.PlaneGeometry(width, depth, 220, 50);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const t = ((x + width / 2) / width) * 9 + seed * 7.3;
      const ridge = height * (0.45 + 0.28 * Math.sin(t) + 0.17 * Math.sin(t * 2.3 + seed) + 0.06 * Math.sin(t * 5.1));
      // From the front foot (z = depth/2) up to the crest and down again behind it.
      const u = (depth / 2 - z) / depth;
      const lift = Math.sin(Math.min(1, u * 1.6) * Math.PI * 0.5) * (1 - Math.max(0, u - 0.62) * 1.6);
      const rough = 0.9 * Math.sin(x * 0.31 + z * 0.23 + seed) + 0.5 * Math.sin(x * 0.77 - z * 0.41) + 0.25 * Math.sin(x * 1.9 + z * 1.3);
      pos.setY(i, Math.max(-1, ridge * lift * 1.15 + rough * lift - 1));
    }
    g.computeVertexNormals();
    return g;
  }, [width, height, seed]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const m = useMemo(() => {
    if (!land) return null;
    const [c, n] = land.map((x) => {
      const u = x.clone();
      u.repeat.set(width / 30, 2);
      u.needsUpdate = true;
      return u;
    });
    return new THREE.MeshStandardMaterial({ map: c, normalMap: n, roughness: 1, color: color ? tintFor({ dir: "", metres: 1, base: "#5f9a6a" }, null, color) : new THREE.Color("#9fb58a") });
  }, [land, width, color]);
  useEffect(() => () => m?.dispose(), [m]);
  return m ? <mesh geometry={geometry} material={m} position={[0, 0, -distance - 11]} receiveShadow /> : null;
};

let puff: THREE.CanvasTexture | null = null;
/** A soft puff of cloud: many round billows inside a round fall-off, white on top and grey underneath. */
function puffTexture() {
  if (puff) return puff;
  const n = 256;
  const c = document.createElement("canvas");
  c.width = c.height = n;
  const g = c.getContext("2d")!;
  for (let i = 0; i < 90; i++) {
    const a = rnd("ba", i) * Math.PI * 2;
    const r = Math.sqrt(rnd("br", i)) * n * 0.3;
    const x = n / 2 + Math.cos(a) * r;
    const y = n / 2 + Math.sin(a) * r * 0.8;
    const size = n * (0.07 + 0.12 * rnd("bs", i)) * (1 - r / (n * 0.45));
    const grad = g.createRadialGradient(x, y, 0, x, y, size);
    grad.addColorStop(0, "rgba(255,255,255,0.55)");
    grad.addColorStop(0.6, "rgba(255,255,255,0.3)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.beginPath();
    g.arc(x, y, size, 0, 7);
    g.fill();
  }
  // Lit from above: the colour is laid over only where the billows are.
  g.globalCompositeOperation = "source-atop";
  const shade = g.createLinearGradient(0, n * 0.2, 0, n * 0.85);
  shade.addColorStop(0, "#ffffff");
  shade.addColorStop(0.55, "#e6e9ef");
  shade.addColorStop(1, "#9ea6b4");
  g.fillStyle = shade;
  g.fillRect(0, 0, n, n);
  puff = new THREE.CanvasTexture(c);
  puff.colorSpace = THREE.SRGBColorSpace;
  return puff;
}

/** A cumulus of soft puffs, lit from above, flat under; it drifts with the frame. */
export const RealCloud: React.FC<{ position?: Vec3; size?: number; seed?: number; drift?: number; color?: string }> = ({ position = [0, 18, -60], size = 8, seed = 1, drift = 0.01, color }) => {
  const { frame, light } = useWorld();
  const tone = color ?? mixHex(light.horizon, "#ffffff", 0.6);
  const puffs = useMemo(
    () =>
      Array.from({ length: 30 }, (_, i) => {
        const a = rnd("pa", seed, i) * Math.PI * 2;
        const r = rnd("pr", seed, i);
        return {
          x: Math.cos(a) * r * size * 0.55,
          y: (rnd("py", seed, i) * 0.35 + (1 - r) * 0.25) * size,
          z: rnd1("pz", seed, i) * size * 0.2,
          s: size * (0.42 + 0.3 * rnd("ps", seed, i)) * (1 - r * 0.35),
        };
      }),
    [seed, size],
  );
  return (
    <group position={[position[0] + frame * drift, position[1], position[2]]}>
      {puffs.map((p, i) => (
        <sprite key={i} position={[p.x, p.y, p.z]} scale={[p.s, p.s * 0.82, 1]} layers={NO_INK} renderOrder={-50 + i}>
          <spriteMaterial map={puffTexture()} color={tone} transparent depthWrite={false} fog={false} opacity={1} />
        </sprite>
      ))}
    </group>
  );
};
