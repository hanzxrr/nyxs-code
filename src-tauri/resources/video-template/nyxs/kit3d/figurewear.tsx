// Pieces worn on a `Figure`, in its ink and paint: moustaches, bows, a braid, freckles, an apron, a race bib…
// Each one goes in `onHead` (head space: design units, origin under the chin, +z out of the face) or `onBody`
// (body space: design units from the soles). Pieces that lie on the clothes read where they are from
// `WearOnBody`. Nothing here changes the figure itself.
import React, { createContext, useContext, useEffect, useMemo } from "react";
import * as THREE from "three";
import { copyMap } from "./maps";
import { FIGURE_UNITS, Inked, headFront, paint, type BodyAt } from "./Figure";
import { useFigureFrames } from "./audit";
import { clamp, lerp } from "./math";
import { INK, shade } from "./puppet";
import { useWorld } from "./World";

const { H, W, NECK, HIP_Y } = FIGURE_UNITS;

/** The frame the figure is drawn at: its world's, as the figure itself (`useFigureFrames`). */
export function useWearFrame() {
  const { frame } = useWorld();
  return useFigureFrames(frame).frame;
}

/**
 * A tube along `pts` whose radius follows `radius(t)` (t 0..1 along it), flattened front to back by `flat`:
 * one smooth piece with no caps (keep both ends thin) and normals that the ink can push along. Its `uv` runs
 * along the tube (u) and round it (v), for a texture of hair lines.
 */
export function taperTube(pts: THREE.Vector3[], radius: (t: number) => number, flat = 0.62, n = 96, sides = 20) {
  const curve = new THREE.CatmullRomCurve3(pts, false, "centripetal");
  const at = curve.getSpacedPoints(n);
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const out = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const tan = at[Math.min(n, i + 1)].clone().sub(at[Math.max(0, i - 1)]).normalize();
    // The flat side faces out of the face, whichever way the line turns.
    const b = out.clone().addScaledVector(tan, -tan.dot(out)).normalize();
    const nn = new THREE.Vector3().crossVectors(b, tan).normalize();
    const r = radius(t);
    const rz = r * flat;
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const p = at[i].clone().addScaledVector(nn, c * r).addScaledVector(b, s * rz);
      pos.push(p.x, p.y, p.z);
      const q = nn.clone().multiplyScalar(c * rz).addScaledVector(b, s * r).normalize();
      nor.push(q.x, q.y, q.z);
      uv.push(t, j / sides);
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < sides; j++) {
      const a = i * (sides + 1) + j;
      const b = a + sides + 1;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** The same hue, lighter (`k` > 1) or darker: hair keeps its warmth where `shade` would grey it. */
const brighter = (hex: string, k: number) => {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(clamp(v * k, 0, 255)));
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
};

const hairMaps = new Map<string, THREE.CanvasTexture>();
/**
 * Hair as the card draws it: a middle tone with darker and lighter lines along u. The cel shade takes the dark
 * side down to about `shadow`, so the middle tone is `shadow` lightened.
 */
export function hairLines(shadow: string) {
  let t = hairMaps.get(shadow);
  if (t) return t;
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = brighter(shadow, 1.3);
  g.fillRect(0, 0, 512, 256);
  g.lineCap = "round";
  // Fixed, not random: every render draws the same hair.
  for (let i = 0; i < 34; i++) {
    const y = ((i * 97) % 256) + 4;
    const dark = i % 3 !== 0;
    g.strokeStyle = dark ? brighter(shadow, 0.78) : brighter(shadow, 1.6);
    g.lineWidth = dark ? 2.4 : 1.8;
    g.beginPath();
    for (let x = -10; x <= 522; x += 16) g.lineTo(x, y + Math.sin(x / 40 + i) * 5);
    g.stroke();
  }
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  hairMaps.set(shadow, t);
  return t;
}

/** How far a point across the face sits out of it, at the height of the upper lip: the moustache follows it. */
const lipFront = (x: number) => 26 + 118 * Math.sqrt(Math.max(0, 1 - (Math.min(Math.abs(x), 176) / 186) ** 2));

/** One side of the handlebar, from under the nose out: the bar, then a spiral up the outside and inwards. */
function handlebarSide(): { x: number; y: number; tip: number }[] {
  const bar = [[0, 60], [36, 62], [80, 56], [122, 50], [152, 52], [170, 60]].map(([x, y]) => ({ x, y, tip: clamp((x - 100) / 70) }));
  const [cx, cy] = [168, 88];
  const curl = Array.from({ length: 16 }, (_, i) => {
    const k = (i + 1) / 16;
    const a = lerp(-0.3, 1.85, k) * Math.PI;
    const r = lerp(28, 7, k);
    return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, tip: 1 };
  });
  return [...bar, ...curl];
}
/** The thickness along one side, from the middle (0) to the end of the curl (1): thin under the nose, full, then tapering. */
const HANDLEBAR_R: readonly [number, number][] = [[0, 12], [0.12, 16], [0.3, 18], [0.45, 15], [0.6, 10.5], [0.85, 6.5], [1, 2.5]];
const tableAt = (tab: readonly [number, number][], u: number) => {
  for (let i = 1; i < tab.length; i++) if (u <= tab[i][0]) return lerp(tab[i - 1][1], tab[i][1], (u - tab[i - 1][0]) / (tab[i][0] - tab[i - 1][0]));
  return tab[tab.length - 1][1];
};

/**
 * Hugo's moustache: a handlebar wider than his head, with hair lines, ending in two spiral curls. `lift` 0..1 is
 * how high it is: pass the voice's words and it talks, rising and pointing its curls up as he says them.
 */
export const HandlebarMoustache: React.FC<{ lift?: (frame: number) => number; color?: string; width?: number; thick?: number }> = ({
  lift = () => 0.25,
  color = "#5A3322",
  width = 1,
  thick = 1,
}) => {
  const frame = useWearFrame();
  // A step of 1/40 is finer than the eye sees, and keeps the tube from being rebuilt every frame when still.
  const k = Math.round(clamp(lift(frame)) * 40) / 40;
  const geo = useMemo(() => {
    const side = handlebarSide().map(({ x, y, tip }) => {
      // The curls rise more than the middle, and spread a little: they point up and out.
      const xx = x * width + tip * k * 10;
      return new THREE.Vector3(xx, y + k * 20 + tip * tip * k * 44, lipFront(xx));
    });
    const pts = [...side.slice(1).reverse().map((p) => new THREE.Vector3(-p.x, p.y, p.z)), ...side];
    return taperTube(pts, (t) => tableAt(HANDLEBAR_R, Math.abs(t * 2 - 1)) * thick, 0.7, 200, 18);
  }, [k, width, thick]);
  useEffect(() => () => geo.dispose(), [geo]);
  const mat = useMemo(() => {
    const m = paint("#ffffff", { map: hairLines(color), grain: 0.1, shine: 0.05, gloss: 24 });
    // The lines run along the tube: a few times over its length, once round it.
    m.map = copyMap(m.map!, (u) => u.repeat.set(4, 1));
    return m;
  }, [color]);
  // No shadow of its own: on the chin it would read as a dark beard.
  return <InkShell geometry={geo} material={mat} ink={5} />;
};

/** A smooth piece and its ink shell, casting no shadow. */
const InkShell: React.FC<{ geometry: THREE.BufferGeometry; material: THREE.Material; ink?: number }> = ({ geometry, material, ink = 6 }) => {
  const shell = useMemo(() => {
    const g = geometry.clone();
    const pos = g.attributes.position;
    const nor = g.attributes.normal;
    for (let i = 0; i < pos.count; i++) pos.setXYZ(i, pos.getX(i) + nor.getX(i) * ink, pos.getY(i) + nor.getY(i) * ink, pos.getZ(i) + nor.getZ(i) * ink);
    return g;
  }, [geometry, ink]);
  useEffect(() => () => shell.dispose(), [shell]);
  return (
    <>
      <mesh geometry={geometry} material={material} receiveShadow />
      <mesh geometry={shell} material={INK_BACK} />
    </>
  );
};

/**
 * Two round puffs of hair on the sides of a bald head, as Hugo has them: soft pompoms half sunk in the head
 * that read as hair from every side. Wear them on a figure with `ears={false}`: they sit where the ears are.
 */
export const HairPuffs: React.FC<{ color?: string; size?: number }> = ({ color = "#5A3322", size = 1 }) => {
  const mat = useMemo(() => {
    // Plain, as the card paints them: a hair-coloured disc with a soft shade, no grain lines.
    const m = paint(brighter(color, 1.3), { grain: 0.08 });
    m.shadowSide = THREE.BackSide;
    return m;
  }, [color]);
  return (
    <>
      {[-1, 1].map((k) => (
        <group key={k} position={[k * (W * 0.5 + 9), H * 0.54, -12]} scale={size}>
          <Inked geometry={PUFF} material={mat} scale={[k, 1, 1]} ink={7} />
        </group>
      ))}
    </>
  );
};
/** A round pompom of hair, a little flatter across (x) than up and down. */
const PUFF = (() => {
  const g = new THREE.SphereGeometry(1, 48, 32);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i));
    // A pompom of hair: round and full, with the faintest lumps on its rim so it reads as hair, not as a turned disc.
    const lump = 1 + 0.012 * Math.sin(Math.atan2(v.y, v.z) * 9) * Math.sqrt(Math.max(0, 1 - v.x * v.x));
    p.setXYZ(i, v.x * 36 * lump, v.y * 52 * lump, v.z * 50 * lump);
  }
  g.computeVertexNormals();
  return g;
})();
const BALL = new THREE.SphereGeometry(1, 40, 28);

/** One wing of a bow, from the knot out (to +x), as the card draws it. */
function bowWing() {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.quadraticCurveTo(30, 40, 66, 30);
  s.quadraticCurveTo(74, 0, 66, -30);
  s.quadraticCurveTo(30, -38, 0, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: 10, bevelEnabled: true, bevelThickness: 7, bevelSize: 6, bevelSegments: 5, curveSegments: 20 });
  g.translate(0, 0, -5);
  g.computeVertexNormals();
  return g;
}

/** A bow tie under the chin, on the collar. `z` is how far out of the body it sits (design units). */
export const BowTie: React.FC<{ color?: string; size?: number; y?: number; z?: number }> = ({ color = "#6B4BD8", size = 0.78, y = NECK + 2, z = 66 }) => {
  const wing = useMemo(() => bowWing(), []);
  const mats = useMemo(() => ({ wing: paint(color, { grain: 0.12, shine: 0.08 }), knot: paint(shade(color, -0.25), { grain: 0.12 }) }), [color]);
  return (
    <group position={[0, y, z]} scale={size} rotation-x={-0.12}>
      {[-1, 1].map((k) => (
        <group key={k} rotation-y={(k < 0 ? Math.PI : 0) + k * 0.18}>
          <FlatInk geometry={wing} material={mats.wing} ink={6} />
        </group>
      ))}
      <Inked geometry={BALL} material={mats.knot} position={[0, 0, 10]} scale={[17, 19, 12]} ink={6 / 12} />
    </group>
  );
};

/** Ink for an extruded piece: the piece grown from its centre and seen from inside (as the figure's ears). */
const FlatInk: React.FC<{ geometry: THREE.BufferGeometry; material: THREE.Material; ink?: number }> = ({ geometry, material, ink = 6 }) => {
  const { centre, k } = useMemo(() => {
    geometry.computeBoundingBox();
    const b = geometry.boundingBox!;
    const size = b.getSize(new THREE.Vector3());
    return { centre: b.getCenter(new THREE.Vector3()), k: new THREE.Vector3(1 + (2 * ink) / size.x, 1 + (2 * ink) / size.y, 1 + (2 * ink) / Math.max(size.z, 1)) };
  }, [geometry, ink]);
  return (
    <>
      <mesh geometry={geometry} material={material} castShadow receiveShadow />
      <mesh geometry={geometry} material={INK_BACK} position={[centre.x * (1 - k.x), centre.y * (1 - k.y), centre.z * (1 - k.z)]} scale={[k.x, k.y, k.z]} />
    </>
  );
};
const INK_BACK = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });

// ---------------------------------------------------------------- on the clothes

const BodyContext = createContext<BodyAt | null>(null);
/** Pieces for `onBody` that need to know where the clothes are: `onBody={wearOnBody(<Apron />, <Bib n={31} />)}`. */
export const wearOnBody = (...pieces: React.ReactNode[]) => (at: BodyAt) => <BodyContext.Provider value={at}>{pieces.map((p, i) => <React.Fragment key={i}>{p}</React.Fragment>)}</BodyContext.Provider>;
/** Where the clothes are; a plain oval if the piece was worn without `wearOnBody`. */
function useBody(): BodyAt {
  return useContext(BodyContext) ?? { front: (_y, x = 0) => 60 * Math.sqrt(Math.max(0, 1 - (x / 90) ** 2)), half: () => 90 };
}

/** A sheet lying on the clothes, `x(u, v)` across and `y(v)` down (u -1..1, v 0..1), `lift` units off them. */
function onClothes(at: BodyAt, x: (u: number, v: number) => number, y: (v: number) => number, lift: number, nu = 16, nv = 16) {
  const g = new THREE.PlaneGeometry(1, 1, nu, nv);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) * 2;
    const v = 0.5 - p.getY(i);
    const xx = x(u, v);
    const yy = y(v);
    p.setXYZ(i, xx, yy, at.front(yy, xx) + lift);
  }
  g.computeVertexNormals();
  return g;
}

/** A flat piece and an ink border behind it: the same sheet a little wider, pushed back. */
const Sheet: React.FC<{ geometry: THREE.BufferGeometry; material: THREE.Material; ink?: number }> = ({ geometry, material, ink = 6 }) => {
  const border = useMemo(() => {
    const g = geometry.clone();
    g.computeBoundingBox();
    const c = g.boundingBox!.getCenter(new THREE.Vector3());
    const p = g.attributes.position;
    const n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      const d = new THREE.Vector3(p.getX(i) - c.x, p.getY(i) - c.y, 0);
      const l = d.length() || 1;
      p.setXYZ(i, p.getX(i) + (d.x / l) * ink - n.getX(i) * 1.5, p.getY(i) + (d.y / l) * ink - n.getY(i) * 1.5, p.getZ(i) - n.getZ(i) * 1.5);
    }
    return g;
  }, [geometry, ink]);
  useEffect(() => () => border.dispose(), [border]);
  return (
    <>
      <mesh geometry={geometry} material={material} receiveShadow />
      <mesh geometry={border} material={INK_FLAT} />
    </>
  );
};
const INK_FLAT = new THREE.MeshBasicMaterial({ color: INK, side: THREE.DoubleSide });
const solidPaint = (color: string, o: Parameters<typeof paint>[1] = {}) => {
  const m = paint(color, o);
  m.side = THREE.DoubleSide;
  return m;
};

/** An apron over the front, from the chest down; with `pocket` a patch on it. */
export const Apron: React.FC<{ color?: string; pocket?: string; top?: number; bottom?: number }> = ({ color = "#fff6e4", pocket, top = NECK - 120, bottom = NECK - 384 }) => {
  const at = useBody();
  const geo = useMemo(() => onClothes(at, (u, v) => u * lerp(58, 92, v), (v) => lerp(top, bottom, v), 5), [at, top, bottom]);
  const patch = useMemo(() => (pocket ? onClothes(at, (u) => u * 34, (v) => lerp(top - 120, top - 168, v), 8, 6, 6) : null), [at, pocket, top]);
  const mats = useMemo(() => ({ cloth: solidPaint(color, { grain: 0.12 }), pocket: solidPaint(pocket ?? color, { grain: 0.12 }) }), [color, pocket]);
  return (
    <>
      <Sheet geometry={geo} material={mats.cloth} />
      {patch ? <Sheet geometry={patch} material={mats.pocket} ink={4} /> : null}
    </>
  );
};

/** A watch chain across the belly, gold. */
export const WatchChain: React.FC<{ y?: number; color?: string }> = ({ y = NECK - 226, color = "#f0c75a" }) => {
  const at = useBody();
  const geo = useMemo(() => {
    const pts = Array.from({ length: 9 }, (_, i) => {
      const x = lerp(-48, 48, i / 8);
      const yy = y - 46 * (1 - (x / 48) ** 2);
      return new THREE.Vector3(x, yy, at.front(yy, x) + 4);
    });
    return taperTube(pts, (t) => 3.6 + Math.min(t, 1 - t) * 0.01, 1, 40, 10);
  }, [at, y]);
  const mat = useMemo(() => paint(color, { shine: 0.5, gloss: 60 }), [color]);
  return <InkShell geometry={geo} material={mat} ink={2.4} />;
};

/** The number on the chest, with its four pins. */
export const Bib: React.FC<{ n: string | number }> = ({ n }) => {
  const at = useBody();
  const geo = useMemo(() => onClothes(at, (u) => u * 73, (v) => lerp(NECK - 62, NECK - 184, v), 4), [at]);
  const mat = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 292;
    c.height = 244;
    const g = c.getContext("2d")!;
    g.fillStyle = "#fffaf0";
    g.fillRect(0, 0, 292, 244);
    g.fillStyle = INK;
    g.font = "900 184px Arial Black, Arial, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(String(n), 146, 132, 256);
    g.fillStyle = "#8a8f9a";
    for (const x of [20, 272]) for (const y of [20, 224]) { g.beginPath(); g.arc(x, y, 10, 0, Math.PI * 2); g.fill(); }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return solidPaint("#ffffff", { map: t, grain: 0.05 });
  }, [n]);
  return <Sheet geometry={geo} material={mat} ink={5} />;
};

/** A red "out" cross over the bib, drawn in as `k` goes 0..1. */
export const CrossedOut: React.FC<{ k: (frame: number) => number }> = ({ k }) => {
  const at = useBody();
  const t = clamp(k(useWearFrame()));
  const strokes = useMemo(() => {
    const line = (x0: number, y0: number, x1: number, y1: number, d: number) => {
      if (d <= 0) return null;
      const pts = Array.from({ length: 6 }, (_, i) => {
        const x = lerp(x0, lerp(x0, x1, d), i / 5);
        const y = lerp(y0, lerp(y0, y1, d), i / 5);
        return new THREE.Vector3(x, y, at.front(y, x) + 10);
      });
      return taperTube(pts, () => 9, 0.5, 20, 10);
    };
    const y = NECK - 122;
    return [line(-84, y + 70, 84, y - 70, Math.min(1, t * 2)), line(84, y + 70, -84, y - 70, Math.max(0, t * 2 - 1))].filter(Boolean) as THREE.BufferGeometry[];
  }, [at, Math.round(t * 30)]);
  const mat = useMemo(() => paint("#e0392f", { grain: 0.06 }), []);
  return <>{strokes.map((g, i) => <InkShell key={i} geometry={g} material={mat} ink={5} />)}</>;
};

/** A medal on a red ribbon round the neck. */
export const Medal: React.FC = () => {
  const at = useBody();
  const ribbon = useMemo(() => [-1, 1].map((s) => {
    const pts = Array.from({ length: 6 }, (_, i) => {
      const x = lerp(s * 58, 0, i / 5);
      const y = lerp(NECK - 20, NECK - 128, i / 5);
      return new THREE.Vector3(x, y, at.front(y, x) + 5);
    });
    return taperTube(pts, () => 4, 2.6, 20, 10);
  }), [at]);
  const mats = useMemo(() => ({ ribbon: paint("#c23b33"), gold: paint("#f2bf3a", { shine: 0.6, gloss: 50 }) }), []);
  const y = NECK - 160;
  return (
    <>
      {ribbon.map((g, i) => <InkShell key={i} geometry={g} material={mats.ribbon} ink={3} />)}
      <Inked geometry={DISC} material={mats.gold} position={[0, y, at.front(y) + 10]} scale={[46, 46, 8]} ink={4 / 8} />
    </>
  );
};
const DISC = new THREE.CylinderGeometry(1, 1, 1, 40).rotateX(Math.PI / 2);

/** Running shorts round the hips, with a stripe down each side. */
export const Shorts: React.FC<{ color: string; stripe?: string }> = ({ color, stripe = "#fff6e4" }) => {
  const at = useBody();
  const top = HIP_Y + 14;
  const geo = useMemo(() => {
    // Round the hips, as wide as the shirt there and a little wider down to the hem.
    const r0 = Math.max(at.half(top + 6), 70) + 4;
    const rz0 = Math.max(at.front(top + 6), 52) + 4;
    const rows = [[top, 1], [top - 50, 1.06], [top - 110, 1.12]] as const;
    const pts = rows.map(([y, k]) => new THREE.Vector2(r0 * k, y));
    const g = new THREE.LatheGeometry(pts, 40);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, (p.getZ(i) * rz0) / r0);
    g.computeVertexNormals();
    return g;
  }, [at, top]);
  const mats = useMemo(() => ({ cloth: solidPaint(color, { grain: 0.12 }), stripe: paint(stripe) }), [color, stripe]);
  const r0 = Math.max(at.half(top + 6), 70) + 4;
  return (
    <>
      <Inked geometry={geo} material={mats.cloth} ink={5} />
      {[-1, 1].map((s) => (
        <mesh key={s} geometry={BOX} material={mats.stripe} position={[s * (r0 * 1.06 + 1), top - 55, 0]} scale={[3, 104, 12]} />
      ))}
    </>
  );
};
const BOX = new THREE.BoxGeometry(1, 1, 1);

/**
 * A long braid from behind the head over one shoulder (`side`, 1 = the figure's left) down to the knee: a core
 * and, over it, strands that cross from side to side in a zigzag, overlapping, thinner towards the tie.
 */
export const Braid: React.FC<{ color?: string; tie?: string; side?: 1 | -1; down?: number; behind?: boolean }> = ({ color = "#6b3a24", tie = "#f2e6c4", side = 1, down = 150, behind = false }) => {
  const at = useBody();
  const { strands, core, end, endDir } = useMemo(() => {
    // Over the front of the shoulder and down the chest; `behind` takes it down the back instead.
    const z = (y: number, x: number) => (behind ? -1 : 1) * (at.front(y, x) + 16);
    const xAt = (y: number) => side * Math.min(at.half(y) * 0.55, 72);
    const path = [
      new THREE.Vector3(side * 82, NECK + 110, -8),
      new THREE.Vector3(side * 78, NECK + 30, behind ? -40 : 30),
      ...[NECK - 40, NECK - 120, NECK - 210, NECK - 290, down].map((y) => new THREE.Vector3(xAt(y), y, z(y, xAt(y)))),
    ];
    const curve = new THREE.CatmullRomCurve3(path, false, "centripetal");
    const n = 26;
    const len = curve.getLength();
    const step = len / n;
    const width = (t: number) => lerp(25, 12, t);
    const out = new THREE.Vector3(0, 0, behind ? -1 : 1);
    const strands = Array.from({ length: n - 1 }, (_, j) => {
      const i = j + 1;
      const t = i / n;
      const p = curve.getPointAt(t);
      const tan = curve.getTangentAt(t);
      const across = new THREE.Vector3().crossVectors(tan, out).normalize();
      const s = i % 2 ? 1 : -1;
      // Each strand leans across the braid, alternately, and sits a little to its own side.
      const dir = tan.clone().multiplyScalar(Math.cos(0.6)).addScaledVector(across, s * Math.sin(0.6)).normalize();
      const face = out.clone().addScaledVector(dir, -dir.dot(out)).normalize();
      const x = new THREE.Vector3().crossVectors(dir, face).normalize();
      const turn = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, dir, face));
      const e = new THREE.Euler().setFromQuaternion(turn);
      const r = width(t);
      return { at: p.addScaledVector(across, s * r * 0.28).addScaledVector(out, r * 0.15), rot: [e.x, e.y, e.z] as [number, number, number], scale: [r * 0.62, step * 1.35, r * 0.5] as [number, number, number], odd: i % 2 === 1 };
    });
    const core = taperTube(curve.getSpacedPoints(40), (t) => width(t) * 0.55, 0.7, 60, 14);
    return { strands, core, end: curve.getPointAt(1), endDir: curve.getTangentAt(1) };
  }, [at, side, down, behind]);
  useEffect(() => () => core.dispose(), [core]);
  const mats = useMemo(() => ({ a: paint(color, { grain: 0.12 }), b: paint(shade(color, 0.16), { grain: 0.12 }), core: paint(shade(color, -0.2), { grain: 0.1 }), tie: paint(tie) }), [color, tie]);
  const tuftTurn = useMemo(() => {
    const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), endDir.clone().normalize()));
    return [e.x, e.y, e.z] as [number, number, number];
  }, [endDir]);
  return (
    <>
      <InkShell geometry={core} material={mats.core} ink={5} />
      {strands.map((st, i) => (
        <Inked key={i} geometry={BALL} material={st.odd ? mats.a : mats.b} position={[st.at.x, st.at.y, st.at.z]} rotation={st.rot} scale={st.scale} ink={4.5 / st.scale[2]} />
      ))}
      <group position={[end.x, end.y, end.z]} rotation={tuftTurn}>
        <Inked geometry={BALL} material={mats.tie} position={[0, -4, 0]} scale={[15, 9, 12]} ink={4 / 9} />
        <Inked geometry={TUFT} material={mats.a} position={[0, -10, 0]} scale={[0.9, 0.9, 0.65]} ink={5} />
      </group>
    </>
  );
};
/** The loose end of a braid: a little brush, wider at the bottom. */
const TUFT = (() => {
  const g = new THREE.LatheGeometry([new THREE.Vector2(0.01, 0), new THREE.Vector2(10, -6), new THREE.Vector2(20, -40), new THREE.Vector2(15, -52), new THREE.Vector2(0.01, -50)], 24);
  g.computeVertexNormals();
  return g;
})();

/** Scissors in a skirt or dress pocket: the pocket and the two handle rings sticking out of it. */
export const PocketScissors: React.FC<{ pocket: string; side?: 1 | -1; color?: string }> = ({ pocket, side = -1, color = "#c23b33" }) => {
  const at = useBody();
  const y = HIP_Y + 4;
  const x = side * Math.max(30, at.half(y) * 0.5);
  const patch = useMemo(() => onClothes(at, (u) => x + u * 30, (v) => lerp(y, y - 56, v), 4, 6, 6), [at, x, y]);
  const mats = useMemo(() => ({ pocket: solidPaint(shade(pocket, -0.12), { grain: 0.12 }), ring: paint(color, { shine: 0.2 }), steel: paint("#c9ced6", { shine: 0.6, gloss: 60 }) }), [pocket, color]);
  const z = at.front(y, x);
  return (
    <>
      <Sheet geometry={patch} material={mats.pocket} ink={4} />
      {[-1, 1].map((s) => (
        <Inked key={s} geometry={RING} material={mats.ring} position={[x + s * 10, y + 14 + s * 3, z + 2]} rotation={[0.25, 0, s * 0.35]} scale={[11, 11, 11]} ink={2.6 / 11} />
      ))}
      <mesh geometry={BOX} material={mats.steel} position={[x, y + 1, z + 2]} scale={[6, 12, 4]} />
    </>
  );
};
const RING = new THREE.TorusGeometry(1, 0.3, 12, 28);

/** Drops of water running out of the shoes. */
export const Drips: React.FC<{ color?: string }> = ({ color = "#9adcff" }) => {
  const at = useBody();
  const frame = useWearFrame();
  const mat = useMemo(() => paint(color, { shine: 0.5, gloss: 60 }), [color]);
  const feet = at.half(HIP_Y) * 0.6 || 40;
  return (
    <>
      {Array.from({ length: 6 }, (_, i) => {
        const n = (frame + i * 7) % 22;
        const s = i % 2 ? 1 : -1;
        const x = s * (feet + ((i * 37) % 30)) + n * s * 1.2;
        const y = Math.max(4, 40 - n * n * 0.09);
        const z = 40 + ((i * 23) % 50);
        const r = 7 * (1 - n / 34);
        return <Inked key={i} geometry={BALL} material={mat} position={[x, y, z]} scale={[r * 0.8, r, r * 0.8]} ink={2.5 / r} />;
      })}
    </>
  );
};

// ---------------------------------------------------------------- on the face

/** A point on the skin of the face, `out` units over it. */
export const onFace = (x: number, y: number, out = 0): [number, number, number] => [x, y, headFront(x, y) + out];

/** Freckles on the cheeks. */
export const Freckles: React.FC<{ color?: string }> = ({ color = "#c97a4e" }) => {
  const mat = useMemo(() => paint(color, { grain: 0 }), [color]);
  return (
    <>
      {[-1, 1].flatMap((s) =>
        [[0, 0], [18, 9], [16, -10]].map(([dx, dy], i) => (
          <mesh key={`${s}${i}`} geometry={BALL} material={mat} position={onFace(s * (W * 0.24 + dx), H * 0.27 + dy, 0.5)} scale={[5.5, 5.5, 2.5]} />
        )),
      )}
    </>
  );
};

/** A big soft bow on one side of the hair. */
export const HairBow: React.FC<{ color?: string; knot?: string }> = ({ color = "#fff3e6", knot = "#f3cdd0" }) => {
  const wing = useMemo(() => bowWing(), []);
  const mats = useMemo(() => ({ wing: paint(color, { grain: 0.1 }), knot: paint(knot, { grain: 0.1 }) }), [color, knot]);
  return (
    <group position={[-W * 0.3, H * 1.06, 26]} rotation={[-0.35, 0, 0.18]} scale={1.5}>
      {[-1, 1].map((k) => (
        <group key={k} rotation-y={(k < 0 ? Math.PI : 0) + k * 0.15}>
          <FlatInk geometry={wing} material={mats.wing} ink={5} />
        </group>
      ))}
      <Inked geometry={BALL} material={mats.knot} position={[0, 0, 8]} scale={[16, 17, 12]} ink={5 / 12} />
    </group>
  );
};

/** A ribbon across the head from ear to ear, a little in front of the crown. */
export const HairBand: React.FC<{ color?: string; z?: number }> = ({ color = "#f2e6c4", z = 72 }) => {
  const geo = useMemo(() => {
    const r0 = z / FIGURE_UNITS.DEPTH;
    const centre = H * 0.55;
    const pts = Array.from({ length: 21 }, (_, i) => {
      const a = lerp(-1.32, 1.32, i / 20);
      // Out along the ray until the skull's section at this depth ends, then over the hair.
      let t = 0;
      for (; t < H; t += 2) {
        const x = Math.sin(a) * t;
        const y = centre + Math.cos(a) * t;
        const r = headFront(0, y) / FIGURE_UNITS.DEPTH;
        if (x * x + r0 * r0 > r * r) break;
      }
      t += 15;
      return new THREE.Vector3(Math.sin(a) * t, centre + Math.cos(a) * t, z);
    });
    return taperTube(pts, (t) => 5.5 * Math.min(1, Math.min(t, 1 - t) * 12), 4.2, 80, 14);
  }, [z]);
  const mat = useMemo(() => paint(color, { grain: 0.1 }), [color]);
  return <InkShell geometry={geo} material={mat} ink={4} />;
};

/** Two lashes at the outer corner of each eye. */
export const Eyelashes: React.FC = () => {
  const geos = useMemo(() => [-1, 1].flatMap((s) => {
    const x = s * (W * 0.205 + 27);
    const y = H * 0.47 + 14;
    return [[[x, y], [x + s * 18, y + 8]], [[x + s * 4, y - 14], [x + s * 22, y - 10]]].map((seg) =>
      taperTube(seg.map(([px, py]) => new THREE.Vector3(px, py, headFront(px, py) + 4)), (t) => 4.2 * (1 - t * 0.6), 0.7, 8, 10),
    );
  }), []);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: INK }), []);
  return <>{geos.map((g, i) => <mesh key={i} geometry={g} material={mat} />)}</>;
};

/** A drooping walrus moustache, with side whiskers down the cheeks. */
export const Walrus: React.FC<{ color?: string; whiskers?: string }> = ({ color = "#9a8a7b", whiskers = "#8a7a6c" }) => {
  const geo = useMemo(() => {
    const side = [[0, 66], [36, 68], [74, 58], [100, 40], [112, 18]];
    const pts = [...side.slice(1).reverse().map(([x, y]) => [-x, y]), ...side].map(([x, y]) => new THREE.Vector3(x, y, headFront(x, y) + 10));
    return taperTube(pts, (t) => tableAt(WALRUS_R, Math.abs(t * 2 - 1)), 0.75, 80, 16);
  }, []);
  const mats = useMemo(() => ({ hair: paint("#ffffff", { map: hairLines(brighter(color, 0.77)), grain: 0.08 }), side: paint(whiskers, { grain: 0.1 }) }), [color, whiskers]);
  return (
    <>
      <InkShell geometry={geo} material={mats.hair} ink={5} />
      {[-1, 1].map((k) => (
        <Inked key={k} geometry={BALL} material={mats.side} position={[k * W * 0.46, H * 0.38, 46]} rotation={[0, k * 0.6, 0]} scale={[20, 56, 34]} ink={6 / 20} />
      ))}
    </>
  );
};
const WALRUS_R: readonly [number, number][] = [[0, 13], [0.3, 18], [0.6, 16], [0.85, 11], [1, 4]];

/** A beard only on the chin and jaw, no moustache. */
export const ChinBeard: React.FC<{ color?: string }> = ({ color = "#1d1620" }) => {
  const geo = useMemo(() => {
    const side = [[0, -16], [50, -6], [96, 22], [122, 58]];
    const pts = [...side.slice(1).reverse().map(([x, y]) => [-x, y]), ...side].map(([x, y]) => new THREE.Vector3(x, y, Math.max(headFront(x, Math.max(y, 4)), 30) + 2));
    return taperTube(pts, (t) => 4 + 24 * Math.pow(Math.sin(Math.PI * t), 0.6), 0.8, 60, 16);
  }, []);
  const mat = useMemo(() => paint(color, { grain: 0.12 }), [color]);
  return <InkShell geometry={geo} material={mat} ink={5} />;
};

/** Drops of sweat flying off the head. */
export const Sweat: React.FC<{ color?: string }> = ({ color = "#9adcff" }) => {
  const frame = useWearFrame();
  const mat = useMemo(() => paint(color, { shine: 0.5, gloss: 60 }), [color]);
  return (
    <>
      {Array.from({ length: 5 }, (_, i) => {
        const n = (frame + i * 5) % 18;
        const s = i % 2 ? 1 : -1;
        const r = 11 * (1 - n / 26);
        const y = H * (0.72 + (i % 3) * 0.12) + n * 3 - n * n * 0.5;
        return <Inked key={i} geometry={BALL} material={mat} position={[s * (W * 0.5 + n * 5), y, 30]} scale={[r * 0.8, r, r * 0.8]} ink={2.5 / r} />;
      })}
    </>
  );
};
