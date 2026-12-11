// The kit's "real" look: a sky image that lights and is reflected in everything, models made in a 3D
// program (cars, props), surfaces with photographed textures and a lawn of real blades. Used with
// `<World look="real">`.
import { useFrame, useThree } from "@react-three/fiber";
import React, { useEffect, useLayoutEffect, useMemo } from "react";
import { useRemotionEnvironment } from "remotion";
import * as THREE from "three";
import { copyMap } from "./maps";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
import { rnd, type Vec3 } from "./math";
import { at, useLoaded, type Place } from "./stage";
import { NO_INK } from "./pipeline";
import { partsAtRest, poseParts, type ModelPart, type PartRest } from "./modelParts";

export type { ModelPart } from "./modelParts";
import { GUST_GLSL } from "./wind";
import { useWorld } from "./World";
import { asset, hideTest, kitMedia, libraryIdOf } from "./library";

const url = (src: string) => (kitMedia(src));

/** Skies lit for a renderer (PMREM), by their picture: kept in the editor while that renderer lives. */
const litSkies = new WeakMap<THREE.WebGLRenderer, WeakMap<THREE.Texture, THREE.Texture>>();

const skies = new Map<string, Promise<THREE.Texture>>();
/** An HDR sky, read once: each world read and decoded it again. Marked as a picture from a file (World keeps those). */
function loadSky(src: string) {
  let p = skies.get(src);
  if (!p) {
    p = new HDRLoader().loadAsync(url(src)).then((t) => {
      t.userData.fromFile = true;
      return t;
    });
    p.catch(() => skies.delete(src));
    skies.set(src, p);
  }
  return p;
}

/** An HDR sky (`media/x.hdr`) as the light that fills shadows and what shiny things reflect. */
export const Environment: React.FC<{
  src: string;
  intensity?: number;
  /** Degrees the sky is turned. */
  turn?: number;
  /** Also shown as the sky. */
  background?: boolean;
  /** How bright the shown sky is. */
  backgroundIntensity?: number;
  /** Colour of the shown sky: 1 as photographed, more is a deeper blue. */
  saturation?: number;
  /** The shown sky darkens towards the top by this much: a photo's pale zenith made the deep blue of a poster. */
  deepen?: number;
  /** The world's own sky (`World` puts it when the scene has none): it gives way to any other. */
  fallback?: boolean;
}> = ({ src, intensity = 1, turn = 0, background = false, backgroundIntensity = 1, saturation = 1, deepen = 0, fallback = false }) => {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const { light } = useWorld();
  const hdr = useLoaded(src, () => loadSky(src));
  // In the editor every world shares one renderer (World): a sky is lit for it once and kept, not at every cut.
  const { isRendering } = useRemotionEnvironment();
  const keep = !isRendering;
  const env = useMemo(() => {
    if (!hdr) return null;
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    const kept = keep ? litSkies.get(gl)?.get(hdr) : undefined;
    if (kept) return kept;
    const pm = new THREE.PMREMGenerator(gl);
    const t = pm.fromEquirectangular(hdr).texture;
    pm.dispose();
    if (keep) {
      let skies = litSkies.get(gl);
      if (!skies) litSkies.set(gl, (skies = new WeakMap()));
      skies.set(hdr, t);
    }
    return t;
  }, [hdr, gl, keep]);
  useLayoutEffect(() => {
    if (fallback) return;
    scene.userData.ownSky = (scene.userData.ownSky ?? 0) + 1;
    return () => {
      scene.userData.ownSky -= 1;
    };
  }, [scene, fallback]);
  useLayoutEffect(() => {
    if (!env || (fallback && scene.userData.ownSky > 0)) return;
    scene.environment = env;
    // A day photo lights things only as much as the light plan is day: at night its light would turn everything blue-white.
    scene.environmentIntensity = intensity * (0.12 + 0.88 * light.photoSky);
    scene.environmentRotation.set(0, (turn * Math.PI) / 180, 0);
    scene.userData.photoSky = background;
    return () => {
      scene.environment = null;
      scene.userData.photoSky = false;
    };
  }, [env, scene, intensity, turn, background, light.photoSky]);
  useEffect(() => () => {
    if (!keep) env?.dispose();
  }, [env, keep]);
  return background && hdr ? <PhotoSky map={hdr} intensity={backgroundIntensity} saturation={saturation} deepen={deepen} turn={turn} fallback={fallback} /> : null;
};

const PHOTO_SKY_FRAG = /* glsl */ `
varying vec3 vDir;
uniform sampler2D map;
uniform float intensity;
uniform float saturation;
uniform float deepen;
uniform float turn;
uniform float shown;
uniform vec3 tint;
void main() {
  vec3 d = normalize(vDir);
  float lon = atan(d.z, d.x) + turn;
  vec2 uv = vec2(fract(lon / 6.2831853 + 0.5), asin(clamp(d.y, -1.0, 1.0)) / 3.1415927 + 0.5);
  vec3 c = texture2D(map, uv).rgb * intensity;
  float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = max(mix(vec3(y), c, saturation), 0.0);
  // Only the blue darkens: clouds keep their white.
  float blue = smoothstep(0.02, 0.18, c.b - max(c.r, c.g) * 0.85);
  c *= 1.0 - deepen * blue * smoothstep(0.05, 0.75, d.y);
  // Fading towards evening it takes the colour of the light, and lets the painted sky through.
  c *= mix(tint, vec3(1.0), shown);
  gl_FragColor = vec4(c, shown);
}`;

const PhotoSky: React.FC<{ map: THREE.Texture; intensity: number; saturation: number; deepen: number; turn: number; fallback?: boolean }> = ({ map, intensity, saturation, deepen, turn, fallback }) => {
  const { camera } = useWorld();
  const scene = useThree((s) => s.scene);
  const mesh = React.useRef<THREE.Mesh>(null);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: "varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: PHOTO_SKY_FRAG,
        side: THREE.BackSide,
        depthWrite: false,
        transparent: true,
        fog: false,
        uniforms: { map: { value: map }, intensity: { value: intensity }, saturation: { value: saturation }, deepen: { value: deepen }, turn: { value: (turn * Math.PI) / 180 }, shown: { value: 1 }, tint: { value: new THREE.Color() } },
      }),
    [map, intensity, saturation, deepen, turn],
  );
  useEffect(() => () => material.dispose(), [material]);
  const { light } = useWorld();
  useFrame(() => {
    material.uniforms.shown.value = light.photoSky;
    material.uniforms.tint.value.set(light.horizon);
    if (mesh.current) mesh.current.visible = light.photoSky > 0.001 && !(fallback && scene.userData.ownSky > 0);
  }, -9);
  const shown = light.photoSky > 0.001;
  return (
    <mesh ref={mesh} visible={shown} material={material} layers={NO_INK} renderOrder={-99} position={camera.pos as [number, number, number]} frustumCulled={false}>
      <sphereGeometry args={[600, 64, 32]} />
    </mesh>
  );
};

const models = new Map<string, Promise<THREE.Group>>();
/** A model, its logos taken out, and from the library without the parts its card hides. */
function loadModel(src: string) {
  let p = models.get(src);
  if (!p) {
    const at = url(src);
    const id = libraryIdOf(at);
    const card: Promise<{ hide?: string[] }> = id
      ? fetch(asset(id, "asset.json"))
          .then((r) => (r.ok ? r.json() : {}))
          .then((c: { checks?: { logos?: { hide?: string[] } } }) => ({ hide: c.checks?.logos?.hide }))
          .catch(() => ({}))
      : Promise.resolve({});
    p = Promise.all([new GLTFLoader().loadAsync(at), card]).then(([g, c]) => withoutLogos(g.scene, c.hide ?? []));
    models.set(src, p);
  }
  return p;
}

/**
 * What every model loses before it is drawn: the parts its card hides, logos lit through emissive maps
 * (lamps and screens keep theirs), the relief of a tyre's sidewall, the picture of a plate.
 */
function withoutLogos(scene: THREE.Group, hide: readonly string[]) {
  const hidden = hideTest(hide);
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    const mats = (mesh.isMesh ? (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) : []) as THREE.MeshStandardMaterial[];
    if (hide.length && (hidden(o.name) || mats.some((m) => hidden(m.name)))) o.visible = false;
    for (const m of mats) {
      if (m.emissiveMap && !/light|lamp|bulb|emissi|led|glow|screen|display|neon/i.test(m.name)) {
        m.emissiveMap = null;
        m.emissive?.set("#000000");
      }
      if (/tireside|tyreside/i.test(m.name)) {
        m.map = null;
        m.normalMap = null;
      }
      if (/^licen[cs]e|number_?plate/i.test(m.name)) m.map = null;
    }
  });
  return scene;
}

export type ModelProps = Place & {
  /** A glTF binary in the project: `media/car.glb`. */
  src: string;
  /** Metres it measures along its longest side; it stands on the ground, centred. */
  length?: number;
  /** Degrees the model is turned inside, so its front looks at +z. */
  front?: number;
  /** Colour for the materials whose name has this word (`paint`): repaints a car. */
  recolor?: { match: string; color: string };
  /** The soft dark under it where no sky reaches (default true). */
  contact?: boolean;
  /**
   * Materials (by a word of their name) whose picture is replaced: a model's real logos become the
   * story's own. `draw` paints the new picture; without it the material is left a plain colour.
   */
  replace?: readonly { match: string; color?: string; draw?: (c: CanvasRenderingContext2D, w: number, h: number) => void; size?: readonly [number, number] }[];
  /**
   * Pieces of the model moved on their own, by the name of their node (exact, or a word of it): a chess piece swept off
   * the board, a door, a wheel. `move` is metres in the model's place (as `position`), `turn` degrees round the
   * upright through the piece, `tilt` degrees forward (x) and sideways (z), `hide` takes it away. Say them every frame
   * from the scene's own frame: a piece left out goes back to where the model has it. A piece inside a moved piece
   * goes with it. A wrong name throws with the names the model has.
   */
  parts?: Record<string, ModelPart>;
};

/** A model made in a 3D program, with its own materials, casting and taking shadows. */
export const Model: React.FC<ModelProps> = ({ src, length, front = 0, recolor, contact = true, replace, parts, ...place }) => {
  const original = useLoaded(src, () => loadModel(src));
  const model = useMemo(() => {
    if (!original) return null;
    const m = original.clone(true);
    m.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (recolor) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        mesh.material = mats.map((mat) => {
          if (!mat.name.toLowerCase().includes(recolor.match.toLowerCase())) return mat;
          const c = (mat as THREE.MeshPhysicalMaterial).clone();
          c.color.set(recolor.color);
          return c;
        }) as unknown as THREE.Material;
        if (mats.length === 1) mesh.material = (mesh.material as unknown as THREE.Material[])[0];
      }
      if (replace?.length) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const swapped = mats.map((mat) => {
          const r = replace.find((x) => mat.name.toLowerCase().includes(x.match.toLowerCase()));
          if (!r) return mat;
          const c = (mat as THREE.MeshStandardMaterial).clone();
          c.normalMap = null;
          c.map = r.draw ? drawnTexture(r.draw, r.size ?? [512, 256]) : null;
          c.color.set(r.color ?? "#ffffff");
          return c;
        });
        mesh.material = mats.length === 1 ? swapped[0] : swapped;
      }
    });
    m.rotation.y = (front * Math.PI) / 180;
    m.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(m);
    const size = box.getSize(new THREE.Vector3());
    const k = length ? length / Math.max(size.x, size.z) : 1;

    const holder = new THREE.Group();
    holder.add(m);
    m.position.set(-(box.min.x + size.x / 2), -box.min.y, -(box.min.z + size.z / 2));
    holder.scale.setScalar(k);
    holder.userData.foot = [size.x * k, size.z * k];
    holder.userData.parts = partsAtRest(holder);
    return holder;
  }, [original, length, front, recolor?.match, recolor?.color, replace]);
  // Every frame draws from here, so the parts are set during the render, as the frame says.
  if (model && (parts || (model.userData.posed as boolean | undefined))) {
    poseParts(model.userData.parts as Map<string, PartRest>, parts);
    model.userData.posed = Boolean(parts);
  }
  return model ? (
    <group {...at(place)}>
      <primitive object={model} />
      {contact ? <ContactBlob size={model.userData.foot as [number, number]} /> : null}
    </group>
  ) : null;
};

function drawnTexture(draw: (c: CanvasRenderingContext2D, w: number, h: number) => void, [w, h]: readonly [number, number]) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d")!, w, h);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false;
  t.anisotropy = 8;
  return t;
}

let blob: THREE.CanvasTexture | null = null;
function blobTexture() {
  if (blob) return blob;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(64, 64, 6, 64, 64, 64);
  r.addColorStop(0, "rgba(0,0,0,1)");
  r.addColorStop(0.6, "rgba(0,0,0,0.75)");
  r.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  blob = new THREE.CanvasTexture(c);
  return blob;
}

/** Ambient occlusion on the ground under a model: plants it there. */
const ContactBlob: React.FC<{ size: [number, number] }> = ({ size }) => (
  <mesh rotation-x={-Math.PI / 2} position-y={0.03} renderOrder={2}>
    <planeGeometry args={[size[0] * 1.08, size[1] * 1.08]} />
    <meshBasicMaterial map={blobTexture()} color="#000000" transparent opacity={0.7} depthWrite={false} polygonOffset polygonOffsetFactor={-4} polygonOffsetUnits={-4} />
  </mesh>
);

const textures = new Map<string, Promise<THREE.Texture>>();
export function loadTexture(src: string, color: boolean) {
  const key = `${src}|${color}`;
  let p = textures.get(key);
  if (!p) {
    p = new THREE.TextureLoader().loadAsync(url(src)).then((t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 16;
      if (color) t.colorSpace = THREE.SRGBColorSpace;
      return t;
    });
    textures.set(key, p);
  }
  return p;
}

export type SurfaceMaps = { color: string; normal?: string; rough?: string };

/** A flat surface with photographed maps: [width, length] metres, `tile` metres per copy. Runs along z. */
export const Surface: React.FC<Place & { size: readonly [number, number]; maps: SurfaceMaps; tile?: number; tint?: string; roughness?: number; y?: number }> = ({
  size, maps, tile = 4, tint = "#ffffff", roughness = 1, y = 0.01, ...place
}) => {
  const loaded = useLoaded(`surface ${maps.color}`, () =>
    Promise.all([loadTexture(maps.color, true), maps.normal ? loadTexture(maps.normal, false) : null, maps.rough ? loadTexture(maps.rough, false) : null]),
  );
  const material = useMemo(() => {
    if (!loaded) return null;
    const [c, n, r] = loaded.map((t) => {
      if (!t) return null;
      return copyMap(t, (u) => u.repeat.set(size[0] / tile, size[1] / tile));
    });
    return new THREE.MeshStandardMaterial({ map: c, normalMap: n, roughnessMap: r, roughness, color: tint, metalness: 0 });
  }, [loaded, size[0], size[1], tile, tint, roughness]);
  useEffect(() => () => material?.dispose(), [material]);
  return material ? (
    <group {...at(place)}>
      <mesh rotation-x={-Math.PI / 2} position-y={y} receiveShadow material={material}>
        <planeGeometry args={[size[0], size[1]]} />
      </mesh>
    </group>
  ) : null;
};

const BLADE = (() => {
  // A blade: three segments, narrowing to a point, bent a little forward.
  const g = new THREE.BufferGeometry();
  const pts: number[] = [];
  const idx: number[] = [];
  const rows = 4;
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const w = 0.5 * (1 - t) ** 0.8;
    pts.push(-w, t, 0.25 * t * t, w, t, 0.25 * t * t);
  }
  for (let i = 0; i < rows; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
})();

/** A lawn of real blades: dense near the camera, swaying with the world's wind. [width, depth] metres. */
export const Lawn: React.FC<Place & { size?: readonly [number, number]; density?: number; height?: number; color?: string; seed?: number }> = ({
  size = [12, 10], density = 2200, height = 0.12, color = "#4f8f2c", seed = 1, ...place
}) => {
  const { frame, wind } = useWorld();
  const count = Math.round(size[0] * size[1] * density);
  const { mesh, material } = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ color: "#ffffff", vertexColors: false, roughness: 0.72, side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.windTime = { value: 0 };
      sh.uniforms.windStrength = { value: 0 };
      sh.uniforms.windDir = { value: new THREE.Vector2(1, 0) };
      m.userData.shader = sh;
      sh.vertexShader = sh.vertexShader
        .replace("void main() {", `${GUST_GLSL}\nvarying float vUp;\nvoid main() {`)
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          vUp = position.y;
          vec4 gw = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          vec2 gs = windAt(gw.xz, gw.x * 3.1 + gw.z * 1.7);
          transformed.x += (gs.x * 0.9 + gs.y * 0.3) * position.y * position.y;`,
        );
      sh.fragmentShader = sh.fragmentShader
        .replace("void main() {", "varying float vUp;\nvoid main() {")
        // Dark at the roots, lit at the tips: what makes a lawn read as depth and not as a flat green.
        .replace("#include <color_fragment>", "#include <color_fragment>\n diffuseColor.rgb *= mix(0.32, 1.15, smoothstep(0.0, 1.0, vUp));");
    };
    m.customProgramCacheKey = () => "nyxs-lawn";
    const inst = new THREE.InstancedMesh(BLADE, m, count);
    const base = new THREE.Color(color);
    const c = new THREE.Color();
    const mat = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    for (let i = 0; i < count; i++) {
      const x = (rnd("lx", seed, i) - 0.5) * size[0];
      const z = (rnd("lz", seed, i) - 0.5) * size[1];
      const h = height * (0.6 + 0.8 * rnd("lh", seed, i));
      const w = 0.012 + 0.01 * rnd("lw", seed, i);
      q.setFromEuler(new THREE.Euler(0.25 * (rnd("lt", seed, i) - 0.5), rnd("ly", seed, i) * Math.PI * 2, 0));
      mat.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(w, h, w * 4));
      inst.setMatrixAt(i, mat);
      c.copy(base).offsetHSL(0.03 * (rnd("lc", seed, i) - 0.5), 0.1 * (rnd("ls", seed, i) - 0.5), 0.12 * (rnd("ll", seed, i) - 0.5));
      inst.setColorAt(i, c);
    }
    inst.receiveShadow = true;
    inst.frustumCulled = false;
    return { mesh: inst, material: m };
  }, [count, size[0], size[1], height, color, seed]);
  useEffect(() => () => { mesh.dispose(); material.dispose(); }, [mesh, material]);
  useFrame(() => {
    const sh = material.userData.shader as { uniforms: Record<string, { value: unknown }> } | undefined;
    if (!sh) return;
    sh.uniforms.windTime.value = frame / 30;
    sh.uniforms.windStrength.value = wind.strength;
    (sh.uniforms.windDir.value as THREE.Vector2).set(wind.dir[0], wind.dir[1]);
  }, -5);
  return (
    <group {...at(place)}>
      <primitive object={mesh} />
    </group>
  );
};

export type { Vec3 };
