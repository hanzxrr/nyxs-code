// Things that hang on a wall: a framed picture (a painting, a photo, a diploma, a painted sign) and a wall clock
// at the time asked. Their back is at `position`, against the wall, and they face +z before `turn`. In the real
// look they are in physical materials (oak or metal frame, glass that catches the sky); in the drawn one, in Toon.
import React, { useEffect, useMemo } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { type Vec3 } from "./math";
import { shade } from "./puppet";
import { loadTexture, usePhotoMaterial } from "./realset";
import { Toon, useLoaded } from "./stage";
import { useWorld, useWorldLook } from "./World";

type Hung = { position?: Vec3; /** Degrees around the vertical: 0 faces +z, 90 faces +x. */ turn?: number };
const hung = (p: Hung) => ({ position: (p.position ?? [0, 1.6, 0]) as [number, number, number], "rotation-y": ((p.turn ?? 0) * Math.PI) / 180 });

export type FrameKind = "wood" | "metal" | "gilt" | "none";

export type PictureProps = Hung & {
  /** [width, height] in metres, frame included. */
  size?: readonly [number, number];
  /** Drawn on a canvas `px` wide: a painting, a diploma, a poster. */
  draw?: (c: CanvasRenderingContext2D, w: number, h: number) => void;
  /** Or a picture of the project: `media/x.jpg`. */
  src?: string;
  /** Pixels across the canvas of `draw` (default 768). */
  px?: number;
  /** Oak, brushed metal, gilded, or no frame (a sign or a poster stuck to the wall). */
  frame?: FrameKind;
  /** Colour of the frame: the wood's stain, the metal's. */
  frameColor?: string;
  /** Width of the frame's moulding, metres (default 6% of the shorter side). */
  border?: number;
  /** A white card between frame and picture, this many metres wide (0 for none). */
  mat?: number;
  /** Glass over it (default true when framed). */
  glass?: boolean;
  /** Redraw `draw` each frame (a moving picture, a clock face). Otherwise it is drawn once per `drawKey`. */
  drawKey?: string | number;
};

/** A picture hung on a wall: frame, card, glass and the picture, drawn on a canvas or loaded from the project. */
export const Picture: React.FC<PictureProps> = ({ size = [0.6, 0.45], draw, src, px = 768, frame = "wood", frameColor, border, mat = 0, glass, drawKey, ...place }) => {
  const real = useWorldLook() === "real";
  const [w, h] = size;
  const b = frame === "none" ? 0 : (border ?? Math.min(w, h) * 0.06);
  const depth = frame === "none" ? 0.012 : Math.max(0.025, b * 0.7);
  const inner: [number, number] = [w - b * 2, h - b * 2];
  const art: [number, number] = [inner[0] - mat * 2, inner[1] - mat * 2];
  const image = useLoaded(src ? `picture ${src}` : "picture none", async () => (src ? loadTexture(src, true).then((t) => {
    const c = t.clone();
    c.wrapS = c.wrapT = THREE.ClampToEdgeWrapping;
    c.needsUpdate = true;
    return c;
  }) : null));
  const drawn = useMemo(() => {
    if (!draw) return null;
    const c = document.createElement("canvas");
    c.width = px;
    c.height = Math.max(8, Math.round((px * art[1]) / art[0]));
    draw(c.getContext("2d")!, c.width, c.height);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }, [draw, px, art[0], art[1], drawKey]);
  useEffect(() => () => drawn?.dispose(), [drawn]);
  const map = drawn ?? image;
  const withGlass = (glass ?? frame !== "none") && real;
  return (
    <group {...hung(place)}>
      {b > 0 ? <FrameBars size={size} border={b} depth={depth} kind={frame} color={frameColor} real={real} /> : null}
      {mat > 0 ? (
        <mesh position={[0, 0, depth * 0.3]} receiveShadow>
          <planeGeometry args={inner} />
          {real ? <meshStandardMaterial color="#f3efe6" roughness={0.9} /> : <Toon color="#f3efe6" />}
        </mesh>
      ) : null}
      {frame === "none" ? (
        <mesh position-z={depth / 2} castShadow receiveShadow>
          <boxGeometry args={[w, h, depth]} />
          {real ? <meshStandardMaterial color={shade(frameColor ?? "#d9cdb4", -0.1)} roughness={0.8} /> : <Toon color={shade(frameColor ?? "#d9cdb4", -0.1)} />}
        </mesh>
      ) : (
        <mesh position-z={depth * 0.12} receiveShadow>
          <boxGeometry args={[inner[0], inner[1], depth * 0.24]} />
          {real ? <meshStandardMaterial color="#2a2420" roughness={0.9} /> : <Toon color="#2a2420" />}
        </mesh>
      )}
      {map ? (
        <mesh position={[0, 0, frame === "none" ? depth + 0.001 : depth * 0.4]} receiveShadow>
          <planeGeometry args={frame === "none" ? [w, h] : art} />
          {real ? <meshStandardMaterial map={map} roughness={0.8} /> : <meshBasicMaterial map={map} toneMapped={false} />}
        </mesh>
      ) : null}
      {withGlass ? <Glass size={inner} z={depth * 0.75} /> : null}
    </group>
  );
};

const Glass: React.FC<{ size: readonly [number, number]; z: number; round?: boolean }> = ({ size, z, round }) => {
  const m = useMemo(() => new THREE.MeshPhysicalMaterial({ color: "#ffffff", roughness: 0.03, metalness: 0, transparent: true, opacity: 0.12, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.5, depthWrite: false }), []);
  useEffect(() => () => m.dispose(), [m]);
  return (
    <mesh position-z={z} material={m} renderOrder={3}>
      {round ? <circleGeometry args={[size[0] / 2, 64]} /> : <planeGeometry args={[size[0], size[1]]} />}
    </mesh>
  );
};

/** The frame's material: oak in its photo, brushed metal, or gold leaf. */
function useFrameMaterial(kind: FrameKind, color: string | undefined, real: boolean) {
  const oak = usePhotoMaterial(real && kind === "wood" ? "wood" : null, color ?? "#6b4428", { roughness: 0.6 });
  const metal = useMemo(
    () =>
      kind === "metal"
        ? new THREE.MeshStandardMaterial({ color: color ?? "#b8bcc2", metalness: 1, roughness: 0.32 })
        : kind === "gilt"
          ? new THREE.MeshStandardMaterial({ color: color ?? "#d4a84a", metalness: 1, roughness: 0.28 })
          : null,
    [kind, color],
  );
  useEffect(() => () => metal?.dispose(), [metal]);
  return kind === "wood" ? oak : metal;
}

const FrameBars: React.FC<{ size: readonly [number, number]; border: number; depth: number; kind: FrameKind; color?: string; real: boolean }> = ({ size, border: b, depth, kind, color, real }) => {
  const [w, h] = size;
  const m = useFrameMaterial(kind, color, real);
  const bars = useMemo(() => {
    const r = Math.min(b, depth) * 0.3;
    const bar = (bw: number, bh: number) => new RoundedBoxGeometry(bw, bh, depth, 2, r);
    return { across: bar(w, b), up: bar(b, h - b * 2) };
  }, [w, h, b, depth]);
  useEffect(() => () => { bars.across.dispose(); bars.up.dispose(); }, [bars]);
  const toonColor = color ?? (kind === "wood" ? "#6b4428" : kind === "gilt" ? "#d4a84a" : "#b8bcc2");
  const at: [number, number, number, THREE.BufferGeometry][] = [
    [0, h / 2 - b / 2, depth / 2, bars.across],
    [0, -h / 2 + b / 2, depth / 2, bars.across],
    [-w / 2 + b / 2, 0, depth / 2, bars.up],
    [w / 2 - b / 2, 0, depth / 2, bars.up],
  ];
  return (
    <>
      {at.map(([x, y, z, g], i) =>
        real ? (
          m ? <mesh key={i} geometry={g} material={m} position={[x, y, z]} castShadow receiveShadow /> : null
        ) : (
          <mesh key={i} geometry={g} position={[x, y, z]} castShadow receiveShadow>
            <Toon color={toonColor} />
          </mesh>
        ),
      )}
    </>
  );
};

/** "10:10", "18:45:30", or minutes after midnight. */
export type ClockTime = string | number;

function clockSeconds(time: ClockTime) {
  if (typeof time === "number") return time * 60;
  const [hh = 0, mm = 0, ss = 0] = time.split(":").map(Number);
  return hh * 3600 + mm * 60 + ss;
}

export type WallClockProps = Hung & {
  /** The time it shows: "10:10" (default), "18:45:30", or minutes after midnight. */
  time?: ClockTime;
  /** It keeps going with the frames (the second hand ticks). */
  running?: boolean;
  /** Diameter in metres (default 0.32). */
  size?: number;
  /** The rim: wood, metal, gilt. */
  rim?: Exclude<FrameKind, "none">;
  rimColor?: string;
  face?: string;
  /** Numbers on the face: arabic, roman, or ticks only. */
  numerals?: "arabic" | "roman" | "none";
  /** A red second hand (default true). */
  seconds?: boolean;
};

/** A round wall clock: rim, printed face, three hands at the asked time, glass over it. */
export const WallClock: React.FC<WallClockProps> = ({ time = "10:10", running = false, size = 0.32, rim = "wood", rimColor, face = "#f6f2e8", numerals = "arabic", seconds = true, ...place }) => {
  const real = useWorldLook() === "real";
  const { frame } = useWorld();
  const r = size / 2;
  const t = clockSeconds(time) + (running ? frame / 30 : 0);
  const tick = running ? Math.floor(t) : t;
  const angle = (part: number) => -part * Math.PI * 2;
  const hourA = angle(((tick / 3600) % 12) / 12);
  const minA = angle(((tick / 60) % 60) / 60);
  const secA = angle((tick % 60) / 60);
  const dial = useMemo(() => {
    const n = 1024;
    const c = document.createElement("canvas");
    c.width = c.height = n;
    const g = c.getContext("2d")!;
    g.fillStyle = face;
    g.beginPath();
    g.arc(n / 2, n / 2, n / 2, 0, 7);
    g.fill();
    g.strokeStyle = "#1d1d1f";
    g.fillStyle = "#1d1d1f";
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2;
      const big = i % 5 === 0;
      const r0 = n * (big ? 0.4 : 0.43);
      g.lineWidth = big ? 12 : 4;
      g.beginPath();
      g.moveTo(n / 2 + Math.sin(a) * r0, n / 2 - Math.cos(a) * r0);
      g.lineTo(n / 2 + Math.sin(a) * n * 0.465, n / 2 - Math.cos(a) * n * 0.465);
      g.stroke();
    }
    if (numerals !== "none") {
      const roman = ["XII", "I", "II", "III", "IIII", "V", "VI", "VII", "VIII", "IX", "X", "XI"];
      g.font = `${numerals === "roman" ? 500 : 600} ${numerals === "roman" ? 74 : 92}px Georgia, "Times New Roman", serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        g.fillText(numerals === "roman" ? roman[i] : String(i === 0 ? 12 : i), n / 2 + Math.sin(a) * n * 0.32, n / 2 - Math.cos(a) * n * 0.32);
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }, [face, numerals]);
  useEffect(() => () => dial.dispose(), [dial]);
  const rimM = useFrameMaterial(rim, rimColor, real);
  const hand = useMemo(() => (real ? new THREE.MeshStandardMaterial({ color: "#151517", metalness: 0.5, roughness: 0.4 }) : null), [real]);
  const red = useMemo(() => (real ? new THREE.MeshStandardMaterial({ color: "#c2261c", metalness: 0.3, roughness: 0.4 }) : null), [real]);
  useEffect(() => () => { hand?.dispose(); red?.dispose(); }, [hand, red]);
  const depth = r * 0.28;
  const Hand: React.FC<{ a: number; length: number; width: number; z: number; colour: "dark" | "red" }> = ({ a, length, width, z, colour }) => (
    <group rotation-z={a} position-z={z}>
      <mesh position-y={length / 2 - length * 0.12} material={real ? (colour === "red" ? red! : hand!) : undefined} castShadow>
        <boxGeometry args={[width, length, 0.003]} />
        {real ? null : <Toon color={colour === "red" ? "#c2261c" : "#151517"} />}
      </mesh>
    </group>
  );
  return (
    <group {...hung(place)}>
      <mesh rotation-x={Math.PI / 2} position-z={depth / 2} material={real ? (rimM ?? undefined) : undefined} castShadow receiveShadow>
        <cylinderGeometry args={[r, r, depth, 64, 1, true]} />
        {real ? null : <Toon color={rimColor ?? "#6b4428"} side={THREE.DoubleSide} />}
      </mesh>
      <mesh position-z={depth} material={real ? (rimM ?? undefined) : undefined} castShadow>
        <torusGeometry args={[r * 0.97, r * 0.06, 12, 64]} />
        {real ? null : <Toon color={rimColor ?? "#6b4428"} />}
      </mesh>
      <mesh position-z={depth * 0.35} receiveShadow>
        <circleGeometry args={[r * 0.95, 64]} />
        {real ? <meshStandardMaterial map={dial} roughness={0.6} /> : <meshBasicMaterial map={dial} toneMapped={false} />}
      </mesh>
      <Hand a={hourA} length={r * 0.6} width={r * 0.07} z={depth * 0.4} colour="dark" />
      <Hand a={minA} length={r * 0.88} width={r * 0.045} z={depth * 0.45} colour="dark" />
      {seconds ? <Hand a={secA} length={r * 0.95} width={r * 0.015} z={depth * 0.5} colour="red" /> : null}
      <mesh position-z={depth * 0.52} rotation-x={Math.PI / 2}>
        <cylinderGeometry args={[r * 0.04, r * 0.04, 0.006, 16]} />
        {real ? <meshStandardMaterial color="#151517" metalness={0.6} roughness={0.3} /> : <Toon color="#151517" />}
      </mesh>
      {real ? <Glass size={[r * 1.9, r * 1.9]} z={depth * 0.9} round /> : null}
    </group>
  );
};

