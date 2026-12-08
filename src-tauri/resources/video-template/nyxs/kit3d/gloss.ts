// Shiny surfaces in the kit's cel paint: car paint, glass, chrome, wet asphalt. Two tones of light as
// `Toon`, then the sky of the scene's own light reflected with a sharp horizon line, and a hard spot of
// sun that goes out in shadow. No environment map: the reflection is the same gradient the sky is
// drawn with, so a sunset car shows a sunset and the toy look holds in every light.
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { Light } from "./light";
import { mixHex } from "./light";
import { toonRamp } from "./stage";
import type { Vec3 } from "./math";

/** How a surface shines. */
export type Finish = {
  /** Share of reflection looking straight at it, and at a grazing angle. */
  reflect: readonly [number, number];
  /** Strength of the sun's spot (0 none). */
  spec: number;
  /** Size of the sun's spot: cosine of its half-angle (0.995 small, 0.97 wide). */
  spot: number;
  /** Colours the reflection: chrome takes its own colour, paint and glass don't. */
  tinted?: boolean;
};

export const FINISHES = {
  /** Car paint with a clear coat. */
  paint: { reflect: [0.03, 0.42], spec: 2.6, spot: 0.9965 },
  /** Matt paint, a dashboard, a bumper's plastic. */
  satin: { reflect: [0.02, 0.22], spec: 0.5, spot: 0.985 },
  /** Windows: dark, nearly all reflection at an angle. */
  glass: { reflect: [0.22, 0.9], spec: 4, spot: 0.9975 },
  /** Polished metal. */
  chrome: { reflect: [0.75, 0.95], spec: 3, spot: 0.997, tinted: true },
  /** Wet asphalt, puddles: dark mirror. */
  wet: { reflect: [0.12, 0.7], spec: 2.2, spot: 0.993 },
} satisfies Record<string, Finish>;

export type FinishName = keyof typeof FINISHES;

const color = () => ({ value: new THREE.Color() });
/** One set for every shiny material: the light of the world being drawn. */
const SKY = {
  uSkyTop: color(),
  uSkyMid: color(),
  uHorizon: color(),
  uGround: color(),
  uSunColor: color(),
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
};

/** The reflected floor: darker than the light that bounces off it, never black. */
export const reflectedGround = (light: Pick<Light, "ambientGround">) => mixHex("#34343e", light.ambientGround, 0.28);

/** Points every shiny material at this world's light. Called once per world, by the pieces that shine. */
export function useGlossLight(light: Light, sun: Vec3) {
  useFrame(() => {
    SKY.uSkyTop.value.set(light.skyTop);
    SKY.uSkyMid.value.set(light.skyMid);
    SKY.uHorizon.value.set(light.horizon);
    SKY.uGround.value.set(reflectedGround(light));
    SKY.uSunColor.value.set(light.sunColor).multiplyScalar(light.sunIntensity * 0.55);
    SKY.uSunDir.value.set(sun[0], sun[1], sun[2]);
  }, -9);
}

const GLOSS = /* glsl */ `
{
  vec3 gV = normalize(vViewPosition);
  vec3 gN = normalize(normal);
  vec3 gR = normalize((vec4(reflect(-gV, gN), 0.0) * viewMatrix).xyz);
  float gE = gR.y;
  vec3 gSky = mix(uHorizon, uSkyMid, smoothstep(0.0, 0.2, gE));
  gSky = mix(gSky, uSkyTop, smoothstep(0.12, 0.62, gE));
  // The horizon reflected as a clean line: what makes a body read as lacquered.
  vec3 gRefl = mix(uGround, gSky, smoothstep(-0.015, 0.015, gE));
  if (uTinted > 0.5) gRefl *= diffuseColor.rgb * 1.6;
  float gNV = clamp(dot(gN, gV), 0.0, 1.0);
  float gF = mix(uReflect.x, uReflect.y, pow(1.0 - gNV, 3.0));
  outgoingLight = mix(outgoingLight, gRefl, gF);
  // In shadow the sun has nothing to put on it.
  float gLit = smoothstep(0.0, 0.04, max(reflectedLight.directDiffuse.r, max(reflectedLight.directDiffuse.g, reflectedLight.directDiffuse.b)));
  float gS = dot(gR, uSunDir);
  outgoingLight += uSunColor * uSpec * gLit * smoothstep(uSpot, uSpot + (1.0 - uSpot) * 0.25, gS);
}
`;

const made = new Map<string, THREE.MeshToonMaterial>();

/**
 * A shiny cel material. Shared by colour and finish: never change one in place. `glow` lights it
 * from inside (lamps), as `Toon`'s does.
 */
export function glossMaterial(hex: string, finish: FinishName | Finish = "paint", glow = 0, map?: THREE.Texture): THREE.MeshToonMaterial {
  const f: Finish = typeof finish === "string" ? FINISHES[finish] : finish;
  const key = `${hex}|${f.reflect.join(",")}|${f.spec}|${f.spot}|${f.tinted ? 1 : 0}|${glow}|${map?.uuid ?? ""}`;
  const old = made.get(key);
  if (old) return old;
  const m = new THREE.MeshToonMaterial({ color: map ? "#ffffff" : hex, map: map ?? null, gradientMap: toonRamp(), emissive: glow ? hex : "#000000", emissiveIntensity: glow });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, SKY, {
      uReflect: { value: new THREE.Vector2(f.reflect[0], f.reflect[1]) },
      uSpec: { value: f.spec },
      uSpot: { value: f.spot },
      uTinted: { value: f.tinted ? 1 : 0 },
    });
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "void main() {",
        "uniform vec3 uSkyTop; uniform vec3 uSkyMid; uniform vec3 uHorizon; uniform vec3 uGround; uniform vec3 uSunColor; uniform vec3 uSunDir;\nuniform vec2 uReflect; uniform float uSpec; uniform float uSpot; uniform float uTinted;\nvoid main() {",
      )
      .replace("#include <opaque_fragment>", `${GLOSS}\n#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => "nyxs-gloss";
  made.set(key, m);
  return m;
}
