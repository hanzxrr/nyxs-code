import { useFrame, useThree, type GLProps } from "@react-three/fiber";
import { ThreeCanvas } from "@remotion/three";
import React, { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AbsoluteFill, Internals, cancelRender, useCurrentFrame, useRemotionEnvironment, useVideoConfig } from "remotion";
import * as THREE from "three";
import { newSetShadow, type SetShadow } from "./card";
import { cameraAt, type CameraKey, type CameraState, type Shake } from "./camera";
import { lightAt, sunDirection, type Light, type LightPlan } from "./light";
import { clamp, rad, type Vec3 } from "./math";
import { NO_INK, Pipeline, type InkOptions } from "./pipeline";
import { flashAt, flashed, type Strike } from "./lightning";
import { Bolts } from "./storm";
import { BREEZE, windOf, type Wind, type WindPlan } from "./wind";
import { asset, DEFAULT_SKY } from "./library";
import { Environment } from "./realism";

export type WorldState = { frame: number; light: Light; sun: Vec3; camera: CameraState; wind: Wind; /** 0..1 the light of a lightning. */ flash: number };
type WorldInside = WorldState & { setShadow: SetShadow; characterShadows: CharacterShadows; look: WorldLook };
/** "toon": painted, with ink (default). "real": physical materials lit by the sky, no ink on the set. */
export type WorldLook = "toon" | "real";
/** "everything": characters also shade each other. */
export type CharacterShadows = boolean | "everything";

const WorldContext = createContext<WorldInside | null>(null);

/** The moment being drawn: frame (relative to the clip), light, sun direction and camera. */
export function useWorld(): WorldState {
  const w = useContext(WorldContext);
  if (!w) throw new Error("This piece of the 3D kit has to be inside <World>.");
  return w;
}

/** Same, with what only the kit's own pieces need. */
export function useWorldInside(): WorldInside {
  return useWorld() as WorldInside;
}

/** The world's look, or "real" outside a world. */
export function useWorldLook(): WorldLook {
  return (useContext(WorldContext) as WorldInside | null)?.look ?? "real";
}

export type WorldProps = {
  /** Framings over time. */
  camera: readonly CameraKey[];
  /** A preset, a custom look, or keys over time. */
  light?: LightPlan;
  shakes?: readonly Shake[];
  /** 0 still (indoors), 0.3 a breeze (default), 1 strong, 2 a storm; or keys over time. Moves plants, grass and hair. */
  wind?: WindPlan;
  /** Degrees it goes to: 0 to +x (default), 90 away from the usual camera, 180 to -x. */
  windTo?: number;
  /** Lightning: `[{ at, x?, distance?, strength?, bolt? }]`. Put a thunder sound 8 to 30 frames later. */
  lightning?: readonly Strike[];
  ink?: InkOptions;
  /** Metres around the subject that get sharp shadows (default 22). */
  shadowRange?: number;
  /** Long shadows of characters on the set (default true). */
  characterShadows?: CharacterShadows;
  /** "real" draws the set with physical materials lit by the sky and no ink; characters keep theirs. */
  look?: WorldLook;
  children?: React.ReactNode;
};

/**
 * A 3D world that fills the clip: sky, sun, shadows, fog, ink lines, lens blur and grade. Everything
 * inside is a pure function of the frame.
 */
export const World: React.FC<WorldProps> = (props) => {
  const { width, height } = useVideoConfig();
  const { isRendering } = useRemotionEnvironment();
  // A render asks for its scale through the pixel ratio: a proxy at 0.2 draws five times fewer px a side.
  const [preview, setPreview] = useState(lastPreviewDpr);
  const dpr = isRendering ? clamp(window.devicePixelRatio || 1, 0.2, 2) : preview;
  // In the editor the canvas on the page only shows what the shared renderer drew (`previewRenderer`).
  const screen = useRef<HTMLCanvasElement | null>(null);
  const gl = useMemo<GLProps>(
    () =>
      isRendering
        ? { ...GL_OPTIONS }
        : ({ canvas }: { canvas: unknown }) => {
            if (canvas instanceof HTMLCanvasElement) {
              canvas.style.width = canvas.style.height = "100%";
              screen.current = canvas;
            }
            return previewRenderer();
          },
    [isRendering],
  );
  const cover = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const frame = useCurrentFrame();
  const premounting = useContext(Internals.SequenceContext)?.premounting ?? false;
  // Says the frame on screen isn't drawn yet: the smooth preview stays over the scene until it is
  // (engine/scenePreviewClip.tsx).
  useLayoutEffect(() => {
    if (isRendering || !root.current) return;
    if (premounting) delete root.current.dataset.nyxsDrawing;
    else root.current.dataset.nyxsDrawing = String(frame);
  }, [frame, premounting, isRendering]);
  const drawn = useRef<Redraw | null>(null);
  useLayoutEffect(() => {
    if (isRendering) return;
    const last = leaving;
    if (last?.width === width && last.height === height) cover.current?.replaceChildren(last.picture);
    leaving = null;
    return () => {
      const picture = drawn.current?.();
      if (!picture) return;
      const mine = { picture, width, height };
      leaving = mine;
      const forget = (paints: number) => {
        if (leaving !== mine) return;
        if (paints > 0) requestAnimationFrame(() => forget(paints - 1));
        else leaving = null;
      };
      forget(30);
    };
  }, []);
  const onDrawn = useMemo(() => (redraw: Redraw, at: number) => {
    drawn.current = redraw;
    cover.current?.replaceChildren();
    if (root.current?.dataset.nyxsDrawing === String(at)) delete root.current.dataset.nyxsDrawing;
  }, []);
  return (
    <AbsoluteFill ref={root}>
      <ThreeCanvas
        width={width}
        height={height}
        dpr={dpr}
        flat
        shadows={{ type: THREE.PCFShadowMap }}
        // Paused, the preview draws nothing: only a new frame asks for a picture.
        frameloop="demand"
        gl={gl}
        camera={{ fov: 34, near: 0.15, far: 900 }}
      >
        <WorldContents {...props} onPreviewDpr={setPreview} onDrawn={onDrawn} screen={screen} />
      </ThreeCanvas>
      {isRendering ? null : <AbsoluteFill ref={cover} style={{ pointerEvents: "none" }} />}
    </AbsoluteFill>
  );
};

const WorldContents: React.FC<WorldProps & InPreview> = ({ onPreviewDpr, onDrawn, screen, camera: keys, light: plan = "day", shakes, wind = BREEZE, windTo = 0, lightning, ink, shadowRange = 22, characterShadows = true, look = "real", children }) => {
  const frame = useCurrentFrame();
  const setShadow = useMemo(newSetShadow, []);
  const state = useMemo<WorldInside>(() => {
    const flash = flashAt(lightning, frame);
    const light = flashed(lightAt(plan, frame), flash);
    return { frame, flash, light, sun: sunDirection(light), camera: cameraAt(keys, frame, shakes), wind: windOf(wind, windTo, frame), setShadow, characterShadows, look };
  }, [frame, plan, keys, shakes, wind, windTo, lightning, setShadow, characterShadows, look]);
  return (
    <WorldContext.Provider value={state}>
      <Rig />
      <Sky />
      <Sun range={shadowRange} />
      {lightning?.length ? <Bolts strikes={lightning} cameraOf={(f) => cameraAt(keys, f, shakes)} /> : null}
      {children}
      {look === "real" ? <Environment src={asset(DEFAULT_SKY.id, DEFAULT_SKY.file)} intensity={0.8} background backgroundIntensity={1} saturation={1.5} deepen={0.4} fallback /> : null}
      <Draw ink={look === "real" ? { width: 0, ...ink } : ink} onPreviewDpr={onPreviewDpr} onDrawn={onDrawn} screen={screen} />
    </WorldContext.Provider>
  );
};

/** Puts the camera in place before anything else reads it (drawn characters turn towards it). */
const Rig: React.FC = () => {
  const { camera: shot } = useWorld();
  useFrame(({ camera }) => {
    const cam = camera as THREE.PerspectiveCamera;
    cam.position.set(...(shot.pos as [number, number, number]));
    cam.up.set(0, 1, 0);
    cam.lookAt(...(shot.look as [number, number, number]));
    cam.rotateZ(rad(shot.roll));
    if (cam.fov !== shot.fov) {
      cam.fov = shot.fov;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();
  }, -10);
  return null;
};

const SKY_FRAG = /* glsl */ `
varying vec3 vDir;
uniform vec3 top;
uniform vec3 mid;
uniform vec3 horizon;
uniform vec3 disc;
uniform vec3 sun;
uniform float discSize;
uniform float stars;
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
void main() {
  vec3 d = normalize(vDir);
  float e = d.y;
  vec3 c = mix(horizon, mid, smoothstep(0.0, 0.2, e));
  c = mix(c, top, smoothstep(0.12, 0.62, e));
  float cosR = cos(radians(discSize));
  float s = dot(d, sun);
  if (discSize > 0.05) {
    c = mix(c, mix(c, disc, 0.75), smoothstep(cosR - 0.028 * discSize, 1.0, s) * 0.45);
    c = mix(c, disc * 1.5, smoothstep(cosR, cosR + 0.0004, s));
  }
  if (stars > 0.01) {
    vec3 g = d * 90.0;
    vec3 id = floor(g);
    float h = hash(id);
    float near = length(fract(g) - 0.5 - (vec3(hash(id + 1.3), hash(id + 2.7), hash(id + 4.1)) - 0.5) * 0.5);
    c += vec3(0.95, 0.97, 1.0) * step(0.965, h) * smoothstep(0.17, 0.05, near) * stars * smoothstep(0.02, 0.25, e) * (0.5 + 0.8 * hash(id + 9.0));
  }
  gl_FragColor = vec4(c, 1.0);
}`;

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const Sky: React.FC = () => {
  const { light, sun, camera } = useWorld();
  const scene = useThree((st) => st.scene);
  const mesh = useRef<THREE.Mesh>(null);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, horizon: { value: new THREE.Color() },
          disc: { value: new THREE.Color() }, sun: { value: new THREE.Vector3() }, discSize: { value: 1 }, stars: { value: 0 },
        },
      }),
    [],
  );
  useEffect(() => () => material.dispose(), [material]);
  useFrame(() => {
    const un = material.uniforms;
    un.top.value.set(light.skyTop);
    un.mid.value.set(light.skyMid);
    un.horizon.value.set(light.horizon);
    un.disc.value.set(light.disc);
    un.sun.value.set(...(sun as [number, number, number]));
    un.discSize.value = light.discSize;
    un.stars.value = light.stars;
    // A photographed sky (`Environment background`) covers the painted one by as much as the light lets it: all of it
    // by day, none at night, where the painted stars and moon show.
    if (mesh.current) mesh.current.visible = !scene.background && !(scene.userData.photoSky && light.photoSky >= 0.999);
  }, -9);
  return (
    <mesh ref={mesh} material={material} layers={NO_INK} renderOrder={-100} position={camera.pos as [number, number, number]} frustumCulled={false}>
      <sphereGeometry args={[600, 48, 32]} />
    </mesh>
  );
};

const SHADOW_MAP = 4096;
const SHADOW_STEPS = [7, 10, 14, 19, 26, 36];

const Sun: React.FC<{ range: number }> = ({ range }) => {
  const { light, sun, camera, setShadow } = useWorldInside();
  const dir = useRef<THREE.DirectionalLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const fog = useMemo(() => new THREE.Fog("#ffffff", 10, 100), []);
  const scene = useThree((s) => s.scene);
  const target = useMemo(() => new THREE.Object3D(), []);
  useLayoutEffect(() => {
    scene.fog = fog;
    scene.add(target);
    return () => {
      scene.fog = null;
      scene.remove(target);
    };
  }, [scene, fog, target]);
  useFrame(() => {
    const l = dir.current;
    if (!l || !hemi.current) return;
    fog.color.set(light.horizon);
    fog.near = light.fogNear;
    fog.far = light.fogFar;
    hemi.current.color.set(light.ambientSky);
    hemi.current.groundColor.set(light.ambientGround);
    hemi.current.intensity = light.ambientIntensity;
    l.color.set(light.sunColor);
    l.intensity = light.sunIntensity;
    // Low suns are lifted for the shadow only a little: shadows of 60 m would leave the map.
    const s = new THREE.Vector3(...(sun as [number, number, number]));
    const c = l.shadow.camera;
    // A close shot only needs the shadows around it: fewer metres on the same map, finer edges. In
    // steps, or the edges would crawl while the camera moves.
    const away = Math.hypot(camera.pos[0] - camera.look[0], camera.pos[1] - camera.look[1], camera.pos[2] - camera.look[2]);
    const reach = Math.min(range, SHADOW_STEPS.find((r) => r >= away + 3) ?? range);
    if (c.right !== reach) {
      c.left = c.bottom = -reach;
      c.right = c.top = reach;
      c.near = 1;
      c.far = 220;
      c.updateProjectionMatrix();
    }
    // The map moves in whole texels, so edges don't crawl while the camera travels.
    const look = new THREE.Vector3(...(camera.look as [number, number, number]));
    const view = new THREE.Matrix4().lookAt(s, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
    const inv = view.clone().invert();
    const step = (2 * reach) / SHADOW_MAP;
    look.applyMatrix4(inv);
    look.x = Math.round(look.x / step) * step;
    look.y = Math.round(look.y / step) * step;
    look.applyMatrix4(view);
    target.position.copy(look);
    target.updateMatrixWorld();
    l.position.copy(look).addScaledVector(s, 110);
    l.target = target;
    l.updateMatrixWorld();
    const set = setShadow.camera;
    set.left = set.bottom = -reach;
    set.right = set.top = reach;
    set.updateProjectionMatrix();
    set.position.copy(l.position);
    set.lookAt(look);
    set.updateMatrixWorld();
    setShadow.matrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(set.projectionMatrix).multiply(set.matrixWorldInverse);
  }, -8);
  return (
    <>
      <hemisphereLight ref={hemi} />
      <directionalLight
        ref={dir}
        castShadow
        shadow-mapSize-width={SHADOW_MAP}
        shadow-mapSize-height={SHADOW_MAP}
        shadow-radius={1.6}
        shadow-bias={-0.00005}
        shadow-normalBias={0.005}
      />
    </>
  );
};

const Draw: React.FC<{ ink?: InkOptions } & InPreview> = ({ ink, onPreviewDpr, onDrawn, screen }) => {
  const { light, camera: shot, frame, setShadow } = useWorldInside();
  const { isRendering } = useRemotionEnvironment();
  // Premounted (hidden, a second or two before its cut) a world only gets ready; on screen it always draws.
  const premounting = useContext(Internals.SequenceContext)?.premounting ?? false;
  const pipeline = useMemo(() => new Pipeline(isRendering, isRendering && plainDraw()), [isRendering]);
  useEffect(() => () => pipeline.dispose(), [pipeline]);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => invalidate());
  const canvas = useThree((s) => s.gl.domElement);
  useEffect(() => {
    if (!isRendering) return;
    // Without this the rest of the frames would come out empty, and the render would end as if it were fine.
    const lost = () => cancelRender(new Error("The WebGL context was lost."));
    canvas.addEventListener("webglcontextlost", lost);
    return () => canvas.removeEventListener("webglcontextlost", lost);
  }, [canvas, isRendering]);
  // In the editor the first frame waits until the card has built the programs, so playback doesn't stand still
  // while it does; meanwhile the last picture of the world before stays. A render draws at once, as before.
  const warm = useRef<"cold" | "warming" | "warm">(isRendering ? "warm" : "cold");
  const drewHidden = useRef(false);
  useFrame((s) => {
    const shown = screen.current;
    // Under the smooth preview (engine/scenePreviewClip.tsx): it renders again when the scene moves on.
    if (!isRendering && shown?.closest("[data-nyxs-still]")) return;
    if (!isRendering && shown) fitPreview(s, shown, onPreviewDpr);
    if (warm.current !== "warm") {
      if (warm.current === "cold") {
        warm.current = "warming";
        pipeline.warm(s.gl, s.scene, s.camera).then(() => {
          warm.current = "warm";
          invalidate();
        });
      }
      // On screen, a picture now (the card builds what it still lacks: a short stop) beats a black shot until the
      // warm-up ends: a cut whose world wasn't ready stayed black for its whole 4 s (agloe, 2026-12-09).
      if (premounting) return;
    }
    // Hidden before its cut, one picture is enough (it shows the moment the cut comes); drawing it at every frame
    // of the shot still on screen doubled the card's work.
    if (premounting && drewHidden.current) return;
    drewHidden.current = premounting;
    const draw = () => pipeline.render(s.gl, s.scene, s.camera as THREE.PerspectiveCamera, shot, light, ink ?? {}, setShadow);
    try {
      draw();
      if (!isRendering && shown) {
        showOn(shown, s.gl.domElement);
        onDrawn(() => copyOf(shown), frame);
      }
    } catch (e) {
      if (isRendering) cancelRender(e instanceof Error ? e : new Error(String(e)));
      throw e;
    }
  }, 1);
  void frame;
  return null;
};

/** Set by nyxs/graphics.mjs when the card couldn't draw the fine picture. */
const plainDraw = () => Boolean((globalThis as { process?: { env?: Record<string, string> } }).process?.env?.NYXS_PLAIN_DRAW);

type InPreview = {
  onPreviewDpr: (dpr: number) => void;
  onDrawn: (redraw: Redraw, frame: number) => void;
  /** The canvas on the page, in the editor: what the shared renderer drew is copied there. */
  screen: React.RefObject<HTMLCanvasElement | null>;
};

/** A copy of the last picture. */
type Redraw = () => HTMLCanvasElement | null;

const GL_OPTIONS = { antialias: false, alpha: false, stencil: false, depth: false, powerPreference: "high-performance" } as const;

let shared: THREE.WebGLRenderer | null = null;

/**
 * The editor's one renderer, for every world. A WebGL context shares nothing with another, so a world with its own
 * built every program, sent every texture and lit its sky again at each cut, and the card stood still for seconds
 * (agloe: 124 programs and 20 Mpx of textures a shot). With one context what the shot before built is still there.
 * It draws on a canvas off the page; each world copies its picture to its own. R3F frees a world's renderer when it
 * goes: this one ignores it. A render keeps a renderer per world, as before.
 */
function previewRenderer(): THREE.WebGLRenderer {
  if (shared && !shared.getContext().isContextLost()) return shared;
  keepPicturesInEditor();
  const canvas = document.createElement("canvas");
  const gl = new THREE.WebGLRenderer({ ...GL_OPTIONS, canvas });
  // Reading a program's log right after linking it waits for the card, one program at a time: the warm-up's
  // programs couldn't build side by side (838 ms of 4 s at a cut). A render still checks them.
  gl.debug.checkShaderErrors = false;
  gl.dispose = () => {};
  gl.forceContextLoss = () => {};
  canvas.addEventListener("webglcontextlost", () => {
    if (shared === gl) shared = null;
  });
  shared = gl;
  return gl;
}

let keeping = false;

/**
 * In the editor a picture from a file (a photo texture, a model's maps, a sky: the kit loads each once and keeps it)
 * stays on the card when the world that drew it goes. R3F frees a material's textures with it, and the next shot sent
 * the same 20 Mpx again (agloe: 33 freed and sent back at each cut). Textures drawn on a canvas are freed as before.
 */
function keepPicturesInEditor() {
  if (keeping) return;
  keeping = true;
  const free = THREE.Texture.prototype.dispose;
  THREE.Texture.prototype.dispose = function (this: THREE.Texture) {
    const picture = this.source?.data as unknown;
    const fromFile =
      this.userData?.fromFile === true ||
      (typeof HTMLImageElement !== "undefined" && picture instanceof HTMLImageElement) ||
      (typeof ImageBitmap !== "undefined" && picture instanceof ImageBitmap);
    if (!fromFile) free.call(this);
  };
}

/** Copies what the shared renderer has just drawn to a world's canvas: in the same task, before the card clears it. */
function showOn(screen: HTMLCanvasElement, drawn: HTMLCanvasElement) {
  if (screen.width !== drawn.width || screen.height !== drawn.height) {
    screen.width = drawn.width;
    screen.height = drawn.height;
  }
  screen.getContext("2d", { alpha: false })?.drawImage(drawn, 0, 0);
}

function copyOf(screen: HTMLCanvasElement) {
  if (!screen.width || !screen.height) return null;
  const copy = document.createElement("canvas");
  copy.width = screen.width;
  copy.height = screen.height;
  copy.style.cssText = "width:100%;height:100%";
  copy.getContext("2d")?.drawImage(screen, 0, 0);
  return copy;
}

/**
 * The last picture of the <World> that has just gone. In the editor, the one that takes its place shows
 * it until its own first frame, or every cut would flash the background. Kept for a few paints, and not
 * only for one commit: at the end, the player leaves the last shot one frame before it goes back to the
 * first.
 */
let leaving: { picture: HTMLCanvasElement; width: number; height: number } | null = null;

/** Where the next shot's canvas starts, so a cut doesn't resize it. */
let lastPreviewDpr = 1;

/**
 * In the editor the picture is usually shown small: drawing it at its real size on screen keeps
 * playback smooth. The canvas's `dpr` prop has to follow: <Canvas> applies it again on every frame,
 * and each change of size empties the canvas, so playback showed nothing.
 */
function fitPreview(s: { viewport: { dpr: number }; setDpr: (dpr: number) => void; size: { width: number } }, screen: HTMLCanvasElement, onPreviewDpr: (dpr: number) => void) {
  const shown = screen.getBoundingClientRect().width;
  if (!shown) return;
  const want = clamp(Math.ceil((shown / s.size.width) * (window.devicePixelRatio || 1) * 8) / 8, 0.375, 1);
  if (Math.abs(want - s.viewport.dpr) <= 0.1) return;
  lastPreviewDpr = want;
  onPreviewDpr(want);
  s.setDpr(want);
}
