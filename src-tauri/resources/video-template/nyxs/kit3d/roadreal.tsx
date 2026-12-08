// The road and what lines it, for the "real" look (`<World look="real">`): photographed asphalt
// (`media/clean_asphalt/`), worn paint with the lanes' tyre grime, gravel verges
// (`media/gravel_floor_02/`), a galvanised W-beam guardrail on its posts, a sound wall of precast
// concrete panels between steel posts (`media/ribbed_concrete_wall/`) and a lattice gantry with a
// retroreflective sign. Textures are Poly Haven's (CC0). Same measures as the drawn pieces in road.tsx.
import React, { useEffect, useMemo } from "react";
import * as THREE from "three";
import { rnd, type Vec3 } from "./math";
import { loadTexture } from "./realism";
import { metreUV } from "./realhome";
import { at, useLoaded, type Place } from "./stage";

const ASPHALT = "media/clean_asphalt/clean_asphalt";
const GRAVEL = "media/gravel_floor_02/gravel_floor_02";
const CONCRETE = "media/ribbed_concrete_wall/ribbed_concrete_wall";

/** A photographed material's three maps (`<base>_diff|_nor|_rough.jpg`), each its own copy repeated `repeat` times. */
function usePhoto(base: string, repeat: readonly [number, number] | null) {
  const maps = useLoaded(`photo ${base}`, () => Promise.all([loadTexture(`${base}_diff.jpg`, true), loadTexture(`${base}_nor.jpg`, false), loadTexture(`${base}_rough.jpg`, false)]));
  return useMemo(() => {
    if (!maps) return null;
    return maps.map((t) => {
      if (!repeat) return t;
      const u = t.clone();
      u.repeat.set(repeat[0], repeat[1]);
      u.needsUpdate = true;
      return u;
    }) as [THREE.Texture, THREE.Texture, THREE.Texture];
  }, [maps, repeat?.[0], repeat?.[1]]);
}

const DASH = 3;
const CYCLE = 12;

const paints = new Map<string, THREE.CanvasTexture>();
/**
 * One 12 m cycle of the markings across the whole road: white edge lines, dashes or a double yellow,
 * the paint worn to specks where tyres cross it, and the darker bands each lane's wheels leave.
 */
function paintTexture(lanes: number, laneWidth: number, shoulder: number, divider: "dash" | "yellow") {
  const key = `${lanes}|${laneWidth}|${shoulder}|${divider}`;
  let t = paints.get(key);
  if (t) return t;
  const width = lanes * laneWidth + 2 * shoulder;
  const px = 64;
  const c = document.createElement("canvas");
  c.width = Math.round(width * px);
  c.height = CYCLE * px;
  const g = c.getContext("2d")!;
  const X = (m: number) => (m + width / 2) * px;
  // Tyre grime: two soft dark bands in each lane.
  for (let i = 0; i < lanes; i++) {
    const mid = -(lanes * laneWidth) / 2 + (i + 0.5) * laneWidth;
    for (const off of [-0.8, 0.8]) {
      const grad = g.createLinearGradient(X(mid + off - 0.45), 0, X(mid + off + 0.45), 0);
      grad.addColorStop(0, "rgba(20,20,22,0)");
      grad.addColorStop(0.5, "rgba(20,20,22,0.2)");
      grad.addColorStop(1, "rgba(20,20,22,0)");
      g.fillStyle = grad;
      g.fillRect(X(mid + off - 0.45), 0, 0.9 * px, c.height);
    }
    // An oil drip line down the lane's middle.
    const grad = g.createLinearGradient(X(mid - 0.35), 0, X(mid + 0.35), 0);
    grad.addColorStop(0, "rgba(12,12,14,0)");
    grad.addColorStop(0.5, "rgba(12,12,14,0.16)");
    grad.addColorStop(1, "rgba(12,12,14,0)");
    g.fillStyle = grad;
    g.fillRect(X(mid - 0.35), 0, 0.7 * px, c.height);
  }
  const line = (xm: number, wm: number, color: string, dashed: boolean) => {
    g.fillStyle = color;
    const len = dashed ? DASH * px : c.height;
    // Hand-laid edges: the paint's width wavers a little.
    for (let y = 0; y < len; y += 4) {
      const w = wm * px * (1 + 0.04 * (rnd("pw", key, xm * 100 + y) - 0.5));
      g.fillRect(X(xm) - w / 2, y, w, 4);
    }
  };
  const edge = (lanes * laneWidth) / 2;
  line(-edge, 0.2, "#efeee8", false);
  line(edge, 0.2, "#efeee8", false);
  const middle = divider === "yellow" && lanes % 2 === 0 ? lanes / 2 : -1;
  for (let i = 1; i < lanes; i++) {
    const x = -edge + i * laneWidth;
    if (i === middle) {
      line(x - 0.12, 0.12, "#e7ad22", false);
      line(x + 0.12, 0.12, "#e7ad22", false);
    } else line(x, 0.15, "#efeee8", true);
  }
  // Wear: the asphalt shows through the paint in specks and scuffs.
  g.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 5200; i++) {
    g.globalAlpha = 0.2 + 0.6 * rnd("wear", key, i);
    g.beginPath();
    g.arc(rnd("wx", key, i) * c.width, rnd("wy", key, i) * c.height, 0.8 + 2.6 * rnd("wr", key, i) ** 2, 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 260; i++) {
    g.globalAlpha = 0.15 + 0.3 * rnd("sc", key, i);
    g.fillRect(rnd("sx", key, i) * c.width, rnd("sy", key, i) * c.height, 6 + 30 * rnd("sl", key, i), 2 + 3 * rnd("sh", key, i));
  }
  g.globalAlpha = 1;
  g.globalCompositeOperation = "source-over";
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 16;
  paints.set(key, t);
  return t;
}

export type RealRoadProps = Place & { length: number; lanes: number; laneWidth: number; shoulder: number; divider: "dash" | "yellow"; tint?: string; wet: boolean };

/** Asphalt, its paint, and a strip of gravel each side. Runs along z. */
export const RealRoad: React.FC<RealRoadProps> = ({ length, lanes, laneWidth, shoulder, divider, tint, wet, ...place }) => {
  const width = lanes * laneWidth + 2 * shoulder;
  const tile = 4;
  const asphalt = usePhoto(ASPHALT, [width / tile, length / tile]);
  const verge = 1.6;
  const gravel = usePhoto(GRAVEL, [verge / 2, length / 2]);
  const road = useMemo(() => {
    if (!asphalt) return null;
    // Wet: darker, and a mirror where the photo's roughness was low.
    return new THREE.MeshStandardMaterial({
      map: asphalt[0], normalMap: asphalt[1], roughnessMap: wet ? null : asphalt[2], roughness: wet ? 0.12 : 1,
      color: wet ? "#5c5c60" : (tint ?? "#ececec"), metalness: 0, normalScale: new THREE.Vector2(0.8, 0.8),
    });
  }, [asphalt, wet, tint]);
  const stones = useMemo(() => (gravel ? new THREE.MeshStandardMaterial({ map: gravel[0], normalMap: gravel[1], roughnessMap: gravel[2], color: "#bdb6aa" }) : null), [gravel]);
  const lines = paintTexture(lanes, laneWidth, shoulder, divider);
  const paint = useMemo(() => {
    const t = lines.clone();
    t.repeat.set(1, length / CYCLE);
    t.needsUpdate = true;
    return new THREE.MeshStandardMaterial({ map: t, transparent: true, depthWrite: false, roughness: wet ? 0.2 : 0.62, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  }, [lines, length, wet]);
  useEffect(() => () => {
    paint.map?.dispose();
    paint.dispose();
  }, [paint]);
  useEffect(() => () => road?.dispose(), [road]);
  useEffect(() => () => stones?.dispose(), [stones]);
  if (!road || !stones) return null;
  return (
    <group {...at(place)}>
      <mesh rotation-x={-Math.PI / 2} position-y={0.014} receiveShadow material={road}>
        <planeGeometry args={[width, length]} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={0.02} receiveShadow material={paint}>
        <planeGeometry args={[width, length]} />
      </mesh>
      {[-1, 1].map((k) => (
        <mesh key={k} rotation-x={-Math.PI / 2} position={[k * (width / 2 + verge / 2), 0.008, 0]} receiveShadow material={stones}>
          <planeGeometry args={[verge, length]} />
        </mesh>
      ))}
    </group>
  );
};

// -------------------------------------------------------------------------------------------- metal

let zinc: THREE.CanvasTexture | null = null;
/** Galvanised steel's mottle: pale spangles and a few darker streaks of road grime. */
function zincTexture() {
  if (zinc) return zinc;
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#b8bcc1";
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1400; i++) {
    const v = Math.round(160 + 60 * rnd("zn", i));
    g.fillStyle = `rgba(${v},${v + 3},${v + 6},0.35)`;
    g.fillRect(rnd("zx", i) * 256, rnd("zy", i) * 256, 3 + 10 * rnd("zw", i), 3 + 10 * rnd("zh", i));
  }
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(70,66,60,${0.02 + 0.05 * rnd("zd", i)})`;
    g.fillRect(rnd("zdx", i) * 256, 0, 2 + 6 * rnd("zdw", i), 256);
  }
  zinc = new THREE.CanvasTexture(c);
  zinc.colorSpace = THREE.SRGBColorSpace;
  zinc.wrapS = zinc.wrapT = THREE.RepeatWrapping;
  return zinc;
}

let steelMats: { zinc: THREE.MeshStandardMaterial; dark: THREE.MeshStandardMaterial; bolt: THREE.MeshStandardMaterial } | null = null;
function steel() {
  steelMats ??= {
    zinc: new THREE.MeshStandardMaterial({ map: zincTexture(), color: "#ffffff", metalness: 0.85, roughness: 0.42 }),
    dark: new THREE.MeshStandardMaterial({ color: "#5f6469", metalness: 0.7, roughness: 0.5 }),
    bolt: new THREE.MeshStandardMaterial({ color: "#8e9399", metalness: 0.9, roughness: 0.35 }),
  };
  return steelMats;
}

/** A box at its bottom centre, with metre UVs. */
const MBox: React.FC<{ position: Vec3; size: Vec3; material: THREE.Material; tile?: number; rot?: Vec3 }> = ({ position, size, material, tile = 1, rot = [0, 0, 0] }) => {
  const g = useMemo(() => {
    const b = new THREE.BoxGeometry(size[0], size[1], size[2]);
    b.translate(0, size[1] / 2, 0);
    return metreUV(b, tile);
  }, [size[0], size[1], size[2], tile]);
  useEffect(() => () => g.dispose(), [g]);
  return <mesh geometry={g} material={material} position={position as [number, number, number]} rotation={rot as [number, number, number]} castShadow receiveShadow />;
};

/** The W-beam's section: two humps towards the road (+z), 3 mm of steel, `h` tall. */
function wBeam(length: number, h = 0.31, depth = 0.085) {
  const s = new THREE.Shape();
  const n = 32;
  const z = (y: number) => depth * (1 - Math.cos((4 * Math.PI * y) / h)) * 0.5;
  s.moveTo(z(0), 0);
  for (let i = 1; i <= n; i++) s.lineTo(z((i / n) * h), (i / n) * h);
  for (let i = n; i >= 0; i--) s.lineTo(z((i / n) * h) - 0.005, (i / n) * h);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: length, bevelEnabled: false, steps: 1, curveSegments: 4 });
  // Extruded along z: turned to run along x, the humps to +z.
  g.rotateY(-Math.PI / 2);
  g.translate(length / 2, 0, 0);
  g.computeVertexNormals();
  return metreUV(g, 1.2);
}

/** A galvanised W-beam guardrail along x before `turn`: posts every 2 m, blockouts, splice bolts. The road is at +z. */
export const RealGuardrail: React.FC<Place & { length: number }> = ({ length, ...place }) => {
  const m = steel();
  const beam = useMemo(() => wBeam(length), [length]);
  useEffect(() => () => beam.dispose(), [beam]);
  const n = Math.max(1, Math.round(length / 2));
  const top = 0.72;
  const h = 0.31;
  return (
    <group {...at(place)}>
      <mesh geometry={beam} material={m.zinc} position={[0, top - h, 0.02]} castShadow receiveShadow />
      {Array.from({ length: n + 1 }, (_, i) => {
        const x = -length / 2 + (length * i) / n;
        return (
          <group key={i} position={[x, 0, 0]}>
            {/* Post: a C-section, its flanges to the sides. */}
            <MBox position={[0, 0, -0.2]} size={[0.1, top - 0.03, 0.006]} material={m.zinc} />
            <MBox position={[0, 0, -0.25]} size={[0.1, top - 0.03, 0.006]} material={m.zinc} />
            <MBox position={[-0.047, 0, -0.225]} size={[0.006, top - 0.03, 0.05]} material={m.zinc} />
            {/* Blockout between the post and the beam. */}
            <MBox position={[0, top - h + 0.04, -0.09]} size={[0.08, h - 0.08, 0.2]} material={m.zinc} />
            {[-0.06, 0.06].map((dx) => (
              <mesh key={dx} position={[dx, top - h / 2, 0.025 + 0.085 * 0.5 - 0.04]} rotation-x={Math.PI / 2} material={m.bolt}>
                <cylinderGeometry args={[0.012, 0.012, 0.02, 10]} />
              </mesh>
            ))}
          </group>
        );
      })}
    </group>
  );
};

/** Precast concrete panels between steel H posts, on a footing, along x before `turn`. */
export const RealSoundWall: React.FC<Place & { length: number; height: number; color: string }> = ({ length, height, color, ...place }) => {
  const panelMaps = usePhoto(CONCRETE, null);
  const m = steel();
  // The photo is a dark, warm concrete: lifted to the pale grey of fresh precast panels.
  const concrete = useMemo(() => (panelMaps ? new THREE.MeshStandardMaterial({ map: panelMaps[0], normalMap: panelMaps[1], roughnessMap: panelMaps[2], color: new THREE.Color(color).multiplyScalar(1.7) }) : null), [panelMaps, color]);
  const footing = useMemo(() => (panelMaps ? new THREE.MeshStandardMaterial({ map: panelMaps[0], normalMap: panelMaps[1], roughnessMap: panelMaps[2], color: new THREE.Color(color).multiplyScalar(1.35) }) : null), [panelMaps, color]);
  useEffect(() => () => {
    concrete?.dispose();
    footing?.dispose();
  }, [concrete, footing]);
  if (!concrete || !footing) return null;
  const panel = 4;
  const n = Math.max(1, Math.round(length / panel));
  const w = length / n;
  return (
    <group {...at(place)}>
      <MBox position={[0, 0, 0]} size={[length, 0.35, 0.42]} material={footing} tile={2.5} />
      {Array.from({ length: n }, (_, i) => (
        // Each panel its own cast: a slightly different height and a slice of the photo of its own.
        <group key={i} position={[-length / 2 + w * (i + 0.5), 0.35, 0]}>
          <MBox position={[0, 0, 0]} size={[w - 0.04, height - 0.35 - 0.02 * rnd("swh", i), 0.18]} material={concrete} tile={3 + 0.3 * rnd("swt", i)} />
        </group>
      ))}
      {Array.from({ length: n + 1 }, (_, i) => {
        const x = -length / 2 + w * i;
        return (
          <group key={`p${i}`} position={[x, 0, 0]}>
            {/* H post: two flanges and the web that holds the panels' ends. */}
            {[-0.125, 0.125].map((z) => (
              <MBox key={z} position={[0, 0, z]} size={[0.22, height + 0.1, 0.016]} material={m.dark} />
            ))}
            <MBox position={[0, 0, 0]} size={[0.012, height + 0.1, 0.25]} material={m.dark} />
            <MBox position={[0, height + 0.1, 0]} size={[0.26, 0.012, 0.28]} material={m.dark} />
          </group>
        );
      })}
    </group>
  );
};

/** The sign's face: retroreflective green, a white border, white words in a road-sign face. */
function signTexture(text: string, board: string) {
  const c = document.createElement("canvas");
  c.width = 2048;
  c.height = 768;
  const g = c.getContext("2d")!;
  g.fillStyle = board;
  g.fillRect(0, 0, c.width, c.height);
  // Sheeting: faint grain and the edges a touch darker from weather.
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = `rgba(255,255,255,${0.012 + 0.02 * rnd("sg", text, i)})`;
    g.fillRect(rnd("sgx", text, i) * c.width, rnd("sgy", text, i) * c.height, 2, 2);
  }
  const vig = g.createLinearGradient(0, 0, 0, c.height);
  vig.addColorStop(0, "rgba(0,0,0,0.12)");
  vig.addColorStop(0.15, "rgba(0,0,0,0)");
  vig.addColorStop(0.85, "rgba(0,0,0,0)");
  vig.addColorStop(1, "rgba(40,30,10,0.18)");
  g.fillStyle = vig;
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = "#f4f4ef";
  g.lineWidth = 22;
  g.beginPath();
  g.roundRect(40, 40, c.width - 80, c.height - 80, 40);
  g.stroke();
  g.fillStyle = "#f4f4ef";
  g.textAlign = "center";
  g.textBaseline = "middle";
  const lines = text.split("\n");
  const px = Math.min(300, 600 / lines.length);
  g.font = `700 ${px}px "DIN Alternate", "Arial Narrow", "Roboto Condensed", system-ui, sans-serif`;
  lines.forEach((l, i) => g.fillText(l, c.width / 2, c.height / 2 + 10 + (i - (lines.length - 1) / 2) * px * 1.1, c.width - 200));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 16;
  return t;
}

/** A tube from a to b. */
const Tube: React.FC<{ a: Vec3; b: Vec3; r: number; material: THREE.Material }> = ({ a, b, r, material }) => {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = d.length();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
  return (
    <mesh position={[(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]} quaternion={q} material={material} castShadow>
      <cylinderGeometry args={[r, r, len, 12]} />
    </mesh>
  );
};

/** An overhead sign: two galvanised columns on footings, a box truss across, the sign hung on its front with lamps over it. */
export const RealGantry: React.FC<Place & { text: string; span: number; height: number; board: string }> = ({ text, span, height, board, ...place }) => {
  const m = steel();
  const face = useMemo(() => {
    const map = signTexture(text, board);
    return new THREE.MeshStandardMaterial({ map, roughness: 0.38, metalness: 0.05 });
  }, [text, board]);
  useEffect(() => () => {
    face.map?.dispose();
    face.dispose();
  }, [face]);
  const footing = useMemo(() => new THREE.MeshStandardMaterial({ color: "#a9a69f", roughness: 0.9 }), []);
  useEffect(() => () => footing.dispose(), [footing]);
  const bw = Math.min(span * 0.42, 6.5);
  const bh = bw * 0.375;
  // The truss: four chords, 0.9 m deep and 0.9 m tall, braced in a zigzag on each face.
  const ty = height + 0.5;
  const td = 0.45;
  const th = 0.45;
  const bays = Math.max(4, Math.round(span / 1.2));
  const xs = Array.from({ length: bays + 1 }, (_, i) => -span / 2 + (span * i) / bays);
  const chords: [number, number][] = [[-th, -td], [-th, td], [th, -td], [th, td]];
  const boardX = span * 0.12;
  return (
    <group {...at(place)}>
      {[-1, 1].map((k) => (
        <group key={k} position={[(k * span) / 2, 0, 0]}>
          <MBox position={[0, -0.05, 0]} size={[0.9, 0.35, 0.9]} material={footing} />
          <MBox position={[0, 0.3, 0]} size={[0.55, 0.03, 0.55]} material={m.zinc} />
          <mesh position={[0, (ty + th + 0.2) / 2 + 0.15, 0]} material={m.zinc} castShadow>
            <cylinderGeometry args={[0.17, 0.21, ty + th + 0.2 - 0.3, 20]} />
          </mesh>
        </group>
      ))}
      {chords.map(([y, z], i) => (
        <Tube key={i} a={[-span / 2 - 0.2, ty + y, z]} b={[span / 2 + 0.2, ty + y, z]} r={0.055} material={m.zinc} />
      ))}
      {xs.map((x, i) => (
        <group key={i}>
          {[-td, td].map((z) => <Tube key={z} a={[x, ty - th, z]} b={[x, ty + th, z]} r={0.028} material={m.zinc} />)}
          {[-th, th].map((y) => <Tube key={y} a={[x, ty + y, -td]} b={[x, ty + y, td]} r={0.024} material={m.zinc} />)}
          {i < bays
            ? [-td, td].map((z) => <Tube key={`d${z}`} a={[x, i % 2 ? ty - th : ty + th, z]} b={[xs[i + 1], i % 2 ? ty + th : ty - th, z]} r={0.022} material={m.zinc} />)
            : null}
        </group>
      ))}
      {/* The sign on its hangers, an aluminium back with ribs. */}
      <group position={[boardX, ty, td + 0.22]}>
        {[-bw * 0.32, bw * 0.32].map((x) => <MBox key={x} position={[x, -bh / 2 - 0.1, -0.13]} size={[0.08, bh + 0.5, 0.06]} material={m.zinc} />)}
        <mesh position={[0, 0, 0]} castShadow>
          <boxGeometry args={[bw, bh, 0.05]} />
          <meshStandardMaterial attach="material-0" color="#9da2a8" metalness={0.8} roughness={0.4} />
          <meshStandardMaterial attach="material-1" color="#9da2a8" metalness={0.8} roughness={0.4} />
          <meshStandardMaterial attach="material-2" color="#9da2a8" metalness={0.8} roughness={0.4} />
          <meshStandardMaterial attach="material-3" color="#9da2a8" metalness={0.8} roughness={0.4} />
          <primitive object={face} attach="material-4" />
          <meshStandardMaterial attach="material-5" color="#a7acb2" metalness={0.8} roughness={0.45} />
        </mesh>
        {Array.from({ length: 4 }, (_, i) => <MBox key={i} position={[0, -bh / 2 + 0.2 + i * ((bh - 0.4) / 3), -0.06]} size={[bw - 0.1, 0.05, 0.05]} material={m.zinc} />)}
        {/* Sign lamps on arms over the top edge. */}
        {[-bw * 0.3, 0, bw * 0.3].map((x) => (
          <group key={`l${x}`} position={[x, bh / 2 + 0.1, 0.35]}>
            <Tube a={[0, 0.02, -0.38]} b={[0, 0.02, 0]} r={0.018} material={m.zinc} />
            <MBox position={[0, -0.04, 0.02]} size={[0.32, 0.08, 0.16]} material={m.dark} />
          </group>
        ))}
      </group>
    </group>
  );
};
