// Cartoon effects. Each starts at a frame and plays on its own, the same on every machine; puffs end
// by shrinking (not fading), so they stay drawn and keep their outline.
import { useFrame } from "@react-three/fiber";
import React, { useMemo, useRef } from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import * as THREE from "three";
import { smoothAlpha } from "./card";
import { clamp, dist3, pointAt, rnd, rnd1, smoother, type Point, type Vec3 } from "./math";
import { NO_INK } from "./pipeline";
import { Rain } from "./storm";
import { RealFlakes } from "./weatherreal";
import { useWorld, useWorldLook } from "./World";

type Drawn = "puff" | "star" | "spark" | "burst" | "drop" | "flake" | "heart" | "note" | "leaf";
const INK = "#2a1a2c";
const textures = new Map<string, THREE.CanvasTexture>();

function fxTexture(kind: Drawn, color: string) {
  const key = `${kind}|${color}`;
  const hit = textures.get(key);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.translate(128, 128);
  g.lineJoin = g.lineCap = "round";
  g.strokeStyle = INK;
  g.fillStyle = color;
  const path = new Path2D();
  const points = (n: number, r0: number, r1: number) => {
    for (let i = 0; i < n * 2; i++) {
      const a = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2;
      const r = i % 2 ? r1 : r0 * (kind === "burst" ? 0.82 + 0.18 * rnd("burst", i) : 1);
      path.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    path.closePath();
  };
  let outline = 9;
  if (kind === "puff") {
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      path.moveTo(Math.cos(a) * 50 + 48, Math.sin(a) * 46);
      path.arc(Math.cos(a) * 50, Math.sin(a) * 46, 44 + 10 * rnd("puff", i), 0, 7);
    }
  } else if (kind === "star") points(5, 108, 46);
  else if (kind === "burst") points(11, 118, 70);
  else if (kind === "spark") {
    points(4, 112, 26);
    outline = 0;
  } else if (kind === "drop") {
    path.moveTo(0, -104);
    path.bezierCurveTo(70, -10, 62, 80, 0, 84);
    path.bezierCurveTo(-62, 80, -70, -10, 0, -104);
  } else if (kind === "flake") {
    path.arc(0, 0, 70, 0, 7);
    // Snow gets a soft blue-grey rim, not the ink: plain white on a pale sky could not be seen at all.
    // Glowing motes keep none.
    const white = color.toLowerCase() === "#ffffff";
    g.strokeStyle = "rgba(120,146,184,0.75)";
    outline = white ? 5 : 0;
  } else if (kind === "heart") {
    path.moveTo(0, 92);
    path.bezierCurveTo(-150, -10, -80, -120, 0, -46);
    path.bezierCurveTo(80, -120, 150, -10, 0, 92);
  } else if (kind === "note") {
    path.ellipse(-30, 70, 44, 34, -0.3, 0, 7);
    path.rect(4, -96, 18, 166);
    path.moveTo(4, -96);
    path.bezierCurveTo(60, -70, 80, -40, 66, 0);
    path.bezierCurveTo(60, -30, 40, -44, 4, -50);
    path.closePath();
  } else {
    path.moveTo(0, -100);
    path.quadraticCurveTo(84, -20, 0, 100);
    path.quadraticCurveTo(-84, -20, 0, -100);
  }
  if (outline) {
    g.lineWidth = outline * 2;
    g.stroke(path);
    g.save();
    g.translate(2, 5);
    g.stroke(path);
    g.restore();
  }
  g.fill(path);
  if (kind === "puff") {
    g.save();
    g.clip(path);
    g.fillStyle = "rgba(60,30,90,0.16)";
    g.beginPath();
    g.arc(-14, -18, 112, 0, 7);
    g.rect(140, -140, -280, 280);
    g.fill("evenodd");
    g.restore();
  }
  if (kind === "burst") {
    g.fillStyle = "#fffdf2";
    g.beginPath();
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2 - Math.PI / 2;
      const r = i % 2 ? 40 : 70;
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  textures.set(key, t);
  return t;
}

type Bit = { pos: Vec3; size: number; spin: number };

/** Flat bits that face the camera. `lit` ones are opaque and hide what is behind; others glow. */
const Bits: React.FC<{ kind: Drawn; color: string; bits: readonly Bit[]; glow?: number; max: number }> = ({ kind, color, bits, glow = 0, max }) => {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const { light } = useWorld();
  const material = useMemo(() => {
    const m = glow
      ? new THREE.MeshBasicMaterial({ map: fxTexture(kind, "#ffffff"), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })
      : new THREE.MeshBasicMaterial({ map: fxTexture(kind, color), alphaTest: 0.5, alphaToCoverage: true });
    if (!glow) m.onBeforeCompile = smoothAlpha;
    return m;
  }, [kind, color, glow]);
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), q: new THREE.Quaternion(), z: new THREE.Quaternion(), p: new THREE.Vector3(), s: new THREE.Vector3(), axis: new THREE.Vector3(0, 0, 1) }), []);
  useFrame(({ camera }) => {
    const im = mesh.current;
    if (!im) return;
    if (glow) material.color.set(color).multiplyScalar(glow);
    else {
      // Unlit cards in a lit world: they take the mood's brightness so they don't shine at night.
      const k = clamp((light.sunIntensity + light.ambientIntensity) / 3.3, 0.42, 1.06);
      material.color.set(light.ambientSky).lerp(new THREE.Color("#ffffff"), 0.72).multiplyScalar(k);
    }
    const n = Math.min(bits.length, max);
    for (let i = 0; i < n; i++) {
      const b = bits[i];
      tmp.q.copy(camera.quaternion).multiply(tmp.z.setFromAxisAngle(tmp.axis, b.spin));
      tmp.m.compose(tmp.p.set(b.pos[0], b.pos[1], b.pos[2]), tmp.q, tmp.s.setScalar(Math.max(0.0001, b.size)));
      im.setMatrixAt(i, tmp.m);
    }
    im.count = n;
    im.instanceMatrix.needsUpdate = true;
  }, -4);
  return (
    <instancedMesh ref={mesh} args={[undefined, material, max]} layers={NO_INK} frustumCulled={false} renderOrder={glow ? 6 : 0}>
      <planeGeometry args={[1, 1]} />
    </instancedMesh>
  );
};

type Timed = { at: number; /** Frames it lasts. */ over?: number; position: Point; seed?: number };
const life = (frame: number, at: number, over: number) => (frame < at || frame >= at + over ? -1 : (frame - at) / over);

// The effects are always realistic now: soft smoke and dust, glowing sparks, a fireball, solid hearts.
export { RealBurst as Burst, RealDust as Dust, RealFloaters as Floaters, RealSmoke as Smoke, RealSparks as Sparks, RealTrail as Trail } from "./fxreal";

/** Rain, snow, falling leaves or floating motes around whatever the camera looks at. */
export const Weather: React.FC<WeatherProps> = (p) => (p.kind === "rain" ? <Rain amount={p.amount} range={p.range} seed={p.seed} /> : <Flakes {...p} kind={p.kind ?? "snow"} />);

type WeatherProps = { kind?: "rain" | "snow" | "leaves" | "motes"; amount?: number; range?: number; seed?: number; color?: string };
type FlakesProps = WeatherProps & { kind: "snow" | "leaves" | "motes" };
/** In the real look: soft snow, photographed leaves, glinting motes. */
const Flakes: React.FC<FlakesProps> = (p) => (useWorldLook() === "real" ? <RealFlakes {...p} /> : <ToonFlakes {...p} />);
const ToonFlakes: React.FC<FlakesProps> = ({ kind, amount = 1, range = 12, seed = 1, color }) => {
  const { frame, camera } = useWorld();
  const setup = {
    snow: { n: 900, fall: 1.1, size: 0.12, drift: 0.5, draw: "flake" as const, color: "#ffffff" },
    leaves: { n: 46, fall: 0.9, size: 0.2, drift: 1, draw: "leaf" as const, color: "#e0842f" },
    motes: { n: 70, fall: -0.12, size: 0.05, drift: 0.35, draw: "flake" as const, color: "#ffe9b0" },
  }[kind];
  const n = Math.round(setup.n * amount);
  const s = frame / 30;
  const top = range * 0.9;
  const bits = useMemo(() => Array.from({ length: n }, (_, i) => ({ x: rnd1("wx", seed, i), y: rnd("wy", seed, i), z: rnd1("wz", seed, i), k: rnd("wk", seed, i) })), [n, seed]);
  // A box fixed in the world, not on the camera: drops don't travel with it.
  const cx = Math.round(camera.look[0] / range) * range;
  const cz = Math.round(camera.look[2] / range) * range;
  return (
    <Bits
      kind={setup.draw}
      color={color ?? setup.color}
      max={n}
      glow={kind === "motes" ? 1.1 : 0}
      bits={bits.map((b) => {
        const speed = setup.fall * (0.7 + 0.6 * b.k);
        const y = (((b.y * top - s * speed) % top) + top) % top;
        const pos: Vec3 = [cx + b.x * range + Math.sin(s * (0.5 + b.k) + b.k * 9) * setup.drift, y, cz + b.z * range + Math.cos(s * 0.6 + b.k * 7) * setup.drift * 0.6];
        return {
          // One that floats right past the lens would be a blob over the picture.
          pos, size: setup.size * (0.6 + 0.8 * b.k) * clamp((dist3(pos, camera.pos) - 2) / 3), spin: s * (1 + b.k) + b.k * 6,
        };
      })}
    />
  );
};

/** A flash over the whole picture. Goes beside <World>, not inside. */
export const Flash: React.FC<{ at: number; over?: number; color?: string; strength?: number }> = ({ at, over = 6, color = "#ffffff", strength = 1 }) => {
  const frame = useCurrentFrame();
  if (frame < at || frame >= at + over) return null;
  return <AbsoluteFill style={{ background: color, opacity: strength * (1 - (frame - at) / over) ** 1.4 }} />;
};

/** Fades from or to a colour. Goes beside <World>. */
export const Fade: React.FC<{ from: number; to: number; out?: boolean; color?: string }> = ({ from, to, out, color = "#0b0714" }) => {
  const frame = useCurrentFrame();
  const t = interpolate(frame, [from, to], out ? [0, 1] : [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return t > 0 ? <AbsoluteFill style={{ background: color, opacity: t }} /> : null;
};

/** Speed lines from the edges towards a point of the picture (0..1), thin and soft like a streak of motion blur. Goes beside <World>. */
export const SpeedLines: React.FC<{ from: number; to: number; center?: readonly [number, number]; color?: string; count?: number; seed?: number }> = ({
  from, to, center = [0.5, 0.45], color = "#ffffff", count = 90, seed = 1,
}) => {
  const frame = useCurrentFrame();
  if (frame < from || frame > to) return null;
  const cx = center[0] * 100;
  const cy = center[1] * 178;
  const shapes = Array.from({ length: count }, (_, i) => {
    const a = (i / count) * Math.PI * 2 + rnd1("la", seed, i, frame - from) * 0.05;
    const inner = 0.22 + 0.3 * rnd("li", seed, i, frame - from);
    const w = 0.003 + 0.006 * rnd("lw", seed, i, frame - from);
    const pt = (r: number, d: number) => `${(center[0] + Math.cos(a + d) * r) * 100},${(center[1] * 1.78 + Math.sin(a + d) * r * 1.78) * 100}`;
    return <polygon key={i} points={`${pt(inner, 0)} ${pt(1.5, w)} ${pt(1.5, -w)}`} fillOpacity={0.4 + 0.45 * rnd("lo", seed, i, frame - from)} />;
  });
  const id = `speed${seed}`;
  return (
    <AbsoluteFill>
      <svg viewBox="0 0 100 178" preserveAspectRatio="none" style={{ width: "100%", height: "100%" }}>
        <defs>
          <radialGradient id={`${id}g`} cx={cx} cy={cy} r={70} gradientUnits="userSpaceOnUse">
            <stop offset="0.25" stopColor="#fff" stopOpacity={0} />
            <stop offset="0.75" stopColor="#fff" stopOpacity={0.8} />
            <stop offset="1" stopColor="#fff" stopOpacity={1} />
          </radialGradient>
          <mask id={`${id}m`}>
            <rect x={0} y={0} width={100} height={178} fill={`url(#${id}g)`} />
          </mask>
          <filter id={`${id}b`} x="-10%" y="-10%" width="120%" height="120%">
            <feGaussianBlur stdDeviation={0.22} />
          </filter>
        </defs>
        <g mask={`url(#${id}m)`} filter={`url(#${id}b)`} fill={color}>
          {shapes}
        </g>
      </svg>
    </AbsoluteFill>
  );
};
