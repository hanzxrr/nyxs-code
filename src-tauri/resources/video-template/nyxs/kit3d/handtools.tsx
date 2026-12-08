// Objects of one's own in a figure's hands, and ropes tied to them. `heldObject` puts any 3D model in a
// hand with its grab surface (`graspBar`, `graspCylinder`, `graspFlat`, `graspBox` in objects3d.ts), the
// fingers closing on it by the kit's solver. `Rope` runs between two points that may follow a hand
// (`Figure`'s `onHands`). Made with them, as a scene would: a rope's end in the fist, a plank with its
// rope, a ball of twine, a camera and a tape measure.
import { useFrame } from "@react-three/fiber";
import React, { useMemo, useRef } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Vec3 } from "./math";
import { rnd } from "./math";
import { CAMERA, CAMERA_GRASP, PLANK, PLANK_GRASP, ROPE_END_GRASP, TAPE, TAPE_GRASP, YARN_GRASP, YARN_R, type HeldObject, type HeldObjectAt, METRE } from "./objects3d";
import type { Held } from "./puppet";
import { INK } from "./puppet";
import { Part, drawn, metalMat, once, plainMat } from "./propsreal";

const v = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);

/**
 * Any 3D object in a hand (or both, with `both`): its model in its own space, design units (`METRE` to a
 * metre). In 2D a figure draws `draw` if given, else nothing.
 */
export function heldObject(object: HeldObject, hand: "L" | "R" = "R", draw?: Held["draw"]): Held {
  return { hand, grip: "wrap", object, draw: draw ?? (() => {}) };
}

// ---------------------------------------------------------------- rope

/** Twisted fibre: diagonal strands along a rope (u round it, v along it). */
const ropeMat = (color: string) =>
  once(`rope${color}`, () => {
    const t = drawn(`rope${color}`, 64, 256, (c, w, h) => {
      c.fillStyle = color;
      c.fillRect(0, 0, w, h);
      for (let y = -w; y < h + w; y += 16) {
        c.strokeStyle = "rgba(60,40,15,0.45)";
        c.lineWidth = 3;
        c.beginPath();
        c.moveTo(0, y);
        c.lineTo(w, y + w * 0.9);
        c.stroke();
        c.strokeStyle = "rgba(255,240,200,0.25)";
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(0, y + 6);
        c.lineTo(w, y + 6 + w * 0.9);
        c.stroke();
      }
    });
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.92 });
  });

/** A tube along points, its fibre texture repeated to its length (`perUnit` turns of strands per unit). */
function ropeTube(pts: THREE.Vector3[], r: number, perUnit: number) {
  const curve = new THREE.CatmullRomCurve3(pts, false, "centripetal");
  const g = new THREE.TubeGeometry(curve, Math.max(8, pts.length * 6), r, 10, false);
  const len = curve.getLength();
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const along = uv.getX(i);
    const round = uv.getY(i);
    uv.setXY(i, round, along * len * perUnit);
  }
  return g;
}

/** Points of a rope hanging between `a` and `b` that sags by `sag` (its length's share) at its middle. */
function hanging(a: THREE.Vector3, b: THREE.Vector3, sag: number, n = 20) {
  const len = a.distanceTo(b);
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    return a.clone().lerp(b, t).add(v(0, -4 * sag * len * t * (1 - t)));
  });
}

type End = Vec3 | (() => THREE.Vector3 | null | undefined);
const endAt = (e: End) => (typeof e === "function" ? e() ?? null : new THREE.Vector3(e[0], e[1], e[2]));

/**
 * A rope in the world (metres) from `from` to `to`, each a point or a function read every frame: tie it to
 * a hand with `Figure`'s `onHands` (`from={() => hands.current?.R.position}`). It sags by `sag` of its span.
 */
export const Rope: React.FC<{ from: End; to: End; sag?: number; radius?: number; color?: string }> = ({ from, to, sag = 0.08, radius = 0.009, color = "#c9a66b" }) => {
  const mesh = useRef<THREE.Mesh>(null);
  const empty = useMemo(() => new THREE.BufferGeometry(), []);
  // After the figures have told where their hands are (they report at -6).
  useFrame(() => {
    const a = endAt(from);
    const b = endAt(to);
    const m = mesh.current;
    if (!m) return;
    m.visible = !!a && !!b;
    if (!a || !b) return;
    const old = m.geometry;
    m.geometry = ropeTube(hanging(a, b, sag), radius, 1 / (radius * 10));
    if (old !== empty) old.dispose();
  }, -5);
  return <mesh ref={mesh} geometry={empty} material={ropeMat(color)} castShadow receiveShadow />;
};

/** A rope's end in the fist: through the hand, its loose end hanging down `length` design units. */
const RopeEnd: React.FC<{ at: HeldObjectAt; length: number; color: string }> = ({ at, length, color }) => {
  const d = at.down;
  const key = `${d.x.toFixed(2)},${d.y.toFixed(2)},${d.z.toFixed(2)}`;
  const geo = useMemo(() => {
    const down = d.clone().normalize();
    // A little to the side of straight down, so it hangs with some life.
    const side = new THREE.Vector3(1, 0, 0).addScaledVector(down, -down.x).normalize();
    const pts = [v(0, 16), v(0, 6), v(0, -6), v(0, -14)];
    const from = v(0, -14);
    for (let i = 1; i <= 8; i++) {
      const t = i / 8;
      pts.push(from.clone().addScaledVector(down, length * t).addScaledVector(side, 6 * Math.sin(t * Math.PI * 1.3)));
    }
    return ropeTube(pts, 4.2, 0.04);
  }, [key, length]);
  return <Part geometry={geo} material={ropeMat(color)} />;
};

/** The end of a rope in the fist, its loose end hanging down: where the pose puts the hand ("fist"). */
export function heldRopeEnd(hand: "L" | "R" = "R", length = 260, color = "#c9a66b"): Held {
  return heldObject({ model: (at) => <RopeEnd at={at} length={length} color={color} />, grasp: ROPE_END_GRASP, carry: "fist" }, hand, (c) => {
    c.lineCap = "round";
    c.strokeStyle = INK;
    c.lineWidth = 14;
    c.beginPath();
    c.moveTo(0, -10);
    c.lineTo(0, length);
    c.stroke();
  });
}

// ---------------------------------------------------------------- plank with its rope

const P = PLANK;
const PLANK_GEO = new RoundedBoxGeometry(P.half.x * 2, P.half.y * 2, P.half.z * 2, 3, 1.5);
const PLANK_ROPE = (() => {
  // Tied round each end, then sagging between them under the plank.
  const tie = (s: 1 | -1) =>
    Array.from({ length: 9 }, (_, i) => {
      const a = (i / 8) * Math.PI * 2;
      return v(s * (P.half.x - 22), Math.sin(a) * (P.half.y + 4), Math.cos(a) * (P.half.z + 4));
    });
  const loop = hanging(v(-P.half.x + 22, -P.half.y - 4, 0), v(P.half.x - 22, -P.half.y - 4, 0), 0.22, 24);
  return [ropeTube(tie(-1), 3.6, 0.05), ropeTube(tie(1), 3.6, 0.05), ropeTube(loop, 3.6, 0.05)];
})();
const plankWood = () =>
  once("plankWood", () => new THREE.MeshStandardMaterial({
    map: drawn("plankWood", 1024, 128, (c, w, h) => {
      c.fillStyle = "#b08a5a";
      c.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y++) {
        const g = Math.sin(y * 0.35 + Math.sin(y * 0.05) * 3) * 0.5 + 0.5;
        c.fillStyle = `rgba(80,50,20,${0.05 + 0.14 * g * g})`;
        c.fillRect(0, y, w, 1);
      }
      for (let i = 0; i < 6; i++) {
        c.fillStyle = "rgba(70,40,15,0.5)";
        c.beginPath();
        c.ellipse(rnd("knot", i) * w, rnd("knoty", i) * h, 10, 5, 0, 0, Math.PI * 2);
        c.fill();
      }
    }),
    roughness: 0.85,
  }));
const PlankModel: React.FC = () => (
  <group>
    <Part geometry={PLANK_GEO} material={plankWood()} />
    {PLANK_ROPE.map((g, i) => (
      <Part key={i} geometry={g} material={ropeMat("#c9a66b")} />
    ))}
  </group>
);
/** A plank with its rope, carried before the body in both hands. */
export const heldPlank = (): Held => heldObject({ model: <PlankModel />, both: PLANK_GRASP, carry: "carry" });

// ---------------------------------------------------------------- ball of twine

/** Strands of twine wound round a ball, each a great circle at its own tilt, and the loose end. */
const YARN = (() => {
  const rings: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 46; i++) {
    const g = new THREE.TorusGeometry(YARN_R - 1.2 + rnd("yr", i) * 1.6, 1.3, 6, 64);
    g.applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd("yx", i) * Math.PI, rnd("yy", i) * Math.PI, rnd("yz", i) * Math.PI)));
    rings.push(g);
  }
  return rings;
})();
const YARN_CORE = new THREE.SphereGeometry(YARN_R - 2, 32, 20);
const YARN_TAIL = ropeTube([v(YARN_R * 0.7, YARN_R * 0.7, 0), v(YARN_R + 6, YARN_R * 0.2, 4), v(YARN_R + 10, -YARN_R, 8), v(YARN_R + 4, -YARN_R * 2.2, 2)], 1.4, 0.1);
const YarnModel: React.FC = () => (
  <group>
    <Part geometry={YARN_CORE} material={plainMat("yarnCore", "#a88553", 0.95)} />
    {YARN.map((g, i) => (
      <Part key={i} geometry={g} material={ropeMat(i % 3 ? "#c9a66b" : "#b89458")} shadow={false} />
    ))}
    <Part geometry={YARN_TAIL} material={ropeMat("#c9a66b")} />
  </group>
);
/** A ball of twine in the hand, its loose end hanging. */
export const heldYarn = (hand: "L" | "R" = "R"): Held => heldObject({ model: <YarnModel />, grasp: YARN_GRASP }, hand);

// ---------------------------------------------------------------- camera

const CB = CAMERA.half;
const CAMERA_BODY = new RoundedBoxGeometry(CB.x * 2, CB.y * 2, CB.z * 2, 4, 8);
const CAMERA_TOP = new RoundedBoxGeometry(44, 22, 34, 3, 5).translate(-12, CB.y + 6, -2);
const CAMERA_GRIP = new THREE.CylinderGeometry(CAMERA.grip.r, CAMERA.grip.r, 64, 32).translate(CAMERA.grip.x, 0, 12);
const LENS = (() => {
  const p: [number, number][] = [[CAMERA.lens - 2, 0], [CAMERA.lens, 3], [CAMERA.lens, 26], [CAMERA.lens - 1, 28], [CAMERA.lens - 1, 34], [CAMERA.lens + 1, 36], [CAMERA.lens + 1, 46], [CAMERA.lens - 3, 47], [20, 46]];
  return new THREE.LatheGeometry(p.map(([x, y]) => new THREE.Vector2(x, y)), 64).rotateX(Math.PI / 2).translate(-12, -2, CB.z - 2);
})();
const LENS_GLASS = new THREE.CircleGeometry(21, 48).translate(-12, -2, CB.z + 45.5);
const LENS_RING = new THREE.TorusGeometry(CAMERA.lens - 0.5, 1.2, 8, 64).translate(-12, -2, CB.z + 16);
const SHUTTER = new THREE.CylinderGeometry(6, 6, 4, 24).translate(CAMERA.grip.x - 6, CB.y + 2, 8);
const DIALS = [-44, 22].map((x) => new THREE.CylinderGeometry(8, 8, 6, 24).translate(x, CB.y + 3, -6));
const CameraModel: React.FC = () => {
  const leather = once("cameraLeather", () => new THREE.MeshPhysicalMaterial({ color: "#1d1d1f", roughness: 0.75, sheen: 0.3, sheenColor: new THREE.Color("#555") }));
  const chromed = metalMat("cameraChrome", "#c8ccd2", 0.22);
  const black = once("cameraBlack", () => new THREE.MeshPhysicalMaterial({ color: "#111214", metalness: 0.6, roughness: 0.35, clearcoat: 0.6 }));
  return (
    <group>
      <Part geometry={CAMERA_BODY} material={chromed} />
      <Part geometry={CAMERA_BODY} material={leather} scale={[0.985, 0.7, 1.02]} />
      <Part geometry={CAMERA_TOP} material={chromed} />
      <Part geometry={CAMERA_GRIP} material={leather} />
      <Part geometry={LENS} material={black} />
      <Part geometry={LENS_RING} material={chromed} />
      <Part geometry={LENS_GLASS} material={once("cameraGlass", () => new THREE.MeshPhysicalMaterial({ color: "#0d1422", roughness: 0.02, clearcoat: 1, iridescence: 0.7, iridescenceIOR: 1.5 }))} shadow={false} />
      <Part geometry={SHUTTER} material={chromed} />
      {DIALS.map((g, i) => (
        <Part key={i} geometry={g} material={chromed} />
      ))}
    </group>
  );
};
/** A camera taken by its grip at the waist, the lens ahead. */
export const heldCamera = (hand: "L" | "R" = "R"): Held => heldObject({ model: <CameraModel />, grasp: CAMERA_GRASP }, hand);

// ---------------------------------------------------------------- tape measure

const TH = TAPE.half;
const TAPE_CASE = new RoundedBoxGeometry(TH.x * 2, TH.y * 2, TH.z * 2, 4, 7);
const TAPE_RUBBER = new RoundedBoxGeometry(TH.x * 2 + 1.2, TH.y * 2 + 1.2, TH.z * 1.1, 4, 7.4);
const TAPE_LOCK = new RoundedBoxGeometry(5, 9, 4, 2, 1.4).translate(0, TH.y - 2, TH.z * 0.4 + 1);
/** The steel tape: a strip curved across (as a real one is), out of the case's foot to its hook. */
const TAPE_BLADE = (() => {
  const g = new THREE.PlaneGeometry(TAPE.width, TAPE.out, 4, 40);
  g.rotateX(-Math.PI / 2).translate(0, 0, TAPE.out / 2);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    // Cupped across, and sagging a little along its length.
    pos.setY(i, 0.9 * (x / (TAPE.width / 2)) ** 2 - 12 * (z / TAPE.out) ** 2);
  }
  g.computeVertexNormals();
  return g.translate(0, -TH.y + 3, TH.z - 4);
})();
const TAPE_HOOK = new THREE.BoxGeometry(TAPE.width + 1, 5, 0.8).translate(0, -TH.y + 3 - 12 - 2, TH.z - 4 + TAPE.out);
const tapeBlade = () =>
  once("tapeBlade", () => {
    const t = drawn("tapeBlade", 64, 2048, (c, w, h) => {
      c.fillStyle = "#f2c41c";
      c.fillRect(0, 0, w, h);
      c.fillStyle = "#1a1a1a";
      // A mark a centimetre, longer every half, a number every five.
      const perCm = h / 36;
      for (let i = 0; i <= 36; i++) {
        const y = h - i * perCm;
        c.fillRect(0, y - 1, i % 5 === 0 ? w * 0.55 : i % 1 === 0 ? w * 0.3 : w * 0.2, 2);
        if (i % 5 === 0 && i > 0) {
          c.save();
          c.translate(w * 0.75, y + 4);
          c.rotate(-Math.PI / 2);
          c.font = "700 20px system-ui, sans-serif";
          c.fillText(String(i), 0, 0);
          c.restore();
        }
      }
    });
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return new THREE.MeshPhysicalMaterial({ map: t, metalness: 0.3, roughness: 0.35, clearcoat: 0.6, side: THREE.DoubleSide });
  });
const TapeModel: React.FC = () => (
  <group>
    <Part geometry={TAPE_CASE} material={once("tapeCase", () => new THREE.MeshPhysicalMaterial({ color: "#f0b81a", roughness: 0.4, clearcoat: 0.5 }))} />
    <Part geometry={TAPE_RUBBER} material={plainMat("tapeRubber", "#222326", 0.8)} />
    <Part geometry={TAPE_LOCK} material={plainMat("tapeLock", "#d23a2a", 0.5)} />
    <Part geometry={TAPE_BLADE} material={tapeBlade()} />
    <Part geometry={TAPE_HOOK} material={metalMat("tapeHook", "#b9bdc4", 0.3)} />
  </group>
);
/** A tape measure held at the waist, its tape pulled out ahead. */
export const heldTape = (hand: "L" | "R" = "R"): Held => heldObject({ model: <TapeModel />, grasp: TAPE_GRASP }, hand);

export { METRE };
