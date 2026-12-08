// Real-look objects held in ways of their own (Figure.tsx's "overhead", "aim" and "pull" carries, and the
// closed umbrella on the "hang" one): an umbrella open and closed, a frying pan, a knife and a fork, a
// torch that lights what it points at, and a wheeled suitcase whose wheels turn as it is pulled. Each
// keeps the measures of `objects3d.ts`, where the fingers close on it.
import React, { useMemo } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { clamp, rnd } from "./math";
import { useWorld } from "./World";
import {
  FLASHLIGHT,
  FORK,
  KNIFE,
  PAN,
  PAN_AXIS,
  PAN_CENTRE,
  SUITCASE,
  UMBRELLA,
  UMBRELLA_CLOSED,
  suitcaseMiddle,
  suitcaseWheel,
} from "./objects3d";
import { Part, drawn, lathe, metalMat, once, plainMat, speckle } from "./propsreal";

const v = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);

/** A tube along points, smooth through them. */
const tube = (pts: THREE.Vector3[], r: number, segs = 64, radial = 14) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, "centripetal"), segs, r, radial, false);

/** A cylinder from `a` to `b`. */
function rod(a: THREE.Vector3, b: THREE.Vector3, r: number, radial = 10) {
  const g = new THREE.CylinderGeometry(r, r, a.distanceTo(b), radial);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(v(0, 1), b.clone().sub(a).normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}

const wood = () =>
  once("umbrellaWood", () => new THREE.MeshPhysicalMaterial({
    map: drawn("umbrellaWood", 128, 512, (c, w, h) => {
      c.fillStyle = "#5a3418";
      c.fillRect(0, 0, w, h);
      for (let x = 0; x < w; x += 2) {
        c.fillStyle = `rgba(25,10,0,${0.08 + 0.2 * rnd("uw", Math.floor(x / 5))})`;
        c.fillRect(x, 0, 1.2, h);
      }
    }),
    roughness: 0.35,
    clearcoat: 0.8,
    clearcoatRoughness: 0.2,
  }));
/** Woven umbrella fabric: a fine weave, dark navy, a soft sheen. */
const fabric = () =>
  once("umbrellaFabric", () => new THREE.MeshPhysicalMaterial({
    map: drawn("umbrellaWeave", 256, 256, (c, w, h) => {
      c.fillStyle = "#1c3354";
      c.fillRect(0, 0, w, h);
      for (let i = 0; i < w; i += 2) {
        c.fillStyle = "rgba(0,0,0,0.12)";
        c.fillRect(i, 0, 1, h);
        c.fillRect(0, i, w, 1);
      }
      speckle(c, w, h, 2500, "weave", () => "rgba(255,255,255,0.04)");
    }),
    roughness: 0.62,
    sheen: 0.6,
    sheenColor: new THREE.Color("#7c95c0"),
    sheenRoughness: 0.4,
    side: THREE.DoubleSide,
  }));
const blackMetal = () => metalMat("blackMetal", "#2a2c30", 0.35);
const chrome = () => metalMat("chrome", "#e2e5ea", 0.12);

// ---------------------------------------------------------------- open umbrella

const U = UMBRELLA;
/** Where the canopy is at `t` (0 the top .. 1 the rim) round angle `a`: a dome, taut flat between the ribs. */
function canopyAt(t: number, a: number) {
  const step = (Math.PI * 2) / U.ribs;
  const local = ((a % step) + step) % step - step / 2;
  // Between two ribs the cloth runs straight: a polygon, a little rounded.
  const poly = Math.cos(step / 2) / Math.cos(local);
  const r = U.canopy * t * (0.82 * poly + 0.18);
  // The dome, and the cloth lifting a little between the ribs where it is pulled taut.
  const y = U.top - U.drop * t ** 1.7 + 7 * t * (1 - Math.abs(local) / (step / 2)) * Math.sin(Math.PI * t);
  return v(Math.cos(a) * r, y, Math.sin(a) * r);
}
const CANOPY = (() => {
  const rings = 30;
  const around = U.ribs * 16;
  const pos: number[] = [];
  const uv: number[] = [];
  for (let i = 0; i <= rings; i++)
    for (let j = 0; j <= around; j++) {
      const p = canopyAt(Math.max(i / rings, 0.012), (j / around) * Math.PI * 2);
      pos.push(p.x, p.y, p.z);
      uv.push(j / U.ribs / 4, i / 6);
    }
  const idx: number[] = [];
  for (let i = 0; i < rings; i++)
    for (let j = 0; j < around; j++) {
      const a = i * (around + 1) + j;
      const b = a + around + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
})();
const RIBS = Array.from({ length: U.ribs }, (_, i) => {
  const a = (i / U.ribs) * Math.PI * 2;
  return tube(Array.from({ length: 9 }, (_, j) => canopyAt(j / 8, a).add(v(0, -1.5))), 1.1, 40, 6);
});
const RIB_TIPS = Array.from({ length: U.ribs }, (_, i) => canopyAt(1, (i / U.ribs) * Math.PI * 2));
const RUNNER_Y = U.top - 200;
const STRETCHERS = Array.from({ length: U.ribs }, (_, i) => rod(v(0, RUNNER_Y), canopyAt(0.5, (i / U.ribs) * Math.PI * 2).add(v(0, -2)), 0.9, 6));
const U_GRIP = lathe([[0, U.bottom - 2], [U.r - 1, U.bottom - 2], [U.r, U.bottom + 6], [U.r + 0.2, 0], [U.r - 0.2, U.grip - 6], [U.r - 1.4, U.grip], [0, U.grip]], 40);
const U_CROOK = tube([v(0, U.bottom), v(0, U.bottom - 16), v(0, U.bottom - 30, 6), v(0, U.bottom - 34, 18), v(0, U.bottom - 26, 28), v(0, U.bottom - 14, 30)], U.r - 0.4, 48, 20);
const U_SHAFT = rod(v(0, U.grip - 2), v(0, U.top + 4), U.shaft, 16);
const U_COLLAR = new THREE.CylinderGeometry(U.shaft + 1.6, U.r - 1.2, 8, 24).translate(0, U.grip + 2, 0);
const U_RUNNER = new THREE.CylinderGeometry(U.shaft + 2.4, U.shaft + 2.4, 14, 20).translate(0, RUNNER_Y, 0);
const U_FINIAL = lathe([[0, U.top + 22], [1.6, U.top + 20], [2.8, U.top + 6], [4.2, U.top], [0, U.top - 2]], 24);
const TIP_CAP = new THREE.SphereGeometry(2.4, 12, 8);

export const RealUmbrella: React.FC = () => (
  <group>
    <Part geometry={CANOPY} material={fabric()} />
    {RIBS.map((g, i) => (
      <Part key={i} geometry={g} material={blackMetal()} shadow={false} />
    ))}
    {STRETCHERS.map((g, i) => (
      <Part key={i} geometry={g} material={blackMetal()} shadow={false} />
    ))}
    {RIB_TIPS.map((p, i) => (
      <Part key={i} geometry={TIP_CAP} material={chrome()} position={[p.x, p.y - 1, p.z]} shadow={false} />
    ))}
    <Part geometry={U_SHAFT} material={blackMetal()} />
    <Part geometry={U_RUNNER} material={blackMetal()} />
    <Part geometry={U_FINIAL} material={chrome()} />
    <Part geometry={U_COLLAR} material={chrome()} />
    <Part geometry={U_GRIP} material={wood()} />
    <Part geometry={U_CROOK} material={wood()} />
  </group>
);

// ---------------------------------------------------------------- closed umbrella

const C = UMBRELLA_CLOSED;
const C_CROOK = tube(
  [
    v(0, -C.crook - 14, C.crook),
    ...Array.from({ length: 13 }, (_, i) => {
      const a = (i / 12) * Math.PI;
      return v(0, -C.crook + Math.sin(a) * C.crook, Math.cos(a) * C.crook);
    }),
    v(0, C.furlFrom + 18, -C.crook),
  ],
  C.r,
  80,
  20,
);
const C_END = new THREE.SphereGeometry(C.r, 20, 12).translate(0, -C.crook - 14, C.crook);
const C_COLLAR = new THREE.CylinderGeometry(4.6, 6.4, 10, 24).translate(0, C.furlFrom + 14, -C.crook);
/** The furled cloth: wound round the shaft in folds that spiral down to the tip. */
const C_FURL = (() => {
  const top = C.furlFrom + 6;
  const bottom = C.tip + 22;
  const p: [number, number][] = [[3.4, top + 2]];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const y = top + (bottom - top) * t;
    p.push([Math.max(3.6, C.furl * Math.sin(Math.PI * Math.min(1, (t + 0.08) * 0.9)) ** 0.7 * (1 - 0.75 * t ** 1.6)), y]);
  }
  p.push([3.2, bottom - 2]);
  const g = lathe(p, 96);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const a = Math.atan2(pos.getZ(i), pos.getX(i));
    const y = pos.getY(i);
    const k = 1 + 0.13 * Math.cos(U.ribs * a + y * 0.045);
    pos.setX(i, pos.getX(i) * k);
    pos.setZ(i, pos.getZ(i) * k);
  }
  g.computeVertexNormals();
  g.translate(0, 0, -C.crook);
  return g;
})();
const C_STRAP = new THREE.TorusGeometry(10.5, 1.6, 8, 40).rotateX(Math.PI / 2).scale(1, 2.2, 1).translate(0, C.furlFrom - 70, -C.crook);
const C_TIP = lathe([[0, C.tip], [2.2, C.tip + 1], [3, C.tip + 22], [0, C.tip + 22]], 20).translate(0, 0, -C.crook);

export const RealUmbrellaClosed: React.FC = () => (
  <group>
    <Part geometry={C_CROOK} material={wood()} />
    <Part geometry={C_END} material={wood()} />
    <Part geometry={C_COLLAR} material={chrome()} />
    <Part geometry={C_FURL} material={fabric()} />
    <Part geometry={C_STRAP} material={fabric()} />
    <Part geometry={C_TIP} material={chrome()} />
  </group>
);

// ---------------------------------------------------------------- frying pan

const PAN_BODY = (() => {
  const { r, rRim, depth } = PAN;
  const h = depth / 2;
  const outside = lathe([[0, -h], [r - 6, -h], [r - 1, -h + 1.2], [r + 1.5, -h + 6], [rRim - 1, h - 1.5], [rRim + 0.6, h], [rRim - 0.8, h + 0.8], [rRim - 2.4, h - 0.6]], 128);
  const inside = lathe([[rRim - 2.4, h - 0.6], [r - 1.8, -h + 7], [r - 6, -h + 3.2], [0, -h + 3]], 128);
  const base = new THREE.CircleGeometry(r - 8, 72).rotateX(Math.PI / 2).translate(0, -h - 0.05, 0);
  return [outside, inside, base].map((g) => g.translate(PAN_CENTRE.x, PAN_CENTRE.y, PAN_CENTRE.z));
})();
const PAN_HANDLE = (() => {
  const len = PAN.handle.front - PAN.handle.back;
  const g = new THREE.CapsuleGeometry(PAN.handle.r, len - PAN.handle.r * 2, 10, 24);
  // Broader than deep, and a little thicker towards the hand.
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) + len / 2) / len;
    const k = 1.04 - 0.12 * t;
    pos.setX(i, pos.getX(i) * k);
    pos.setZ(i, pos.getZ(i) * k * 0.78);
  }
  g.computeVertexNormals();
  g.rotateX(Math.PI / 2);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(v(0, 0, 1), PAN_AXIS));
  g.translate(...PAN_AXIS.clone().multiplyScalar((PAN.handle.front + PAN.handle.back) / 2).toArray());
  return g;
})();
const PAN_HOLE = new THREE.TorusGeometry(3.2, 1.1, 10, 24).rotateX(Math.PI / 2).translate(...PAN_AXIS.clone().multiplyScalar(PAN.handle.back + 8).add(v(0, 3.2)).toArray());
const PAN_BRACKET = new RoundedBoxGeometry(16, 10, 18, 2, 2.2).translate(...PAN_AXIS.clone().multiplyScalar(PAN.handle.front + 4).toArray());
const RIVETS = [-1, 1].map((s) => new THREE.SphereGeometry(2.2, 14, 10).translate(...PAN_CENTRE.clone().add(v(s * 9, 2, -PAN.rRim + 4)).toArray()));

export const RealPan: React.FC = () => {
  const enamel = once("panOutside", () => new THREE.MeshPhysicalMaterial({ color: "#2c2d31", metalness: 0.4, roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.3 }));
  const stone = once("panStone", () => new THREE.MeshStandardMaterial({
    map: drawn("panStone", 512, 512, (c, w, h) => {
      c.fillStyle = "#28292c";
      c.fillRect(0, 0, w, h);
      speckle(c, w, h, 16000, "granite", (i) => (i % 4 === 0 ? "rgba(220,220,225,0.35)" : i % 3 ? "rgba(0,0,0,0.3)" : "rgba(120,120,128,0.4)"), 1.8);
    }),
    roughness: 0.5,
    metalness: 0.1,
  }));
  return (
    <group>
      <Part geometry={PAN_BODY[0]} material={enamel} />
      <Part geometry={PAN_BODY[1]} material={stone} />
      <Part geometry={PAN_BODY[2]} material={metalMat("brushedBase", "#b8bcc2", 0.3)} shadow={false} />
      <Part geometry={PAN_HANDLE} material={once("panHandle", () => new THREE.MeshPhysicalMaterial({ color: "#151517", roughness: 0.55, clearcoat: 0.2 }))} />
      <Part geometry={PAN_HOLE} material={metalMat("panSteel", "#c9ccd2", 0.25)} />
      <Part geometry={PAN_BRACKET} material={metalMat("panSteel", "#c9ccd2", 0.25)} />
      {RIVETS.map((g, i) => (
        <Part key={i} geometry={g} material={metalMat("panSteel", "#c9ccd2", 0.25)} />
      ))}
    </group>
  );
};

// ---------------------------------------------------------------- knife and fork

const steel = () => metalMat("cutlery", "#dfe2e7", 0.16);
/** A handle along z from `back` to `front`: a rounded oval, swelling a little at its end. */
function cutleryHandle(c: { back: number; front: number; r: number }, flat: number) {
  const p: [number, number][] = [[0, c.back]];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const z = c.back + (c.front - c.back) * t;
    p.push([c.r * (0.62 + 0.38 * Math.sin(Math.PI * Math.min(1, t * 1.1 + 0.08)) ** 0.5) * (1 - 0.3 * t), z]);
  }
  p.push([0, c.front]);
  // Turned about y, then laid along z and flattened.
  const g = new THREE.LatheGeometry(p.map(([x, y]) => new THREE.Vector2(x, y)), 32);
  g.rotateX(Math.PI / 2).scale(1, flat, 1);
  g.computeVertexNormals();
  return g;
}
const KNIFE_HANDLE = cutleryHandle(KNIFE, 1);
const KNIFE_BOLSTER = new THREE.CylinderGeometry(2.6, 3.4, 5, 20).rotateX(Math.PI / 2).translate(0, 0, KNIFE.front + 1.5);
const KNIFE_BLADE = (() => {
  const s = new THREE.Shape();
  const z0 = KNIFE.front + 3;
  s.moveTo(z0, 4);
  s.lineTo(KNIFE.tip - 14, 4.5);
  s.quadraticCurveTo(KNIFE.tip - 2, 4, KNIFE.tip, 1.5);
  s.quadraticCurveTo(KNIFE.tip - 10, -7, KNIFE.tip - 30, -8);
  s.lineTo(z0 + 6, -8);
  s.quadraticCurveTo(z0, -8, z0, -3);
  s.lineTo(z0, 4);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.9, bevelEnabled: true, bevelThickness: 0.25, bevelSize: 0.3, bevelSegments: 2, curveSegments: 16 });
  // The shape's x is the knife's z; it lies in the yz plane, the edge down.
  g.rotateY(-Math.PI / 2).translate(0.45, 0, 0);
  return g;
})();
const RIVET = new THREE.CylinderGeometry(1, 1, KNIFE.r * 2 + 0.6, 12).rotateZ(Math.PI / 2);

export const RealKnife: React.FC = () => (
  <group>
    <Part geometry={KNIFE_HANDLE} material={once("knifeHandle", () => new THREE.MeshPhysicalMaterial({ color: "#1d1715", roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.15 }))} />
    {[-30, -16, -2].map((z) => (
      <Part key={z} geometry={RIVET} material={steel()} position={[0, 0, z]} shadow={false} />
    ))}
    <Part geometry={KNIFE_BOLSTER} material={steel()} />
    <Part geometry={KNIFE_BLADE} material={steel()} />
  </group>
);

const FORK_HANDLE = cutleryHandle(FORK, 0.55);
/**
 * The fork's neck and head as a table fork has them: a narrow neck widening to a head two and a half
 * centimetres across, four slim tines ending in points, curving up a little towards their ends.
 */
const FORK_HEAD = (() => {
  const z0 = FORK.front - 4;
  const tip = FORK.tip;
  const zb = tip - 24;
  const root = zb + 3;
  const s = new THREE.Shape();
  s.moveTo(-1.7, z0);
  s.quadraticCurveTo(-2.6, zb - 6, -7, zb);
  // Each tine: up its outer edge, a short point, down its inner edge; the slots have round roots.
  const tines = [-6, -2, 2, 6];
  tines.forEach((x, i) => {
    s.lineTo(x - 1, tip - 4);
    s.quadraticCurveTo(x - 0.6, tip, x, tip);
    s.quadraticCurveTo(x + 0.6, tip, x + 1, tip - 4);
    if (i < tines.length - 1) {
      s.lineTo(x + 1, root);
      s.quadraticCurveTo(x + 2, root - 1.6, x + 3, root);
    }
  });
  s.lineTo(7, zb);
  s.quadraticCurveTo(2.6, zb - 6, 1.7, z0);
  s.lineTo(-1.7, z0);
  const g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: true, bevelThickness: 0.25, bevelSize: 0.25, bevelSegments: 2, curveSegments: 8 });
  // Shape x stays x, its y becomes z, its depth goes up.
  g.rotateX(Math.PI / 2).translate(0, 0.5, 0);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    const t = Math.max(0, (z - zb) / (tip - zb));
    // The head dips a touch below the handle's line, then the tines rise.
    const dip = -1.2 * Math.sin(Math.PI * Math.min(1, Math.max(0, (z - z0) / (zb - z0))));
    pos.setY(i, pos.getY(i) + dip + 4 * t * t);
  }
  g.computeVertexNormals();
  return g;
})();

export const RealFork: React.FC = () => (
  <group>
    <Part geometry={FORK_HANDLE} material={steel()} />
    <Part geometry={FORK_HEAD} material={steel()} />
  </group>
);

// ---------------------------------------------------------------- torch

const F = FLASHLIGHT;
/** Turned along z: tail cap, knurled body, the head flaring to the lens. */
function alongZ(g: THREE.BufferGeometry) {
  return g.rotateX(Math.PI / 2);
}
const F_BODY = alongZ(lathe([[0, F.back], [F.r - 1.6, F.back], [F.r, F.back + 1.6], [F.r, F.back + 10], [F.r - 0.8, F.back + 11], [F.r - 0.8, F.back + 13], [F.r, F.back + 14], [F.r, F.head - 4], [F.r + 1, F.head], [F.rHead, F.head + 14], [F.rHead, F.front - 2], [F.rHead - 1, F.front], [F.rHead - 2.4, F.front], [0, F.front - 4]], 64));
const F_KNURL = (() => {
  const g = new THREE.CylinderGeometry(F.r + 0.25, F.r + 0.25, 46, 64, 23, true);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const a = Math.atan2(pos.getZ(i), pos.getX(i));
    const y = pos.getY(i);
    const k = 1 + 0.025 * Math.sign(Math.sin(a * 24 + y * 0.6) * Math.sin(a * 24 - y * 0.6));
    pos.setX(i, pos.getX(i) * k);
    pos.setZ(i, pos.getZ(i) * k);
  }
  g.computeVertexNormals();
  return alongZ(g.translate(0, -14, 0));
})();
const F_REFLECTOR = alongZ(lathe([[F.rHead - 2.4, F.front - 0.8], [5, F.front - 12], [3, F.front - 13]], 48));
const F_LENS = new THREE.CircleGeometry(F.rHead - 2.4, 48).translate(0, 0, F.front - 0.6);
const F_LED = new THREE.SphereGeometry(3, 16, 10).scale(1, 1, 0.5).translate(0, 0, F.front - 12);
// The switch is the button on the tail, out of the hand.
const F_SWITCH = new THREE.CylinderGeometry(5, 5.4, 4, 24).rotateX(Math.PI / 2).translate(0, 0, F.back - 1.6);

/** A soft glow cone for the beam, fading along its length and to its sides: seen in the dark. */
const BEAM_LEN = 1100;
const BEAM = (() => {
  const g = new THREE.ConeGeometry(330, BEAM_LEN, 48, 1, true);
  g.translate(0, -BEAM_LEN / 2, 0).rotateX(-Math.PI / 2).translate(0, 0, F.front);
  return g;
})();
const beamMat = () =>
  once("beam", () => {
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { uColor: { value: new THREE.Color("#fff2d6") }, uStrength: { value: 0.07 } },
      vertexShader: `varying float vAlong; varying vec3 vN; varying vec3 vView;
        void main() { vAlong = clamp(position.z / ${BEAM_LEN.toFixed(1)}, 0.0, 1.0);
          vec4 mv = modelViewMatrix * vec4(position, 1.0); vView = -mv.xyz; vN = normalMatrix * normal; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uColor; uniform float uStrength; varying float vAlong; varying vec3 vN; varying vec3 vView;
        void main() { float facing = abs(dot(normalize(vN), normalize(vView)));
          float a = uStrength * pow(1.0 - vAlong, 2.2) * pow(facing, 1.6);
          gl_FragColor = vec4(uColor * a, a); }`,
    });
    return m;
  });

/** The torch, lit: a spot light along +z that lights what it points at and casts shadows, its glowing lens and a faint beam. */
export const RealFlashlight: React.FC<{ on?: boolean }> = ({ on = true }) => {
  // The beam shows in the air only as the day goes: none in sunlight, clear at night.
  const { light: world } = useWorld();
  const beam = beamMat();
  beam.uniforms.uStrength.value = 0.35 * clamp(1 - world.sunIntensity / 1.2);
  // Given on creation: a target set in an effect comes after the first frame, which then lights the origin.
  const target = useMemo(() => new THREE.Object3D(), []);
  const body = once("torchBody", () => new THREE.MeshPhysicalMaterial({ color: "#1e2024", metalness: 0.85, roughness: 0.38, clearcoat: 0.4, clearcoatRoughness: 0.3 }));
  return (
    <group>
      <Part geometry={F_BODY} material={body} />
      <Part geometry={F_KNURL} material={body} />
      <Part geometry={F_REFLECTOR} material={chrome()} shadow={false} />
      <Part geometry={F_SWITCH} material={plainMat("torchSwitch", "#3a3d42", 0.7)} />
      <mesh geometry={F_LED} material={once("led", () => new THREE.MeshBasicMaterial({ color: "#fff6e4", toneMapped: false }))} visible={on} />
      <mesh geometry={F_LENS} material={once("torchLens", () => new THREE.MeshPhysicalMaterial({ color: "#ffffff", transmission: 1, roughness: 0.05, thickness: 1, transparent: true, opacity: 0.6 }))} />
      {on ? (
        <>
          <primitive object={target} position={[0, 0, 2000]} />
          <spotLight target={target} position={[0, 0, F.front - 6]} intensity={60} distance={0} decay={2} angle={0.36} penumbra={0.55} color="#fff1d8" castShadow shadow-mapSize-width={1024} shadow-mapSize-height={1024} shadow-bias={-0.0004} />
          <mesh geometry={BEAM} material={beam} renderOrder={5} visible={beam.uniforms.uStrength.value > 0.005} />
        </>
      ) : null}
    </group>
  );
};

// ---------------------------------------------------------------- wheeled suitcase

const S = SUITCASE;
const CASE_MID = suitcaseMiddle();
const CZ = CASE_MID.z;
/** The hard shell, with the shallow ribs moulded across its front and back. */
const SHELL = (() => {
  const g = new RoundedBoxGeometry(S.half.x * 2, S.half.y * 2, S.half.z * 2, 10, S.round);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    const x = pos.getX(i);
    const face = Math.max(0, (Math.abs(z) - (S.half.z - S.round)) / S.round);
    const inside = Math.max(0, 1 - Math.max(0, Math.abs(x) - (S.half.x - 30)) / 16);
    pos.setZ(i, z + Math.sign(z) * face * inside * 2.2 * Math.cos((x / (S.half.x - 22)) * Math.PI * 2.5));
  }
  g.computeVertexNormals();
  return g.translate(CASE_MID.x, CASE_MID.y, CASE_MID.z);
})();
/** The zip round its sides, where the two halves meet. */
const ZIP = (() => {
  const hx = S.half.x + 0.6;
  const hy = S.half.y + 0.6;
  const r = S.round + 0.6;
  const s = new THREE.Shape();
  s.moveTo(-hx + r, -hy);
  s.lineTo(hx - r, -hy);
  s.quadraticCurveTo(hx, -hy, hx, -hy + r);
  s.lineTo(hx, hy - r);
  s.quadraticCurveTo(hx, hy, hx - r, hy);
  s.lineTo(-hx + r, hy);
  s.quadraticCurveTo(-hx, hy, -hx, hy - r);
  s.lineTo(-hx, -hy + r);
  s.quadraticCurveTo(-hx, -hy, -hx + r, -hy);
  const pts = s.getSpacedPoints(200).slice(0, -1).map((p) => v(p.x, p.y + CASE_MID.y, CZ + 6));
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 200, 1.6, 6, true);
})();
const ROD_X = S.bar + 2;
const RODS = [-1, 1].map((s) => rod(v(s * ROD_X, -2), v(s * ROD_X, -S.ext - 6), 2.6, 14));
const SLEEVES = [-1, 1].map((s) => new RoundedBoxGeometry(10, 12, 9, 2, 2).translate(s * ROD_X, -S.ext + 2, 0));
const BAR = new THREE.CapsuleGeometry(S.barR, S.bar * 2, 8, 20).rotateZ(Math.PI / 2);
const BAR_ENDS = [-1, 1].map((s) => new RoundedBoxGeometry(9, 10, 9, 2, 2.4).translate(s * ROD_X, 0, 0));
const TOP_HANDLE = tube([v(-26, -S.ext + 1, CZ - 6), v(-22, -S.ext + 12, CZ - 6), v(22, -S.ext + 12, CZ - 6), v(26, -S.ext + 1, CZ - 6)], 3.4, 32, 14);
const CORNERS = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => new RoundedBoxGeometry(24, 18, 24, 3, 6).translate(sx * (S.half.x - 10), -S.ext - S.half.y * 2 + 8, CZ + sz * (S.half.z - 10))));
const WHEEL = new THREE.CylinderGeometry(S.wheelR, S.wheelR, 10, 32).rotateZ(Math.PI / 2);
const HUB = new THREE.CylinderGeometry(S.wheelR * 0.5, S.wheelR * 0.5, 10.6, 20).rotateZ(Math.PI / 2);
const SPOKE = new THREE.BoxGeometry(10.8, 2, S.wheelR * 1.6);
const HOUSING = new RoundedBoxGeometry(18, 22, 26, 3, 5);
const TAG = new RoundedBoxGeometry(2, 34, 22, 2, 3).translate(0, -17, 0);
const TAG_STRAP = tube([v(0, -S.ext + 12, CZ - 6), v(-3, -S.ext + 4, CZ - 18), v(-4, -S.ext - 6, CZ - 26)], 0.9, 16, 6);

/** The suitcase pulled behind on its wheels: `spin` turns the wheels (radians). */
export const RealSuitcase: React.FC<{ spin?: number }> = ({ spin = 0 }) => {
  const shell = once("suitcaseShell", () => new THREE.MeshPhysicalMaterial({ color: "#2b5f7f", roughness: 0.34, clearcoat: 0.7, clearcoatRoughness: 0.15 }));
  const rubber = plainMat("rubber", "#18191b", 0.8);
  const dark = once("suitcaseTrim", () => new THREE.MeshPhysicalMaterial({ color: "#222428", roughness: 0.5, clearcoat: 0.3 }));
  const alu = metalMat("aluminium", "#d5d9de", 0.28);
  return (
    <group>
      <Part geometry={SHELL} material={shell} />
      <Part geometry={ZIP} material={dark} />
      {CORNERS.map((g, i) => (
        <Part key={i} geometry={g} material={dark} />
      ))}
      {RODS.map((g, i) => (
        <Part key={i} geometry={g} material={alu} />
      ))}
      {SLEEVES.map((g, i) => (
        <Part key={i} geometry={g} material={dark} />
      ))}
      <Part geometry={BAR} material={rubber} />
      {BAR_ENDS.map((g, i) => (
        <Part key={i} geometry={g} material={dark} />
      ))}
      <Part geometry={TOP_HANDLE} material={dark} />
      <Part geometry={TAG_STRAP} material={dark} shadow={false} />
      <group position={[-4, -S.ext - 6, CZ - 26]} rotation={[-0.3, 0, 0.15]}>
        <Part geometry={TAG} material={once("tag", () => new THREE.MeshStandardMaterial({ color: "#e8b23a", roughness: 0.6 }))} />
      </group>
      {([1, -1] as const).map((s) => {
        const c = suitcaseWheel(s);
        return (
          <group key={s} position={c.toArray() as [number, number, number]}>
            <Part geometry={HOUSING} material={dark} position={[0, 12, -4]} />
            <group rotation={[spin, 0, 0]}>
              <Part geometry={WHEEL} material={rubber} />
              <Part geometry={HUB} material={metalMat("hub", "#9ea3aa", 0.35)} />
              <Part geometry={SPOKE} material={dark} shadow={false} />
              <Part geometry={SPOKE} material={dark} rotation={[Math.PI / 2, 0, 0]} shadow={false} />
            </group>
          </group>
        );
      })}
    </group>
  );
};
