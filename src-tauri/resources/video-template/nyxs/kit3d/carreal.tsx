// Cars for the "real" look (`<World look="real">`): models made in a 3D program, repainted with the
// scene's colour, with the story's own plates, their wheels turning and steering, their lamps lit.
// - coupe: `media/car.glb`, Khronos' CarConcept sample (Eric Chadwick, CC BY 4.0);
// - suv, wagon, pickup: Daniel Zhabotinsky's Urban '10, Fairheaven SW '84 and Conquer '89 (Sketchfab,
//   CC BY 4.0), in `media/urban-10/`, `media/fairheaven-sw-84/`, `media/conquer-89-pickup/`.
// Every logo comes out: the CarConcept's (lit through emissive maps, on its plate and tyres) and the
// Sketchfab models' badges (hidden) and American plates (hidden, ours laid in their place).
// Without its model in the project, a body is built from the kit's own profile, dressed as a real car.
import React, { useEffect, useMemo } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clamp, rad } from "./math";
import { useLoaded } from "./stage";
import { axles, BEVEL, BODIES, cabinShape, Crack, extruded, plateTexture, rounded, widthAt, windowHoles, type Body, type CarDamage, type CarKind } from "./vehicles";
import { kitMedia } from "./library";

/** The coupe's model; its wheels also dress the built bodies. */
export const CAR_MODEL = "media/car.glb";

/** Each body's model in the project's media. */
export const CAR_MODELS: Record<CarKind, string> = {
  coupe: CAR_MODEL,
  suv: "media/urban-10/scene.gltf",
  wagon: "media/fairheaven-sw-84/scene.gltf",
  pickup: "media/conquer-89-pickup/scene.gltf",
};

export type RealCarProps = {
  kind: CarKind;
  /** The colour it is painted (the scene's, or the body's own). */
  paint: string;
  /** The colour the scene gave, if it gave one: the CarConcept keeps its own carmine without. */
  given?: string;
  travelled: number;
  steer: number;
  braking: boolean;
  lamps: boolean;
  lampsLevel: number;
  pitch: number;
  bob: number;
  damage?: CarDamage;
  simple: boolean;
  plate: string;
  rims?: string;
  caliper?: string;
};

type Loaded = { scene: THREE.Group | null };
const loads = new Map<string, Promise<Loaded>>();
/** A model, cleaned of logos once; `scene: null` when the project hasn't got it (the built car stands in). */
export function loadCar(src: string) {
  let p = loads.get(src);
  if (!p) {
    p = new GLTFLoader()
      .loadAsync(kitMedia(src))
      .then((g) => ({ scene: clean(g.scene) }))
      .catch(() => ({ scene: null }));
    loads.set(src, p);
  }
  return p;
}

const materialsOf = (mesh: THREE.Mesh) => (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as THREE.MeshStandardMaterial[];

/** Takes the models' logos out: emissive maps, the plates' pictures, the tyres' relief, the badges. */
function clean(scene: THREE.Group) {
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const m of materialsOf(mesh)) {
      if (m.emissiveMap) {
        m.emissiveMap = null;
        m.emissive.set("#000000");
      }
      if (/tireside/i.test(m.name)) {
        m.map = null;
        m.normalMap = null;
        m.color.set("#1d1d21");
        m.roughness = 0.86;
      }
      if (/license/i.test(m.name)) m.map = null;
      m.needsUpdate = true;
    }
    if (materialsOf(mesh).some((m) => /carbadges/i.test(m.name))) mesh.visible = false;
  });
  return scene;
}

/** The plate as the model's UVs want it: flipped for glTF, the make an invented one. */
const glbPlates = new Map<string, THREE.CanvasTexture>();
function glbPlate(text: string) {
  let t = glbPlates.get(text);
  if (t) return t;
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#f4f2ea";
  g.fillRect(0, 0, 512, 256);
  g.strokeStyle = "#1f2a44";
  g.lineWidth = 10;
  g.strokeRect(8, 8, 496, 240);
  g.fillStyle = "#1f2a44";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = "800 120px system-ui, sans-serif";
  g.fillText(text, 256, 148, 452);
  g.font = "700 34px system-ui, sans-serif";
  g.fillText("VELTA", 256, 44);
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false;
  t.anisotropy = 8;
  glbPlates.set(text, t);
  return t;
}

export const RealCar: React.FC<RealCarProps> = (p) => {
  // The coupe is fetched only when the car has no model of its own: asking for it notes it as shown, and the
  // video would credit a model it never showed.
  const cars = useLoaded(`car ${CAR_MODELS[p.kind]}`, () =>
    loadCar(CAR_MODELS[p.kind]).then(async (own) => ({ own, coupe: own.scene ? null : await loadCar(CAR_MODEL) })),
  );
  if (!cars) return null;
  const { own, coupe } = cars;
  const b = BODIES[p.kind];
  return (
    <>
      <Contact length={b.length} width={b.width} />
      {own.scene ? <ModelCar scene={own.scene} {...p} /> : <BuiltCar {...p} b={b} scene={coupe?.scene ?? null} />}
    </>
  );
};

/** The dark under the body where no sky reaches. */
let blob: THREE.CanvasTexture | null = null;
function blobTexture() {
  if (blob) return blob;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(64, 64, 8, 64, 64, 64);
  r.addColorStop(0, "rgba(0,0,0,1)");
  r.addColorStop(0.55, "rgba(0,0,0,0.8)");
  r.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  blob = new THREE.CanvasTexture(c);
  return blob;
}
export const Contact: React.FC<{ length: number; width: number }> = ({ length, width }) => (
  <mesh rotation-x={-Math.PI / 2} position-y={0.028} renderOrder={2}>
    <planeGeometry args={[width * 1.12, length * 1.04]} />
    <meshBasicMaterial map={blobTexture()} color="#000000" transparent opacity={0.72} depthWrite={false} polygonOffset polygonOffsetFactor={-4} polygonOffsetUnits={-4} />
  </mesh>
);

/** The lamps' strength: daytime running lights always, the beams when lamps are on, brakes brighter. */
export const headGlow = (lamps: boolean, level: number) => (lamps ? 6 + 10 * level : 2.2);
export const tailGlow = (lamps: boolean, braking: boolean) => (braking ? 14 : lamps ? 4 : 0.6);

// ---------------------------------------------------------------------------------------------- model

type Rig = {
  holder: THREE.Group;
  body: THREE.Group;
  /** Each wheel: the turn about its axle, the steering pivot (front ones). */
  spin: THREE.Object3D[];
  steer: THREE.Object3D[];
  radius: number;
  head: THREE.MeshStandardMaterial[];
  tail: THREE.MeshStandardMaterial[];
  /** The windshield, in the car's frame: for a crack and the airbags. */
  glass: Body;
};

/** A part's name with its parents': the Sketchfab models name the node, not the material. */
const pathName = (o: THREE.Object3D) => {
  let n = "";
  for (let x: THREE.Object3D | null = o; x; x = x.parent) n += ` ${x.name}`;
  return n.toLowerCase();
};
const WHEEL = /wheel(front|rear)[lr]\b|wheelstock_(f|r)(l|r)/i;

/**
 * One car of a model: its own materials where they change (paint, plates, lamps), facing +z, standing
 * on y 0, at its real size (or `length` long), each wheel on a pivot at its centre that steers, and a spinner that turns it.
 */
function rigModel(scene: THREE.Group, o: { paint?: string; plate: string; rims?: string; caliper?: string; length: number }): Rig {
  const m = scene.clone(true);
  const head: THREE.MeshStandardMaterial[] = [];
  const tail: THREE.MeshStandardMaterial[] = [];
  const own = new Map<string, THREE.MeshStandardMaterial>();
  const plates: THREE.Mesh[] = [];
  m.traverse((x) => {
    const mesh = x as THREE.Mesh;
    if (!mesh.isMesh) return;
    const where = pathName(mesh);
    if (materialsOf(mesh).some((mt) => /numberplates/i.test(mt.name))) {
      mesh.visible = false;
      plates.push(mesh);
      return;
    }
    const swap = (mat: THREE.Material) => {
      const name = mat.name.toLowerCase();
      // Lamps lit by their part's name where the model shares one lamp material.
      const lamp = /lights_and_glass$/.test(name) ? (/headlight/.test(where) ? "head" : /brakelight/.test(where) ? "tail" : "") : "";
      const paint = (name.startsWith("paint 1") || name.includes("bodymat")) && o.paint;
      const change = paint || name === "license" || /^(headlight|brakelight)$/.test(name) || lamp || (name === "rim2" && o.rims) || (name === "brake" && o.caliper);
      if (!change) return mat;
      const key = `${mat.uuid}|${lamp}`;
      let c = own.get(key);
      if (!c) {
        c = (mat as THREE.MeshStandardMaterial).clone();
        if (paint) c.color.set(o.paint!);
        if (name === "license") {
          c.map = glbPlate(o.plate);
          c.color.set("#ffffff");
        }
        if (name === "rim2") c.color.set(o.rims!);
        if (name === "brake") c.color.set(o.caliper!);
        if (lamp) {
          c.emissive.set(lamp === "head" ? "#fff3dc" : "#ff1e1e");
          c.emissiveMap = c.map;
        }
        if (name === "headlight" || lamp === "head") head.push(c);
        if (name === "brakelight" || lamp === "tail") tail.push(c);
        own.set(key, c);
      }
      return c;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
  });
  const holder = new THREE.Group();
  const body = new THREE.Group();
  holder.add(body);
  body.add(m);
  m.updateMatrixWorld(true);
  const wheels: THREE.Object3D[] = [];
  m.traverse((x) => {
    if (WHEEL.test(x.name) && !wheels.some((w) => w.getObjectById(x.id))) wheels.push(x);
  });
  const centre = (w: THREE.Object3D) => new THREE.Box3().setFromObject(w, true).getCenter(new THREE.Vector3());
  const isFront = (w: THREE.Object3D) => /front|stock_f/i.test(w.name);
  // Front to +z, whatever way the model was made: the front axle's middle ahead of the rear one's.
  const mid = (ws: THREE.Object3D[]) => ws.reduce((a, w) => a.add(centre(w)), new THREE.Vector3()).multiplyScalar(1 / Math.max(1, ws.length));
  const ahead = mid(wheels.filter(isFront)).sub(mid(wheels.filter((w) => !isFront(w))));
  if (ahead.lengthSq() > 1e-6) m.rotation.y = -Math.atan2(ahead.x, ahead.z);
  m.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(m, true);
  const size = box.getSize(new THREE.Vector3());
  m.position.set(-(box.min.x + size.x / 2), -box.min.y, -(box.min.z + size.z / 2));
  holder.updateMatrixWorld(true);
  const spin: THREE.Object3D[] = [];
  const steer: THREE.Object3D[] = [];
  let radius = 0.36;
  for (const w of wheels) {
    const c = centre(w);
    radius = new THREE.Box3().setFromObject(w, true).getSize(new THREE.Vector3()).y / 2;
    const pivot = new THREE.Group();
    pivot.position.copy(c);
    holder.add(pivot);
    const spinner = new THREE.Group();
    // The spinner's x is the wheel's own axle: the thinnest side of its biggest mesh (the tyre), as
    // the model has it. Assuming the car's x made the CarConcept's wheels wobble as they rolled.
    let tyre: THREE.Mesh | null = null;
    let most = 0;
    w.traverse((x) => {
      const mesh = x as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.computeBoundingBox();
      const v = mesh.geometry.boundingBox!.getSize(new THREE.Vector3());
      if (v.x * v.y * v.z > most) {
        most = v.x * v.y * v.z;
        tyre = mesh;
      }
    });
    if (tyre) {
      const t = tyre as THREE.Mesh;
      const ts = t.geometry.boundingBox!.getSize(new THREE.Vector3());
      const local = ts.x <= ts.y && ts.x <= ts.z ? new THREE.Vector3(1, 0, 0) : ts.y <= ts.z ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
      const axle = local.transformDirection(t.matrixWorld).normalize();
      if (axle.x < 0) axle.negate();
      spinner.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), axle);
      // Centred on the tyre's own middle, not the whole wheel's (calipers sit off it).
      pivot.position.copy(t.geometry.boundingBox!.getCenter(new THREE.Vector3()).applyMatrix4(t.matrixWorld));
    }
    pivot.add(spinner);
    // The roller turns about x inside the spinner, which keeps the axle's direction: setting a rotation
    // on the spinner itself would throw that direction away.
    const roller = new THREE.Group();
    spinner.add(roller);
    pivot.updateMatrixWorld(true);
    roller.attach(w);
    // Brake pads (the CarConcept's) stay still: only the wheel and its disc turn.
    const pads: THREE.Object3D[] = [];
    w.traverse((x) => /pad/i.test(x.name) && pads.push(x));
    for (const pd of pads) pivot.attach(pd);
    spin.push(roller);
    if (isFront(w)) steer.push(pivot);
  }
  // Our plates where the model's were, facing out of the car.
  for (const pm of plates) {
    const pb = new THREE.Box3().setFromObject(pm, true);
    const pc = pb.getCenter(new THREE.Vector3());
    const ps = pb.getSize(new THREE.Vector3());
    const back = pc.z < 0;
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(Math.max(ps.x, 0.3), Math.max(ps.y, 0.1) * 0.92),
      new THREE.MeshStandardMaterial({ map: plateTexture(o.plate), roughness: 0.45, metalness: 0.1 }),
    );
    plane.position.set(pc.x, pc.y, back ? pb.min.z - 0.004 : pb.max.z + 0.004);
    plane.rotation.y = back ? Math.PI : 0;
    holder.attach(plane);
  }
  // The windshield, for damage: its foot at the front, its top towards the roof.
  let glass: Body = { ...BODIES.coupe, hood: 1.0, roof: 1.4, screen: 0.9, roofFront: 0.1, cabin: size.x * 0.75 };
  let ws: THREE.Object3D | undefined;
  m.traverse((x) => {
    if (!ws && /windshield$|windshield\d*$/i.test(x.name)) ws = x;
  });
  if (ws) {
    const wb = new THREE.Box3().setFromObject(ws, true);
    glass = { ...BODIES.coupe, hood: wb.min.y, roof: wb.max.y, screen: wb.max.z, roofFront: wb.min.z, cabin: wb.max.x - wb.min.x };
  }
  // Its own size when the model was made at real scale; otherwise the body's length.
  const long = Math.max(size.x, size.z);
  const k = long > 3.4 && long < 6.4 ? 1 : o.length / long;
  holder.scale.setScalar(k);
  const g = (v: number) => v * k;
  return { holder, body, spin, steer, radius: radius * k, head, tail, glass: { ...glass, hood: g(glass.hood), roof: g(glass.roof), screen: g(glass.screen), roofFront: g(glass.roofFront), cabin: g(glass.cabin) } };
}

const ModelCar: React.FC<RealCarProps & { scene: THREE.Group }> = ({ kind, scene, given, paint, plate, rims, caliper, travelled, steer, braking, lamps, lampsLevel, pitch, bob, damage }) => {
  const b = BODIES[kind];
  // The CarConcept keeps its carmine unless the scene asks for a colour; the others take the body's own.
  const colour = kind === "coupe" ? given : paint;
  const rig = useMemo(() => rigModel(scene, { paint: colour, plate, rims, caliper, length: b.length }), [scene, colour, plate, rims, caliper, b.length]);
  useEffect(() => () => {
    for (const m of [...rig.head, ...rig.tail]) m.dispose();
  }, [rig]);
  // Rolling forward (+z) turns the top of the wheel forward: a positive turn about +x.
  const turn = travelled / rig.radius;
  for (const s of rig.spin) s.rotation.x = turn;
  for (const p of rig.steer) p.rotation.y = rad(steer);
  for (const m of rig.head) m.emissiveIntensity = headGlow(lamps, lampsLevel);
  for (const m of rig.tail) m.emissiveIntensity = tailGlow(lamps, braking);
  const front = clamp(damage?.front ?? 0);
  const rear = clamp(damage?.rear ?? 0);
  rig.body.scale.z = 1 - 0.06 * (front + rear);
  rig.body.position.z = (0.12 * (rear - front) * b.length * 0.25) / rig.holder.scale.x;
  rig.body.position.y = bob / rig.holder.scale.x;
  rig.body.rotation.x = -pitch;
  const gl = rig.glass;
  return (
    <>
      <primitive object={rig.holder} />
      {damage?.windshield || damage?.airbag ? (
        <group rotation-y={-Math.PI / 2}>
          {damage.windshield ? <Crack b={gl} /> : null}
          {damage.airbag ? <Airbags x={gl.roofFront + (gl.screen - gl.roofFront) * 0.35 - 0.12} y={gl.hood - 0.08} apart={gl.cabin * 0.24} size={Math.min(0.2, (gl.roof - gl.hood) * 0.45)} /> : null}
        </group>
      ) : null}
    </>
  );
};

// ---------------------------------------------------------------------------------------------- built

/** The built bodies' edges: tighter than the drawn car's, so the shoulders and the nose read as pressed steel. */
const RB = 0.04;

/** The drawn car's side profile with the real look's edge: arches cut as deep, so the wheels fill them. */
function realBodyShape(b: Body): THREE.Shape {
  const f = b.length / 2 + BEVEL - RB;
  const r = -f;
  const [xr, xf] = axles(b);
  const arch = b.wheel + 0.075 + RB;
  const deck = b.bed ? b.clear + 0.5 : b.deck;
  const s = new THREE.Shape();
  s.moveTo(r + 0.12, b.clear);
  for (const x of [xr, xf]) {
    s.lineTo(x - arch, b.clear);
    s.lineTo(x - arch, b.wheel);
    s.absarc(x, b.wheel, arch, Math.PI, 0, true);
    s.lineTo(x + arch, b.clear);
  }
  s.lineTo(f - 0.14, b.clear);
  s.quadraticCurveTo(f, b.clear, f, b.clear + 0.14);
  s.lineTo(f, b.nose - 0.08);
  s.quadraticCurveTo(f, b.nose, f - 0.1, b.nose + 0.03);
  s.quadraticCurveTo(b.screen + (f - b.screen) * 0.35, b.hood + 0.02, b.screen, b.hood);
  if (b.bed) {
    s.lineTo(b.rearGlass, b.hood);
    s.lineTo(b.rearGlass, deck);
  } else s.lineTo(b.rearGlass, b.deck);
  const tail = b.bed ? 0.04 : Math.min(0.32, (b.rearGlass - r) * 0.5);
  s.lineTo(r + tail, deck);
  s.quadraticCurveTo(r + 0.02, deck, r, deck - 0.1);
  s.lineTo(r, b.clear + 0.14);
  s.quadraticCurveTo(r, b.clear, r + 0.12, b.clear);
  return s;
}

export type Mats = {
  paint: THREE.MeshPhysicalMaterial;
  glass: THREE.MeshPhysicalMaterial;
  cabin: THREE.MeshStandardMaterial;
  liner: THREE.MeshStandardMaterial;
  black: THREE.MeshStandardMaterial;
  plastic: THREE.MeshStandardMaterial;
  chrome: THREE.MeshStandardMaterial;
  rubber: THREE.MeshStandardMaterial;
  mirror: THREE.MeshStandardMaterial;
  grille: THREE.MeshStandardMaterial;
  housing: THREE.MeshPhysicalMaterial;
  seam: THREE.MeshBasicMaterial;
  well: THREE.MeshStandardMaterial;
};

const matCache = new Map<string, Mats>();
export function materials(paint: string): Mats {
  let m = matCache.get(paint);
  if (m) return m;
  m = {
    // Metallic paint under a clear coat: the sky's reflection sharp on top, the colour deep under it.
    paint: new THREE.MeshPhysicalMaterial({ color: paint, metalness: 0.3, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.1 }),
    // Tinted glass: the seats show through it, darkened, under the sky's reflection.
    glass: new THREE.MeshPhysicalMaterial({ color: "#5d6872", metalness: 0, roughness: 0.03, transmission: 1, thickness: 0.01, ior: 1.5, envMapIntensity: 1.5 }),
    cabin: new THREE.MeshStandardMaterial({ color: "#232428", metalness: 0, roughness: 0.85 }),
    liner: new THREE.MeshStandardMaterial({ color: "#77746e", metalness: 0, roughness: 0.95 }),
    black: new THREE.MeshPhysicalMaterial({ color: "#0e0f11", metalness: 0, roughness: 0.25, clearcoat: 0.6, clearcoatRoughness: 0.1 }),
    plastic: new THREE.MeshStandardMaterial({ color: "#1a1b1e", metalness: 0, roughness: 0.78 }),
    chrome: new THREE.MeshStandardMaterial({ color: "#eef0f3", metalness: 1, roughness: 0.1 }),
    rubber: new THREE.MeshStandardMaterial({ color: "#151518", metalness: 0, roughness: 0.9 }),
    mirror: new THREE.MeshStandardMaterial({ color: "#c8ccd2", metalness: 1, roughness: 0.02 }),
    grille: new THREE.MeshStandardMaterial({ map: honeycomb(), color: "#ffffff", metalness: 0.2, roughness: 0.6, transparent: false }),
    housing: new THREE.MeshPhysicalMaterial({ color: "#1c1f24", metalness: 0.9, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.02 }),
    seam: new THREE.MeshBasicMaterial({ color: new THREE.Color(paint).multiplyScalar(0.12) }),
    well: new THREE.MeshStandardMaterial({ color: "#0c0c0e", roughness: 0.95, side: THREE.DoubleSide }),
  };
  matCache.set(paint, m);
  return m;
}

let comb: THREE.CanvasTexture | null = null;
/** A grille's black honeycomb. */
function honeycomb() {
  if (comb) return comb;
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#050506";
  g.fillRect(0, 0, 512, 128);
  g.strokeStyle = "#2a2c31";
  g.lineWidth = 3;
  const r = 9;
  for (let row = 0; row < 10; row++)
    for (let col = 0; col < 34; col++) {
      const x = col * r * 1.75 + (row % 2 ? r * 0.87 : 0);
      const y = row * r * 1.5;
      g.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
        g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      }
      g.closePath();
      g.stroke();
    }
  comb = new THREE.CanvasTexture(c);
  comb.colorSpace = THREE.SRGBColorSpace;
  comb.anisotropy = 8;
  return comb;
}

/** Lamp lenses: their own per car, as each car lights them its own way. */
export function useLamp(color: string, glow: number) {
  const m = useMemo(() => new THREE.MeshStandardMaterial({ color: "#111111", emissive: color, roughness: 0.2, metalness: 0 }), [color]);
  useEffect(() => () => m.dispose(), [m]);
  m.emissiveIntensity = glow;
  return m;
}

export const BuiltCar: React.FC<RealCarProps & { b: Body; scene: THREE.Group | null }> = ({ kind, b, scene, paint, plate, travelled, steer, braking, lamps, lampsLevel, pitch, bob, damage, simple, rims, caliper }) => {
  const mats = materials(paint);
  const front = clamp(damage?.front ?? 0);
  const rear = clamp(damage?.rear ?? 0);
  return (
    <group rotation-y={-Math.PI / 2}>
      <Wheels b={b} scene={scene} travelled={travelled} steer={steer} mats={mats} rims={rims} caliper={caliper} />
      <group position-y={bob} rotation-z={pitch}>
        <group scale={[1 - 0.06 * (front + rear), 1, 1]} position-x={0.12 * (rear - front) * b.length * 0.25}>
          <Shell kind={kind} b={b} mats={mats} simple={simple} />
          <Lamps b={b} lamps={lamps} braking={braking} lampsLevel={lampsLevel} mats={mats} />
          {simple ? null : <Plates b={b} text={plate} />}
        </group>
        {damage?.windshield ? <Crack b={b} /> : null}
        {damage?.airbag ? <BuiltAirbags b={b} /> : null}
      </group>
    </group>
  );
};

/** The body: x from the back to the front, y up, z across (left +). */
const Shell: React.FC<{ kind: CarKind; b: Body; mats: Mats; simple: boolean }> = ({ kind, b, mats, simple }) => {
  const body = extruded(`realbody|${kind}`, () => realBodyShape(b), b.width, RB, b);
  const cabin = extruded(`cabin|${kind}`, () => cabinShape(b), b.cabin, 0.05, b);
  const frames = useMemo(
    () =>
      ([-1, 1] as const).map((k) => {
        const s = cabinShape(b);
        s.holes.push(...windowHoles(b));
        const g = new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: false, curveSegments: 18 });
        g.translate(0, 0, k > 0 ? b.cabin / 2 - 0.004 : -b.cabin / 2 - 0.016);
        return rounded(g, b);
      }),
    [b],
  );
  useEffect(() => () => frames.forEach((g) => g.dispose()), [frames]);
  const arches = useMemo(() => {
    const g = new THREE.TorusGeometry(b.wheel + 0.105, 0.05, 8, 28, Math.PI);
    g.scale(1, 1, 0.6);
    return g;
  }, [b]);
  useEffect(() => () => arches.dispose(), [arches]);
  // The wheel wells' black liners: through the arch one sees them, not the other side of the car.
  const well = useMemo(() => {
    const g = new THREE.CylinderGeometry(b.wheel + 0.07, b.wheel + 0.07, b.width * 0.42, 24, 1, true, Math.PI / 2, Math.PI);
    g.rotateX(Math.PI / 2);
    return g;
  }, [b]);
  const wellEnd = useMemo(() => new THREE.CircleGeometry(b.wheel + 0.07, 24, 0, Math.PI), [b]);
  useEffect(() => () => {
    well.dispose();
    wellEnd.dispose();
  }, [well, wellEnd]);
  const f = b.length / 2 + BEVEL;
  const r = -b.length / 2 - BEVEL;
  const belt = Math.max(b.hood, b.bed ? b.hood : b.deck);
  const doorTop = (b.bed ? b.hood : Math.min(b.hood, b.deck)) - 0.06;
  const seamH = doorTop - b.clear - 0.12;
  const onScreen = (y: number) => b.screen + ((b.roofFront - b.screen) * (y - b.hood)) / (b.roof - b.hood);
  const doorFront = onScreen(belt) + 0.02;
  const doorBack = b.doors === 1 ? doorFront - 1.35 : doorFront - 2.05;
  const roofLen = b.roofFront - b.roofBack;
  const roofW = b.cabin * widthAt(b, 0, b.roof) - 0.08;
  const side = (x: number, y: number, out = 0) => b.width * 0.5 * widthAt(b, x, y) + out;
  const rugged = kind === "suv" || kind === "pickup";
  const [xr, xf] = axles(b);
  const noseMid = (b.clear + b.nose) / 2;
  const tail = b.bed ? b.clear + 0.5 : b.deck;
  return (
    <group>
      <mesh geometry={body} material={mats.paint} castShadow receiveShadow />
      {simple ? null : <Interior b={b} mats={mats} />}
      <mesh geometry={cabin} material={mats.glass} castShadow />
      {frames.map((g, i) => (
        <mesh key={i} geometry={g} material={mats.paint} castShadow />
      ))}
      <mesh position={[b.roofBack + roofLen / 2 - 0.02, b.roof - 0.012, 0]} material={mats.paint} castShadow>
        <boxGeometry args={[roofLen - 0.1, 0.05, roofW]} />
      </mesh>
      {b.bed ? <Bed b={b} mats={mats} /> : null}
      {/* Lower bumpers in black plastic, with the air intake under the grille. */}
      <mesh position={[f - 0.05, b.clear + 0.08, 0]} material={mats.plastic}><boxGeometry args={[0.16, 0.16, b.width - 0.22]} /></mesh>
      <mesh position={[r + 0.05, b.clear + 0.08, 0]} material={mats.plastic}><boxGeometry args={[0.16, 0.16, b.width - 0.22]} /></mesh>
      <mesh position={[f + 0.032, b.clear + 0.1, 0]} rotation-y={Math.PI / 2} material={mats.grille}><planeGeometry args={[b.width * 0.62, 0.09]} /></mesh>
      {/* The grille: honeycomb in a gloss black frame; no badge. */}
      <mesh position={[f - 0.02, noseMid + 0.03, 0]} material={mats.black}><boxGeometry args={[0.08, (b.nose - b.clear) * 0.46, b.width * (rugged ? 0.6 : 0.5)]} /></mesh>
      <mesh position={[f + 0.022, noseMid + 0.03, 0]} rotation-y={Math.PI / 2} material={mats.grille}>
        <planeGeometry args={[b.width * (rugged ? 0.6 : 0.5) - 0.06, (b.nose - b.clear) * 0.46 - 0.05]} />
      </mesh>
      {/* Wipers at the windshield's foot. */}
      {simple ? null : [-0.28, 0.3].map((z) => (
        <mesh key={z} position={[b.screen - 0.06, b.hood + 0.03, z]} rotation-x={z > 0 ? 0.12 : -0.08} material={mats.plastic}><boxGeometry args={[0.03, 0.02, 0.62]} /></mesh>
      ))}
      {([-1, 1] as const).map((k) => (
        <group key={k}>
          {/* Black rubber along the windows' foot. */}
          <mesh position={[(b.screen + (b.bed ? b.rearGlass : b.rearGlass + 0.1)) / 2 - 0.05, belt + 0.02, k * side(0, belt + 0.02, -0.01)]} material={mats.black}>
            <boxGeometry args={[Math.abs(b.screen - b.rearGlass) - 0.3, 0.035, 0.03]} />
          </mesh>
          {/* Side skirt. */}
          <mesh position={[(xr + xf) / 2, b.clear + 0.05, k * (b.width / 2 - 0.02)]} material={rugged ? mats.plastic : mats.black}>
            <boxGeometry args={[b.wheelbase - (b.wheel + 0.16) * 2, 0.1, 0.07]} />
          </mesh>
          {[xr, xf].map((x) => (
            <group key={`w${x}`}>
              <mesh geometry={well} position={[x, b.wheel, k * (b.width / 2 - b.width * 0.21 - 0.03)]} material={mats.well} />
              <mesh geometry={wellEnd} position={[x, b.wheel, k * (b.width / 2 - b.width * 0.42 - 0.03)]} material={mats.well} />
            </group>
          ))}
          {/* Wheel arch flares on the rugged bodies. */}
          {rugged
            ? [xr, xf].map((x) => (
                <mesh key={x} geometry={arches} position={[x, b.wheel, k * side(x, b.wheel + 0.25, -0.01)]} material={mats.plastic} />
              ))
            : null}
          {simple ? null : (
            <>
              {/* Mirror: body-coloured cap, black base, glass at the back. */}
              <group position={[doorFront - 0.1, b.hood + 0.17, k * (side(doorFront, b.hood + 0.16) + 0.12)]} rotation-y={k * 0.12}>
                <mesh geometry={MIRROR} material={mats.paint} castShadow />
                <mesh position-x={-0.052} rotation-y={-Math.PI / 2} material={mats.mirror}><planeGeometry args={[0.21, 0.095]} /></mesh>
              </group>
              <mesh position={[doorFront - 0.03, b.hood + 0.12, k * (side(doorFront, b.hood + 0.12) + 0.03)]} material={mats.black}><boxGeometry args={[0.07, 0.05, 0.12]} /></mesh>
              {/* Door seams and flush handles. */}
              {[doorFront, doorBack, ...(b.doors === 2 ? [(doorFront + doorBack) / 2] : [])].map((x, i) => (
                <mesh key={i} position={[x, b.clear + 0.12 + seamH / 2, k * side(x, b.clear + 0.4, 0.002)]} material={mats.seam}>
                  <boxGeometry args={[0.008, seamH, 0.004]} />
                </mesh>
              ))}
              {(b.doors === 2 ? [doorFront - 0.45, (doorFront + doorBack) / 2 - 0.45] : [doorBack + 0.25]).map((x, i) => (
                <group key={`h${i}`}>
                  <mesh position={[x, doorTop - 0.1, k * side(x, doorTop - 0.1, 0.001)]} material={mats.seam}><boxGeometry args={[0.22, 0.05, 0.004]} /></mesh>
                  <mesh position={[x, doorTop - 0.1, k * side(x, doorTop - 0.1, 0.012)]} material={mats.paint}><boxGeometry args={[0.18, 0.03, 0.02]} /></mesh>
                </group>
              ))}
              {/* Roof rails on the long bodies. */}
              {kind === "suv" || kind === "wagon" ? (
                <mesh position={[b.roofBack + roofLen / 2, b.roof + 0.04, k * (roofW / 2 - 0.08)]} material={mats.black}><boxGeometry args={[roofLen - 0.35, 0.035, 0.04]} /></mesh>
              ) : null}
            </>
          )}
        </group>
      ))}
      {simple ? null : (
        <>
          {/* Twin exhaust tips. */}
          {[0.36, 0.5].map((z) => (
            <mesh key={z} position={[r + 0.01, b.clear + 0.08, b.width / 2 - z]} rotation-z={Math.PI / 2} material={mats.chrome}><cylinderGeometry args={[0.04, 0.04, 0.12, 16, 1, true]} /></mesh>
          ))}
          {/* Shark-fin aerial. */}
          <mesh position={[b.roofBack + 0.2, b.roof + 0.05, 0]} scale={[0.14, 0.06, 0.035]} material={mats.black}><sphereGeometry args={[1, 16, 10]} /></mesh>
          {b.bed ? null : <mesh position={[b.roofBack - 0.02, tail > b.roof - 0.3 ? b.roof - 0.04 : b.roof - 0.02, 0]} material={mats.black}><boxGeometry args={[0.12, 0.03, roofW * 0.86]} /></mesh>}
        </>
      )}
    </group>
  );
};

/** What shows through the glass: seats with headrests, the dashboard, a steering wheel (driver on the left), the headliner. */
const Interior: React.FC<{ b: Body; mats: Mats }> = ({ b, mats }) => {
  const belt = Math.max(b.hood, b.bed ? b.hood : b.deck);
  const onScreen = (y: number) => b.screen + ((b.roofFront - b.screen) * (y - b.hood)) / (b.roof - b.hood);
  const dash = onScreen(belt + 0.1) - 0.12;
  const front = dash - 0.95;
  const rows = b.doors === 2 && b.rearGlass < front - 0.7 ? [front, front - 0.9] : [front];
  const inner = b.cabin * widthAt(b, 0, belt + 0.3) - 0.16;
  // The headrests stay under the roof: a low body gets lower seat backs.
  const tall = Math.min(1, (b.roof - 0.16 - belt) / 0.62);
  const seat = (x: number, z: number, w: number, key: string) => (
    <group key={key} position={[x, belt - 0.05, z]} scale={[1, tall, 1]}>
      <mesh position={[-0.05, 0.28, 0]} rotation-z={0.22} material={mats.cabin}><boxGeometry args={[0.12, 0.62, w]} /></mesh>
      <mesh position={[-0.13, 0.66, 0]} rotation-z={0.22} material={mats.cabin}><boxGeometry args={[0.1, 0.17, Math.min(0.28, w * 0.55)]} /></mesh>
    </group>
  );
  return (
    <group>
      <mesh position={[(dash + b.rearGlass) / 2, belt + 0.004, 0]} material={mats.cabin}><boxGeometry args={[dash - b.rearGlass, 0.006, inner]} /></mesh>
      <mesh position={[dash + 0.1, belt + 0.06, 0]} material={mats.cabin}><boxGeometry args={[0.36, 0.12, inner]} /></mesh>
      <mesh position={[dash - 0.18, belt + 0.12, -inner * 0.24]} rotation-y={Math.PI / 2} rotation-x={-0.35} material={mats.cabin}><torusGeometry args={[0.17, 0.022, 8, 28]} /></mesh>
      {rows.flatMap((x, i) => (i === 0 ? [-1, 1].map((k) => seat(x, k * inner * 0.24, inner * 0.36, `f${k}`)) : [seat(x, 0, inner * 0.84, "rear")]))}
      <mesh position={[(b.roofFront + b.roofBack) / 2, b.roof - 0.07, 0]} material={mats.liner}><boxGeometry args={[b.roofFront - b.roofBack, 0.01, inner]} /></mesh>
    </group>
  );
};

/** Deployed airbags: soft white cushions in front of the seats, under the glass. */
const Airbags: React.FC<{ x: number; y: number; apart: number; size: number }> = ({ x, y, apart, size }) => {
  const fabric = useMemo(() => new THREE.MeshStandardMaterial({ color: "#ecebe6", roughness: 0.85 }), []);
  useEffect(() => () => fabric.dispose(), [fabric]);
  return (
    <>
      {[-1, 1].map((k) => (
        <mesh key={k} position={[x, y, k * apart]} scale={[0.62, 1, 1.05]} material={fabric}>
          <sphereGeometry args={[size, 24, 16]} />
        </mesh>
      ))}
    </>
  );
};

const BuiltAirbags: React.FC<{ b: Body }> = ({ b }) => {
  const belt = Math.max(b.hood, b.bed ? b.hood : b.deck);
  const onScreen = (y: number) => b.screen + ((b.roofFront - b.screen) * (y - b.hood)) / (b.roof - b.hood);
  const size = Math.min(0.24, (b.roof - belt) * 0.42);
  return <Airbags x={onScreen(belt + 0.3) - 0.42} y={belt + 0.24} apart={b.cabin * 0.22} size={size} />;
};

/** A mirror's cap: a rounded box, shared by every car. */
const MIRROR = new RoundedBoxGeometry(0.1, 0.12, 0.25, 3, 0.04);

/** A pickup's bed: painted sides, a black liner, the tailgate. */
const Bed: React.FC<{ b: Body; mats: Mats }> = ({ b, mats }) => {
  const r = -b.length / 2 - BEVEL;
  const len = b.rearGlass - r - 0.08;
  const mid = r + 0.04 + len / 2;
  const floor = b.clear + 0.5;
  const wall = b.deck - floor;
  return (
    <group>
      {([-1, 1] as const).map((k) => (
        <group key={k}>
          <mesh position={[mid, floor + wall / 2, k * (b.width / 2 - 0.06)]} material={mats.paint} castShadow receiveShadow><boxGeometry args={[len, wall, 0.1]} /></mesh>
          <mesh position={[mid, floor + wall / 2, k * (b.width / 2 - 0.115)]} material={mats.plastic} receiveShadow><boxGeometry args={[len - 0.1, wall - 0.04, 0.012]} /></mesh>
          <mesh position={[mid, b.deck + 0.012, k * (b.width / 2 - 0.06)]} material={mats.plastic}><boxGeometry args={[len, 0.025, 0.12]} /></mesh>
        </group>
      ))}
      <mesh position={[r + 0.06, floor + wall / 2, 0]} material={mats.paint} castShadow><boxGeometry args={[0.1, wall, b.width - 0.02]} /></mesh>
      <mesh position={[r + 0.12, floor + wall / 2, 0]} material={mats.plastic}><boxGeometry args={[0.012, wall - 0.04, b.width - 0.24]} /></mesh>
      <mesh position={[r + 0.003, floor + wall - 0.12, 0]} rotation-y={-Math.PI / 2} material={mats.seam}><planeGeometry args={[0.24, 0.045]} /></mesh>
      <mesh position={[mid, floor + 0.01, 0]} material={mats.plastic} receiveShadow><boxGeometry args={[len, 0.03, b.width - 0.2]} /></mesh>
      <mesh position={[b.rearGlass - 0.02, floor + wall / 2, 0]} material={mats.plastic}><boxGeometry args={[0.012, wall - 0.04, b.width - 0.24]} /></mesh>
    </group>
  );
};

const Lamps: React.FC<{ b: Body; lamps: boolean; braking: boolean; lampsLevel: number; mats: Mats }> = ({ b, lamps, braking, lampsLevel, mats }) => {
  const f = b.length / 2 + BEVEL;
  const r = -b.length / 2 - BEVEL;
  const headY = b.nose - 0.1;
  const tailY = (b.bed ? b.deck : b.deck) - 0.2;
  const corner = (b.width / 2) * 0.87;
  const led = useLamp("#eaf2ff", headGlow(lamps, lampsLevel));
  const red = useLamp("#ff1424", tailGlow(lamps, braking));
  const dimRed = useLamp("#ff1424", braking ? 4 : lamps ? 1.5 : 0.25);
  const amber = useLamp("#ff8a1e", 0.4);
  const tailGlass = useMemo(() => new THREE.MeshPhysicalMaterial({ color: "#5a0008", roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.02, metalness: 0.2 }), []);
  useEffect(() => () => tailGlass.dispose(), [tailGlass]);
  return (
    <>
      {([-1, 1] as const).map((k) => (
        <group key={k}>
          {/* Headlamp: smoked chrome housing, a projector and the LED line over it. */}
          <mesh position={[f - 0.05, headY, k * (corner - 0.24)]} material={mats.housing}><boxGeometry args={[0.12, 0.13, 0.46]} /></mesh>
          <mesh position={[f + 0.012, headY - 0.012, k * (corner - 0.3)]} rotation-z={Math.PI / 2} material={mats.chrome}><cylinderGeometry args={[0.035, 0.035, 0.02, 20]} /></mesh>
          <mesh position={[f + 0.014, headY - 0.012, k * (corner - 0.3)]} rotation-z={Math.PI / 2} material={led}><cylinderGeometry args={[0.022, 0.022, 0.02, 20]} /></mesh>
          <mesh position={[f + 0.013, headY + 0.045, k * (corner - 0.24)]} material={led}><boxGeometry args={[0.02, 0.016, 0.42]} /></mesh>
          <mesh position={[f + 0.013, headY - 0.04, k * (corner - 0.1)]} material={amber}><boxGeometry args={[0.02, 0.014, 0.12]} /></mesh>
          {/* Tail lamp: deep red glass, a lit line inside. */}
          <mesh position={[r + 0.04, tailY, k * (corner - 0.24)]} material={tailGlass}><boxGeometry args={[0.1, 0.14, 0.5]} /></mesh>
          <mesh position={[r - 0.012, tailY + 0.02, k * (corner - 0.24)]} material={red}><boxGeometry args={[0.02, 0.022, 0.44]} /></mesh>
          <mesh position={[r - 0.012, tailY - 0.03, k * (corner - 0.24)]} material={dimRed}><boxGeometry args={[0.02, 0.012, 0.44]} /></mesh>
          <mesh position={[r + 0.3, tailY, k * (b.width / 2 - 0.05)]} rotation-y={k * 0.35} material={tailGlass}><boxGeometry args={[0.36, 0.12, 0.05]} /></mesh>
        </group>
      ))}
      {/* A light bar across the back, and the high third brake light. */}
      {b.bed ? null : <mesh position={[r - 0.004, tailY + 0.02, 0]} material={dimRed}><boxGeometry args={[0.02, 0.012, b.width - 1.1]} /></mesh>}
      <mesh position={[b.bed ? b.rearGlass - 0.02 : b.roofBack - 0.06, b.roof - 0.05, 0]} material={red}><boxGeometry args={[0.03, 0.02, 0.3]} /></mesh>
    </>
  );
};

const Plates: React.FC<{ b: Body; text: string }> = ({ b, text }) => {
  const map = plateTexture(text);
  const f = b.length / 2 + BEVEL;
  const r = -b.length / 2 - BEVEL;
  return (
    <>
      <mesh position={[f + 0.035, b.clear + 0.22, 0]} rotation-y={Math.PI / 2}>
        <planeGeometry args={[0.52, 0.12]} />
        <meshStandardMaterial map={map} roughness={0.45} metalness={0.1} />
      </mesh>
      <mesh position={[r - 0.012, b.deck - 0.42, 0]} rotation-y={-Math.PI / 2}>
        <planeGeometry args={[0.52, 0.12]} />
        <meshStandardMaterial map={map} roughness={0.45} metalness={0.1} />
      </mesh>
    </>
  );
};

// --------------------------------------------------------------------------------------------- wheels

type WheelTemplate = { wheel: THREE.Object3D; radius: number; out: number };
const templates = new WeakMap<THREE.Group, WheelTemplate | null>();
/** One of the model's wheels, at the origin: its axle along its own x, `out` the x its rim looks at. */
function wheelTemplate(scene: THREE.Group): WheelTemplate | null {
  if (templates.has(scene)) return templates.get(scene)!;
  scene.updateMatrixWorld(true);
  const w = scene.getObjectByName("WheelFrontL");
  let t: WheelTemplate | null = null;
  if (w) {
    const center = new THREE.Box3().setFromObject(scene).getCenter(new THREE.Vector3());
    const at = w.getWorldPosition(new THREE.Vector3());
    const axis = new THREE.Vector3(1, 0, 0).transformDirection(w.matrixWorld);
    const radius = new THREE.Box3().setFromObject(w, true).getSize(new THREE.Vector3()).y / 2;
    const wheel = w.clone(true);
    wheel.position.set(0, 0, 0);
    wheel.quaternion.identity();
    wheel.scale.set(1, 1, 1);
    t = { wheel, radius, out: Math.sign(axis.x) * Math.sign(at.x - center.x) || 1 };
  }
  templates.set(scene, t);
  return t;
}

const Wheels: React.FC<{ b: Body; scene: THREE.Group | null; travelled: number; steer: number; mats: Mats; rims?: string; caliper?: string }> = ({ b, scene, travelled, steer, mats, rims, caliper }) => {
  const t = scene ? wheelTemplate(scene) : null;
  const [xr, xf] = axles(b);
  // A touch larger than the drawn car's, near flush with the body side: real wheels fill their arches.
  const radius = b.wheel + 0.02;
  return (
    <>
      {[xr, xf].flatMap((x, axle) =>
        ([-1, 1] as const).map((k) => (
          <group key={`${axle}${k}`} position={[x, b.wheel, k * (b.width / 2 - 0.135)]} rotation-y={axle ? rad(steer) : 0}>
            {t ? <ModelWheel t={t} side={k} radius={radius} travelled={travelled} rims={rims} caliper={caliper} /> : <PlainWheel side={k} radius={radius} travelled={travelled} mats={mats} />}
          </group>
        )),
      )}
    </>
  );
};

/** The model's wheel on a built car: its axle across the car, the rim looking out, turning with the road. */
const ModelWheel: React.FC<{ t: WheelTemplate; side: 1 | -1; radius: number; travelled: number; rims?: string; caliper?: string }> = ({ t, side, radius, travelled, rims, caliper }) => {
  const rig = useMemo(() => {
    const w = t.wheel.clone(true);
    const own = new Map<THREE.Material, THREE.Material>();
    w.traverse((x) => {
      const mesh = x as THREE.Mesh;
      if (!mesh.isMesh) return;
      const swap = (mat: THREE.Material) => {
        const name = mat.name.toLowerCase();
        if (!((name === "rim2" && rims) || (name === "brake" && caliper))) return mat;
        let c = own.get(mat) as THREE.MeshStandardMaterial | undefined;
        if (!c) {
          c = (mat as THREE.MeshStandardMaterial).clone();
          c.color.set(name === "rim2" ? rims! : caliper!);
          own.set(mat, c);
        }
        return c;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
    });
    return { w, spin: w.children.filter((c) => !/pad/i.test(c.name)) };
  }, [t, rims, caliper]);
  // The rim's side (local x · out) turned to look along z · side.
  const s = t.out * side;
  // The car runs along +x: the top of a wheel goes forward, a negative turn about +z, which is local x · s.
  const turn = (-s * travelled) / radius;
  for (const c of rig.spin) c.rotation.x = turn;
  const k = radius / t.radius;
  return (
    <group rotation-y={s > 0 ? -Math.PI / 2 : Math.PI / 2} scale={k}>
      <primitive object={rig.w} />
    </group>
  );
};

/** A wheel without the model: tyre, a dark alloy rim with spokes. */
const PlainWheel: React.FC<{ side: 1 | -1; radius: number; travelled: number; mats: Mats }> = ({ side, radius, travelled, mats }) => {
  const spokes = 5;
  return (
    <group rotation-y={side > 0 ? 0 : Math.PI}>
      <mesh rotation-x={Math.PI / 2} material={mats.rubber} castShadow receiveShadow><cylinderGeometry args={[radius, radius, 0.25, 40]} /></mesh>
      <mesh position-z={0.11} material={mats.rubber}><torusGeometry args={[radius - 0.05, 0.05, 12, 40]} /></mesh>
      <group rotation-z={(side > 0 ? -1 : 1) * (travelled / radius)} position-z={0.1}>
        <mesh rotation-x={Math.PI / 2} material={mats.housing}><cylinderGeometry args={[radius * 0.68, radius * 0.68, 0.03, 36]} /></mesh>
        {Array.from({ length: spokes }, (_, i) => (
          <mesh key={i} rotation-z={(i / spokes) * Math.PI * 2} position={[0, 0, 0.02]} material={mats.chrome}><boxGeometry args={[radius * 0.14, radius * 1.3, 0.03]} /></mesh>
        ))}
        <mesh position-z={0.04} rotation-x={Math.PI / 2} material={mats.chrome}><cylinderGeometry args={[radius * 0.15, radius * 0.17, 0.03, 18]} /></mesh>
      </group>
    </group>
  );
};
