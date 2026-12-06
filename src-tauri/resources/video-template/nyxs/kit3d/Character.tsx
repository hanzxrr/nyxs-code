import { useFrame, useThree } from "@react-three/fiber";
import React, { useEffect, useMemo, useRef } from "react";
import { useRemotionEnvironment, useVideoConfig } from "remotion";
import * as THREE from "three";
import { noteCharacter, useCompositionFrame } from "./audit";
import { edgeGeometry, litCardMaterial, seenWindow } from "./card";
import { clamp, keyAt, lerp, pathAt, pathDistance, smoother, type PathKey, type Vec3 } from "./math";
import { shadowStand } from "./light";
import { NO_INK } from "./pipeline";
import {
  EXPRESSIONS, POSES, babbleAt, blinkAt, breathe, mixFace, mixPose, strideOf, walkPose,
  type Expression, type Face, type Pose, type PoseName,
} from "./poses";
import { BODY_UNITS, CARD_H as DESIGN_H, CARD_W as DESIGN_W, FEET_V, PAD_TOP, PAD_X, drawPuppet, type Design, type Drawing, type Held, type Worn } from "./puppet";
import { HANG_MAX, SIT_UNDER } from "./rig";
import { windAt } from "./wind";
import { useWorldInside } from "./World";

export type ExpressionKey = { at: number; expression: Expression | Partial<Face> };
export type PoseKey = { at: number; pose: PoseName | Partial<Pose>; /** Frames to reach it (default 8). */ over?: number };

export type CharacterProps = {
  /** Who it is, for the checker's report. */
  name?: string;
  design?: Design;
  /** Where the feet are. */
  position?: Vec3;
  /** Walks this path instead: steps follow the metres walked, so the feet don't slide. */
  path?: readonly PathKey[];
  /** Runs from about this speed on, in m/s (default 2.6). */
  runFrom?: number;
  /** Which way it looks: -1 screen left, 0 the camera, 1 screen right. "auto" follows the path, else 0. */
  face?: number | "auto" | "back";
  expression?: Expression | Partial<Face> | readonly ExpressionKey[];
  pose?: PoseName | Partial<Pose> | readonly PoseKey[];
  /** Mouth: true talks on its own; a number or a function of the frame (0..1) follows a voice. */
  talk?: boolean | number | ((frame: number) => number);
  /** Where the eyes point, -1..1 (x right, y down). */
  gaze?: readonly [number, number];
  blink?: boolean;
  /** Its own rhythm of blinks and breathing. Give each character a different one. */
  seed?: number;
  /** Degrees turned around the feet, on screen (a fall, a slide). */
  tilt?: number;
  scale?: number;
  /** The patch under its feet and its long shadow (default true). */
  shadow?: boolean;
  /** Only the long shadow (default true). */
  castShadow?: boolean;
  /** false: it stands still in the world like a cardboard figure, for the camera to go around it. */
  billboard?: boolean;
  /** Degrees around the vertical, when it doesn't turn to the camera. */
  turn?: number;
  /** Metres, when it doesn't turn to the camera (default 0.02). 0 is a sheet with no edge. */
  thickness?: number;
  /** Colours of the plain back and of the cut edge. */
  back?: string;
  edge?: string;
  /** Things in its hands, held for real: hand behind, fingers in front, and the arm gets there. */
  hold?: readonly Held[];
  /** Things it wears, each in its layer: a braid over the arms, a bow tie under them. */
  wear?: readonly Worn[];
  /** Something drawn on the same canvas (the head is ~300 units wide). */
  extra?: Drawing["extra"];
  /**
   * Metres from the floor to the top of what it sits on (a kitchen chair 0.45). Sitting, it is lifted onto
   * it with its feet hanging, and drawn a little nearer the camera than its feet so the seat it is in
   * doesn't cut through it; standing, nothing changes.
   */
  seat?: number;
  /**
   * Where that seat is on the floor. Near it, walking in or getting up, the card is drawn in front of the chair
   * too: the seat is inside the chair, and standing there the chair's legs crossed the legs.
   */
  seatAt?: Vec3;
};

/** Metres a sitter's picture is brought towards the camera: a chair's seat is about 0.45 m deep. */
const SEAT_AHEAD = 0.26;

const CARD_W = DESIGN_W + PAD_X * 2;
const CARD_H = DESIGN_H + PAD_TOP;

/** From a walk to a run little by little: changed at one speed, the arms jumped from one frame to the next. */
function energyAt(speed: number, runFrom: number): number {
  return lerp(0.75 + 0.35 * Math.min(1, speed / 1.4), 1.7, smoother(clamp((speed - runFrom + 1) / 1.6)));
}

/** Cycles walked until `frame`: each stretch at the stride of its own speed, so the feet never slide. */
function stepsAt(path: readonly PathKey[], frame: number, fps: number, height: number, runFrom: number): number {
  let steps = 0;
  let last = pathDistance(path, path[0].at);
  for (let f = path[0].at; f < frame; f++) {
    const to = Math.min(f + 1, frame);
    const now = pathDistance(path, to);
    const speed = ((now - last) / (to - f)) * fps;
    steps += (now - last) / (strideOf(energyAt(speed, runFrom)) * height);
    last = now;
  }
  return steps;
}

function faceAt(e: CharacterProps["expression"], frame: number): Face {
  const of = (x: Expression | Partial<Face>): Face => (typeof x === "string" ? EXPRESSIONS[x] : { ...EXPRESSIONS.neutral, ...x });
  if (!e) return EXPRESSIONS.neutral;
  if (!Array.isArray(e)) return of(e as Expression | Partial<Face>);
  const { key, prev, since } = keyAt(e as readonly ExpressionKey[], frame);
  return prev && since >= 0 ? mixFace(of(prev.expression), of(key.expression), smoother((since + 1) / 5)) : of(key.expression);
}

function namedPose(x: PoseName | Partial<Pose>, frame: number): Pose {
  if (x === "walk") return walkPose((frame / 24) % 1, 1);
  if (x === "run") return walkPose((frame / 16) % 1, 1.7);
  if (typeof x === "string") return POSES[x];
  return { ...POSES.stand, ...x };
}

function poseAt(p: CharacterProps["pose"], frame: number): Pose {
  if (!p) return POSES.stand;
  if (!Array.isArray(p)) return namedPose(p as PoseName | Partial<Pose>, frame);
  const { key, prev, since } = keyAt(p as readonly PoseKey[], frame);
  const to = namedPose(key.pose, frame);
  if (!prev || since < 0) return to;
  const t = clamp((since + 1) / (key.over ?? 8));
  // A touch past the pose and back: arms that stop dead look mechanical.
  return mixPose(namedPose(prev.pose, frame), to, t >= 1 ? 1 : smoother(t) + Math.sin(t * Math.PI) * 0.12 * t);
}

let blob: THREE.CanvasTexture | null = null;
function blobTexture() {
  if (blob) return blob;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, "rgba(255,255,255,1)");
  r.addColorStop(0.45, "rgba(255,255,255,0.75)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  blob = new THREE.CanvasTexture(c);
  return blob;
}

/** The soft dark patch under something that touches the ground. */
export const ContactShadow: React.FC<{ position: Vec3; size?: number; strength?: number; /** Degrees: under a thin card that looks that way. */ turn?: number }> = ({ position, size = 0.5, strength = 0.5, turn }) => (
  <mesh position={[position[0], position[1] + 0.012, position[2]]} rotation={[-Math.PI / 2, 0, ((turn ?? 0) * Math.PI) / 180]} layers={NO_INK} renderOrder={2}>
    <planeGeometry args={[size * 2, size * (turn === undefined ? 1.3 : 0.5)]} />
    <meshBasicMaterial
      map={blobTexture()} color="#1c1038" transparent opacity={strength} depthWrite={false}
      polygonOffset polygonOffsetFactor={-4} polygonOffsetUnits={-4}
    />
  </mesh>
);

const CARD_GEOMETRY = (() => {
  const g = new THREE.PlaneGeometry(CARD_W / BODY_UNITS, CARD_H / BODY_UNITS, 12, 1);
  g.translate(0, (CARD_H / BODY_UNITS) * (0.5 - FEET_V), 0);
  return g;
})();

/** Where the canvas is on the card's plane: left, bottom, width, height. */
const CARD_BOX = [-CARD_W / BODY_UNITS / 2, -(CARD_H / BODY_UNITS) * FEET_V, CARD_W / BODY_UNITS, CARD_H / BODY_UNITS] as const;

function cardTexture(canvas: HTMLCanvasElement) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** How finely the whole drawing is kept for the long shadow, when the card itself is cropped. */
const SHADOW_DETAIL = 0.4;
/** Drawing scales: a face that fills the screen gets a bigger canvas than one in a crowd. */
const DETAILS = [0.3, 0.4, 0.5, 0.62, 0.75, 0.9, 1.05, 1.25, 1.5, 1.75, 2];

/** A flat drawn character standing in the 3D world, lit by its sun and casting its own shadow. */
export const Character: React.FC<CharacterProps> = ({
  name, design = {}, position = [0, 0, 0], path, runFrom = 2.6, face = "auto", expression, pose, talk, gaze = [0, 0], blink = true, seed = 1,
  tilt = 0, scale = 1, shadow = true, castShadow = true, billboard = true, turn: facing = 0, thickness = 0.02, back: backColor = "#f4efe4", edge: edgeColor = "#d8cfbd", hold, wear, extra, seat, seatAt,
}) => {
  const { frame, sun, light, camera: shot, wind, setShadow, characterShadows } = useWorldInside();
  const { fps } = useVideoConfig();
  const { isRendering } = useRemotionEnvironment();
  const dpr = useThree((s) => s.viewport.dpr);
  const canvasEl = useThree((s) => s.gl.domElement);
  const size = useThree((s) => s.size);
  const compositionFrame = useCompositionFrame();
  const height = (design.height ?? 1.7) * scale;

  let at: Vec3 = path?.[0]?.pos ?? position;
  let dir: Vec3 = [0, 0, 0];
  let speed = 0;
  let phase = 0;
  if (path && path.length > 1) {
    at = pathAt(path, frame);
    const before = pathAt(path, frame - 0.5);
    const after = pathAt(path, frame + 0.5);
    dir = [after[0] - before[0], 0, after[2] - before[2]];
    speed = Math.hypot(dir[0], dir[2]) * fps;
    phase = stepsAt(path, frame, fps, height, runFrom);
  }

  // Screen-right as the camera sees it, to know which way a walker goes in the picture.
  const right = useMemo(() => {
    const f = [shot.look[0] - shot.pos[0], shot.look[2] - shot.pos[2]];
    const l = Math.hypot(f[0], f[1]) || 1;
    return new THREE.Vector3(-f[1] / l, 0, f[0] / l);
  }, [shot]);

  let turn = 0;
  let back = false;
  if (face === "back") back = true;
  else if (face !== "auto") turn = face;
  else if (path && path.length > 1) {
    // Once it stops it keeps looking where it was going.
    let d = dir;
    for (let f = frame; Math.hypot(d[0], d[2]) < 1e-4 && f > path[0].at; f -= 2) {
      const a = pathAt(path, f - 2);
      const b = pathAt(path, f);
      d = [b[0] - a[0], 0, b[2] - a[2]];
    }
    const l = Math.hypot(d[0], d[2]);
    if (l > 1e-4) {
      turn = clamp(((d[0] * right.x + d[2] * right.z) / l) * 1.15, -1, 1);
      back = (d[0] * right.z - d[2] * right.x) / l > 0.86;
    }
  }

  let p = breathe(poseAt(pose, frame), frame, seed);
  if (speed > 0.05) {
    const w = walkPose(phase % 1, energyAt(speed, runFrom));
    // Arms busy with a pose keep it; the legs walk.
    const busy = pose !== undefined && pose !== "stand" && pose !== "walk" && pose !== "run";
    p = mixPose(p, busy ? { ...w, armL: p.armL, armR: p.armR, inL: p.inL, inR: p.inR, headTilt: p.headTilt } : w, smoother(speed / 0.6));
  }

  // What moves its hair: the wind as the camera sees it, and the air of its own walk.
  const across = wind.dir[0] * right.x + wind.dir[1] * right.z;
  const own = speed > 0.01 ? (-(dir[0] * right.x + dir[2] * right.z) / (Math.hypot(dir[0], dir[2]) || 1)) * Math.min(1.1, speed * 0.17) : 0;
  const gusts = [0, 1, 2].map((i) => windAt(wind, frame - i * 2, at[0], at[2], seed * 1.9 + i * 2.3));
  const step = speed > 0.05 ? Math.sin(phase * Math.PI * 4) * Math.min(0.3, speed * 0.07) : 0;
  const round = (v: number) => Math.round(v * 500) / 500;
  const air: Drawing["air"] = gusts.map((g) => round(g.lean * across + own + g.flutter * 0.5 + step)) as [number, number, number];

  let f = faceAt(expression, frame);
  if (blink && f.arcs < 0.5 && f.eyeOpen > 0.3) f = { ...f, eyeOpen: f.eyeOpen * blinkAt(frame, seed) };
  if (talk !== undefined && talk !== false) {
    const v = clamp(typeof talk === "function" ? talk(frame) : typeof talk === "number" ? talk : babbleAt(frame, seed));
    f = { ...f, mouthOpen: Math.max(f.mouthOpen * 0.35, v * 0.8), mouthWidth: f.mouthWidth * (0.9 - 0.25 * v) + 0.08 };
    p = { ...p, headTilt: p.headTilt + Math.sin(frame * 0.31 + seed) * 1.8, squash: p.squash - v * 0.012 };
  }

  // On a seat higher than its short legs reach it is lifted as much as it sits, so sitting down and getting
  // up rise and fall with the pose; the patch under it stays on the floor.
  const ground = at;
  const sat = seat === undefined ? 0 : clamp(p.sit);
  const lift = seat === undefined ? 0 : Math.max(0, seat - (SIT_UNDER / BODY_UNITS) * height) * sat;
  const hang = Math.round(Math.min(HANG_MAX, (lift / height) * BODY_UNITS));
  if (lift > 0) at = [at[0], at[1] + lift, at[2]];
  // Brought forward as much as it sits or is close to the seat, whichever is more: 1 within 0.35 m, 0 from 0.95 m.
  const near = seat === undefined ? 0 : seatAt ? 1 - smoother(clamp((Math.hypot(ground[0] - seatAt[0], ground[2] - seatAt[2]) - 0.35) / 0.6)) : 1;
  const ahead = SEAT_AHEAD * Math.max(sat, near);

  // How tall it is on screen, in px of the real picture, decides how finely it is drawn.
  const distance = Math.max(0.5, Math.hypot(at[0] - shot.pos[0], at[1] + height / 2 - shot.pos[1], at[2] - shot.pos[2]));
  // In the editor, for the pixels the picture really takes on the screen: its drawing buffer is rounded up and
  // has a floor, and a close-up drew and sent 12 MB a frame for a picture 747 px tall (shed-dulwich, 2026-12-06).
  const shown = isRendering ? 0 : (canvasEl.getBoundingClientRect().height / size.height) * (window.devicePixelRatio || 1);
  const scaleOnScreen = shown > 0 ? Math.min(dpr, shown) : dpr;
  const onScreen = ((height * (CARD_H / BODY_UNITS)) / (2 * distance * Math.tan((shot.fov * Math.PI) / 360))) * size.height * scaleOnScreen;
  const detail = DETAILS.find((d) => d * CARD_H >= onScreen * 0.92) ?? DETAILS[DETAILS.length - 1];

  // In the editor a card that turns to the camera draws and sends only the part of it the camera sees: a
  // close-up sent the whole body, 21 MB a frame at 840 px, for a picture that shows the head (shed-dulwich,
  // 2026-12-06). Its long shadow takes a small copy of the whole drawing. A render draws the whole card.
  const cropped = !isRendering && billboard;
  const card = useMemo(() => {
    const full = { w: Math.round(CARD_W * detail), h: Math.round(CARD_H * detail) };
    const canvas = document.createElement("canvas");
    canvas.width = full.w;
    canvas.height = full.h;
    const texture = cardTexture(canvas);
    const reverse = billboard ? null : litCardMaterial(texture, setShadow, { side: THREE.BackSide, plain: backColor });
    const lit = litCardMaterial(texture, setShadow, billboard ? {} : { side: THREE.FrontSide });
    // The rounding of the light follows the design, not the room around it.
    for (const m of [lit, reverse]) if (m) m.uniforms.uRound.value *= CARD_W / DESIGN_W;
    let whole: { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture; detail: number; drawn: string } | null = null;
    if (cropped) {
      const small = Math.min(detail, SHADOW_DETAIL);
      const c = document.createElement("canvas");
      c.width = Math.round(CARD_W * small);
      c.height = Math.round(CARD_H * small);
      whole = { canvas: c, texture: cardTexture(c), detail: small, drawn: "" };
    }
    const seen: [number, number, number, number] = [0, 0, full.w, full.h];
    return { canvas, texture, full, window: seen, whole, ...lit, reverse, drawn: "" };
  }, [detail, billboard, backColor, setShadow, cropped]);
  useEffect(
    () => () => {
      card.texture.dispose();
      card.whole?.texture.dispose();
      card.material.dispose();
      card.reverse?.material.dispose();
    },
    [card],
  );

  const stand = shadowStand(light);
  const group = useRef<THREE.Group>(null);
  const caster = useRef<THREE.Mesh>(null);
  const side = useRef<THREE.Mesh>(null);
  // `extra`, `hold` and `wear` can draw anything that depends on the frame, so with one it always redraws.
  const key = JSON.stringify([design, p, f, turn, back, gaze, air, hang, billboard ? 0 : thickness / height]) + (extra || hold || wear ? `#${frame}` : "");

  /** Turns the card to the camera and puts it where it stands. */
  const place = (g: THREE.Group, camera: THREE.Camera) => {
    const dx = camera.position.x - at[0];
    const dz = camera.position.z - at[2];
    g.rotation.set(0, billboard ? Math.atan2(dx, dz) : (facing * Math.PI) / 180, 0);
    // Seen from above it leans back a little, or it would look like a slice.
    if (billboard) g.rotateX(-clamp(Math.atan2(camera.position.y - at[1] - height * 0.5, Math.hypot(dx, dz)), -0.6, 0.9) * 0.45);
    g.rotateZ((tilt * Math.PI) / 180);
    // Brought towards the lens and shrunk by the same share, every point stays on its own line of sight:
    // the picture is the same, only nearer, so the chair it sits in is behind it instead of through it.
    const k = ahead > 0 ? clamp(1 - ahead / Math.max(0.5, Math.hypot(at[0] - camera.position.x, at[1] + height * 0.4 - camera.position.y, at[2] - camera.position.z)), 0.5, 1) : 1;
    g.position.set(camera.position.x + (at[0] - camera.position.x) * k, camera.position.y + (at[1] - camera.position.y) * k, camera.position.z + (at[2] - camera.position.z) * k);
    g.scale.setScalar(height * k);
    g.updateMatrixWorld();
  };

  const drawing: Drawing = { design, pose: p, face: f, turn, back, gaze, air, hang, hold, wear, extra, frame };

  useFrame(({ camera }) => {
    const g = group.current;
    // Where it stands comes first: the part of the card the camera sees depends on it.
    if (g) place(g, camera);
    const win: [number, number, number, number] = cropped && g ? seenWindow(g, camera, card.full, CARD_BOX) : [0, 0, card.full.w, card.full.h];
    if (win.some((v, i) => v !== card.window[i])) {
      if (win[2] !== card.window[2] || win[3] !== card.window[3]) {
        // A canvas of another size needs a texture of its own.
        card.canvas.width = win[2];
        card.canvas.height = win[3];
        const t = cardTexture(card.canvas);
        card.texture.dispose();
        card.texture = t;
        card.material.map = t;
      }
      card.window = win;
      const [x, y, w, h] = win;
      // The part drawn, where it is on the whole card (v counts from the bottom).
      card.texture.repeat.set(card.full.w / w, card.full.h / h);
      card.texture.offset.set(-x / w, -(card.full.h - y - h) / h);
    }
    const drawnKey = `${key}|${card.window.join(",")}`;
    if (card.drawn !== drawnKey) {
      // In memory and not on the graphics card: it changes every frame, and a canvas drawn there has to
      // come back to be uploaded as a texture, which took longer than everything else in the frame.
      const c = card.canvas.getContext("2d", { willReadFrequently: true })!;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, card.canvas.width, card.canvas.height);
      c.setTransform(detail, 0, 0, detail, PAD_X * detail - card.window[0], PAD_TOP * detail - card.window[1]);
      drawPuppet(c, drawing);
      card.texture.needsUpdate = true;
      if (side.current) {
        side.current.geometry.dispose();
        side.current.geometry = edgeGeometry(card.canvas, CARD_BOX, thickness / height);
      }
      card.drawn = drawnKey;
    }
    const whole = card.whole;
    if (whole && whole.drawn !== key) {
      const c = whole.canvas.getContext("2d", { willReadFrequently: true })!;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, whole.canvas.width, whole.canvas.height);
      c.setTransform(whole.detail, 0, 0, whole.detail, PAD_X * whole.detail, PAD_TOP * whole.detail);
      drawPuppet(c, drawing);
      whole.texture.needsUpdate = true;
      whole.drawn = key;
    }
    if (!g) return;
    if (compositionFrame !== null) {
      noteCharacter({ at: compositionFrame, frame, name, seed, drawing: { design, pose: p, turn, back, hold }, card: g, camera, feet: at, distance });
    }
    card.uniforms.uSunDir.value.set(sun[0], sun[1], sun[2]);
    card.uniforms.uRight.value.copy(right);
    card.reverse?.uniforms.uSunDir.value.set(sun[0], sun[1], sun[2]);
    card.reverse?.uniforms.uRight.value.copy(right);
    if (caster.current && !billboard) {
      caster.current.matrix.makeRotationFromEuler(g.rotation).scale(new THREE.Vector3(height, height, height)).setPosition(at[0], at[1], at[2]);
      caster.current.matrixWorldNeedsUpdate = true;
      caster.current.updateMatrixWorld();
    } else if (caster.current) {
      // The shadow comes from a twin that stands for the sun and not for the camera, so it has the
      // character's whole outline from wherever the sun is.
      const m = caster.current.matrix;
      m.makeBasis(new THREE.Vector3(...(stand.right as [number, number, number])), new THREE.Vector3(...(stand.up as [number, number, number])), new THREE.Vector3(0, 0, 1));
      m.scale(new THREE.Vector3(height, height, height));
      m.setPosition(at[0], at[1], at[2]);
      m.multiply(new THREE.Matrix4().makeRotationZ((tilt * Math.PI) / 180));
      caster.current.matrixWorldNeedsUpdate = true;
      caster.current.updateMatrixWorld();
    }
  }, -5);

  const casts = castShadow && characterShadows !== false && (!billboard || stand.length > 0.03);
  const lifted = clamp((p.bob - 0.12) * 2.4, 0, 0.75);
  return (
    <>
      <group ref={group} position={[at[0], at[1], at[2]]} scale={height}>
        <mesh geometry={CARD_GEOMETRY} material={card.material} layers={NO_INK} receiveShadow={billboard && characterShadows === "everything"} position-z={billboard ? 0 : thickness / height / 2} />
        {card.reverse ? <mesh geometry={CARD_GEOMETRY} material={card.reverse.material} layers={NO_INK} position-z={-thickness / height / 2} /> : null}
        {card.reverse && thickness > 0 ? (
          <mesh key={thickness} ref={side} layers={NO_INK} castShadow={casts}>
            <meshLambertMaterial color={edgeColor} side={THREE.DoubleSide} />
          </mesh>
        ) : null}
      </group>
      {shadow ? (
        <>
          {casts ? (
            <mesh ref={caster} geometry={CARD_GEOMETRY} matrixAutoUpdate={false} frustumCulled={false} layers={NO_INK} castShadow>
              <meshBasicMaterial colorWrite={false} depthWrite={false} map={card.whole?.texture ?? card.texture} alphaTest={0.5} shadowSide={THREE.DoubleSide} />
            </mesh>
          ) : null}
          <ContactShadow position={ground} turn={billboard ? undefined : facing} size={height * 0.2 * (design.wide ?? 1) * (1 - lifted * 0.6)} strength={0.5 * (1 - lifted)} />
        </>
      ) : null}
    </>
  );
};
