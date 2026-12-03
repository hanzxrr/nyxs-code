// The 3D kit in 7 seconds: a walk that the camera follows, a reaction in close-up, an impact and a
// day that turns into night. Every piece comes from "@nyxs/3d"; nothing here runs on a clock.
import React from "react";
import {
  Ball, Barrel, Burst, Bush, Character, Cloud, Crate, Dust, Fence, Flash, Ground, Hills, House, Lamp, Pine, Rock, Sign, Smoke, Sparks, Strip, Table, Tree,
  Trail, Weather, World, clamp, pathAt, useWorld,
  type CameraKey, type Design, type LightKey, type PathKey, type Vec3,
} from "@nyxs/3d";

const OTTO: Design = { skin: "#f1b382", hair: "tuft", hairColor: "#c8552c", outfit: "overalls", top: "#3f6fb8", accent: "#f4d35e", boots: "#7a4326", noseColor: "#e0795a" };
const VERA: Design = { skin: "#a9683f", hair: "bun", hairColor: "#2f2030", outfit: "dress", top: "#2f9c86", accent: "#ffe2a0", boots: "#5a2f3f", height: 1.64, noseSize: 0.9 };
const BAKER: Design = { skin: "#f4c69c", hair: "bald", hairColor: "#6b4a38", hat: "chef", hatColor: "#fff8ea", outfit: "uniform", top: "#fff3e0", bottom: "#7c8aa8", accent: "#d9493b", beard: "moustache", wide: 1.3, height: 1.78 };

const WALK: PathKey[] = [
  { at: 0, pos: [-4.6, 0, 2.6] },
  { at: 78, pos: [0.1, 0, 2.2] },
];
const otto = (f: number): Vec3 => pathAt(WALK, f);
const HIT = 128;
const LOAF: Vec3 = [1.0, 1.0, 1.6];

const CAMERA: CameraKey[] = [
  // Follows the walk from the side and a little ahead.
  { at: 0, pos: (f) => [otto(f)[0] + 1.3, 1.7, 10.4], look: (f) => [otto(f)[0] + 0.5, 1.5, 1.6], fov: 40, push: 0 },
  // He reads the sign.
  { at: 60, pos: [0.5, 1.8, 10.4], look: [0.12, 1.45, 1.2], fov: 34, blur: 4, focus: [0.1, 1.2, 2.2] },
  // Close-up: he can't believe it.
  { at: 92, pos: [0.3, 1.4, 5.4], look: [0.2, 1.2, 2.2], fov: 32, blur: 12, focus: [0.1, 1.3, 2.2], over: 18 },
  // The loaf lands.
  { at: 120, pos: [0.9, 1.7, 9.2], look: [0.66, 1.25, 1.6], fov: 34, blur: 4, roll: -2, over: 12 },
  // Night: wide and high.
  { at: 160, pos: [1.6, 2.6, 12.8], look: [0.8, 1.85, 0.4], fov: 38, over: 44, push: 0.002 },
];

const LIGHT: LightKey[] = [
  { at: 0, light: "day" },
  { at: 140, light: "sunset", over: 34 },
  { at: 176, light: "night", over: 34 },
];

export const Village: React.FC<{ sign?: string }> = ({ sign = "FREE\nBREAD" }) => (
  <>
    <World camera={CAMERA} light={LIGHT} shakes={[{ at: HIT, strength: 0.07 }]}>
      <Place sign={sign} />
      <Character
        design={OTTO}
        path={WALK}
        seed={1}
        face="auto"
        gaze={[0.4, -0.1]}
        expression={[{ at: 0, expression: "happy" }, { at: 72, expression: "confused" }, { at: 98, expression: "shock" }, { at: HIT, expression: "scared" }, { at: 150, expression: "laugh" }]}
        pose={[{ at: 0, pose: "stand" }, { at: 76, pose: "think" }, { at: 98, pose: "stand" }, { at: HIT - 2, pose: "hide", over: 5 }, { at: 150, pose: "cheer" }]}
      />
      <Character design={VERA} position={[2.3, 0, 2.3]} seed={2} face={-0.55} expression={[{ at: 0, expression: "neutral" }, { at: HIT, expression: "shock" }, { at: 152, expression: "love" }]} pose={[{ at: 0, pose: "hips" }, { at: HIT, pose: "hide", over: 5 }, { at: 152, pose: "cheer" }]} />
      <Character design={BAKER} position={[0.9, 0, -0.25]} seed={3} face={0} talk={false} expression={[{ at: 0, expression: "smug" }, { at: HIT + 4, expression: "happy" }]} pose={[{ at: 0, pose: "crossed" }, { at: 112, pose: "pointUp" }, { at: HIT - 5, pose: "point", over: 4 }, { at: 150, pose: "hips" }]} />
      <Loaf />
      <Trail from={0} to={70} path={otto} every={7} size={0.2} />
      <Burst at={HIT} position={[LOAF[0], 1.1, LOAF[2] - 0.4]} size={1.35} />
      <Sparks at={HIT} position={[LOAF[0], 1.2, LOAF[2] + 0.3]} />
      <Dust at={HIT + 1} position={[LOAF[0], 0.86, LOAF[2] + 0.35]} size={0.42} spread={0.85} />
      <Weather kind="motes" range={9} amount={0.7} />
    </World>
    <Flash at={HIT} over={4} strength={0.7} />
  </>
);

/** Falls from the sky onto the table, squashes and settles. */
const Loaf: React.FC = () => {
  const { frame } = useWorld();
  const n = frame - HIT;
  const fall = clamp(-n / 8);
  const squash = n >= 0 ? Math.exp(-n / 4) * Math.cos(n * 1.1) * 0.4 : -fall * 0.15;
  if (n < -8) return null;
  return (
    <group position={[LOAF[0], 0.86 + fall * fall * 5, LOAF[2]]} scale={[1 + squash * 0.6, 1 - squash, 1 + squash * 0.6]}>
      <group scale={[1.5, 0.8, 0.9]}>
        <Ball radius={0.19} color="#d98b3f" />
      </group>
      {[-0.13, 0, 0.13].map((x) => (
        <group key={x} position={[x, 0.2, 0.09]} scale={[0.3, 0.5, 0.8]}>
          <Ball radius={0.1} color="#f4cf8a" />
        </group>
      ))}
    </group>
  );
};

const Place: React.FC<{ sign: string }> = ({ sign }) => (
  <>
    <Ground paint="grass" />
    <Strip position={[0, 0, 2.6]} turn={90} size={[3.2, 60]} paint="cobble" color="#b8a48e" />
    <Strip position={[0.9, 0, -0.2]} size={[2.2, 2.6]} paint="cobble" color="#c4b09a" />
    <House position={[0.9, 0, -4.1]} size={[6, 3.5, 5]} />
    <Smoke position={[2.5, 7.4, -5.1]} size={0.8} />
    <House position={[-7.2, 0, -5]} size={[4.8, 5.4, 5]} floors={2} wall="#d98f74" roof="#5a6b94" door="#6d3f5a" shutters="#efe3c2" />
    <House position={[8.6, 0, -5.6]} size={[5, 4, 5]} wall="#9fc4c0" roof="#b04a52" door="#f0b84a" shutters="#54708f" turn={-14} />
    <House position={[-15, 0, -9]} size={[5, 4, 5]} wall="#e8c98a" roof="#7a4f6a" />
    <House position={[16, 0, -11]} size={[5, 5.6, 5]} floors={2} wall="#eab4a0" roof="#4f7a6a" turn={-10} />
    <Table position={[LOAF[0], 0, LOAF[2] - 0.1]} size={[1.9, 0.84, 0.8]} />
    <Sign position={[-0.85, 0, 0.5]} text={sign} turn={6} />
    <Lamp position={[-2.6, 0, 0.6]} />
    <Lamp position={[4.6, 0, 0.5]} />
    <Crate position={[3.2, 0, -0.5]} turn={14} />
    <Crate position={[3.9, 0, -0.2]} size={0.6} turn={-10} />
    <Barrel position={[-0.9, 0, -1.1]} />
    <Fence position={[-4.3, 0, 0.4]} length={2.6} />
    <Fence position={[7.4, 0, 0.4]} length={4.4} />
    <Tree position={[-4.6, 0, -2.2]} seed={2} />
    <Tree position={[5.4, 0, -2.6]} height={5.2} seed={5} color="#7aa83e" />
    <Tree position={[-11, 0, -3]} height={5.6} seed={7} />
    <Tree position={[12.5, 0, -3]} height={5} seed={9} color="#4f9550" />
    <Pine position={[-18, 0, -16]} height={8} />
    <Pine position={[-11, 0, -18]} height={9} />
    <Pine position={[5, 0, -17]} height={8.5} />
    <Pine position={[21, 0, -19]} height={9} />
    <Bush position={[-2.2, 0, -1.3]} seed={1} />
    <Bush position={[3.9, 0, -1.4]} seed={4} color="#6aa13c" />
    <Bush position={[-6.4, 0, 0.3]} seed={6} />
    <Bush position={[-7.2, 0, 5.2]} seed={8} size={0.7} />
    <Rock position={[4.2, 0, 4.9]} seed={3} />
    <Hills distance={95} height={20} color="#7fa8b8" seed={2} />
    <Hills distance={60} height={11} color="#6fa36a" />
    <Cloud position={[-16, 24, -70]} size={13} seed={1} />
    <Cloud position={[14, 31, -80]} size={16} seed={2} drift={0.014} />
    <Cloud position={[2, 40, -90]} size={14} seed={3} />
  </>
);
