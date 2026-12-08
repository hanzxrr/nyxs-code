// Roads and what lines them: lanes with painted markings, guardrails, sound walls, power poles with
// their sagging wires and an overhead sign. A road runs along z before `turn`, like `Strip`.
import React, { useEffect, useMemo } from "react";
import * as THREE from "three";
import { glossMaterial, useGlossLight } from "./gloss";
import { rnd, rnd1, type Vec3 } from "./math";
import { paint } from "./paint";
import { shade } from "./puppet";
import { at, Block, Post, Toon, type Place } from "./stage";
import { RealGantry, RealGuardrail, RealRoad, RealSoundWall } from "./roadreal";
import { useWorld, useWorldLook } from "./World";

export type RoadProps = Place & {
  /** Metres along z. */
  length?: number;
  lanes?: number;
  laneWidth?: number;
  /** Paved shoulder outside the edge lines, each side. */
  shoulder?: number;
  /** "dash" between all lanes, or a double yellow line in the middle (two ways). */
  divider?: "dash" | "yellow";
  color?: string;
  /** After rain: a dark mirror that shows the sky and the lamps. */
  wet?: boolean;
};

/** Metres of one dash and its gap, as painted on a highway. */
const DASH = 3;
const CYCLE = 12;

/** Total width of a road, shoulders included. */
export const roadWidth = (p: Pick<RoadProps, "lanes" | "laneWidth" | "shoulder">) => (p.lanes ?? 2) * (p.laneWidth ?? 3.6) + 2 * (p.shoulder ?? 1.8);

/** The x of a lane's middle (0 is the leftmost, seen looking down -z) for a road at x 0. */
export const laneX = (lane: number, p: Pick<RoadProps, "lanes" | "laneWidth"> = {}) => {
  const n = p.lanes ?? 2;
  const w = p.laneWidth ?? 3.6;
  return (lane - (n - 1) / 2) * w;
};

const markings = new Map<string, THREE.CanvasTexture>();
/** One cycle of the markings across the whole road, slightly worn: repeats along it. */
function markingTexture(lanes: number, laneWidth: number, shoulder: number, divider: "dash" | "yellow") {
  const key = `${lanes}|${laneWidth}|${shoulder}|${divider}`;
  let t = markings.get(key);
  if (t) return t;
  const width = lanes * laneWidth + 2 * shoulder;
  const pxPerM = 48;
  const c = document.createElement("canvas");
  c.width = Math.round(width * pxPerM);
  c.height = CYCLE * pxPerM;
  const g = c.getContext("2d")!;
  const line = (xm: number, wm: number, color: string, dashed: boolean) => {
    g.fillStyle = color;
    const x = (xm + width / 2) * pxPerM - (wm * pxPerM) / 2;
    if (dashed) g.fillRect(x, 0, wm * pxPerM, DASH * pxPerM);
    else g.fillRect(x, 0, wm * pxPerM, c.height);
  };
  const edge = (lanes * laneWidth) / 2;
  line(-edge, 0.15, "#f3f1ea", false);
  line(edge, 0.15, "#f3f1ea", false);
  const middle = divider === "yellow" && lanes % 2 === 0 ? lanes / 2 : -1;
  for (let i = 1; i < lanes; i++) {
    const x = -edge + i * laneWidth;
    if (i === middle) {
      line(x - 0.12, 0.12, "#f2b52a", false);
      line(x + 0.12, 0.12, "#f2b52a", false);
    } else line(x, 0.14, "#f3f1ea", true);
  }
  // Worn paint: the road shows through in specks.
  g.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 900; i++) {
    g.globalAlpha = 0.25 + 0.5 * rnd("wear", key, i);
    g.beginPath();
    g.arc(rnd("wx", key, i) * c.width, rnd("wy", key, i) * c.height, 1 + 2.5 * rnd("wr", key, i), 0, Math.PI * 2);
    g.fill();
  }
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  markings.set(key, t);
  return t;
}

/** A road with its lanes painted. `laneX` gives where a car drives in it. In the real look, photographed asphalt and gravel verges. */
export const Road: React.FC<RoadProps> = ({ length = 240, lanes = 2, laneWidth = 3.6, shoulder = 1.8, divider = "dash", color, wet = false, ...place }) =>
  useWorldLook() === "real" ? (
    <RealRoad length={length} lanes={lanes} laneWidth={laneWidth} shoulder={shoulder} divider={divider} tint={color} wet={wet} {...place} />
  ) : (
    <ToonRoad length={length} lanes={lanes} laneWidth={laneWidth} shoulder={shoulder} divider={divider} color={color ?? "#54545e"} wet={wet} {...place} />
  );

const ToonRoad: React.FC<RoadProps> = ({ length = 240, lanes = 2, laneWidth = 3.6, shoulder = 1.8, divider = "dash", color = "#54545e", wet = false, ...place }) => {
  const { light, sun } = useWorld();
  useGlossLight(light, sun);
  const width = lanes * laneWidth + 2 * shoulder;
  const lines = markingTexture(lanes, laneWidth, shoulder, divider);
  const lineMap = useMemo(() => {
    const t = lines.clone();
    t.repeat.set(1, length / CYCLE);
    t.needsUpdate = true;
    return t;
  }, [lines, length]);
  useEffect(() => () => lineMap.dispose(), [lineMap]);
  const surface = useMemo(() => {
    const base = paint("asphalt", wet ? shade(color, -0.25) : color, [width / 4, length / 4]);
    return wet ? glossMaterial(color, "wet", 0, base) : null;
  }, [wet, color, width, length]);
  return (
    <group {...at(place)}>
      <mesh rotation-x={-Math.PI / 2} position-y={0.012} receiveShadow material={surface ?? undefined}>
        <planeGeometry args={[width, length]} />
        {surface ? null : <Toon paint="asphalt" color={color} repeat={[width / 4, length / 4]} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />}
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={0.02} receiveShadow>
        <planeGeometry args={[width, length]} />
        <meshToonMaterial map={lineMap} transparent depthWrite={false} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
      </mesh>
      {/* Curbs: the road's edge catches the light. */}
      {[-1, 1].map((k) => (
        <Block key={k} position={[k * (width / 2 + 0.12), 0, 0]} size={[0.24, 0.1, length]} color="#bdb8ad" tile={1} />
      ))}
    </group>
  );
};

/** A steel guardrail along x before `turn`: posts every 2 m and the wavy beam. The road is on its +z side. */
export const Guardrail: React.FC<Place & { length?: number }> = ({ length = 40, ...place }) =>
  useWorldLook() === "real" ? <RealGuardrail length={length} {...place} /> : <ToonGuardrail length={length} {...place} />;

const ToonGuardrail: React.FC<Place & { length?: number }> = ({ length = 40, ...place }) => {
  const steel = glossMaterial("#aeb4bd", { reflect: [0.25, 0.6], spec: 1.8, spot: 0.993, tinted: true });
  const n = Math.max(1, Math.round(length / 2));
  return (
    <group {...at(place)}>
      {Array.from({ length: n + 1 }, (_, i) => (
        <mesh key={i} position={[-length / 2 + (length * i) / n, 0.38, -0.08]} material={steel} castShadow>
          <boxGeometry args={[0.1, 0.76, 0.1]} />
        </mesh>
      ))}
      {[0.5, 0.64].map((y) => (
        <mesh key={y} position={[0, y, 0]} material={steel} castShadow receiveShadow>
          <boxGeometry args={[length, 0.13, 0.06]} />
        </mesh>
      ))}
    </group>
  );
};

/** Concrete panels between posts, along x before `turn`: the highway's sound wall. */
export const SoundWall: React.FC<Place & { length?: number; height?: number; color?: string }> = ({ length = 60, height = 4, color, ...place }) =>
  useWorldLook() === "real" ? (
    <RealSoundWall length={length} height={height} color={color ?? "#b4c2d2"} {...place} />
  ) : (
    <ToonSoundWall length={length} height={height} color={color ?? "#d8d2c4"} {...place} />
  );

const ToonSoundWall: React.FC<Place & { length?: number; height?: number; color?: string }> = ({ length = 60, height = 4, color = "#d8d2c4", ...place }) => {
  const panel = 4;
  const n = Math.max(1, Math.round(length / panel));
  const w = length / n;
  return (
    <group {...at(place)}>
      {Array.from({ length: n }, (_, i) => (
        <Block key={i} position={[-length / 2 + w * (i + 0.5), 0, 0]} size={[w - 0.06, height * (1 - 0.015 * rnd("sw", i)), 0.22]} color={shade(color, 0.03 * rnd1("swc", i))} paint="plaster" tile={3} />
      ))}
      {Array.from({ length: n + 1 }, (_, i) => (
        <Block key={`p${i}`} position={[-length / 2 + w * i, 0, 0.05]} size={[0.26, height + 0.12, 0.32]} color={shade(color, -0.12)} />
      ))}
    </group>
  );
};

export type PolesProps = {
  /** Where the first pole stands, and the step to the next. */
  from: Vec3;
  step: Vec3;
  count?: number;
  height?: number;
  /** Metres the wires hang in the middle of a span. */
  sag?: number;
};

/** A row of wooden power poles with crossarms, and the wires that sag between them. */
export const Poles: React.FC<PolesProps> = ({ from, step, count = 6, height = 9, sag = 0.6 }) => {
  const turn = Math.atan2(step[0], step[2]);
  const spots = Array.from({ length: count }, (_, i): Vec3 => [from[0] + step[0] * i, from[1] + step[1] * i, from[2] + step[2] * i]);
  const ends = [-0.75, 0, 0.75];
  const wires = useMemo(() => {
    const across = new THREE.Vector3(Math.cos(turn), 0, -Math.sin(turn));
    const geos: THREE.BufferGeometry[] = [];
    for (let i = 0; i + 1 < spots.length; i++) {
      for (const e of ends) {
        const a = new THREE.Vector3(...spots[i]).addScaledVector(across, e).setY(height - 0.55 + (e === 0 ? 0.35 : 0));
        const b = new THREE.Vector3(...spots[i + 1]).addScaledVector(across, e).setY(a.y);
        const pts = Array.from({ length: 13 }, (_, k) => {
          const t = k / 12;
          return a.clone().lerp(b, t).setY(a.y - sag * 4 * t * (1 - t));
        });
        geos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.018, 4, false));
      }
    }
    return geos;
  }, [JSON.stringify(spots), height, sag, turn]);
  useEffect(() => () => wires.forEach((g) => g.dispose()), [wires]);
  return (
    <>
      {spots.map((p, i) => (
        <group key={i} position={p as [number, number, number]} rotation-y={turn + Math.PI / 2}>
          <Post radius={0.15} topRadius={0.12} height={height} color="#6b4c36" paint="wood" tile={1.5} />
          <Block position={[0, height - 0.75, 0]} size={[0.12, 0.14, 1.9]} color="#5c412f" />
          {ends.map((e) => (
            <Post key={e} position={[0, height - 0.6 + (e === 0 ? 0.35 : 0), e]} radius={0.05} topRadius={0.035} height={0.14} color="#7fa7b8" />
          ))}
          {i % 3 === 1 ? <Post position={[0.25, height - 2.2, 0]} radius={0.22} height={0.7} color="#8a9096" /> : null}
        </group>
      ))}
      {wires.map((g, i) => (
        <mesh key={i} geometry={g}>
          <Toon color="#25232b" />
        </mesh>
      ))}
    </>
  );
};

/** An overhead sign over the road, on two posts and a truss: green board, white words. */
export const Gantry: React.FC<Place & { text: string; span?: number; height?: number; board?: string }> = ({ text, span = 14, height = 6, board = "#1d6b45", ...place }) =>
  useWorldLook() === "real" ? (
    <RealGantry text={text} span={span} height={height} board={board} {...place} />
  ) : (
    <ToonGantry text={text} span={span} height={height} board={board} {...place} />
  );

const ToonGantry: React.FC<Place & { text: string; span?: number; height?: number; board?: string }> = ({ text, span = 14, height = 6, board = "#1d6b45", ...place }) => {
  const map = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = 384;
    const g = c.getContext("2d")!;
    g.fillStyle = board;
    g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = "#f3f1ea";
    g.lineWidth = 10;
    g.beginPath();
    g.roundRect(18, 18, c.width - 36, c.height - 36, 22);
    g.stroke();
    g.fillStyle = "#f3f1ea";
    g.textAlign = "center";
    g.textBaseline = "middle";
    const lines = text.split("\n");
    const px = Math.min(150, 300 / lines.length);
    g.font = `700 ${px}px system-ui, sans-serif`;
    lines.forEach((l, i) => g.fillText(l, c.width / 2, c.height / 2 + (i - (lines.length - 1) / 2) * px * 1.1, c.width - 90));
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }, [text, board]);
  useEffect(() => () => map.dispose(), [map]);
  const steel = glossMaterial("#9aa1aa", "satin");
  const bw = Math.min(span * 0.42, 6.5);
  return (
    <group {...at(place)}>
      {[-1, 1].map((k) => (
        <mesh key={k} position={[(k * span) / 2, height / 2, 0]} material={steel} castShadow>
          <cylinderGeometry args={[0.2, 0.24, height, 14]} />
        </mesh>
      ))}
      {[0, 0.7].map((y) => (
        <mesh key={y} position={[0, height - 0.2 + y * 0.6, -0.1]} material={steel} castShadow>
          <boxGeometry args={[span, 0.14, 0.14]} />
        </mesh>
      ))}
      <mesh position={[span * 0.12, height + 0.35, 0.12]} castShadow>
        <boxGeometry args={[bw, bw * 0.375, 0.08]} />
        {[0, 1, 2, 3, 5].map((i) => <Toon key={i} attach={`material-${i}`} color={shade(board, -0.3)} />)}
        <meshToonMaterial attach="material-4" map={map} />
      </mesh>
    </group>
  );
};
