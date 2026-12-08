// The hand objects, real in any world: no ink, physical materials (glazed
// ceramic, glass the light goes through, brushed metal, printed paper and card, grained leather) and
// the small shapes a close-up shows (a can's rim and tab, a bottle's crown cap, a book's page edges, a
// case's piping). Each one keeps the measures of `objects3d.ts`, where the fingers close on it. They are
// the kit's only hand objects, drawn worlds too (`Lit` lights them there).
import { useFrame, useThree } from "@react-three/fiber";
import React, { useRef } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { rnd } from "./math";
import {
  BOOK,
  BOTTLE,
  BOUQUET,
  BOX,
  BRIEFCASE,
  CAN,
  COFFEE_CUP,
  GLASS,
  HAMMER,
  HANDBAG,
  LETTER,
  MUG,
  NEWSPAPER,
  PHONE,
  REMOTE,
  TABLET,
  THERMOS,
  WATER_BOTTLE,
  bouquetCone,
  mugHandleCurve,
  mugProfile,
  newspaperBend,
} from "./objects3d";

// ---------------------------------------------------------------- shared

const rooms = new WeakMap<THREE.WebGLRenderer, THREE.Texture>();
/** A soft studio room as reflected light, made once per renderer. */
function roomFor(gl: THREE.WebGLRenderer) {
  let t = rooms.get(gl);
  if (!t) {
    const pm = new THREE.PMREMGenerator(gl);
    t = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();
    rooms.set(gl, t);
  }
  return t;
}

/**
 * Lights the objects inside it where the world has no sky image to reflect (a drawn world): without one,
 * metal and glass come out black. Where it has one, they reflect that sky as everything else does.
 */
export const Lit: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const root = useRef<THREE.Group>(null);
  const gl = useThree((st) => st.gl);
  const scene = useThree((st) => st.scene);
  useFrame(() => {
    const env = scene.environment ? null : roomFor(gl);
    root.current?.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      for (const mat of Array.isArray(m) ? m : m ? [m] : []) {
        if (!(mat instanceof THREE.MeshStandardMaterial) || mat.envMap === env) continue;
        mat.envMap = env;
        mat.envMapIntensity = env ? 0.75 : 1;
        mat.needsUpdate = true;
      }
    });
  }, -8);
  return <group ref={root}>{children}</group>;
};

type Ctx = CanvasRenderingContext2D;

const textures = new Map<string, THREE.CanvasTexture>();
/** A texture drawn once on a canvas. Made on first use: the kit's pure files load where there is no `document`. */
export function drawn(key: string, w: number, h: number, draw: (c: Ctx, w: number, h: number) => void, color = true) {
  const had = textures.get(key);
  if (had) return had;
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  draw(cv.getContext("2d")!, w, h);
  const t = new THREE.CanvasTexture(cv);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  textures.set(key, t);
  return t;
}

const materials = new Map<string, THREE.Material>();
export function once<T extends THREE.Material>(key: string, make: () => T): T {
  let m = materials.get(key) as T | undefined;
  if (!m) materials.set(key, (m = make()));
  return m;
}

/** Fine speckle over a whole canvas: paper fibre, card, cloth or leather grain. */
export function speckle(c: Ctx, w: number, h: number, n: number, seed: string, colour: (i: number) => string, size = 1.4) {
  for (let i = 0; i < n; i++) {
    c.fillStyle = colour(i);
    const s = size * (0.5 + rnd(seed, "s", i));
    c.fillRect(rnd(seed, "x", i) * w, rnd(seed, "y", i) * h, s, s);
  }
}

/** A turned shape with its vertices coloured from its profile, as `turned` in Figure.tsx does. */
export function lathe(prof: readonly (readonly [number, number, string?])[], segs = 96) {
  const g = new THREE.LatheGeometry(prof.map(([x, y]) => new THREE.Vector2(Math.max(x, 0), y)), segs);
  if (prof.some((p) => p[2])) {
    const colors = new Float32Array(g.attributes.position.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < g.attributes.position.count; i++) {
      c.set(prof[i % prof.length][2] ?? "#ffffff").convertSRGBToLinear();
      colors.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  }
  return g;
}

/** A cylinder side whose picture's middle (u 0.5) faces +z. */
export function wrapped(r: number, from: number, to: number, segs = 96) {
  const g = new THREE.CylinderGeometry(r, r, to - from, segs, 1, true, -Math.PI, Math.PI * 2);
  g.translate(0, (from + to) / 2, 0);
  return g;
}

/** A rounded rectangle in the xy plane, its picture spanning it exactly. */
function roundedPlate(hw: number, hh: number, r: number) {
  const s = new THREE.Shape();
  s.moveTo(-hw + r, -hh);
  s.lineTo(hw - r, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + r);
  s.lineTo(hw, hh - r);
  s.quadraticCurveTo(hw, hh, hw - r, hh);
  s.lineTo(-hw + r, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - r);
  s.lineTo(-hw, -hh + r);
  s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  const g = new THREE.ShapeGeometry(s, 8);
  const uv = g.attributes.uv;
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + hw) / (2 * hw), (pos.getY(i) + hh) / (2 * hh));
  return g;
}

/** A tube along a rounded rectangle in the yz plane at `x`: piping round a case's face. */
export function piping(x: number, hy: number, hz: number, r: number, tube: number) {
  const s = new THREE.Shape();
  s.moveTo(-hz + r, -hy);
  s.lineTo(hz - r, -hy);
  s.quadraticCurveTo(hz, -hy, hz, -hy + r);
  s.lineTo(hz, hy - r);
  s.quadraticCurveTo(hz, hy, hz - r, hy);
  s.lineTo(-hz + r, hy);
  s.quadraticCurveTo(-hz, hy, -hz, hy - r);
  s.lineTo(-hz, -hy + r);
  s.quadraticCurveTo(-hz, -hy, -hz + r, -hy);
  const pts = s.getSpacedPoints(240).slice(0, -1).map((p) => new THREE.Vector3(x, p.y, p.x));
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true, "centripetal"), 240, tube, 8, true);
}

export const Part: React.FC<{ geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[]; position?: [number, number, number]; rotation?: [number, number, number]; scale?: number | [number, number, number]; shadow?: boolean }> = ({
  geometry, material, position = [0, 0, 0], rotation = [0, 0, 0], scale = 1, shadow = true,
}) => <mesh geometry={geometry} material={material} position={position} rotation={rotation} scale={scale} castShadow={shadow} receiveShadow />;

const glassMat = (key: string, tint: string, o: Partial<THREE.MeshPhysicalMaterialParameters> = {}) =>
  once(key, () => new THREE.MeshPhysicalMaterial({ color: tint, transmission: 1, thickness: 3, ior: 1.5, roughness: 0.05, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03, specularIntensity: 1, ...o }));
export const metalMat = (key: string, color: string, roughness = 0.3, o: Partial<THREE.MeshPhysicalMaterialParameters> = {}) =>
  once(key, () => new THREE.MeshPhysicalMaterial({ color, metalness: 1, roughness, ...o }));
export const plainMat = (key: string, color: string, roughness = 0.9, o: Partial<THREE.MeshStandardMaterialParameters> = {}) => once(key, () => new THREE.MeshStandardMaterial({ color, roughness, ...o }));

/** Grained leather: blotches and pores for the colour and the relief, stitches near each face's edge. */
function leatherTex(key: string, base: string, stitch: boolean, relief = false) {
  return drawn(`leather-${key}-${relief}`, 512, 512, (c, w, h) => {
    c.fillStyle = relief ? "#808080" : base;
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      const x = rnd(key, "lx", i) * w;
      const y = rnd(key, "ly", i) * h;
      const r = 3 + rnd(key, "lr", i) * 9;
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      const dark = rnd(key, "ld", i) > 0.5;
      g.addColorStop(0, relief ? (dark ? "rgba(40,40,40,0.35)" : "rgba(220,220,220,0.35)") : dark ? "rgba(0,0,0,0.10)" : "rgba(255,240,220,0.07)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      c.fillStyle = g;
      c.fillRect(x - r, y - r, r * 2, r * 2);
    }
    speckle(c, w, h, 9000, `${key}p`, (i) => (relief ? (i % 2 ? "rgba(30,30,30,0.5)" : "rgba(230,230,230,0.4)") : i % 2 ? "rgba(0,0,0,0.05)" : "rgba(255,255,255,0.03)"), 1.2);
    if (stitch) {
      c.strokeStyle = relief ? "rgba(255,255,255,0.9)" : "rgba(230,205,160,0.85)";
      c.lineWidth = 3;
      c.setLineDash([9, 7]);
      c.strokeRect(14, 14, w - 28, h - 28);
    }
  }, !relief);
}

// ---------------------------------------------------------------- mug

const MUG_GLAZE = "#b8432f";
const MUG_BODY_GEO = (() => {
  const prof = mugProfile(MUG_GLAZE);
  const liquid = MUG.top - 9;
  // Its profile down to the coffee, which is its own surface.
  const keep = prof.slice(0, prof.findIndex(([, y]) => y === liquid + 0.2) + 1);
  // Its foot ring is bare clay, as on a real mug.
  keep[0] = [0, MUG.bottom + 1.2, "#cdb79a"];
  keep[1] = [MUG.r - 6, MUG.bottom, "#cdb79a"];
  keep.push([MUG.r - 3.8, liquid - 1, "#f3ece0"], [0, liquid - 1, "#f3ece0"]);
  return lathe(keep, 128);
})();
const MUG_HANDLE_GEO = new THREE.TubeGeometry(mugHandleCurve() as unknown as THREE.Curve<THREE.Vector3>, 120, MUG.barR, 24, false);
const COFFEE_GEO = new THREE.CircleGeometry(MUG.r - 3.7, 72).rotateX(-Math.PI / 2);
const ceramic = () => once("ceramic", () => new THREE.MeshPhysicalMaterial({ color: "#ffffff", vertexColors: true, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06 }));
const glaze = () => once("glaze", () => new THREE.MeshPhysicalMaterial({ color: MUG_GLAZE, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06 }));
const coffee = () =>
  once("coffee", () => new THREE.MeshPhysicalMaterial({
    map: drawn("crema", 256, 256, (c, w) => {
      const g = c.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
      g.addColorStop(0, "#5a3219");
      g.addColorStop(0.55, "#7a4523");
      g.addColorStop(0.85, "#a8693a");
      g.addColorStop(1, "#c08552");
      c.fillStyle = g;
      c.fillRect(0, 0, w, w);
      for (let i = 0; i < 260; i++) {
        const a = rnd("cb", i) * Math.PI * 2;
        const d = (0.62 + 0.36 * rnd("cd", i)) * (w / 2);
        c.fillStyle = `rgba(230,190,140,${0.2 + 0.3 * rnd("co", i)})`;
        c.beginPath();
        c.arc(w / 2 + Math.cos(a) * d, w / 2 + Math.sin(a) * d, 0.8 + 1.6 * rnd("cr", i), 0, Math.PI * 2);
        c.fill();
      }
    }),
    roughness: 0.18,
    clearcoat: 0.8,
  }));

export const RealMug: React.FC = () => (
  <group>
    <Part geometry={MUG_BODY_GEO} material={ceramic()} />
    <Part geometry={MUG_HANDLE_GEO} material={glaze()} />
    <Part geometry={COFFEE_GEO} material={coffee()} position={[0, MUG.top - 9, 0]} shadow={false} />
  </group>
);

// ---------------------------------------------------------------- glass of juice

const glassR = (y: number) => GLASS.rBottom + ((GLASS.rTop - GLASS.rBottom) * (y - GLASS.bottom)) / (GLASS.top - GLASS.bottom);
const GLASS_SHELL_GEO = (() => {
  const { bottom: b, top: t } = GLASS;
  const p: [number, number][] = [[0, b], [GLASS.rBottom - 2.5, b], [GLASS.rBottom - 0.4, b + 0.7], [glassR(b + 3), b + 3]];
  for (let y = b + 6; y < t - 1; y += 6) p.push([glassR(y), y]);
  p.push([glassR(t - 0.8), t - 0.8], [GLASS.rTop - 0.4, t], [GLASS.rTop - 1.2, t - 0.1], [glassR(t - 1.2) - 1.4, t - 1.2]);
  for (let y = t - 6; y > b + 8; y -= 6) p.push([glassR(y) - 1.4, y]);
  p.push([glassR(b + 8) - 1.6, b + 7.4], [glassR(b + 7) - 3, b + 6.8], [0, b + 7.2]);
  return lathe(p, 96);
})();
const JUICE_GEO = (() => {
  const b = GLASS.bottom + 7.4;
  const p: [number, number][] = [[0, b], [glassR(b) - 3.4, b], [glassR(b + 1) - 1.6, b + 1.2]];
  for (let y = b + 6; y < GLASS.fill; y += 6) p.push([glassR(y) - 1.6, y]);
  p.push([glassR(GLASS.fill) - 1.6, GLASS.fill], [glassR(GLASS.fill) - 2.2, GLASS.fill + 0.35], [0, GLASS.fill + 0.35]);
  return lathe(p, 96);
})();
const juice = () => once("juice", () => new THREE.MeshPhysicalMaterial({ color: "#f39622", roughness: 0.32, sheen: 0.4, sheenColor: new THREE.Color("#ffd28a") }));

export const RealGlass: React.FC = () => (
  <group>
    <Part geometry={JUICE_GEO} material={juice()} />
    <Part geometry={GLASS_SHELL_GEO} material={glassMat("clearGlass", "#f4fbfd", { thickness: 2.5 })} />
  </group>
);

// ---------------------------------------------------------------- bottle of soda

/** A turned bottle's outside radius at `y`, between its rounded heel and its neck. */
function bottleR(y: number, o: { bottom: number; body: number; shoulder: number; r: number; neck: number }) {
  if (y <= o.body - 2) return o.r;
  if (y >= o.shoulder) return o.neck;
  const t = (y - (o.body - 2)) / (o.shoulder - (o.body - 2));
  return o.r + (o.neck - o.r) * t * t * (3 - 2 * t);
}

const BOTTLE_SHELL_GEO = (() => {
  const { bottom: b, top } = BOTTLE;
  const R = (y: number) => bottleR(y, BOTTLE);
  const p: [number, number][] = [[0, b + 3.5], [BOTTLE.r - 5, b + 0.3], [BOTTLE.r - 1.5, b + 1], [BOTTLE.r - 0.2, b + 3]];
  for (let y = b + 5; y < top - 11; y += y < BOTTLE.body - 4 || y > BOTTLE.shoulder ? 6 : 1.5) p.push([R(y), y]);
  // The lip the crown cap is pressed over.
  p.push([BOTTLE.neck, top - 11], [BOTTLE.neck + 1.3, top - 10.2], [BOTTLE.neck + 1.3, top - 8], [BOTTLE.neck + 0.4, top - 7.4], [BOTTLE.neck + 0.4, top - 1.2], [BOTTLE.neck - 0.4, top - 0.4], [BOTTLE.neck - 1.6, top - 1]);
  for (let y = top - 4; y > b + 7; y -= y < BOTTLE.body - 4 || y > BOTTLE.shoulder ? 6 : 1.5) p.push([R(y) - 1.6, y]);
  p.push([BOTTLE.r - 3.4, b + 6], [0, b + 7.5]);
  return lathe(p, 96);
})();
const SODA_GEO = (() => {
  const R = (y: number) => bottleR(y, BOTTLE) - 1.75;
  const from = BOTTLE.bottom + 7.7;
  const fill = BOTTLE.shoulder + 10;
  const p: [number, number][] = [[0, from], [BOTTLE.r - 3.6, from]];
  for (let y = from + 1; y < fill; y += y < BOTTLE.body - 4 ? 6 : 1.5) p.push([R(y), y]);
  p.push([R(fill), fill], [0, fill]);
  return lathe(p, 96);
})();
const BOTTLE_LABEL_GEO = wrapped(BOTTLE.r + 0.15, -44, 6);
/** A crown cap: 21 crimps round its skirt, a flat top. */
const CROWN_GEO = (() => {
  const top = BOTTLE.top;
  const n = BOTTLE.neck;
  const g = lathe([[n + 1.6, top - 10.6], [n + 2.1, top - 9.8], [n + 2.1, top - 3], [n + 1.9, top - 0.8], [n + 1.2, top], [0, top + 0.1]], 126);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y > top - 1.2) continue;
    const a = Math.atan2(pos.getZ(i), pos.getX(i));
    const k = 1 + 0.07 * Math.max(0, Math.cos(a * 21)) ** 0.6;
    pos.setX(i, pos.getX(i) * k);
    pos.setZ(i, pos.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
})();
function bottleLabel(c: Ctx, w: number, h: number) {
  c.fillStyle = "#f4ecd9";
  c.fillRect(0, 0, w, h);
  speckle(c, w, h, 5000, "lbl", () => "rgba(120,90,50,0.06)");
  c.fillStyle = "#c63d32";
  c.fillRect(0, h * 0.62, w, h * 0.16);
  c.fillStyle = "#2f7a46";
  c.fillRect(0, h * 0.06, w, h * 0.04);
  c.fillRect(0, h * 0.9, w, h * 0.04);
  // Printed twice round, so it reads from either side.
  for (const u of [0, 0.5, 1]) {
    const x = u * w;
    c.textAlign = "center";
    c.fillStyle = "#2f7a46";
    c.font = "italic 700 74px Georgia, serif";
    c.fillText("Lima", x, h * 0.42);
    c.font = "600 26px system-ui, sans-serif";
    c.fillStyle = "#7a5a3a";
    c.fillText("REFRESCO DE LIMÓN", x, h * 0.55);
    c.fillStyle = "#fff6e6";
    c.font = "700 30px system-ui, sans-serif";
    c.fillText("33 cl", x, h * 0.73);
  }
}
const labelMat = (key: string, draw: (c: Ctx, w: number, h: number) => void, w = 1024, h = 480, roughness = 0.62) =>
  once(key, () => new THREE.MeshStandardMaterial({ map: drawn(key, w, h, draw), roughness }));

export const RealBottle: React.FC = () => (
  <group>
    <Part geometry={SODA_GEO} material={once("soda", () => new THREE.MeshPhysicalMaterial({ color: "#a7c45a", roughness: 0.08, clearcoat: 0.5 }))} />
    <Part geometry={BOTTLE_SHELL_GEO} material={glassMat("greenGlass", "#7fc394", { attenuationColor: new THREE.Color("#2f8a4c"), attenuationDistance: 26, thickness: 3.2 })} />
    <Part geometry={BOTTLE_LABEL_GEO} material={labelMat("bottleLabel", bottleLabel)} />
    <Part geometry={CROWN_GEO} material={metalMat("crown", "#c23a2e", 0.32, { metalness: 0.55, clearcoat: 0.6 })} />
  </group>
);

// ---------------------------------------------------------------- can

const CAN_BODY_GEO = wrapped(CAN.r, -CAN.half + 5, CAN.half - 6, 128);
const CAN_ENDS_GEO = (() => {
  const { half: h, r } = CAN;
  return [
    lathe([[0, -h + 4], [r - 6.5, -h + 2.2], [r - 4.6, -h + 0.2], [r - 3.4, -h], [r - 1, -h + 1.3], [r - 0.15, -h + 3.6], [r, -h + 5.2]], 128),
    lathe([[r, h - 6.2], [r - 0.4, h - 4.8], [r - 2.3, h - 2.2], [r - 2.4, h - 0.6], [r - 1.9, h - 0.1], [r - 2.4, h + 0.3], [r - 3.1, h - 0.1], [r - 3.3, h - 1.8], [r - 4.1, h - 2.2], [0, h - 2]], 128),
  ];
})();
/** The ring pull: a flat rounded loop with a hole, riveted near the middle of the lid. */
const CAN_TAB_GEO = (() => {
  const s = new THREE.Shape();
  s.absellipse(0, 0, 3.4, 5.4, 0, Math.PI * 2, false, 0);
  const hole = new THREE.Path();
  hole.absellipse(0, 1.3, 2, 2.6, 0, Math.PI * 2, true, 0);
  s.holes.push(hole);
  return new THREE.ExtrudeGeometry(s, { depth: 0.35, bevelEnabled: true, bevelThickness: 0.15, bevelSize: 0.15, bevelSegments: 2, curveSegments: 32 }).rotateX(-Math.PI / 2);
})();
const CAN_OPENING_GEO = (() => {
  const s = new THREE.Shape();
  s.absellipse(0, 0, 3.6, 2.8, 0, Math.PI * 2, false, 0);
  return new THREE.ShapeGeometry(s, 24).rotateX(-Math.PI / 2);
})();
const CAN_RIVET = new THREE.CylinderGeometry(1, 1.2, 0.8, 16);
function canPrint(c: Ctx, w: number, h: number, metal: boolean) {
  // Colour picture, or its metalness (blue channel): red ink lets the metal through, white ink is opaque.
  c.fillStyle = metal ? "rgb(0,120,230)" : "#c8201e";
  c.fillRect(0, 0, w, h);
  const band = (y: number, bh: number) => {
    c.fillStyle = metal ? "rgb(0,200,40)" : "#f6f2ea";
    c.beginPath();
    c.moveTo(0, y);
    for (let x = 0; x <= w; x += 16) c.lineTo(x, y + Math.sin((x / w) * Math.PI * 4) * 10);
    c.lineTo(w, y + bh);
    for (let x = w; x >= 0; x -= 16) c.lineTo(x, y + bh + Math.sin((x / w) * Math.PI * 4 + 1) * 10);
    c.fill();
  };
  band(h * 0.58, h * 0.1);
  for (const u of [0, 0.5, 1]) {
    c.textAlign = "center";
    c.fillStyle = metal ? "rgb(0,200,40)" : "#ffffff";
    c.font = "italic 800 120px Georgia, serif";
    c.fillText("Roja", u * w, h * 0.46);
    c.font = "700 30px system-ui, sans-serif";
    c.fillText("COLA · 33 cl", u * w, h * 0.86);
  }
}

export const RealCan: React.FC = () => {
  const lid = CAN.half - 2;
  return (
    <group>
      <Part
        geometry={CAN_BODY_GEO}
        material={once("canBody", () => new THREE.MeshPhysicalMaterial({
          map: drawn("canPrint", 1024, 512, (c, w, h) => canPrint(c, w, h, false)),
          metalnessMap: drawn("canMetal", 1024, 512, (c, w, h) => canPrint(c, w, h, true), false),
          roughnessMap: drawn("canMetal", 1024, 512, (c, w, h) => canPrint(c, w, h, true), false),
          metalness: 1,
          roughness: 0.55,
          clearcoat: 1,
          clearcoatRoughness: 0.08,
        }))}
      />
      {CAN_ENDS_GEO.map((g, i) => (
        <Part key={i} geometry={g} material={metalMat("aluminium", "#d5d9de", 0.28)} />
      ))}
      <Part geometry={CAN_OPENING_GEO} material={metalMat("aluminiumScore", "#b9bec5", 0.4)} position={[0, lid + 0.05, -4.2]} shadow={false} />
      <Part geometry={CAN_TAB_GEO} material={metalMat("aluminium", "#d5d9de", 0.28)} position={[0, lid + 0.35, 1.6]} />
      <Part geometry={CAN_RIVET} material={metalMat("aluminium", "#d5d9de", 0.28)} position={[0, lid + 0.3, 0]} />
    </group>
  );
};

// ---------------------------------------------------------------- phone and tablet

/** A messaging app at phone resolution: status bar, a contact, bubbles of real text, the input bar. */
function chatScreen(c: Ctx, w: number, h: number) {
  c.fillStyle = "#efe7dd";
  c.fillRect(0, 0, w, h);
  c.fillStyle = "#1f6f5c";
  c.fillRect(0, 0, w, 150);
  c.fillStyle = "#ffffff";
  c.font = "600 26px system-ui, sans-serif";
  c.textAlign = "left";
  c.fillText("10:24", 40, 42);
  c.fillRect(w - 92, 22, 44, 20);
  c.fillRect(w - 46, 27, 4, 10);
  for (let i = 0; i < 4; i++) c.fillRect(w - 170 + i * 12, 42 - (i + 1) * 5, 8, (i + 1) * 5);
  c.fillStyle = "#f2c08a";
  c.beginPath();
  c.arc(78, 104, 28, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#ffffff";
  c.font = "600 32px system-ui, sans-serif";
  c.fillText("Marta", 124, 100);
  c.font = "22px system-ui, sans-serif";
  c.fillText("en línea", 124, 130);
  const bubble = (mine: boolean, y: number, lines: string[]) => {
    c.font = "26px system-ui, sans-serif";
    const tw = Math.max(...lines.map((l) => c.measureText(l).width)) + 40;
    const bh = lines.length * 34 + 24;
    const x = mine ? w - 30 - tw : 30;
    c.fillStyle = mine ? "#d6f5c3" : "#ffffff";
    c.beginPath();
    c.roundRect(x, y, tw, bh, 18);
    c.fill();
    c.fillStyle = "#1d2a26";
    lines.forEach((l, i) => c.fillText(l, x + 20, y + 44 + i * 34));
    return y + bh + 22;
  };
  let y = 190;
  y = bubble(false, y, ["¿Llegas a las cinco?"]);
  y = bubble(true, y, ["Sí, salgo ahora mismo", "del trabajo 🙂"]);
  y = bubble(false, y, ["Perfecto, te espero", "en la puerta"]);
  y = bubble(true, y, ["¡Voy!"]);
  bubble(false, y, ["Trae pan, porfa"]);
  c.fillStyle = "#ffffff";
  c.beginPath();
  c.roundRect(24, h - 110, w - 130, 70, 35);
  c.fill();
  c.fillStyle = "#9aa3a0";
  c.font = "26px system-ui, sans-serif";
  c.fillText("Mensaje", 60, h - 66);
  c.fillStyle = "#1f6f5c";
  c.beginPath();
  c.arc(w - 60, h - 75, 34, 0, Math.PI * 2);
  c.fill();
}

/** A tablet reading a recipe: a photo above, the steps below. */
function recipeScreen(c: Ctx, w: number, h: number) {
  c.fillStyle = "#fbf8f3";
  c.fillRect(0, 0, w, h);
  c.fillStyle = "#1d1d1f";
  c.font = "600 22px system-ui, sans-serif";
  c.textAlign = "left";
  c.fillText("10:24", 30, 34);
  const sky = c.createLinearGradient(0, 60, 0, 420);
  sky.addColorStop(0, "#e8b36a");
  sky.addColorStop(1, "#b5662f");
  c.fillStyle = sky;
  c.fillRect(30, 60, w - 60, 360);
  c.fillStyle = "#f4dcae";
  c.beginPath();
  c.ellipse(w / 2, 260, 210, 120, 0, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#d48a3c";
  c.beginPath();
  c.ellipse(w / 2, 245, 170, 90, 0, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#1d1d1f";
  c.font = "700 46px Georgia, serif";
  c.fillText("Tortilla de patatas", 30, 490);
  c.font = "24px system-ui, sans-serif";
  c.fillStyle = "#6b6b70";
  c.fillText("4 personas · 40 min", 30, 530);
  const steps = ["Pela y corta las patatas en láminas.", "Fríelas a fuego lento con la cebolla.", "Bate los huevos y mézclalo todo.", "Cuaja la tortilla por los dos lados."];
  c.fillStyle = "#2b2b30";
  steps.forEach((s, i) => {
    c.fillStyle = "#d9653b";
    c.beginPath();
    c.arc(48, 592 + i * 64, 16, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#ffffff";
    c.font = "700 20px system-ui, sans-serif";
    c.textAlign = "center";
    c.fillText(String(i + 1), 48, 599 + i * 64);
    c.textAlign = "left";
    c.fillStyle = "#2b2b30";
    c.font = "26px system-ui, sans-serif";
    c.fillText(s, 80, 601 + i * 64);
  });
}

const screenMat = (key: string, draw: (c: Ctx, w: number, h: number) => void, w: number, h: number) =>
  once(key, () => new THREE.MeshPhysicalMaterial({ color: "#000000", emissive: "#ffffff", emissiveMap: drawn(key, w, h, draw), emissiveIntensity: 0.95, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.02 }));
const blackGlass = () => once("blackGlass", () => new THREE.MeshPhysicalMaterial({ color: "#07080a", roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02 }));

/** A flat device: a metal frame, black glass with a lit screen on the front, frosted glass on the back. */
const Slab: React.FC<{
  half: { x: number; y: number; z: number };
  round: number;
  bezel: number;
  screen: THREE.Material;
  frame: string;
  back: string;
  children?: React.ReactNode;
}> = ({ half, round, bezel, screen, frame, back, children }) => {
  const geos = React.useMemo(
    () => ({
      body: new RoundedBoxGeometry(half.x * 2, half.y * 2, half.z * 2, 6, Math.min(round, half.z * 0.98)),
      front: roundedPlate(half.x - 0.5, half.y - 0.5, round - 0.5),
      screen: roundedPlate(half.x - bezel, half.y - bezel, Math.max(round - bezel, 1)),
      back: roundedPlate(half.x - 0.6, half.y - 0.6, round - 0.6),
    }),
    [half.x, half.y, half.z, round, bezel],
  );
  return (
    <group>
      <Part geometry={geos.body} material={metalMat(`frame${frame}`, frame, 0.32)} />
      <Part geometry={geos.front} material={blackGlass()} position={[0, 0, half.z + 0.03]} shadow={false} />
      <Part geometry={geos.screen} material={screen} position={[0, 0, half.z + 0.08]} shadow={false} />
      <Part geometry={geos.back} material={once(`back${back}`, () => new THREE.MeshPhysicalMaterial({ color: back, roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.3 }))} position={[0, 0, -half.z - 0.03]} rotation={[0, Math.PI, 0]} shadow={false} />
      {children}
    </group>
  );
};

const LENS_RING = new THREE.CylinderGeometry(3.4, 3.4, 1.6, 40).rotateX(Math.PI / 2);
const LENS_GLASS = new THREE.CylinderGeometry(2.4, 2.4, 1.7, 40).rotateX(Math.PI / 2);
const Lens: React.FC<{ at: [number, number, number] }> = ({ at }) => (
  <group position={at}>
    <Part geometry={LENS_RING} material={metalMat("lensRing", "#aeb3ba", 0.25)} />
    <Part geometry={LENS_GLASS} material={once("lens", () => new THREE.MeshPhysicalMaterial({ color: "#0c1220", roughness: 0.02, clearcoat: 1, iridescence: 0.6, iridescenceIOR: 1.6 }))} position={[0, 0, -0.1]} />
  </group>
);

const PHONE_ISLAND = roundedPlate(4.5, 1.4, 1.39);
const PHONE_BUMP = new RoundedBoxGeometry(14, 14, 1.6, 3, 3.2);
const PHONE_KEYS: [number, number, THREE.BufferGeometry][] = [
  [PHONE.half.x + 0.25, 14, new RoundedBoxGeometry(1.2, 16, 2.4, 2, 0.5)],
  [-PHONE.half.x - 0.25, 18, new RoundedBoxGeometry(1.2, 8, 2.4, 2, 0.5)],
  [-PHONE.half.x - 0.25, 8, new RoundedBoxGeometry(1.2, 10, 2.4, 2, 0.5)],
];
const TABLET_KEY = new RoundedBoxGeometry(1.2, 10, 2, 2, 0.5);

export const RealPhone: React.FC = () => {
  const { x, y, z } = PHONE.half;
  return (
    <Slab half={PHONE.half} round={PHONE.round} bezel={1.6} screen={screenMat("chatScreen", chatScreen, 512, 1080)} frame="#4a4e56" back="#2d3a4c">
      <Part geometry={PHONE_ISLAND} material={blackGlass()} position={[0, y - 4.2, z + 0.12]} shadow={false} />
      <Part geometry={PHONE_BUMP} material={once("bump", () => new THREE.MeshPhysicalMaterial({ color: "#2d3a4c", roughness: 0.15, clearcoat: 1 }))} position={[-x + 9, y - 9, -z - 0.6]} />
      <Lens at={[-x + 6, y - 6, -z - 1.6]} />
      <Lens at={[-x + 12, y - 12, -z - 1.6]} />
      {PHONE_KEYS.map(([bx, by, g], i) => (
        <Part key={i} geometry={g} material={metalMat("frame#4a4e56", "#4a4e56", 0.32)} position={[bx, by, 0]} />
      ))}
    </Slab>
  );
};

export const RealTablet: React.FC = () => {
  const { x, y, z } = TABLET.half;
  return (
    <Slab half={TABLET.half} round={TABLET.round} bezel={3.2} screen={screenMat("recipeScreen", recipeScreen, 768, 1100)} frame="#b9bcc2" back="#c9ccd1">
      <Lens at={[-x + 7, y - 7, -z - 0.9]} />
      <Part geometry={TABLET_KEY} material={metalMat("frame#b9bcc2", "#b9bcc2", 0.32)} position={[x + 0.2, y - 16, 0]} />
    </Slab>
  );
};

// ---------------------------------------------------------------- book

function cloth(c: Ctx, w: number, h: number, base: string) {
  c.fillStyle = base;
  c.fillRect(0, 0, w, h);
  // The weave: fine threads both ways.
  for (let y = 0; y < h; y += 3) {
    c.fillStyle = `rgba(0,0,0,${0.05 + 0.05 * rnd("wy", y)})`;
    c.fillRect(0, y, w, 1);
  }
  for (let x = 0; x < w; x += 3) {
    c.fillStyle = `rgba(255,255,255,${0.03 + 0.03 * rnd("wx", x)})`;
    c.fillRect(x, 0, 1, h);
  }
  speckle(c, w, h, 4000, "cloth", (i) => (i % 2 ? "rgba(0,0,0,0.12)" : "rgba(255,220,200,0.06)"));
}
/** Cover art, or its roughness (green) and metalness (blue): the gilt is shiny metal, the cloth matte. */
function bookCover(c: Ctx, w: number, h: number, orm: boolean) {
  if (orm) {
    c.fillStyle = "rgb(0,235,0)";
    c.fillRect(0, 0, w, h);
  } else cloth(c, w, h, "#7e1f24");
  const gold = orm ? "rgb(0,80,255)" : "#d8b25a";
  c.strokeStyle = gold;
  c.fillStyle = gold;
  c.lineWidth = 6;
  c.strokeRect(34, 34, w - 68, h - 68);
  c.lineWidth = 2;
  c.strokeRect(48, 48, w - 96, h - 96);
  c.textAlign = "center";
  c.font = "700 64px Georgia, serif";
  c.fillText("CUENTOS", w / 2, h * 0.3);
  c.font = "italic 34px Georgia, serif";
  c.fillText("del camino", w / 2, h * 0.37);
  c.beginPath();
  c.arc(w / 2, h * 0.58, 56, 0, Math.PI * 2);
  c.lineWidth = 4;
  c.stroke();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    c.beginPath();
    c.ellipse(w / 2 + Math.cos(a) * 30, h * 0.58 + Math.sin(a) * 30, 18, 7, a, 0, Math.PI * 2);
    c.fill();
  }
  c.font = "26px Georgia, serif";
  c.fillText("A. MARÍN", w / 2, h * 0.84);
}
function bookSpine(c: Ctx, w: number, h: number) {
  cloth(c, w, h, "#7e1f24");
  c.save();
  c.translate(w / 2, h / 2);
  c.rotate(-Math.PI / 2);
  c.fillStyle = "#d8b25a";
  c.textAlign = "center";
  c.font = "700 64px Georgia, serif";
  c.fillText("CUENTOS", 0, 22);
  c.restore();
  c.fillStyle = "#d8b25a";
  for (const y of [40, 52, h - 56, h - 44]) c.fillRect(0, y, w, 4);
}
/** Page edges: many thin sheets, a little uneven, stacked across `v` (or `u`). */
function pageEdges(c: Ctx, w: number, h: number, across: "u" | "v") {
  c.fillStyle = "#ddd2bb";
  c.fillRect(0, 0, w, h);
  const n = across === "u" ? w : h;
  for (let i = 0; i < n; i += 2) {
    c.fillStyle = `rgba(120,95,60,${0.08 + 0.14 * rnd("pg", i)})`;
    if (across === "u") c.fillRect(i, 0, 1, h);
    else c.fillRect(0, i, w, 1);
  }
}

const BOOK_BOARD = new RoundedBoxGeometry(BOOK.half.x * 2, BOOK.half.y * 2, 1.8, 3, 0.8);
const BOOK_SPINE = new RoundedBoxGeometry(3.4, BOOK.half.y * 2, BOOK.half.z * 2, 3, 1.4);
const BOOK_RIBBON = new THREE.BoxGeometry(2.2, 9, 0.2);
const BOOK_PAGES = new THREE.BoxGeometry(BOOK.half.x * 2 - 3, BOOK.half.y * 2 - 2.6, BOOK.half.z * 2 - 3.2);

export const RealBook: React.FC = () => {
  const cover = once("bookCover", () => new THREE.MeshPhysicalMaterial({
    map: drawn("bookCover", 512, 672, (c, w, h) => bookCover(c, w, h, false)),
    roughnessMap: drawn("bookCoverOrm", 512, 672, (c, w, h) => bookCover(c, w, h, true), false),
    metalnessMap: drawn("bookCoverOrm", 512, 672, (c, w, h) => bookCover(c, w, h, true), false),
    roughness: 1,
    metalness: 1,
  }));
  const back = once("bookBack", () => new THREE.MeshStandardMaterial({ map: drawn("bookCloth", 256, 256, (c, w, h) => cloth(c, w, h, "#7e1f24")), roughness: 0.9 }));
  const spine = once("bookSpine", () => new THREE.MeshStandardMaterial({ map: drawn("bookSpine", 128, 672, bookSpine), roughness: 0.85 }));
  const fore = once("pagesU", () => new THREE.MeshStandardMaterial({ map: drawn("pagesU", 256, 64, (c, w, h) => pageEdges(c, w, h, "u")), roughness: 0.95 }));
  const ends = once("pagesV", () => new THREE.MeshStandardMaterial({ map: drawn("pagesV", 256, 64, (c, w, h) => pageEdges(c, w, h, "v")), roughness: 0.95 }));
  // Box faces: +x, -x, +y, -y, +z, -z. The fore edge shows sheets across its width (u); the head and tail across v.
  return (
    <group>
      <Part geometry={BOOK_BOARD} material={[back, back, back, back, cover, back]} position={[0, 0, BOOK.half.z - 0.9]} />
      <Part geometry={BOOK_BOARD} material={back} position={[0, 0, -BOOK.half.z + 0.9]} />
      <Part geometry={BOOK_SPINE} material={[spine, spine, back, back, back, back]} position={[-BOOK.half.x + 1.5, 0, 0]} rotation={[0, Math.PI, 0]} />
      <Part geometry={BOOK_PAGES} material={[fore, fore, ends, ends, fore, fore]} position={[0.5, 0, 0]} />
      {/* A ribbon marker hanging out at the foot. */}
      <Part geometry={BOOK_RIBBON} material={plainMat("ribbon", "#e2b33c", 0.5)} position={[10, -BOOK.half.y - 3.4, 0.6]} rotation={[0, 0, 0.12]} />
    </group>
  );
};

// ---------------------------------------------------------------- briefcase

export const leather = (key: string, base: string, stitch: boolean) =>
  once(`leather${key}`, () => new THREE.MeshPhysicalMaterial({
    map: leatherTex(key, base, stitch),
    bumpMap: leatherTex(key, base, stitch, true),
    bumpScale: 1.2,
    roughness: 0.55,
    clearcoat: 0.25,
    clearcoatRoughness: 0.45,
    sheen: 0.3,
    sheenColor: new THREE.Color("#d9b48a"),
  }));
const brass = () => metalMat("brass", "#caa24e", 0.28);

const CASE_BODY = new RoundedBoxGeometry(BRIEFCASE.half.x * 2, BRIEFCASE.half.y * 2, BRIEFCASE.half.z * 2, 6, BRIEFCASE.round);
const CASE_PIPING = [-1, 1].map((s) => piping(s * (BRIEFCASE.half.x - 1.2), BRIEFCASE.half.y - 0.6, BRIEFCASE.half.z - 0.6, BRIEFCASE.round, 0.9));
const CASE_BAR = new THREE.CapsuleGeometry(BRIEFCASE.barR, BRIEFCASE.bar * 2 + BRIEFCASE.barR * 2, 10, 24).rotateX(Math.PI / 2);
const CASE_POST = new THREE.CylinderGeometry(BRIEFCASE.barR * 0.8, BRIEFCASE.barR * 1.05, -BRIEFCASE.top + 1, 24);
const CASE_LOCK = new RoundedBoxGeometry(BRIEFCASE.half.x * 2 + 3, 9, 15, 3, 1.4);
const CASE_KEY = new THREE.CylinderGeometry(1.1, 1.1, BRIEFCASE.half.x * 2 + 3.4, 20).rotateZ(Math.PI / 2);
const CASE_STRAP = new RoundedBoxGeometry(BRIEFCASE.half.x * 2 + 1.4, BRIEFCASE.half.y * 2 - 4, 9, 3, 0.6);
const STUD = new THREE.SphereGeometry(2.2, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI);

export const RealBriefcase: React.FC = () => {
  const mid = BRIEFCASE.top - BRIEFCASE.half.y;
  const post = BRIEFCASE.bar + BRIEFCASE.barR;
  const main = leather("case", "#7a4524", true);
  const dark = leather("caseDark", "#4a2a14", false);
  return (
    <group>
      <Part geometry={CASE_BODY} material={main} position={[0, mid, 0]} />
      {CASE_PIPING.map((g, i) => (
        <Part key={i} geometry={g} material={dark} position={[0, mid, 0]} />
      ))}
      {[-1, 1].map((s) => (
        <group key={s}>
          <Part geometry={CASE_STRAP} material={dark} position={[0, mid - 2, s * 46]} />
          <Part geometry={CASE_LOCK} material={brass()} position={[0, BRIEFCASE.top - 15, s * 46]} />
          <Part geometry={CASE_KEY} material={metalMat("keyhole", "#3a3026", 0.5)} position={[0, BRIEFCASE.top - 15, s * 46 + 3]} />
          <Part geometry={CASE_POST} material={brass()} position={[0, BRIEFCASE.top / 2, s * post]} />
          {[-1, 1].map((t) => (
            <Part key={t} geometry={STUD} material={brass()} position={[t * 8, mid - BRIEFCASE.half.y + 0.4, s * (BRIEFCASE.half.z - 12)]} />
          ))}
        </group>
      ))}
      <Part geometry={CASE_BAR} material={dark} />
    </group>
  );
};

// ---------------------------------------------------------------- newspaper

/**
 * One side of the newspaper, drawn once. Outside (what the camera sees behind the reader): the back page
 * and the front page with its masthead, side by side across the middle fold. Inside (the reader's side):
 * two inner pages. Both carry the faint line of the paper's horizontal fold. `fibre` adds the grain of
 * newsprint for the real look.
 */
export function newspaperSide(outside: boolean, fibre = false) {
  const c = document.createElement("canvas");
  c.width = 1280;
  c.height = 436;
  const x = c.getContext("2d")!;
  x.fillStyle = fibre ? "#ece6d8" : "#f2eee4";
  x.fillRect(0, 0, 1280, 436);
  const ink = "#2b2a30";
  const lines = (x0: number, y0: number, w: number, rows: number) => {
    x.fillStyle = "rgba(43,42,48,0.55)";
    for (let r = 0; r < rows; r++) x.fillRect(x0, y0 + r * 11, r % 7 === 6 ? w * 0.6 : w, 4);
  };
  const photo = (x0: number, y0: number, w: number, h: number, sky: string, sun: string, land: string) => {
    x.fillStyle = sky;
    x.fillRect(x0, y0, w, h);
    x.fillStyle = sun;
    x.beginPath();
    x.arc(x0 + w * 0.75, y0 + h * 0.3, h * 0.15, 0, Math.PI * 2);
    x.fill();
    x.fillStyle = land;
    x.fillRect(x0, y0 + h * 0.68, w, h * 0.32);
  };
  const page = (ox: number, kind: "front" | "back" | "inside1" | "inside2") => {
    x.fillStyle = ink;
    x.textAlign = "left";
    if (kind === "front") {
      x.font = "bold 58px Georgia, serif";
      x.textAlign = "center";
      x.fillText("EL DIARIO", ox + 320, 62);
      x.fillRect(ox + 24, 76, 592, 3);
      x.fillRect(ox + 24, 84, 592, 1.5);
      x.font = "bold 34px Georgia, serif";
      x.textAlign = "left";
      x.fillText("Todo el barrio sale a la calle", ox + 24, 128);
      photo(ox + 24, 146, 300, 170, "#7fa6c6", "#e9c46a", "#5c8f5a");
      lines(ox + 24, 330, 300, 9);
      for (let col = 0; col < 2; col++) lines(ox + 344 + col * 140, 146, 124, 26);
    } else if (kind === "back") {
      x.font = "bold 30px Georgia, serif";
      x.fillText("DEPORTES", ox + 24, 44);
      x.fillRect(ox + 24, 54, 592, 2);
      photo(ox + 340, 72, 276, 150, "#c95b4c", "#f2eee4", "#8c3a30");
      for (let col = 0; col < 2; col++) lines(ox + 24 + col * 158, 72, 140, 32);
      lines(ox + 340, 236, 276, 16);
    } else {
      x.font = "bold 26px Georgia, serif";
      x.fillText(kind === "inside1" ? "CIUDAD" : "OPINIÓN", ox + 24, 40);
      x.fillRect(ox + 24, 50, 592, 2);
      if (kind === "inside1") photo(ox + 24, 66, 260, 140, "#9cc3a4", "#f6e7a8", "#6f8f5e");
      for (let col = 0; col < 3; col++) lines(ox + (kind === "inside1" && col === 0 ? 300 : 24) + col * 200, 66, 180, kind === "inside1" && col < 2 ? 30 : 32);
    }
  };
  if (outside) {
    page(0, "back");
    page(640, "front");
  } else {
    page(0, "inside1");
    page(640, "inside2");
  }
  x.fillStyle = "rgba(60,50,40,0.18)";
  x.fillRect(636, 0, 8, 436);
  x.fillStyle = "rgba(60,50,40,0.1)";
  x.fillRect(0, 216, 1280, 4);
  if (fibre) speckle(x, 1280, 436, 26000, `np${outside}`, (i) => (i % 3 ? "rgba(90,80,60,0.07)" : "rgba(255,255,255,0.12)"), 1.2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  if (outside) {
    // Seen from behind, the outside face runs right to left in the object's x.
    tex.wrapS = THREE.RepeatWrapping;
    tex.repeat.x = -1;
    tex.offset.x = 1;
  }
  return tex;
}
function bent(g: THREE.BufferGeometry, out = 0) {
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setZ(i, pos.getZ(i) + newspaperBend(pos.getX(i)) + out);
  g.computeVertexNormals();
  return g;
}
const NP_EDGE = bent(new THREE.BoxGeometry(NEWSPAPER.half.x * 2, NEWSPAPER.half.y * 2, NEWSPAPER.half.z * 2, 96, 2, 1));
const NP_IN = bent(new THREE.PlaneGeometry(NEWSPAPER.half.x * 2, NEWSPAPER.half.y * 2, 96, 2), NEWSPAPER.half.z + 0.06);
const NP_OUT = bent(new THREE.PlaneGeometry(NEWSPAPER.half.x * 2, NEWSPAPER.half.y * 2, 96, 2), -NEWSPAPER.half.z - 0.06);

export const RealNewspaper: React.FC = () => {
  const inside = once("npIn", () => new THREE.MeshStandardMaterial({ map: newspaperSide(false, true), roughness: 0.92 }));
  const outside = once("npOut", () => new THREE.MeshStandardMaterial({ map: newspaperSide(true, true), roughness: 0.92, side: THREE.BackSide }));
  return (
    <group>
      <Part geometry={NP_EDGE} material={plainMat("newsprint", "#e6dfcf", 0.95)} />
      <Part geometry={NP_IN} material={inside} shadow={false} />
      <Part geometry={NP_OUT} material={outside} shadow={false} />
    </group>
  );
};

// ---------------------------------------------------------------- cardboard box

function card(c: Ctx, w: number, h: number, seed: string) {
  c.fillStyle = "#b8854d";
  c.fillRect(0, 0, w, h);
  // Corrugation showing through the liner, faint bands one way.
  for (let x = 0; x < w; x += 7) {
    c.fillStyle = `rgba(80,50,20,${0.03 + 0.02 * Math.sin(x)})`;
    c.fillRect(x, 0, 3, h);
  }
  speckle(c, w, h, 12000, seed, (i) => (i % 3 ? "rgba(70,40,15,0.12)" : "rgba(255,225,180,0.10)"), 1.6);
  for (let i = 0; i < 40; i++) {
    c.strokeStyle = `rgba(60,35,10,${0.05 + 0.05 * rnd(seed, "f", i)})`;
    c.lineWidth = 1;
    c.beginPath();
    const x = rnd(seed, "fx", i) * w;
    const y = rnd(seed, "fy", i) * h;
    c.moveTo(x, y);
    c.lineTo(x + 20 * rnd(seed, "fl", i), y + 6 * (rnd(seed, "fm", i) - 0.5));
    c.stroke();
  }
}
function cardFront(c: Ctx, w: number, h: number) {
  card(c, w, h, "boxFront");
  c.fillStyle = "rgba(40,35,40,0.82)";
  c.font = "800 54px system-ui, sans-serif";
  c.textAlign = "left";
  c.fillText("FRÁGIL", 40, h - 60);
  // This side up.
  for (const x of [w - 150, w - 90]) {
    c.fillRect(x, h - 120, 12, 70);
    c.beginPath();
    c.moveTo(x - 16, h - 112);
    c.lineTo(x + 6, h - 146);
    c.lineTo(x + 28, h - 112);
    c.fill();
  }
}
function cardSide(c: Ctx, w: number, h: number) {
  card(c, w, h, "boxSide");
  c.strokeStyle = "rgba(40,35,40,0.7)";
  c.lineWidth = 6;
  c.beginPath();
  c.arc(w / 2, h / 2, 54, 0, Math.PI * 2);
  c.stroke();
  c.font = "700 26px system-ui, sans-serif";
  c.fillStyle = "rgba(40,35,40,0.7)";
  c.textAlign = "center";
  c.fillText("RECICLABLE", w / 2, h / 2 + 100);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 - Math.PI / 2;
    c.beginPath();
    c.moveTo(w / 2 + Math.cos(a) * 30, h / 2 + Math.sin(a) * 30);
    c.lineTo(w / 2 + Math.cos(a + 1.6) * 30, h / 2 + Math.sin(a + 1.6) * 30);
    c.stroke();
  }
}
function shippingLabel(c: Ctx, w: number, h: number) {
  c.fillStyle = "#f7f4ec";
  c.fillRect(0, 0, w, h);
  c.fillStyle = "#26262b";
  c.font = "700 26px system-ui, sans-serif";
  c.textAlign = "left";
  c.fillText("PARA:", 20, 40);
  c.font = "24px system-ui, sans-serif";
  ["Lucía Ortega", "C/ del Olmo, 14, 2.º B", "28012 Madrid"].forEach((l, i) => c.fillText(l, 20, 74 + i * 30));
  for (let x = 20; x < w - 20; x += 4) {
    const bw = 1 + Math.floor(rnd("bar", x) * 3);
    c.fillRect(x, h - 70, bw, 50);
    x += bw;
  }
}

const CARTON = new RoundedBoxGeometry(BOX.half.x * 2, BOX.half.y * 2, BOX.half.z * 2, 4, BOX.round);
const TAPE_TOP = new THREE.BoxGeometry(20, 0.5, BOX.half.z * 2 + 0.4);
const TAPE_SIDE = new THREE.BoxGeometry(20, 26, 0.5);
const LABEL = new THREE.PlaneGeometry(52, 36);

export const RealBox: React.FC = () => {
  const side = once("cardSide", () => new THREE.MeshStandardMaterial({ map: drawn("cardSide", 512, 400, cardSide), roughness: 0.9 }));
  const front = once("cardFront", () => new THREE.MeshStandardMaterial({ map: drawn("cardFront", 512, 400, cardFront), roughness: 0.9 }));
  const plain = once("cardPlain", () => new THREE.MeshStandardMaterial({ map: drawn("cardPlain", 512, 400, (c, w, h) => card(c, w, h, "boxTop")), roughness: 0.9 }));
  const tape = once("tape", () => new THREE.MeshPhysicalMaterial({ color: "#c8a066", roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.1, transparent: true, opacity: 0.88 }));
  return (
    <group>
      <Part geometry={CARTON} material={[side, side, plain, plain, front, plain]} />
      <Part geometry={TAPE_TOP} material={tape} position={[0, BOX.half.y + 0.25, 0]} />
      {[-1, 1].map((s) => (
        <Part key={s} geometry={TAPE_SIDE} material={tape} position={[0, BOX.half.y - 13, s * (BOX.half.z + 0.25)]} />
      ))}
      <Part geometry={LABEL} material={labelMat("shipLabel", shippingLabel, 360, 250, 0.8)} position={[30, 10, BOX.half.z + 0.1]} shadow={false} />
    </group>
  );
};

// ---------------------------------------------------------------- new objects

/** The plastic water bottle: clear ribbed PET, water inside, a blue label and a ribbed blue cap. */
const WB = WATER_BOTTLE;
const wbR = (y: number) => {
  const base = bottleR(y, WB);
  // Two grip grooves round the waist, and the fine ribs below the shoulder.
  const groove = (c: number) => Math.exp(-(((y - c) / 1.8) ** 2)) * 1.4;
  const rib = y > WB.body - 4 && y < WB.shoulder - 2 ? 0.35 * Math.sin(y * 2.2) : 0;
  return base - (y < WB.body - 4 ? groove(-24) + groove(-36) : 0) + rib;
};
const WB_SHELL = (() => {
  const { bottom: b, top } = WB;
  const p: [number, number][] = [[0, b + 3], [WB.r - 5, b], [WB.r - 1.4, b + 0.8], [WB.r - 0.2, b + 3]];
  for (let y = b + 4; y < top - 12; y += 0.8) p.push([wbR(y), y]);
  p.push([WB.neck, top - 12], [WB.neck + 2.4, top - 11.6], [WB.neck + 2.4, top - 10.8], [WB.neck, top - 10.4], [WB.neck - 0.8, top - 10.4]);
  for (let y = top - 12; y > b + 4; y -= 0.8) p.push([wbR(y) - 0.6, y]);
  p.push([0, b + 3.6]);
  return lathe(p, 96);
})();
const WB_CAP = (() => {
  const top = WB.top;
  const g = lathe([[WB.neck + 1.4, top - 10.6], [WB.neck + 1.8, top - 10], [WB.neck + 1.8, top - 1.2], [WB.neck + 1.2, top], [0, top]], 120);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) > top - 1.3) continue;
    const k = 1 + 0.025 * Math.sign(Math.cos(Math.atan2(pos.getZ(i), pos.getX(i)) * 40));
    pos.setX(i, pos.getX(i) * k);
    pos.setZ(i, pos.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
})();
const WB_LABEL = wrapped(WB.r - 0.6 + 0.12, -14, 8);
function waterLabel(c: Ctx, w: number, h: number) {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "#1f8fd6");
  g.addColorStop(1, "#0b5fa8");
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x += 60) {
    c.strokeStyle = "rgba(255,255,255,0.25)";
    c.lineWidth = 3;
    c.beginPath();
    for (let i = 0; i <= 60; i++) c.lineTo(x + i, h * 0.82 + Math.sin(i / 9.5) * 6);
    c.stroke();
  }
  for (const u of [0, 0.5, 1]) {
    c.textAlign = "center";
    c.fillStyle = "#ffffff";
    c.font = "800 58px system-ui, sans-serif";
    c.fillText("Fuente", u * w, h * 0.5);
    c.font = "600 22px system-ui, sans-serif";
    c.fillText("AGUA MINERAL NATURAL · 50 cl", u * w, h * 0.7);
  }
}

export const RealWaterBottle: React.FC = () => (
  <group>
    {/* Full of water: the plastic and the water inside are one clear volume that bends what is behind. */}
    <Part geometry={WB_SHELL} material={glassMat("pet", "#f4fbff", { thickness: 18, ior: 1.34, roughness: 0.06, attenuationColor: new THREE.Color("#cfe9f6"), attenuationDistance: 160 })} />
    <Part geometry={WB_LABEL} material={labelMat("waterLabel", waterLabel, 1024, 300, 0.45)} />
    <Part geometry={WB_CAP} material={once("capBlue", () => new THREE.MeshPhysicalMaterial({ color: "#1d6fc0", roughness: 0.35, clearcoat: 0.4 }))} />
  </group>
);

/** The thermos: brushed steel, a black grip band, a cup lid with a ridge. */
const TH = THERMOS;
const TH_BODY = lathe([[0, TH.bottom], [TH.r - 3, TH.bottom], [TH.r - 0.6, TH.bottom + 1], [TH.r, TH.bottom + 3.5], [TH.r, TH.cap - 4], [TH.r - 1.6, TH.cap - 1.5], [TH.r - 1.8, TH.cap], [0, TH.cap]], 128);
const TH_LID = lathe([[0, TH.cap - 1], [TH.r - 0.6, TH.cap - 1], [TH.r + 0.4, TH.cap + 0.5], [TH.r + 0.4, TH.cap + 3], [TH.r - 0.2, TH.cap + 4], [TH.r + 0.2, TH.top - 3], [TH.r - 0.8, TH.top - 0.4], [TH.r - 3.5, TH.top], [0, TH.top]], 128);
const TH_BAND = wrapped(TH.r + 0.35, -14, 8, 128);
function brushed(c: Ctx, w: number, h: number) {
  c.fillStyle = "#8a8a8a";
  c.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x++) {
    c.fillStyle = `rgba(${rnd("br", x) > 0.5 ? "255,255,255" : "0,0,0"},${0.05 + 0.1 * rnd("bb", x)})`;
    c.fillRect(x, 0, 1, h);
  }
}
function gripBand(c: Ctx, w: number, h: number) {
  c.fillStyle = "#1c1d20";
  c.fillRect(0, 0, w, h);
  c.fillStyle = "#2a2b2f";
  for (let x = 0; x < w; x += 16) c.fillRect(x, 0, 6, h);
  for (const u of [0, 0.5, 1]) {
    c.fillStyle = "#cfd3d8";
    c.font = "700 44px system-ui, sans-serif";
    c.textAlign = "center";
    c.fillText("NORTE", u * w, h * 0.62);
  }
}

export const RealThermos: React.FC = () => {
  const steel = once("steel", () => new THREE.MeshPhysicalMaterial({ color: "#d3d6db", metalness: 1, roughness: 0.32, roughnessMap: drawn("brushed", 512, 8, brushed, false) }));
  return (
    <group>
      <Part geometry={TH_BODY} material={steel} />
      <Part geometry={TH_LID} material={once("lidSteel", () => new THREE.MeshPhysicalMaterial({ color: "#2b5d8a", metalness: 0.6, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 }))} />
      <Part geometry={TH_BAND} material={once("gripBand", () => new THREE.MeshStandardMaterial({ map: drawn("gripBand", 1024, 160, gripBand), roughness: 0.75 }))} />
    </group>
  );
};

/** The paper coffee cup: white board, a kraft sleeve with a printed cup, a white plastic lid. */
const CC = COFFEE_CUP;
const ccR = (y: number) => CC.rBottom + ((CC.rTop - CC.rBottom) * (y - CC.bottom)) / (CC.top - CC.bottom);
const CC_CUP = lathe([[0, CC.bottom + 1], [CC.rBottom - 1, CC.bottom], [CC.rBottom, CC.bottom + 1.5], [ccR(CC.top - 1), CC.top - 1], [ccR(CC.top), CC.top], [0, CC.top]], 128);
const CC_SLEEVE = (() => {
  const from = -16;
  const to = 12;
  const g = new THREE.CylinderGeometry(ccR(to) + 0.5, ccR(from) + 0.5, to - from, 128, 1, true, -Math.PI, Math.PI * 2);
  g.translate(0, (from + to) / 2, 0);
  return g;
})();
const CC_LID = lathe([
  [ccR(CC.top) - 0.6, CC.top - 1.4], [ccR(CC.top) + 1.1, CC.top - 0.6], [ccR(CC.top) + 1.3, CC.top + 1.6], [ccR(CC.top) + 0.4, CC.top + 2.6],
  [ccR(CC.top) - 1.4, CC.top + 3.2], [ccR(CC.top) - 2.2, CC.lid - 0.6], [ccR(CC.top) - 3.2, CC.lid], [6, CC.lid - 0.2], [4, CC.lid - 1.6], [0, CC.lid - 1.6],
], 128);
function sleeve(c: Ctx, w: number, h: number) {
  c.fillStyle = "#b88b57";
  c.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 5) {
    c.fillStyle = "rgba(80,50,20,0.10)";
    c.fillRect(0, y, w, 2);
  }
  speckle(c, w, h, 5000, "sleeve", () => "rgba(60,35,10,0.12)");
  for (const u of [0, 0.5, 1]) {
    const x = u * w;
    c.strokeStyle = "#3d2a1a";
    c.fillStyle = "#3d2a1a";
    c.lineWidth = 6;
    c.beginPath();
    c.roundRect(x - 30, h * 0.32, 52, 56, [0, 0, 16, 16]);
    c.stroke();
    c.beginPath();
    c.arc(x + 26, h * 0.47, 14, -Math.PI / 2, Math.PI / 2);
    c.stroke();
    c.font = "700 34px Georgia, serif";
    c.textAlign = "center";
    c.fillText("Café del Puerto", x, h * 0.9);
  }
}

const CC_SIP = new THREE.CapsuleGeometry(1.4, 5, 4, 12).rotateZ(Math.PI / 2);

export const RealCoffeeCup: React.FC = () => (
  <group>
    <Part geometry={CC_CUP} material={plainMat("cupBoard", "#ebe7df", 0.6)} />
    <Part geometry={CC_SLEEVE} material={once("sleeve", () => new THREE.MeshStandardMaterial({ map: drawn("sleeve", 1024, 200, sleeve), roughness: 0.92 }))} />
    <Part geometry={CC_LID} material={once("lidPlastic", () => new THREE.MeshPhysicalMaterial({ color: "#e4e3df", roughness: 0.42, clearcoat: 0.3, side: THREE.DoubleSide }))} />
    <Part geometry={CC_SIP} material={plainMat("sipHole", "#2a2420", 0.6)} position={[0, CC.lid - 0.35, ccR(CC.top) - 7]} shadow={false} />
  </group>
);

/** A TV remote: matte black plastic, soft rubber keys, a red power key and the arrows ring. */
const RM = REMOTE;
const REMOTE_BODY = new RoundedBoxGeometry(RM.half.x * 2, RM.half.y * 2, RM.half.z * 2, 5, RM.round);
const KEY = new RoundedBoxGeometry(5.6, 3.6, 1.6, 2, 0.75);
const RING = new THREE.TorusGeometry(6.2, 1.6, 12, 40);
const RING_OK = new THREE.CylinderGeometry(3, 3, 1.4, 28).rotateX(Math.PI / 2);
const POWER = new THREE.CylinderGeometry(2.6, 2.6, 1.6, 24).rotateX(Math.PI / 2);
const ROCKER = new RoundedBoxGeometry(5, 9, 1.6, 2, 1.2);
const IR_WINDOW = new THREE.BoxGeometry(8, 1.5, 1).rotateX(Math.PI / 2);

export const RealRemote: React.FC = () => {
  const body = once("remoteBody", () => new THREE.MeshPhysicalMaterial({ color: "#1b1c1f", roughness: 0.45, clearcoat: 0.3, clearcoatRoughness: 0.5 }));
  const key = once("remoteKey", () => new THREE.MeshPhysicalMaterial({ color: "#3a3c42", roughness: 0.65, sheen: 0.4, sheenColor: new THREE.Color("#888888") }));
  const z = RM.half.z;
  const keys: [number, number][] = [];
  for (let r = 0; r < 4; r++) for (let col = -1; col <= 1; col++) keys.push([col * 7, -12 - r * 6.4]);
  return (
    <group>
      <Part geometry={REMOTE_BODY} material={body} />
      <Part geometry={POWER} material={once("power", () => new THREE.MeshPhysicalMaterial({ color: "#c8302a", roughness: 0.5 }))} position={[6, RM.half.y - 8, z]} />
      <Part geometry={RING} material={key} position={[0, 18, z]} />
      <Part geometry={RING_OK} material={key} position={[0, 18, z]} />
      {[-1, 1].map((s) => (
        <Part key={s} geometry={ROCKER} material={key} position={[s * 7, 4, z]} />
      ))}
      {keys.map(([x, y], i) => (
        <Part key={i} geometry={KEY} material={key} position={[x, y, z]} />
      ))}
      <Part geometry={IR_WINDOW} material={blackGlass()} position={[0, RM.half.y - 0.6, 0]} />
    </group>
  );
};

/** A letter: a cream envelope with a handwritten address, a stamp and its postmark; the flap on the back. */
function envelopeFront(c: Ctx, w: number, h: number) {
  c.fillStyle = "#f3ecdc";
  c.fillRect(0, 0, w, h);
  speckle(c, w, h, 9000, "env", () => "rgba(120,100,60,0.06)");
  c.fillStyle = "#c94a3a";
  c.fillRect(w - 150, 30, 110, 130);
  c.fillStyle = "#f3ecdc";
  c.fillRect(w - 142, 38, 94, 114);
  c.fillStyle = "#3f7cb0";
  c.fillRect(w - 136, 44, 82, 80);
  c.fillStyle = "#f0d070";
  c.beginPath();
  c.arc(w - 95, 72, 18, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#2f6b3a";
  c.fillRect(w - 136, 104, 82, 20);
  c.fillStyle = "#3a3a3a";
  c.font = "700 16px system-ui, sans-serif";
  c.textAlign = "center";
  c.fillText("CORREOS 1,25 €", w - 95, 144);
  c.strokeStyle = "rgba(40,40,60,0.55)";
  c.lineWidth = 3;
  c.beginPath();
  c.arc(w - 175, 110, 48, 0, Math.PI * 2);
  c.stroke();
  for (let i = 0; i < 4; i++) {
    c.beginPath();
    for (let x = 0; x <= 130; x += 6) c.lineTo(w - 300 + x, 78 + i * 16 + Math.sin(x / 10) * 4);
    c.stroke();
  }
  c.fillStyle = "#1f2a5a";
  c.textAlign = "left";
  c.font = "italic 40px 'Segoe Script', 'Brush Script MT', cursive";
  ["Sr. Tomás Ruiz", "Calle Mayor, 7", "37001 Salamanca"].forEach((l, i) => c.fillText(l, w * 0.34, h * 0.56 + i * 52));
}
function envelopeBack(c: Ctx, w: number, h: number) {
  c.fillStyle = "#efe7d5";
  c.fillRect(0, 0, w, h);
  speckle(c, w, h, 9000, "envb", () => "rgba(120,100,60,0.06)");
  c.strokeStyle = "rgba(110,90,60,0.35)";
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(w / 2, h * 0.58);
  c.lineTo(w, 0);
  c.moveTo(0, h);
  c.lineTo(w * 0.42, h * 0.5);
  c.moveTo(w, h);
  c.lineTo(w * 0.58, h * 0.5);
  c.stroke();
}
/** Matte paper a shade below white, so the sun on it doesn't burn out. */
const envelopeMat = (key: string, draw: (c: Ctx, w: number, h: number) => void, w: number, h: number) =>
  once(key, () => new THREE.MeshStandardMaterial({ map: drawn(key, w, h, draw), color: "#cfc9bd", roughness: 0.95 }));
const LETTER_BODY = new THREE.BoxGeometry(LETTER.half.x * 2, LETTER.half.y * 2, LETTER.half.z * 2);
const LETTER_FACE = new THREE.PlaneGeometry(LETTER.half.x * 2, LETTER.half.y * 2);

export const RealLetter: React.FC = () => (
  <group>
    <Part geometry={LETTER_BODY} material={plainMat("envEdge", "#e9e0cc", 0.9)} />
    <Part geometry={LETTER_FACE} material={envelopeMat("envFront", envelopeFront, 1024, 566)} position={[0, 0, LETTER.half.z + 0.03]} shadow={false} />
    <Part geometry={LETTER_FACE} material={envelopeMat("envBack", envelopeBack, 512, 283)} position={[0, 0, -LETTER.half.z - 0.03]} rotation={[0, Math.PI, 0]} shadow={false} />
  </group>
);

/** The handbag: grained leather, piping round its faces, a round strap on gold rings, a clasp. */
const HB = HANDBAG;
const HB_BODY = (() => {
  // Wider at the foot than at the mouth, as such a bag is.
  const g = new RoundedBoxGeometry(HB.half.x * 2, HB.half.y * 2, HB.half.z * 2, 6, HB.round);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) + HB.half.y) / (HB.half.y * 2);
    pos.setZ(i, pos.getZ(i) * (1 - 0.14 * t));
    pos.setX(i, pos.getX(i) * (1 - 0.25 * t));
  }
  g.computeVertexNormals();
  return g;
})();
const HB_STRAP = (() => {
  const c = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, HB.top + 1, -HB.foot),
    new THREE.Vector3(0, HB.top * 0.45, -HB.bar - 3),
    new THREE.Vector3(0, 0, -HB.bar + 4),
    new THREE.Vector3(0, 0.4, 0),
    new THREE.Vector3(0, 0, HB.bar - 4),
    new THREE.Vector3(0, HB.top * 0.45, HB.bar + 3),
    new THREE.Vector3(0, HB.top + 1, HB.foot),
  ]);
  return new THREE.TubeGeometry(c, 120, HB.barR, 16, false);
})();
const HB_PIPING = piping(HB.half.x - 1, HB.half.y - 0.5, HB.half.z - 0.5, HB.round, 0.7);
const HB_CLASP = new RoundedBoxGeometry(HB.half.x * 2 * 0.78, 6, 10, 2, 1.2);
const HB_BAR = new THREE.CylinderGeometry(2.2, 2.2, HB.half.x * 2 * 0.8, 20).rotateZ(Math.PI / 2);
const HB_RING = new THREE.TorusGeometry(3.4, 0.8, 10, 28).rotateY(Math.PI / 2);

export const RealHandbag: React.FC = () => {
  const mid = HB.top - HB.half.y;
  const main = leather("bag", "#8e2f3a", false);
  const gold = metalMat("gold", "#d9b45a", 0.22);
  return (
    <group>
      <Part geometry={HB_BODY} material={main} position={[0, mid, 0]} />
      <Part geometry={HB_PIPING} material={leather("bagDark", "#5c1c24", false)} position={[0, mid, 0]} />
      <Part geometry={HB_STRAP} material={leather("bagDark", "#5c1c24", false)} />
      {[-1, 1].map((s) => (
        <Part key={s} geometry={HB_RING} material={gold} position={[0, HB.top + 1.5, s * HB.foot]} />
      ))}
      <Part geometry={HB_CLASP} material={gold} position={[0, HB.top - 7, 0]} />
      <Part geometry={HB_BAR} material={gold} position={[0, HB.top - 7, 0]} />
    </group>
  );
};

/** Flowers in kraft paper: tulips of three colours with their leaves, the paper tied with twine. */
const BQ = BOUQUET;
const BQ_WRAP = (() => {
  const p: [number, number][] = [[0, BQ.bottom], [BQ.r - 1, BQ.bottom], [BQ.r, BQ.bottom + 1]];
  for (let y = BQ.bottom + 4; y <= BQ.cone; y += 4) p.push([bouquetCone(y) - (y < 0 ? 0.3 * Math.sin(y * 0.7) + 0.3 : 0), y]);
  p.push([BQ.rim - 1.2, BQ.cone + 0.4]);
  for (let y = BQ.cone - 2; y > 0; y -= 6) p.push([bouquetCone(y) - 1.2, y]);
  p.push([BQ.r - 1.4, 0], [0, -2]);
  // Uneven crumpled paper: the radius waves round and along it.
  const g = lathe(p, 72);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < 2) continue;
    const a = Math.atan2(pos.getZ(i), pos.getX(i));
    const k = 1 + 0.06 * Math.sin(a * 7 + y * 0.05) * Math.min(1, y / 30) + 0.02 * Math.sin(a * 17);
    pos.setX(i, pos.getX(i) * k);
    pos.setZ(i, pos.getZ(i) * k);
    if (y > BQ.cone - 1) pos.setY(i, y + 6 * Math.sin(a * 3));
  }
  g.computeVertexNormals();
  return g;
})();
function kraft(c: Ctx, w: number, h: number) {
  c.fillStyle = "#c39a69";
  c.fillRect(0, 0, w, h);
  speckle(c, w, h, 14000, "kraft", (i) => (i % 3 ? "rgba(90,60,30,0.14)" : "rgba(255,230,190,0.12)"), 1.5);
  for (let i = 0; i < 30; i++) {
    c.strokeStyle = `rgba(120,85,45,${0.15 + 0.15 * rnd("kc", i)})`;
    c.lineWidth = 1.5;
    c.beginPath();
    let x = rnd("kx", i) * w;
    let y = 0;
    c.moveTo(x, y);
    while (y < h) {
      x += (rnd("kd", i, y) - 0.5) * 30;
      y += 30;
      c.lineTo(x, y);
    }
    c.stroke();
  }
}
const TULIP = (() => {
  // A tulip cup, a little open at the top, its six petals as gentle lobes.
  const p: [number, number][] = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    p.push([Math.sin(t * Math.PI * 0.82) * 8.4 + t * 1.2, -2 + t * 19]);
  }
  p.push([6.2, 16.6], [5.6, 14]);
  const g = lathe(p, 48);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const a = Math.atan2(pos.getZ(i), pos.getX(i));
    const y = pos.getY(i);
    const lobe = 1 + 0.08 * Math.cos(a * 3);
    pos.setX(i, pos.getX(i) * lobe);
    pos.setZ(i, pos.getZ(i) * lobe);
    pos.setY(i, y + (y > 12 ? 1.6 * Math.cos(a * 3) : 0));
  }
  g.computeVertexNormals();
  return g;
})();
const STEM = new THREE.CylinderGeometry(1.1, 1.3, 1, 10);
const LEAF = (() => {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.quadraticCurveTo(5, 18, 0.5, 44);
  s.quadraticCurveTo(-4, 18, 0, 0);
  const g = new THREE.ShapeGeometry(s, 10);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setZ(i, (pos.getY(i) / 44) ** 2 * 6 + Math.abs(pos.getX(i)) * 0.5);
  g.computeVertexNormals();
  return g;
})();
const BLOOMS: { at: [number, number, number]; tilt: [number, number]; colour: number }[] = Array.from({ length: 11 }, (_, i) => {
  const ring = i === 0 ? 0 : i < 5 ? 1 : 2;
  const a = (i * 2.4 + 0.3) % (Math.PI * 2);
  const d = [0, 14, 27][ring];
  return { at: [Math.cos(a) * d, BQ.cone + 18 - ring * 7 + rnd("by", i) * 5, Math.sin(a) * d], tilt: [Math.sin(a) * 0.25 * ring, -Math.cos(a) * 0.25 * ring], colour: i % 3 };
});
const TWINE = new THREE.TorusGeometry(BQ.r + 0.4, 0.45, 8, 40).rotateX(Math.PI / 2);
const TULIP_COLOURS = ["#e2304a", "#f4c430", "#f28cb1"];

export const RealBouquet: React.FC = () => {
  const petals = TULIP_COLOURS.map((c, i) => once(`tulip${i}`, () => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.42, sheen: 0.8, sheenColor: new THREE.Color("#ffffff"), sheenRoughness: 0.5, side: THREE.DoubleSide })));
  const green = once("stemGreen", () => new THREE.MeshStandardMaterial({ color: "#4d7c35", roughness: 0.55, side: THREE.DoubleSide }));
  return (
    <group>
      <Part geometry={BQ_WRAP} material={once("kraft", () => new THREE.MeshStandardMaterial({ map: drawn("kraft", 512, 512, kraft), roughness: 0.88, side: THREE.DoubleSide }))} />
      {[-6, -1].map((y) => (
        <Part key={y} geometry={TWINE} material={plainMat("twine", "#d8c9a6", 0.95)} position={[0, y, 0]} />
      ))}
      {BLOOMS.map((b, i) => {
        const len = b.at[1] - 10;
        return (
          <group key={i}>
            <group position={[b.at[0] * 0.5, 10 + len / 2, b.at[2] * 0.5]} rotation={[b.tilt[0] * 0.8, 0, b.tilt[1] * 0.8]}>
              <Part geometry={STEM} material={green} scale={[1, len, 1]} />
            </group>
            <group position={b.at} rotation={[b.tilt[0], rnd("tr", i) * 6, b.tilt[1]]}>
              <Part geometry={TULIP} material={petals[b.colour]} />
            </group>
          </group>
        );
      })}
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <group key={i} position={[0, BQ.cone - 26, 0]} rotation={[0, (i / 6) * Math.PI * 2 + 0.4, 0]}>
          <Part geometry={LEAF} material={green} position={[0, 0, BQ.rim - 16]} rotation={[0.35, 0, 0]} />
        </group>
      ))}
    </group>
  );
};

/** The hammer: an ash handle with its grain, a forged steel head with a round face and a split claw. */
const HM = HAMMER;
const HM_HANDLE = (() => {
  const p: [number, number][] = [[0, HM.bottom], [HM.r - 1.6, HM.bottom], [HM.r + 0.3, HM.bottom + 2]];
  for (let y = HM.bottom + 6; y <= HM.top + 8; y += 6) p.push([HM.r - 1.2 * Math.max(0, (y - 10) / 40) + 0.3 * Math.exp(-(((y - HM.bottom - 14) / 10) ** 2)), y]);
  p.push([0, HM.top + 8]);
  const g = lathe(p, 32);
  g.scale(0.86, 1, 1.06);
  return g;
})();
function ash(c: Ctx, w: number, h: number) {
  c.fillStyle = "#d4a868";
  c.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x += 2) {
    c.fillStyle = `rgba(120,70,30,${0.06 + 0.16 * rnd("ash", Math.floor(x / 6)) * (0.6 + 0.4 * Math.sin(x * 0.3))})`;
    c.fillRect(x, 0, 1.2, h);
  }
}
const HM_HEAD = (() => {
  const { y, half } = HM.head;
  // The face: a round boss on +z; the cheek a rounded block; the claw two curved prongs to -z.
  const face = new THREE.CylinderGeometry(half.y + 0.6, half.y + 1.2, 12, 40).rotateX(Math.PI / 2).translate(0, y, half.z - 6);
  const cheek = new RoundedBoxGeometry(half.x * 2, half.y * 2 + 2, 32, 3, 2.4).translate(0, y, 2);
  return [face, cheek];
})();
const HM_CLAW = (() => {
  const { y, half } = HM.head;
  const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, y + 2, -10), new THREE.Vector3(0, y + 1, -half.z + 2), new THREE.Vector3(0, y - 9, -half.z - 4));
  return [-1, 1].map((s) => new THREE.TubeGeometry(curve, 24, 2.9, 10, false).scale(0.9, 1, 1).translate(s * 2.6, 0, 0));
})();

export const RealHammer: React.FC = () => {
  const wood = once("ash", () => new THREE.MeshPhysicalMaterial({ map: drawn("ash", 256, 512, ash), roughness: 0.48, clearcoat: 0.5, clearcoatRoughness: 0.35 }));
  const steel = metalMat("forged", "#8e939a", 0.34);
  const face = metalMat("faceSteel", "#d7dbe0", 0.18);
  return (
    <group>
      <Part geometry={HM_HANDLE} material={wood} />
      <Part geometry={HM_HEAD[1]} material={steel} />
      <Part geometry={HM_HEAD[0]} material={face} />
      {HM_CLAW.map((g, i) => (
        <Part key={i} geometry={g} material={steel} />
      ))}
    </group>
  );
};

// ---------------------------------------------------------------- a table to set them on

function oak(c: Ctx, w: number, h: number) {
  c.fillStyle = "#7d5330";
  c.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 1) {
    const v = Math.sin(y * 0.09 + Math.sin(y * 0.013) * 4) * 0.5 + 0.5;
    c.fillStyle = `rgba(60,32,12,${0.05 + 0.14 * v * v})`;
    c.fillRect(0, y, w, 1);
  }
  speckle(c, w, h, 6000, "oak", (i) => (i % 2 ? "rgba(40,20,5,0.12)" : "rgba(255,220,170,0.06)"), 2);
  // Planks.
  c.fillStyle = "rgba(30,15,5,0.45)";
  for (let y = 0; y < h; y += h / 4) c.fillRect(0, y, w, 2);
}

/** A plain oak table in metres for the real look: a top of planks on four square legs. */
export const WoodTable: React.FC<{ position?: [number, number, number]; size?: readonly [number, number, number] }> = ({ position = [0, 0, 0], size = [1.4, 0.8, 0.9] }) => {
  const [w, h, d] = size;
  const wood = once("oak", () => {
    const t = drawn("oak", 512, 512, oak).clone();
    t.needsUpdate = true;
    t.repeat.set(1, 1);
    return new THREE.MeshPhysicalMaterial({ map: t, roughness: 0.55, clearcoat: 0.6, clearcoatRoughness: 0.3 });
  });
  const top = React.useMemo(() => new RoundedBoxGeometry(w, 0.045, d, 3, 0.008), [w, d]);
  const leg = React.useMemo(() => new RoundedBoxGeometry(0.06, h - 0.045, 0.06, 2, 0.008), [h]);
  return (
    <group position={position}>
      <Part geometry={top} material={wood} position={[0, h - 0.0225, 0]} />
      {[-1, 1].flatMap((sx) => [-1, 1].map((sz) => <Part key={`${sx}${sz}`} geometry={leg} material={wood} position={[sx * (w / 2 - 0.07), (h - 0.045) / 2, sz * (d / 2 - 0.07)]} />))}
    </group>
  );
};

