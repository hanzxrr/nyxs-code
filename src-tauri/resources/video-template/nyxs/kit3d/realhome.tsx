// Built things for the "real" look: a suburban home (siding, shingles, trims, glass, porch, garage)
// and a precast concrete sound wall. Textures are projected in metres along each face, so a plank or
// a shingle keeps its real size on every wall.
import React, { useEffect, useMemo } from "react";
import * as THREE from "three";
import { loadTexture } from "./realism";
import { at, useLoaded, type Place } from "./stage";

/** Box projection: each vertex takes the two axes across its face, in metres / `tile`. */
export function metreUV(g: THREE.BufferGeometry, tile: number, matrix?: THREE.Matrix4, /** Walls take the texture turned a quarter (siding laid across). */ across = false) {
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  const uv = new Float32Array(pos.count * 2);
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const nm = matrix ? new THREE.Matrix3().getNormalMatrix(matrix) : null;
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    n.fromBufferAttribute(nor, i);
    if (matrix) {
      p.applyMatrix4(matrix);
      n.applyMatrix3(nm!).normalize();
    }
    const ax = Math.abs(n.x);
    const ay = Math.abs(n.y);
    const az = Math.abs(n.z);
    let u: number;
    let v: number;
    if (ay >= ax && ay >= az) [u, v] = [p.x, p.z];
    else if (ax >= az) [u, v] = across ? [p.y, p.z] : [p.z, p.y];
    else [u, v] = across ? [p.y, p.x] : [p.x, p.y];
    uv[i * 2] = u / tile;
    uv[i * 2 + 1] = v / tile;
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return g;
}

/** A physical material from `media/<name>_diff|_nor|_rough.jpg`. */
function usePbr(name: string, o: { tint?: string; roughness?: number; /** Over 1 whitens a texture that came out greyish. */ bright?: number; /** Only the photo's relief and roughness; the colour is `tint`. */ plain?: boolean } = {}) {
  const maps = useLoaded(`pbr ${name}`, () =>
    Promise.all([loadTexture(`media/${name}_diff.jpg`, true), loadTexture(`media/${name}_nor.jpg`, false), loadTexture(`media/${name}_rough.jpg`, false)]),
  );
  const m = useMemo(
    () => {
      if (!maps) return null;
      const m = new THREE.MeshStandardMaterial({ map: o.plain ? null : maps[0], normalMap: maps[1], roughnessMap: maps[2], roughness: o.roughness ?? 1, color: o.tint ?? "#ffffff" });
      m.color.multiplyScalar(o.bright ?? 1);
      return m;
    },
    [maps, o.tint, o.roughness, o.bright, o.plain],
  );
  useEffect(() => () => m?.dispose(), [m]);
  return m;
}

const paint = (color: string, roughness = 0.55) => new THREE.MeshStandardMaterial({ color, roughness });

/** A box at [x, y, z] (its bottom centre) with metre UVs. */
const TBox: React.FC<{ at: readonly [number, number, number]; size: readonly [number, number, number]; material: THREE.Material | null; tile?: number; rot?: readonly [number, number, number]; shadow?: boolean; across?: boolean }> = ({
  at: p, size, material, tile = 2, rot = [0, 0, 0], shadow = true, across = false,
}) => {
  const g = useMemo(() => {
    const b = new THREE.BoxGeometry(size[0], size[1], size[2]);
    b.translate(0, size[1] / 2, 0);
    return metreUV(b, tile, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)), across);
  }, [size[0], size[1], size[2], tile, rot[0], rot[1], rot[2], across]);
  useEffect(() => () => g.dispose(), [g]);
  return material ? <mesh geometry={g} material={material} position={p as [number, number, number]} rotation={rot as [number, number, number]} castShadow={shadow} receiveShadow /> : null;
};

export type HomeProps = Place & {
  /** [width, wall height, depth] of the main house; the front looks at +z. */
  size?: readonly [number, number, number];
  door?: string;
  shutters?: string;
  trim?: string;
  /** A garage on the right, its door to the front. */
  garage?: boolean;
};

/** A one-floor suburban home: white siding, grey shingles, white trims, windows with glass, a porch and a garage. */
export const Home: React.FC<HomeProps> = ({ size = [9, 2.9, 7.5], door = "#2f4b66", shutters = "#2c3440", trim = "#e4e3df", garage = true, ...place }) => {
  const [w, h, d] = size;
  const siding = usePbr("siding", { tint: "#dcdedf", plain: true });
  const roof = usePbr("roof", { tint: "#8a8d94" });
  const concrete = usePbr("sidewalk", { tint: "#d6d2c9" });
  const mats = useMemo(
    () => ({
      trim: paint(trim, 0.5),
      door: paint(door, 0.35),
      shutter: paint(shutters, 0.6),
      glass: new THREE.MeshPhysicalMaterial({ color: "#1b2530", roughness: 0.04, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.02, reflectivity: 0.9 }),
      dark: paint("#2a2c31", 0.7),
      brass: new THREE.MeshStandardMaterial({ color: "#c9a14a", metalness: 1, roughness: 0.3 }),
    }),
    [trim, door, shutters],
  );
  const rise = w * 0.24;
  const over = 0.45;
  const walls = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, 0);
    s.lineTo(w / 2, 0);
    s.lineTo(w / 2, h);
    s.lineTo(0, h + rise);
    s.lineTo(-w / 2, h);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false });
    g.translate(0, 0.35, -d / 2);
    return metreUV(g, 2.2, undefined, true);
  }, [w, h, d, rise]);
  useEffect(() => () => walls.dispose(), [walls]);
  const slope = Math.hypot(w / 2 + over, rise * ((w / 2 + over) / (w / 2)));
  const angle = Math.atan2(rise, w / 2);
  const top = 0.35 + h;
  const windowAt = (x: number, y: number, ww = 1.1, wh = 1.35) => (
    <group key={`${x},${y}`} position={[x, y, d / 2]}>
      <TBox at={[0, -wh / 2 - 0.09, 0.02]} size={[ww + 0.3, 0.09, 0.14]} material={mats.trim} />
      <TBox at={[0, -wh / 2 - 0.05, 0.005]} size={[ww + 0.16, wh + 0.16, 0.06]} material={mats.trim} />
      <TBox at={[0, -wh / 2, 0.02]} size={[ww, wh, 0.04]} material={mats.glass} shadow={false} />
      <TBox at={[0, -wh / 2, 0.045]} size={[0.045, wh, 0.03]} material={mats.trim} />
      <TBox at={[0, -0.02, 0.045]} size={[ww, 0.045, 0.03]} material={mats.trim} />
      {[-1, 1].map((k) => (
        <group key={k} position={[k * (ww / 2 + 0.3), -wh / 2 - 0.04, 0.03]}>
          <TBox at={[0, 0, 0]} size={[0.42, wh + 0.1, 0.04]} material={mats.shutter} />
          {Array.from({ length: 9 }, (_, i) => (
            <TBox key={i} at={[0, 0.1 + i * ((wh - 0.1) / 9), 0.02]} size={[0.34, 0.025, 0.02]} material={mats.shutter} />
          ))}
        </group>
      ))}
    </group>
  );
  return (
    <group {...at(place)}>
      {/* Foundation. */}
      <TBox at={[0, 0, 0]} size={[w + 0.1, 0.36, d + 0.1]} material={concrete} tile={2} />
      {siding ? <mesh geometry={walls} material={siding} castShadow receiveShadow /> : null}
      {/* Corner boards. */}
      {[-1, 1].flatMap((x) => [-1, 1].map((z) => <TBox key={`${x}${z}`} at={[x * (w / 2 + 0.02), 0.35, z * (d / 2 + 0.02)]} size={[0.16, h, 0.16]} material={mats.trim} />))}
      {/* Roof: two sloped planes of shingles, fascia and gutters. */}
      {[-1, 1].map((k) => (
        <group key={k} position={[0, top + rise + 0.08, 0]} rotation-z={-k * angle}>
          <TBox at={[(k * slope) / 2, -0.09, 0]} size={[slope, 0.18, d + over * 2]} material={roof} tile={2.5} />
          <TBox at={[k * slope, -0.18, 0]} size={[0.06, 0.26, d + over * 2]} material={mats.trim} />
        </group>
      ))}
      {[-1, 1].map((k) => (
        <TBox key={`g${k}`} at={[k * (w / 2 + over - 0.05), top - 0.32, 0]} size={[0.14, 0.12, d + over * 2]} material={mats.trim} />
      ))}
      {/* Gable vent. */}
      <group position={[0, top + rise * 0.45, d / 2 + 0.03]}>
        <mesh rotation-x={Math.PI / 2} material={mats.trim}><cylinderGeometry args={[0.38, 0.38, 0.06, 32]} /></mesh>
        {Array.from({ length: 6 }, (_, i) => <TBox key={i} at={[0, -0.28 + i * 0.1, 0.03]} size={[0.6 - Math.abs(i - 2.5) * 0.08, 0.035, 0.03]} material={mats.dark} />)}
      </group>
      {windowAt(-w * 0.3, 0.35 + h * 0.82)}
      {windowAt(w * 0.3, 0.35 + h * 0.82)}
      {/* Door with panels and a porch with columns and its own small roof. */}
      <group position={[0, 0.35, d / 2]}>
        <TBox at={[0, 0, 0.01]} size={[1.25, 2.25, 0.08]} material={mats.trim} />
        <TBox at={[0, 0, 0.03]} size={[1.0, 2.08, 0.06]} material={mats.door} />
        {[0.35, 1.2].flatMap((y) => [-1, 1].map((k) => <TBox key={`${y}${k}`} at={[k * 0.22, y, 0.065]} size={[0.32, 0.65, 0.02]} material={mats.door} />))}
        <mesh position={[0.38, 1.0, 0.1]} material={mats.brass}><sphereGeometry args={[0.04, 16, 12]} /></mesh>
      </group>
      <TBox at={[0, 0, d / 2 + 1.0]} size={[3.2, 0.34, 2.0]} material={concrete} tile={1.5} />
      <TBox at={[0, 0, d / 2 + 2.15]} size={[2.0, 0.17, 0.4]} material={concrete} tile={1.5} />
      {[-1, 1].map((k) => (
        <group key={k} position={[k * 1.4, 0.34, d / 2 + 1.75]}>
          <mesh position-y={1.32} material={mats.trim} castShadow><cylinderGeometry args={[0.09, 0.11, 2.64, 20]} /></mesh>
        </group>
      ))}
      <group position={[0, 0.34 + 2.64, d / 2 + 1.0]}>
        <TBox at={[0, 0, 0]} size={[3.3, 0.2, 2.1]} material={mats.trim} />
        <group position={[0, 0.32, -0.05]} rotation-x={0.26}>
          <TBox at={[0, 0, 0]} size={[3.6, 0.12, 2.5]} material={roof} tile={2.5} />
        </group>
      </group>
      {garage ? (
        <group position={[w / 2 + 2.2, 0, -0.6]}>
          <TBox at={[0, 0, 0]} size={[4.4, 0.36, d - 1.1]} material={concrete} />
          <TBox at={[0, 0.35, 0]} size={[4.4, 2.5, d - 1.2]} material={siding} tile={2.2} across />
          <TBox at={[0, 2.85, 0]} size={[4.9, 0.2, d - 0.4]} material={roof} tile={2.5} />
          <TBox at={[0, 2.82, (d - 0.4) / 2]} size={[4.9, 0.22, 0.06]} material={mats.trim} />
          {/* Sectional door: panels in rows. */}
          <group position={[0, 0.35, (d - 1.2) / 2]}>
            <TBox at={[0, 0, 0.01]} size={[3.3, 2.25, 0.08]} material={mats.trim} />
            {Array.from({ length: 4 }, (_, r) =>
              Array.from({ length: 4 }, (_, c) => <TBox key={`${r}${c}`} at={[-1.2 + c * 0.8, 0.12 + r * 0.53, 0.055]} size={[0.7, 0.42, 0.03]} material={mats.trim} />),
            )}
          </group>
        </group>
      ) : null}
    </group>
  );
};

/** A sound wall of precast concrete panels between posts, along x before `turn`, with a cap. */
export const ConcreteWall: React.FC<Place & { length?: number; height?: number }> = ({ length = 60, height = 4, ...place }) => {
  const concrete = usePbr("wall", { tint: "#bfc2c3", plain: true });
  const post = usePbr("wall", { tint: "#aeb1b2", plain: true });
  const panel = 4.6;
  const n = Math.max(1, Math.round(length / panel));
  const pw = length / n;
  return (
    <group {...at(place)}>
      {Array.from({ length: n }, (_, i) => (
        <TBox key={i} at={[-length / 2 + pw * (i + 0.5), 0, 0]} size={[pw - 0.04, height, 0.2]} material={concrete} tile={3} />
      ))}
      {Array.from({ length: n + 1 }, (_, i) => (
        <TBox key={`p${i}`} at={[-length / 2 + pw * i, 0, 0]} size={[0.32, height + 0.18, 0.36]} material={post} tile={1.5} />
      ))}
      <TBox at={[0, height, 0]} size={[length, 0.12, 0.28]} material={post} tile={2} />
    </group>
  );
};

export { usePbr };
