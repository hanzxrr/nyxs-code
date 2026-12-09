// Pieces to build a place with. Sizes are metres; every piece stands on its `position`.
import { useFrame, useThree, type ThreeElements } from "@react-three/fiber";
import React, { useEffect, useMemo, useState } from "react";
import { useDelayRender, useRemotionEnvironment } from "remotion";
import * as THREE from "three";
import { edgeGeometry, litCardMaterial } from "./card";
import { ContactShadow } from "./shadow";
import { rnd, rnd1, type Vec3 } from "./math";
import { paint, type Paint } from "./paint";
import { NO_INK } from "./pipeline";
import { shade } from "./puppet";
import { mixHex } from "./light";
import { useWorld, useWorldInside, useWorldLook } from "./World";
import { SHUTTER, SHUTTER_GAP, shutterWidths } from "./facade";
import { SEAT } from "./place";
import {
  PhotoToon, RealBall, RealBarrel, RealBlock, RealChair, RealCloud, RealCrate, RealFence, RealGround, RealHills, RealHouse, RealLamp, RealPost, RealRock,
  RealRoom, RealSign, RealStrip, RealTable, RealWater,
} from "./realset";
import { kitMedia } from "./library";

export type Place = { position?: Vec3; /** Degrees around the vertical. */ turn?: number; scale?: number };
export const at = (p: Place) => ({
  position: (p.position ?? [0, 0, 0]) as [number, number, number],
  "rotation-y": ((p.turn ?? 0) * Math.PI) / 180,
  scale: p.scale ?? 1,
});

let ramp: THREE.DataTexture | null = null;
/** Two tones with a short soft edge: light or shadow, like cel paint. */
export function toonRamp() {
  if (ramp) return ramp;
  const n = 64;
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const t = Math.min(1, Math.max(0, ((i + 0.5) / n - 0.5) / 0.09));
    data.fill(Math.round(255 * t * t * (3 - 2 * t)), i * 4, i * 4 + 3);
    data[i * 4 + 3] = 255;
  }
  ramp = new THREE.DataTexture(data, n, 1);
  ramp.minFilter = ramp.magFilter = THREE.LinearFilter;
  ramp.needsUpdate = true;
  return ramp;
}

export type ToonProps = Omit<ThreeElements["meshToonMaterial"], "gradientMap" | "map"> & {
  color?: string;
  /** A painted texture instead of a flat colour. */
  paint?: Paint;
  /** Times the texture repeats across and up the surface. */
  repeat?: readonly [number, number];
  /** Turns the texture a quarter: planks up instead of across. */
  upright?: boolean;
  /** 0 is off; over 1 it blooms. Takes the colour. */
  glow?: number;
};

/** The kit's material: two-tone paint that takes light, shadow and fog. Goes inside a <mesh>. */
export const Toon: React.FC<ToonProps> = ({ color, paint: kind, repeat, upright, glow = 0, ...rest }) =>
  useWorldLook() === "real" ? (
    kind ? (
      <PhotoToon paint={kind} color={color} repeat={repeat} upright={upright} glow={glow} {...(rest as Record<string, unknown>)} />
    ) : (
    <meshStandardMaterial
      key={kind ? "painted-real" : "flat-real"}
      color={kind ? "#ffffff" : (color ?? "#d9c9b0")}
      map={kind ? paint(kind, color, repeat, upright) : null}
      roughness={0.82}
      metalness={0}
      emissive={glow ? (color ?? "#ffffff") : "#000000"}
      emissiveIntensity={glow}
      {...(rest as object)}
    />
    )
  ) : (
  <meshToonMaterial
    key={kind ? "painted" : "flat"}
    color={kind ? "#ffffff" : (color ?? "#d9c9b0")}
    map={kind ? paint(kind, color, repeat, upright) : null}
    gradientMap={toonRamp()}
    emissive={glow ? (color ?? "#ffffff") : "#000000"}
    emissiveIntensity={glow}
    {...rest}
  />
);

type Shape = Place & Pick<ToonProps, "color" | "paint" | "glow"> & { /** Metres one copy of the texture covers (default 2). */ tile?: number; noShadow?: boolean };

const shadows = (p: { noShadow?: boolean }) => ({ castShadow: !p.noShadow, receiveShadow: !p.noShadow });

/** A box standing on its position: [width, height, depth]. */
const ToonBlock: React.FC<Shape & { size?: Vec3 }> = ({ size = [1, 1, 1], color, paint: kind, glow, tile = 2, noShadow, ...place }) => {
  const [w, h, d] = size;
  const reps: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]].map(([a, b]) => [a / tile, b / tile]);
  return (
    <group {...at(place)}>
      <mesh position-y={h / 2} {...shadows({ noShadow })}>
        <boxGeometry args={[w, h, d]} />
        {kind ? reps.map((r, i) => <Toon key={i} attach={`material-${i}`} color={color} paint={kind} repeat={r} glow={glow} />) : <Toon color={color} glow={glow} />}
      </mesh>
    </group>
  );
};

/** A cylinder or cone standing on its position. */
const ToonPost: React.FC<Shape & { radius?: number; topRadius?: number; height?: number; sides?: number }> = ({
  radius = 0.1, topRadius = radius, height = 1, sides = 20, color, paint: kind, glow, tile = 2, noShadow, ...place
}) => (
  <group {...at(place)}>
    <mesh position-y={height / 2} {...shadows({ noShadow })}>
      <cylinderGeometry args={[topRadius, radius, height, sides]} />
      <Toon color={color} paint={kind} repeat={[(radius * 6.28) / tile, height / tile]} glow={glow} />
    </mesh>
  </group>
);

const ToonBall: React.FC<Shape & { radius?: number }> = ({ radius = 0.5, color, paint: kind, glow, tile = 2, noShadow, ...place }) => (
  <group {...at(place)}>
    <mesh position-y={radius} {...shadows({ noShadow })}>
      <sphereGeometry args={[radius, 32, 24]} />
      <Toon color={color} paint={kind} repeat={[(radius * 6.28) / tile, (radius * 3.14) / tile]} glow={glow} />
    </mesh>
  </group>
);

/** The floor of the world. */
const ToonGround: React.FC<{ paint?: Paint; color?: string; size?: number; tile?: number; y?: number }> = ({ paint: kind = "grass", color, size = 400, tile = 5, y = 0 }) => (
  <mesh rotation-x={-Math.PI / 2} position-y={y} receiveShadow>
    <planeGeometry args={[size, size]} />
    <Toon paint={kind} color={color} repeat={[size / tile, size / tile]} />
  </mesh>
);

/** A flat strip on the ground: a road, a path, a rug. [width, length]; it runs along z before `turn`. */
const ToonStrip: React.FC<Place & { size?: readonly [number, number]; paint?: Paint; color?: string; tile?: number }> = ({
  size = [3, 30], paint: kind = "dirt", color, tile = 3, ...place
}) => (
  <group {...at(place)}>
    <mesh rotation-x={-Math.PI / 2} position-y={0.015} receiveShadow>
      <planeGeometry args={[size[0], size[1]]} />
      <Toon paint={kind} color={color} repeat={[size[0] / tile, size[1] / tile]} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
    </mesh>
  </group>
);

/** A ball with a lumpy, hand-cut outline: leaves, bushes, rocks, clouds. */
function lumpy(seed: string | number, detail: number, amount: number) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const pos = g.attributes.position;
  const v = new THREE.Vector3();
  const bumps = Array.from({ length: 22 }, (_, i) => ({
    dir: new THREE.Vector3(rnd1(seed, "bx", i), rnd1(seed, "by", i), rnd1(seed, "bz", i)).normalize(),
    k: 0.5 + 0.5 * rnd(seed, "bk", i),
  }));
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    let r = 1;
    for (const b of bumps) r += amount * b.k * Math.max(0, v.dot(b.dir)) ** 9;
    v.multiplyScalar(r);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

const lumps = new Map<string, THREE.BufferGeometry>();
function lumpyCached(seed: string | number, detail = 9, amount = 0.24, facets = false) {
  const key = `${seed}|${detail}|${amount}`;
  let g = lumps.get(key);
  if (!g) {
    g = lumpy(key, detail, amount);
    // Icosahedra come with split vertices, which would show every facet as a crease.
    if (!facets) smoothNormals(g);
    lumps.set(key, g);
  }
  return g;
}

function smoothNormals(g: THREE.BufferGeometry) {
  const pos = g.attributes.position;
  const normal = g.attributes.normal;
  const sums = new Map<string, THREE.Vector3>();
  const id = (i: number) => `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
  for (let i = 0; i < pos.count; i++) {
    const k = id(i);
    const s = sums.get(k) ?? new THREE.Vector3();
    s.add(new THREE.Vector3(normal.getX(i), normal.getY(i), normal.getZ(i)));
    sums.set(k, s);
  }
  for (let i = 0; i < pos.count; i++) {
    const s = sums.get(id(i))!.clone().normalize();
    normal.setXYZ(i, s.x, s.y, s.z);
  }
}

const ToonRock: React.FC<Place & { size?: number; color?: string; seed?: number }> = ({ size = 0.6, color = "#9a95a0", seed = 1, ...place }) => (
  <group {...at(place)}>
    <mesh geometry={lumpyCached(`rock${seed}`, 1, 0.4, true)} position-y={size * 0.28} scale={[size * 0.62, size * 0.46, size * 0.55]} castShadow receiveShadow>
      <Toon color={color} />
    </mesh>
  </group>
);

/** A puffy flat-bottomed cloud. It drifts with the frame. */
const ToonCloud: React.FC<{ position?: Vec3; size?: number; seed?: number; drift?: number; color?: string }> = ({ position = [0, 18, -60], size = 8, seed = 1, drift = 0.01, color }) => {
  const { frame, light } = useWorld();
  const tone = color ?? mixHex(light.horizon, "#ffffff", 0.55);
  return (
    <group position={[position[0] + frame * drift, position[1], position[2]]}>
      {[0, 1, 2, 3].map((i) => (
        <mesh key={i} geometry={lumpyCached(`cloud${seed}-${i}`, 5, 0.3)} layers={NO_INK} position={[(i - 1.5) * size * 0.32, rnd("cy", seed, i) * size * 0.1, rnd1("cz", seed, i) * size * 0.1]} scale={[size * (0.24 + 0.1 * rnd("cs", seed, i)), size * (0.13 + 0.08 * (i === 1 || i === 2 ? 1 : 0)), size * 0.2]}>
          <Toon color={tone} fog={false} glow={0.5} />
        </mesh>
      ))}
    </group>
  );
};

/** A row of soft far hills, for the horizon. */
const ToonHills: React.FC<{ distance?: number; width?: number; height?: number; color?: string; seed?: number }> = ({ distance = 90, width = 260, height = 14, color = "#5f9a6a", seed = 1 }) => {
  const geometry = useMemo(() => {
    const s = new THREE.Shape();
    const n = 90;
    s.moveTo(-width / 2, -4);
    for (let i = 0; i <= n; i++) {
      const x = -width / 2 + (width * i) / n;
      const t = (i / n) * 9 + seed * 7.3;
      s.lineTo(x, height * (0.45 + 0.28 * Math.sin(t) + 0.17 * Math.sin(t * 2.3 + seed) + 0.06 * Math.sin(t * 5.1)));
    }
    s.lineTo(width / 2, -4);
    return new THREE.ShapeGeometry(s);
  }, [width, height, seed]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} position={[0, 0, -distance]}>
      <meshLambertMaterial color={color} side={THREE.DoubleSide} />
    </mesh>
  );
};

/** A window whose glass lights up at night. */
const Pane: React.FC<{ position: Vec3; size: readonly [number, number]; frameColor: string; shutters?: string; widths?: readonly [number, number]; lit: boolean }> = ({ position, size, frameColor, shutters, widths = [SHUTTER, SHUTTER], lit }) => {
  const { light } = useWorld();
  const on = lit ? light.lamps : 0;
  const [w, h] = size;
  return (
    <group position={position as [number, number, number]}>
      <mesh position-z={0.02}><boxGeometry args={[w + 0.2, h + 0.2, 0.1]} /><Toon color={frameColor} /></mesh>
      <mesh position-z={0.06}><boxGeometry args={[w, h, 0.06]} /><Toon color={mixHex("#5f8fb8", "#ffce6a", on)} glow={on * 1.25} /></mesh>
      <mesh position-z={0.1}><boxGeometry args={[0.07, h, 0.04]} /><Toon color={frameColor} /></mesh>
      <mesh position-z={0.1}><boxGeometry args={[w, 0.07, 0.04]} /><Toon color={frameColor} /></mesh>
      <mesh position={[0, -h / 2 - 0.12, 0.1]} castShadow><boxGeometry args={[w + 0.34, 0.1, 0.24]} /><Toon color={shade(frameColor, -0.1)} /></mesh>
      {shutters
        ? ([-1, 1] as const).map((k, i) => {
            const sw = widths[i];
            return sw > 0 ? (
              <mesh key={k} position={[k * (w / 2 + SHUTTER_GAP + sw / 2), 0, 0.05]} castShadow><boxGeometry args={[sw, h + 0.1, 0.08]} /><Toon color={shutters} paint="planks" repeat={[(0.2 * sw) / SHUTTER, 0.6]} /></mesh>
            ) : null;
          })
        : null}
    </group>
  );
};

export type HouseProps = Place & {
  /** [width, wall height, depth]. The front looks at +z. */
  size?: Vec3;
  wall?: string;
  wallPaint?: Paint;
  roof?: string;
  door?: string;
  trim?: string;
  shutters?: string;
  chimney?: boolean;
  floors?: number;
};

/** A gabled house with a door, windows that light up at night, and a tiled roof. */
const ToonHouse: React.FC<HouseProps> = ({
  size = [5, 3.6, 5], wall = "#f2dcae", wallPaint = "plaster", roof = "#c2523c", door = "#3f6f8f", trim = "#fff3dc", shutters = "#4f8a7a", chimney = true, floors = 1, ...place
}) => {
  const [w, h, d] = size;
  const rise = w * 0.42;
  const over = 0.45;
  const slope = Math.hypot(w / 2 + over, rise * ((w / 2 + over) / (w / 2)));
  const angle = Math.atan2(rise, w / 2);
  const walls = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, 0);
    s.lineTo(w / 2, 0);
    s.lineTo(w / 2, h);
    s.lineTo(0, h + rise);
    s.lineTo(-w / 2, h);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false });
    g.translate(0, 0, -d / 2);
    return g;
  }, [w, h, rise, d]);
  useEffect(() => () => walls.dispose(), [walls]);
  const fh = h / floors;
  const cols = w > 4 ? [-1, 1] : [-1];
  return (
    <group {...at(place)}>
      <Block size={[w + 0.14, 0.45, d + 0.14]} color="#a39c98" paint="stone" tile={2} />
      <mesh geometry={walls} castShadow receiveShadow><Toon color={wall} paint={wallPaint} repeat={[1 / 2.6, 1 / 2.6]} /></mesh>
      {[-1, 1].map((k) => (
        <group key={k} position={[0, h + rise + 0.06, 0]} rotation-z={-k * angle}>
          <mesh position={[(k * slope) / 2, 0, 0]} castShadow receiveShadow>
            <boxGeometry args={[slope, 0.18, d + over * 2]} />
            <Toon color={roof} paint="roof" repeat={[(d + 1) / 3.2, slope / 3.2]} upright />
          </mesh>
        </group>
      ))}
      {chimney ? <Block position={[w * 0.26, h + rise * 0.3, -d * 0.2]} size={[0.7, rise * 0.95, 0.7]} color="#b0553f" paint="brick" tile={1.6} /> : null}
      <group position={[0, 0, d / 2]}>
        <mesh position={[0, 1.08, 0.03]} castShadow><boxGeometry args={[1.28, 2.2, 0.12]} /><Toon color={trim} /></mesh>
        <mesh position={[0, 1.02, 0.08]}><boxGeometry args={[1.02, 2.02, 0.1]} /><Toon color={door} paint="planks" repeat={[0.5, 0.5]} upright /></mesh>
        <mesh position={[0.36, 1.0, 0.17]}><sphereGeometry args={[0.07, 16, 12]} /><Toon color="#f0c14a" /></mesh>
        <Block position={[0, 0, 0.32]} size={[1.7, 0.16, 0.62]} color="#b3aca6" />
        {Array.from({ length: floors }, (_, i) => {
          const ks = i === 0 ? cols : [...cols, 0];
          // On the ground floor the door's frame (1.28 wide) is in the row too.
          const widths = shutterWidths([...ks.map((k) => ({ x: k * w * 0.32, half: 0.39 })), ...(i === 0 ? [{ x: 0, half: 0.64, shutters: false }] : [])], w / 2);
          return ks.map((k, j) => (
            <Pane key={`${i}${k}`} position={[k * w * 0.32, fh * i + Math.max(1.5, fh * 0.55), 0]} size={[0.78, 1.0]} frameColor={trim} shutters={shutters} widths={widths[j]} lit={rnd("lit", i, k, w) > 0.2} />
          ));
        })}
        {floors === 1 ? <Pane position={[0, h + rise * 0.34, 0]} size={[0.6, 0.6]} frameColor={trim} lit /> : null}
      </group>
    </group>
  );
};

/** A wooden fence along x before `turn`. */
const ToonFence: React.FC<Place & { length?: number; height?: number; color?: string }> = ({ length = 6, height = 0.9, color = "#f4ead6", ...place }) => {
  const n = Math.max(2, Math.round(length / 0.42));
  return (
    <group {...at(place)}>
      {[0.3, 0.72].map((k) => <Block key={k} position={[0, height * k, 0]} size={[length, 0.1, 0.06]} color={shade(color, -0.08)} />)}
      {Array.from({ length: n + 1 }, (_, i) => (
        <Block key={i} position={[-length / 2 + (length * i) / n, 0, 0.06]} size={[0.17, height * (1 + 0.04 * rnd1("f", i)), 0.07]} color={color} />
      ))}
    </group>
  );
};

/** A street lamp; it glows and throws light when the light's `lamps` is up. */
const ToonLamp: React.FC<Place & { height?: number; color?: string; light?: string; reach?: number }> = ({ height = 3.2, color = "#3b3a52", light: tone = "#ffc870", reach = 9, ...place }) => {
  const { light } = useWorld();
  const on = light.lamps;
  return (
    <group {...at(place)}>
      <Post radius={0.16} topRadius={0.1} height={0.4} color={color} />
      <Post radius={0.07} height={height} color={color} />
      <Post position={[0, height, 0]} radius={0.16} topRadius={0.24} height={0.42} color={mixHex("#cfe0e8", tone, on)} glow={on * 1.8} sides={6} noShadow />
      <Post position={[0, height + 0.42, 0]} radius={0.32} topRadius={0.02} height={0.22} color={color} sides={6} />
      {on > 0.02 ? (
        <>
          <pointLight position={[0, height + 0.1, 0.3]} color={tone} intensity={on * 7} distance={reach} decay={1.5} />
          <Halo position={[0, height + 0.2, 0]} color={tone} size={1.7} strength={on * 0.75} />
        </>
      ) : null}
    </group>
  );
};

let halo: THREE.CanvasTexture | null = null;
function haloTexture() {
  if (halo) return halo;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (let i = 0; i <= 10; i++) r.addColorStop(i / 10, `rgba(255,255,255,${(1 - i / 10) ** 2.4})`);
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  halo = new THREE.CanvasTexture(c);
  return halo;
}

/** A soft glow that always faces the camera. */
export const Halo: React.FC<{ position?: Vec3; color?: string; size?: number; strength?: number }> = ({ position = [0, 1, 0], color = "#ffd58a", size = 2, strength = 0.7 }) => (
  <sprite position={position as [number, number, number]} scale={[size * 2, size * 2, 1]} layers={NO_INK} renderOrder={5}>
    <spriteMaterial map={haloTexture()} color={color} transparent opacity={strength} blending={THREE.AdditiveBlending} depthWrite={false} fog={false} />
  </sprite>
);

/** A flat sheet of water with moving ripples. */
const ToonWater: React.FC<Place & { size?: readonly [number, number]; color?: string; speed?: number }> = ({ size = [30, 30], color = "#2f8fc4", speed = 1, ...place }) => {
  const { frame } = useWorld();
  const map = useMemo(() => {
    const t = paint("water", color, [size[0] / 6, size[1] / 6]).clone();
    t.needsUpdate = true;
    return t;
  }, [color, size]);
  useEffect(() => () => map.dispose(), [map]);
  useFrame(() => {
    map.offset.set(frame * 0.0012 * speed, Math.sin(frame / 40) * 0.02);
  }, -5);
  return (
    <group {...at(place)}>
      <mesh rotation-x={-Math.PI / 2} position-y={0.03} receiveShadow>
        <planeGeometry args={[size[0], size[1]]} />
        <meshToonMaterial map={map} gradientMap={toonRamp()} />
      </mesh>
    </group>
  );
};

export type RoomProps = Place & { size?: Vec3; wall?: string; wallPaint?: Paint; floor?: Paint; floorColor?: string; /** A window on the right wall lets the sun in. */ window?: boolean;
  /** Real look only: a ceiling over the walls (default true); the front stays open for the camera. */
  ceiling?: boolean;
  /** Real look only: a lamp hanging from the ceiling, lit (brighter at night). */
  lamp?: boolean;
};

/** An open room (no front wall, no ceiling): floor, back and side walls, skirting and a window. */
const ToonRoom: React.FC<RoomProps> = ({ size = [8, 4.4, 7], wall = "#e9b98a", wallPaint = "plaster", floor = "planks", floorColor, window: win = true, ceiling: _c, lamp: _l, ...place }) => {
  const [w, h, d] = size;
  const t = 0.2;
  const ww = d * 0.34;
  const wh = h * 0.42;
  const wy = h * 0.34;
  return (
    <group {...at(place)}>
      <mesh rotation-x={-Math.PI / 2} receiveShadow><planeGeometry args={[w, d]} /><Toon paint={floor} color={floorColor} repeat={[w / 3, d / 3]} /></mesh>
      <Block position={[0, 0, -d / 2 - t / 2]} size={[w + t * 2, h, t]} color={wall} paint={wallPaint} tile={3} />
      <Block position={[-w / 2 - t / 2, 0, 0]} size={[t, h, d]} color={shade(wall, -0.06)} paint={wallPaint} tile={3} />
      {win ? (
        <group position={[w / 2 + t / 2, 0, 0]}>
          <Block size={[t, wy, d]} color={wall} paint={wallPaint} tile={3} />
          <Block position={[0, wy + wh, 0]} size={[t, h - wy - wh, d]} color={wall} paint={wallPaint} tile={3} />
          {[-1, 1].map((k) => <Block key={k} position={[0, wy, (k * (d + ww)) / 4]} size={[t, wh, (d - ww) / 2]} color={wall} paint={wallPaint} tile={3} />)}
          <Block position={[-0.02, wy - 0.06, 0]} size={[t + 0.3, 0.1, ww + 0.3]} color="#fff3dc" />
          <Block position={[0, wy, 0]} size={[0.08, wh, 0.08]} color="#fff3dc" />
          <Block position={[0, wy + wh / 2, 0]} size={[0.08, 0.08, ww]} color="#fff3dc" />
        </group>
      ) : (
        <Block position={[w / 2 + t / 2, 0, 0]} size={[t, h, d]} color={shade(wall, 0.04)} paint={wallPaint} tile={3} />
      )}
      <Block position={[0, 0, -d / 2 + 0.04]} size={[w, 0.26, 0.08]} color={shade(wall, -0.36)} />
      <Block position={[-w / 2 + 0.04, 0, 0]} size={[0.08, 0.26, d]} color={shade(wall, -0.36)} />
    </group>
  );
};

const ToonTable: React.FC<Place & { size?: Vec3; color?: string }> = ({ size = [1.8, 0.8, 1], color = "#9a6236", ...place }) => {
  const [w, h, d] = size;
  return (
    <group {...at(place)}>
      <Block position={[0, h - 0.1, 0]} size={[w, 0.1, d]} color={color} paint="wood" tile={1.2} />
      {[-1, 1].flatMap((x) => [-1, 1].map((z) => <Block key={`${x}${z}`} position={[x * (w / 2 - 0.1), 0, z * (d / 2 - 0.1)]} size={[0.1, h - 0.1, 0.1]} color={shade(color, -0.15)} />))}
    </group>
  );
};

/**
 * A kitchen chair facing +z at `turn` 0, its seat's top at `seat` metres (`SEAT`, as the kit sits people). Give its
 * stage `chair(pos, turn)` at the same place: the seat mark and the solid that keeps walkers out of it.
 */
const ToonChair: React.FC<Place & { color?: string; seat?: number }> = ({ color = "#9a6236", seat = SEAT, ...place }) => (
  <group {...at(place)}>
    <Block position={[0, seat - 0.05, 0]} size={[0.44, 0.05, 0.44]} color={color} paint="wood" tile={0.8} />
    {[-1, 1].flatMap((x) => [-1, 1].map((z) => <Block key={`${x}${z}`} position={[x * 0.19, 0, z * 0.19]} size={[0.04, seat - 0.05, 0.04]} color={shade(color, -0.2)} />))}
    <Block position={[0, seat, -0.2]} size={[0.44, 0.48, 0.04]} color={color} paint="wood" tile={0.8} />
  </group>
);

const ToonCrate: React.FC<Place & { size?: number; color?: string }> = ({ size = 0.8, color = "#b98048", ...place }) => {
  const b = size * 0.12;
  return (
    <group {...at(place)}>
      <Block position={[0, b * 0.2, 0]} size={[size * 0.94, size * 0.94, size * 0.94]} color={color} paint="planks" tile={size * 1.1} />
      {[-1, 1].flatMap((x) => [-1, 1].map((z) => <Block key={`${x}${z}`} position={[x * (size / 2 - b / 2), 0, z * (size / 2 - b / 2)]} size={[b, size, b]} color={shade(color, -0.2)} />))}
      {[0, size - b].flatMap((y) => [-1, 1].flatMap((k) => [
        <Block key={`x${y}${k}`} position={[0, y, k * (size / 2 - b / 2)]} size={[size, b, b]} color={shade(color, -0.2)} />,
        <Block key={`z${y}${k}`} position={[k * (size / 2 - b / 2), y, 0]} size={[b, b, size]} color={shade(color, -0.2)} />,
      ]))}
    </group>
  );
};

const ToonBarrel: React.FC<Place & { height?: number; color?: string }> = ({ height = 1, color = "#a5673a", ...place }) => {
  const geometry = useMemo(() => {
    const pts = Array.from({ length: 9 }, (_, i) => new THREE.Vector2(height * (0.3 + 0.085 * Math.sin((i / 8) * Math.PI)), (i / 8) * height));
    return new THREE.LatheGeometry([new THREE.Vector2(0, 0), ...pts, new THREE.Vector2(0, height)], 28);
  }, [height]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <group {...at(place)}>
      <mesh geometry={geometry} castShadow receiveShadow><Toon color={color} paint="planks" repeat={[2, 1]} upright /></mesh>
      {[0.2, 0.8].map((k) => <Post key={k} position={[0, height * k - 0.04, 0]} radius={height * (0.3 + 0.085 * Math.sin(k * Math.PI)) + 0.012} height={0.08} color="#4a4658" />)}
    </group>
  );
};

/** Picks up something that loads (a font, an image), holding the render and redrawing when it arrives. */
export function useLoaded<T>(key: string, load: () => Promise<T>): T | null {
  const { delayRender, continueRender, cancelRender } = useDelayRender();
  const { isRendering } = useRemotionEnvironment();
  const advance = useThree((s) => s.advance);
  const invalidate = useThree((s) => s.invalidate);
  const [value, setValue] = useState<{ key: string; v: T } | null>(null);
  const [pending] = useState(() => ({ handle: delayRender(`Loading ${key}`) as number | null }));
  useEffect(() => {
    let gone = false;
    pending.handle ??= delayRender(`Loading ${key}`);
    load().then(
      (v) => !gone && setValue({ key, v }),
      (e: unknown) => !gone && cancelRender(e instanceof Error ? e : new Error(`Couldn't load ${key}`)),
    );
    return () => {
      gone = true;
      if (pending.handle !== null) continueRender(pending.handle);
      pending.handle = null;
    };
  }, [key]);
  useEffect(() => {
    if (!value) return;
    // The frame may have been drawn already without it.
    if (isRendering) advance(0);
    else invalidate();
    if (pending.handle !== null) continueRender(pending.handle);
    pending.handle = null;
  }, [value]);
  return value?.key === key ? value.v : null;
}

/** A flat board with words on it, readable in any light. */
const ToonSign: React.FC<Place & { text: string; width?: number; color?: string; ink?: string; fontFamily?: string; fontWeight?: number; post?: boolean; height?: number }> = ({
  text, width = 1.8, color = "#f6e2b0", ink = "#3a2030", fontFamily = "system-ui, sans-serif", fontWeight = 800, post = true, height = 1.3, ...place
}) => {
  const lines = text.split("\n");
  const boardH = width * (0.22 + 0.24 * lines.length);
  const ready = useLoaded(`font ${fontFamily}`, async () => {
    // A family the scene loads itself (loadFont) is waited for; a system one is already there.
    await document.fonts.load(`${fontWeight} 40px ${fontFamily}`).catch(() => undefined);
    await document.fonts.ready;
    return true;
  });
  const map = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = Math.round((1024 * boardH) / width);
    const g = c.getContext("2d")!;
    g.fillStyle = color;
    g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = shade(ink, 0.2);
    g.lineWidth = 12;
    g.strokeRect(26, 26, c.width - 52, c.height - 52);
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
    return t;
  }, [text, color, ink, fontFamily, fontWeight, boardH, width, ready]);
  useEffect(() => () => map.dispose(), [map]);
  const y = post ? height : 0;
  return (
    <group {...at(place)}>
      {post ? <Post radius={0.07} height={height + boardH * 0.5} color="#7a4b30" position={[0, 0, -0.08]} /> : null}
      <mesh position={[0, y + boardH / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[width, boardH, 0.09]} />
        {[0, 1, 2, 3, 5].map((i) => <Toon key={i} attach={`material-${i}`} color={shade(color, -0.3)} />)}
        <meshToonMaterial attach="material-4" map={map} gradientMap={toonRamp()} />
      </mesh>
    </group>
  );
};

export type CutoutProps = {
  /** A picture with transparency: `media/x.png`. */
  src?: string;
  /** Or a drawing made in code, on a canvas of `size` px. It is drawn again on every frame. */
  draw?: (c: CanvasRenderingContext2D, at: { w: number; h: number; frame: number }) => void;
  size?: readonly [number, number];
  position?: Vec3;
  /** Metres. */
  height?: number;
  /** Degrees on its own plane. */
  tilt?: number;
  /** Turns to the camera (default). false: it stands still in the world, for the camera to go around it. */
  billboard?: boolean;
  /** Degrees around the vertical, when it doesn't turn to the camera. */
  turn?: number;
  /** Metres, when it doesn't turn to the camera (default 0.012). 0 is a sheet with no edge. */
  thickness?: number;
  /** Colours of the plain back and of the cut edge. */
  back?: string;
  edge?: string;
  shadow?: boolean;
  flip?: boolean;
};

/** A flat picture standing in the scene as a card: lit, with its shadow. With `billboard={false}`, a cardboard cutout. */
export const Cutout: React.FC<CutoutProps> = (p) => (p.draw ? <DrawnCutout {...p} draw={p.draw} /> : p.src ? <PictureCutout {...p} src={p.src} /> : null);

const pictures = new Map<string, Promise<THREE.Texture>>();
/** A cutout's picture, read once and shared by every cutout and world that shows it (the editor keeps it on the card). */
function loadPicture(src: string) {
  let p = pictures.get(src);
  if (!p) {
    p = new THREE.TextureLoader().loadAsync(kitMedia(src)).then((t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      return t;
    });
    p.catch(() => pictures.delete(src));
    pictures.set(src, p);
  }
  return p;
}

const PictureCutout: React.FC<CutoutProps & { src: string }> = ({ src, ...rest }) => {
  const texture = useLoaded(src, () => loadPicture(src));
  return texture ? <CutoutCard {...rest} texture={texture} stamp={0} /> : null;
};

const DrawnCutout: React.FC<CutoutProps & { draw: NonNullable<CutoutProps["draw"]> }> = ({ draw, size = [512, 512], ...rest }) => {
  const { frame } = useWorld();
  const [w, h] = size;
  const texture = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }, [w, h]);
  useEffect(() => () => texture.dispose(), [texture]);
  // Before the edge is traced below, so both belong to the same frame.
  useMemo(() => {
    const c = (texture.image as HTMLCanvasElement).getContext("2d")!;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, w, h);
    c.save();
    draw(c, { w, h, frame });
    c.restore();
    texture.needsUpdate = true;
  }, [texture, draw, frame, w, h]);
  return <CutoutCard {...rest} texture={texture} stamp={frame} />;
};

const CutoutCard: React.FC<Omit<CutoutProps, "src" | "draw"> & { texture: THREE.Texture; stamp: number }> = ({
  texture, stamp, position = [0, 0, 0], height = 1.5, tilt = 0, billboard = true, turn = 0, thickness = 0.012, back = "#f4efe4", edge = "#d8cfbd", shadow = true, flip,
}) => {
  const { sun, setShadow, characterShadows } = useWorldInside();
  const image = texture.image as HTMLCanvasElement | HTMLImageElement;
  const aspect = image.width / image.height;
  const lit = useMemo(() => {
    const front = litCardMaterial(texture, setShadow, billboard ? {} : { side: THREE.FrontSide });
    front.material.shadowSide = THREE.DoubleSide;
    return { front, reverse: billboard ? null : litCardMaterial(texture, setShadow, { side: THREE.BackSide, plain: back }) };
  }, [texture, billboard, back, setShadow]);
  const geometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(aspect, 1, 8, 1);
    g.translate(0, 0.5, 0);
    return g;
  }, [aspect]);
  const z = billboard ? 0 : thickness / height / 2;
  const wall = useMemo(() => (z > 0 ? edgeGeometry(image, [-aspect / 2, 0, aspect, 1], z * 2) : null), [image, aspect, z, stamp]);
  useEffect(() => () => { lit.front.material.dispose(); lit.reverse?.material.dispose(); }, [lit]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => wall?.dispose(), [wall]);
  const [group, setGroup] = useState<THREE.Group | null>(null);
  useFrame(({ camera }) => {
    if (!group) return;
    group.rotation.y = billboard ? Math.atan2(camera.position.x - position[0], camera.position.z - position[2]) : (turn * Math.PI) / 180;
    for (const m of [lit.front, lit.reverse]) {
      m?.uniforms.uSunDir.value.set(sun[0], sun[1], sun[2]);
      m?.uniforms.uRight.value.set(1, 0, 0).applyQuaternion(camera.quaternion);
    }
  }, -5);
  return (
    <>
      <group ref={setGroup} position={position as [number, number, number]}>
        <group rotation-z={(tilt * Math.PI) / 180} scale={[height * (flip ? -1 : 1), height, height]}>
          <mesh geometry={geometry} material={lit.front.material} position-z={z} layers={NO_INK} castShadow={shadow} receiveShadow={billboard && characterShadows === "everything"} />
          {lit.reverse ? <mesh geometry={geometry} material={lit.reverse.material} position-z={-z} layers={NO_INK} /> : null}
          {wall ? (
            <mesh geometry={wall} layers={NO_INK} castShadow={shadow}>
              <meshLambertMaterial color={edge} side={THREE.DoubleSide} />
            </mesh>
          ) : null}
        </group>
      </group>
      {shadow ? <ContactShadow position={position} turn={billboard ? undefined : turn} size={height * 0.28} /> : null}
    </>
  );
};


// Each piece in the world's look: drawn, or in real materials (realset.tsx) when the world is real. The real
// one is looked up at render time: realset.tsx imports this file, so it may not be loaded yet when this one runs.
export const Block: typeof ToonBlock = (p) => (useWorldLook() === "real" ? <RealBlock {...(p as React.ComponentProps<typeof RealBlock>)} /> : <ToonBlock {...p} />);
export const Post: typeof ToonPost = (p) => (useWorldLook() === "real" ? <RealPost {...(p as React.ComponentProps<typeof RealPost>)} /> : <ToonPost {...p} />);
export const Ball: typeof ToonBall = (p) => (useWorldLook() === "real" ? <RealBall {...(p as React.ComponentProps<typeof RealBall>)} /> : <ToonBall {...p} />);
export const Ground: typeof ToonGround = (p) => (useWorldLook() === "real" ? <RealGround {...(p as React.ComponentProps<typeof RealGround>)} /> : <ToonGround {...p} />);
export const Strip: typeof ToonStrip = (p) => (useWorldLook() === "real" ? <RealStrip {...(p as React.ComponentProps<typeof RealStrip>)} /> : <ToonStrip {...p} />);
export const Rock: typeof ToonRock = (p) => (useWorldLook() === "real" ? <RealRock {...(p as React.ComponentProps<typeof RealRock>)} /> : <ToonRock {...p} />);
export const Cloud: typeof ToonCloud = (p) => (useWorldLook() === "real" ? <RealCloud {...(p as React.ComponentProps<typeof RealCloud>)} /> : <ToonCloud {...p} />);
export const Hills: typeof ToonHills = (p) => (useWorldLook() === "real" ? <RealHills {...(p as React.ComponentProps<typeof RealHills>)} /> : <ToonHills {...p} />);
export const House: typeof ToonHouse = (p) => (useWorldLook() === "real" ? <RealHouse {...(p as React.ComponentProps<typeof RealHouse>)} /> : <ToonHouse {...p} />);
export const Fence: typeof ToonFence = (p) => (useWorldLook() === "real" ? <RealFence {...(p as React.ComponentProps<typeof RealFence>)} /> : <ToonFence {...p} />);
export const Lamp: typeof ToonLamp = (p) => (useWorldLook() === "real" ? <RealLamp {...(p as React.ComponentProps<typeof RealLamp>)} /> : <ToonLamp {...p} />);
export const Water: typeof ToonWater = (p) => (useWorldLook() === "real" ? <RealWater {...(p as React.ComponentProps<typeof RealWater>)} /> : <ToonWater {...p} />);
export const Room: typeof ToonRoom = (p) => (useWorldLook() === "real" ? <RealRoom {...(p as React.ComponentProps<typeof RealRoom>)} /> : <ToonRoom {...p} />);
export const Table: typeof ToonTable = (p) => (useWorldLook() === "real" ? <RealTable {...(p as React.ComponentProps<typeof RealTable>)} /> : <ToonTable {...p} />);
export const Chair: typeof ToonChair = (p) => (useWorldLook() === "real" ? <RealChair {...(p as React.ComponentProps<typeof RealChair>)} /> : <ToonChair {...p} />);
export const Crate: typeof ToonCrate = (p) => (useWorldLook() === "real" ? <RealCrate {...(p as React.ComponentProps<typeof RealCrate>)} /> : <ToonCrate {...p} />);
export const Barrel: typeof ToonBarrel = (p) => (useWorldLook() === "real" ? <RealBarrel {...(p as React.ComponentProps<typeof RealBarrel>)} /> : <ToonBarrel {...p} />);
export const Sign: typeof ToonSign = (p) => (useWorldLook() === "real" ? <RealSign {...(p as React.ComponentProps<typeof RealSign>)} /> : <ToonSign {...p} />);
