// How a frame of the kit is drawn: the scene, its ink lines, the lens blur, the glow and the grade,
// in that order. Own shaders instead of a post-processing package: one small dependency less, and
// every pass is a pure function of the frame. Sizes are in px of a 1080-wide picture and follow the
// real buffer, so a small preview and the final render look the same.
import * as THREE from "three";
import type { CameraState } from "./camera";
import { SET_SHADOW_SIZE, type SetShadow } from "./card";
import type { Light } from "./light";

/** Objects the ink pass ignores: drawn characters (they carry their own outline), sky, effects. */
export const NO_INK = 1;
/** Pieces of the set that cast a shadow (with ink, or marked `userData.set`), while the set's own shadows are drawn. */
const SET = 3;

export type InkOptions = {
  /** Line width in px at 1080 wide, for things ~6 m away (default 4.2; 0 turns the ink off). */
  width?: number;
  color?: string;
};

const FS_VERT = /* glsl */ `
out vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const DEPTH_FN = /* glsl */ `
uniform float cNear;
uniform float cFar;
float viewDist(sampler2D t, vec2 uv) {
  float z = textureLod(t, uv, 0.0).x;
  return (cNear * cFar) / max(cFar - z * (cFar - cNear), 1e-6);
}`;

// 1/distance is linear across a flat surface seen in perspective, so its second difference is zero
// on any plane: floors seen at a low angle don't fill with false lines.
const INK_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D tNormal;
uniform sampler2D tWorldDepth;
uniform sampler2D tDepth;
uniform vec2 texel;
uniform float width;
uniform vec3 upView;
${DEPTH_FN}
const vec2 DIR[4] = vec2[4](vec2(1.0, 0.0), vec2(0.0, 1.0), vec2(0.7071, 0.7071), vec2(0.7071, -0.7071));
vec3 normalAt(vec2 uv) { return textureLod(tNormal, uv, 0.0).xyz * 2.0 - 1.0; }
void main() {
  float d0 = viewDist(tWorldDepth, vUv);
  // Under a character's soft edge the line goes on: ended at it, the line would stop a pixel short.
  float front = max(max(viewDist(tDepth, vUv + vec2(texel.x, 0.0)), viewDist(tDepth, vUv - vec2(texel.x, 0.0))),
    max(viewDist(tDepth, vUv + vec2(0.0, texel.y)), viewDist(tDepth, vUv - vec2(0.0, texel.y))));
  // Something drawn on top (a character) hides the lines behind it. Compared with the nearest
  // neighbour: the two depths are sampled differently, so on an edge they don't agree.
  float near = min(d0, min(min(viewDist(tWorldDepth, vUv + vec2(texel.x, 0.0)), viewDist(tWorldDepth, vUv - vec2(texel.x, 0.0))),
    min(viewDist(tWorldDepth, vUv + vec2(0.0, texel.y)), viewDist(tWorldDepth, vUv - vec2(0.0, texel.y)))));
  if (front < near * 0.9985 - 0.002) { outColor = vec4(0.0); return; }
  float w = width * clamp(1.12 - 0.16 * log2(max(d0, 1.0) / 6.0), 0.45, 1.3);
  vec4 n0 = textureLod(tNormal, vUv, 0.0);
  // Not on the ground: a long floor seen almost edge-on isn't that exact, and would get false lines.
  float wall = 1.0 - smoothstep(0.8, 0.95, dot(n0.xyz * 2.0 - 1.0, upView));
  float ink = 0.0;
  for (int i = 0; i < 4; i++) {
    for (int k = 1; k <= 2; k++) {
      float r = w * (k == 1 ? 0.28 : 0.5);
      vec2 o = DIR[i] * texel * max(r, 0.75);
      float da = viewDist(tWorldDepth, vUv + o);
      float db = viewDist(tWorldDepth, vUv - o);
      float lap = abs(1.0 / da + 1.0 / db - 2.0 / d0) * min(d0, min(da, db));
      float edge = smoothstep(0.003, 0.009, lap);
      // A small step (a window's glass in its frame) is told from a bend by looking further out: the
      // jump of a step stays the same, a bend's keeps growing.
      vec2 o2 = o * 1.7;
      float ea = viewDist(tWorldDepth, vUv + o2);
      float eb = viewDist(tWorldDepth, vUv - o2);
      float lap2 = abs(1.0 / ea + 1.0 / eb - 2.0 / d0) * min(d0, min(ea, eb));
      edge = max(edge, smoothstep(0.0011, 0.0018, lap) * smoothstep(0.62, 0.85, lap / max(lap2, 1e-6)) * step(lap, 0.012) * wall);
      vec3 na = normalAt(vUv + o);
      vec3 nb = normalAt(vUv - o);
      // Between its two sides, and not against the pixel itself: the side of a frame seen almost edge-on
      // covers a pixel here and there, and would draw the line in pieces.
      float flatness = 1.0 - smoothstep(0.003, 0.012, lap);
      float crease = smoothstep(0.22, 0.55, 1.0 - dot(na, nb)) * flatness * n0.a;
      ink = max(ink, max(edge, crease * (k == 1 ? 0.95 : 0.55)));
    }
  }
  float fade = 1.0 - smoothstep(70.0, 220.0, min(d0, min(viewDist(tWorldDepth, vUv + texel * w), viewDist(tWorldDepth, vUv - texel * w))));
  outColor = vec4(ink * fade, 0.0, 0.0, 1.0);
}`;

const COMBINE_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D tColor;
uniform sampler2D tInk;
uniform sampler2D tDepth;
uniform vec2 texel;
uniform vec3 inkColor;
uniform vec3 fogColor;
uniform vec2 fogRange;
uniform float inkOn;
${DEPTH_FN}
void main() {
  vec3 c = textureLod(tColor, vUv, 0.0).rgb;
  if (inkOn > 0.5) {
    float m = textureLod(tInk, vUv, 0.0).r * 4.0;
    m += (textureLod(tInk, vUv + vec2(texel.x, 0.0), 0.0).r + textureLod(tInk, vUv - vec2(texel.x, 0.0), 0.0).r
        + textureLod(tInk, vUv + vec2(0.0, texel.y), 0.0).r + textureLod(tInk, vUv - vec2(0.0, texel.y), 0.0).r) * 2.0;
    m += textureLod(tInk, vUv + texel, 0.0).r + textureLod(tInk, vUv - texel, 0.0).r
       + textureLod(tInk, vUv + vec2(texel.x, -texel.y), 0.0).r + textureLod(tInk, vUv + vec2(-texel.x, texel.y), 0.0).r;
    m /= 16.0;
    float d = viewDist(tDepth, vUv);
    vec3 ink = mix(inkColor, fogColor, 0.75 * smoothstep(fogRange.x, fogRange.y, d));
    // In gamma space: thin lines keep the weight they have on paper.
    c = pow(mix(pow(max(c, 0.0), vec3(1.0 / 2.2)), pow(max(ink, 0.0), vec3(1.0 / 2.2)), m * 0.94), vec3(2.2));
  }
  outColor = vec4(c, 1.0);
}`;

const COC_FN = /* glsl */ `
uniform float focus;
uniform float blur;
uniform float pxScale;
#define MAX_COC 26.0
float cocAt(float d) {
  float c = blur * (1.0 - focus / max(d, 1e-3));
  // A little slack around the focus plane: a whole character stays sharp, not a slice of it.
  c = sign(c) * max(abs(c) - blur * 0.06, 0.0);
  if (c < 0.0) c *= 1.15;
  return clamp(c, -MAX_COC, MAX_COC) * pxScale;
}`;

const PREFILTER_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 texel;
${DEPTH_FN}
${COC_FN}
void main() {
  vec4 acc = vec4(0.0);
  float w = 0.0;
  float c0 = cocAt(viewDist(tDepth, vUv));
  for (int i = 0; i < 4; i++) {
    vec2 uv = vUv + (vec2(float(i & 1), float(i >> 1)) - 0.5) * texel;
    float c = cocAt(viewDist(tDepth, uv));
    float k = 1.0 / (1.0 + abs(c - c0));
    acc.rgb += textureLod(tColor, uv, 0.0).rgb * k;
    w += k;
  }
  outColor = vec4(acc.rgb / w, c0);
}`;

const GATHER_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D tHalf;
uniform vec2 texel;
uniform float maxR;
#define TAPS 44
void main() {
  vec4 c0 = textureLod(tHalf, vUv, 0.0);
  float r0 = abs(c0.a) * 0.5;
  vec3 acc = c0.rgb;
  float w = 1.0;
  vec3 nearAcc = vec3(0.0);
  float nearW = 0.0;
  float nearCover = 0.0;
  for (int i = 0; i < TAPS; i++) {
    float rr = sqrt((float(i) + 0.5) / float(TAPS)) * maxR;
    float a = float(i) * 2.39996323;
    vec4 s = textureLod(tHalf, vUv + vec2(cos(a), sin(a)) * rr * texel, 0.0);
    float rs = abs(s.a) * 0.5;
    // What is behind never spreads over something sharper in front of it.
    float reach = s.a > c0.a ? min(rs, r0) : rs;
    float k = clamp(reach - rr + 1.0, 0.0, 1.0);
    if (rr <= r0 + 1.0) { acc += s.rgb * k; w += k; }
    if (s.a < -0.5 && s.a < c0.a - 0.5) {
      float kn = clamp(rs - rr + 1.0, 0.0, 1.0);
      nearAcc += s.rgb * kn;
      nearW += kn;
      nearCover += kn * (maxR * maxR) / max(rs * rs, 1.0);
    }
  }
  vec3 col = acc / w;
  float near = clamp(nearCover / float(TAPS), 0.0, 1.0);
  if (nearW > 0.0) col = mix(col, nearAcc / nearW, near);
  outColor = vec4(col, near);
}`;

const FOCUS_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D tColor;
uniform sampler2D tBlur;
uniform sampler2D tDepth;
uniform vec2 texel;
${DEPTH_FN}
${COC_FN}
void main() {
  vec3 sharp = textureLod(tColor, vUv, 0.0).rgb;
  vec4 b = textureLod(tBlur, vUv, 0.0) * 0.4;
  b += (textureLod(tBlur, vUv + texel * vec2(1.4, 0.6), 0.0) + textureLod(tBlur, vUv + texel * vec2(-0.6, 1.4), 0.0)
      + textureLod(tBlur, vUv + texel * vec2(-1.4, -0.6), 0.0) + textureLod(tBlur, vUv + texel * vec2(0.6, -1.4), 0.0)) * 0.15;
  float c = abs(cocAt(viewDist(tDepth, vUv)));
  outColor = vec4(mix(sharp, b.rgb, max(smoothstep(0.6, 2.4, c), b.a)), 1.0);
}`;

const BRIGHT_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D tColor;
uniform vec2 texel;
void main() {
  vec3 c = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec3 s = textureLod(tColor, vUv + (vec2(float(i & 1), float(i >> 1)) - 0.5) * texel * 2.0, 0.0).rgb;
    float l = max(s.r, max(s.g, s.b));
    c += min(s * smoothstep(1.02, 1.5, l), vec3(4.0));
  }
  outColor = vec4(c * 0.25, 1.0);
}`;

const SPREAD_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D tColor;
uniform vec2 dir;
void main() {
  vec3 c = textureLod(tColor, vUv, 0.0).rgb * 0.1964;
  c += (textureLod(tColor, vUv + dir * 1.411, 0.0).rgb + textureLod(tColor, vUv - dir * 1.411, 0.0).rgb) * 0.2969;
  c += (textureLod(tColor, vUv + dir * 3.294, 0.0).rgb + textureLod(tColor, vUv - dir * 3.294, 0.0).rgb) * 0.0945;
  c += (textureLod(tColor, vUv + dir * 5.176, 0.0).rgb + textureLod(tColor, vUv - dir * 5.176, 0.0).rgb) * 0.0104;
  outColor = vec4(c, 1.0);
}`;

/** The finer picture averaged into its own size, in gamma space: a dark line keeps its weight. */
const DOWN_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D tColor;
uniform vec2 texel;
void main() {
  vec3 c = vec3(0.0);
  for (int i = 0; i < 4; i++) c += pow(max(textureLod(tColor, vUv + (vec2(float(i & 1), float(i >> 1)) - 0.5) * 0.5 * texel, 0.0).rgb, 0.0), vec3(1.0 / 2.2));
  outColor = vec4(pow(c * 0.25, vec3(2.2)), 1.0);
}`;

const GRADE_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D tColor;
uniform sampler2D tGlowA;
uniform sampler2D tGlowB;
uniform float bloom;
uniform float exposure;
uniform float saturation;
uniform float contrast;
uniform vec3 shadowTint;
uniform vec3 highlightTint;
uniform float vignette;
vec3 encode(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c)); }
void main() {
  vec3 c = textureLod(tColor, vUv, 0.0).rgb * exposure;
  c += (textureLod(tGlowA, vUv, 0.0).rgb * 0.7 + textureLod(tGlowB, vUv, 0.0).rgb) * bloom;
  // Painted colours pass untouched up to 0.75; only what is brighter is rolled off.
  vec3 over = max(c - 0.75, 0.0);
  c = min(c, 0.75) + 0.25 * (1.0 - exp(-over / 0.25 * 0.8));
  c = encode(clamp(c, 0.0, 1.0));
  float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(y), c, saturation);
  c = (c - 0.5) * contrast + 0.5;
  // Tints that leave the brightness alone: they move shadows and highlights apart in hue.
  vec3 st = shadowTint - dot(shadowTint, vec3(0.2126, 0.7152, 0.0722));
  vec3 ht = highlightTint - dot(highlightTint, vec3(0.2126, 0.7152, 0.0722));
  c += st * 0.13 * (1.0 - smoothstep(0.0, 0.5, y)) + ht * 0.1 * smoothstep(0.55, 1.0, y);
  vec2 p = vUv * 2.0 - 1.0;
  c *= 1.0 - vignette * smoothstep(0.35, 1.1, length(p * vec2(0.8, 0.75)));
  outColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

const u = (value: unknown) => ({ value });

function pass(frag: string, uniforms: Record<string, { value: unknown }>) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: FS_VERT,
    fragmentShader: frag,
    uniforms,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
}

const depthUniforms = () => ({ cNear: u(0.1), cFar: u(1000) });
const cocUniforms = () => ({ focus: u(5), blur: u(0), pxScale: u(1) });

function target(samples = 0, type: THREE.TextureDataType = THREE.HalfFloatType, withDepth = false) {
  const t = new THREE.WebGLRenderTarget(4, 4, { type, samples, depthBuffer: withDepth, stencilBuffer: false });
  t.texture.generateMipmaps = false;
  t.texture.minFilter = t.texture.magFilter = THREE.LinearFilter;
  if (withDepth) {
    t.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    t.depthTexture.minFilter = t.depthTexture.magFilter = THREE.NearestFilter;
  }
  return t;
}

export class Pipeline {
  private readonly color = target(4, THREE.HalfFloatType, true);
  private readonly normals = target(0, THREE.UnsignedByteType, true);
  /** The picture at its own size, when it is drawn finer than that. */
  private readonly small = target();
  private readonly ink = target(0, THREE.UnsignedByteType);
  private readonly inked = target();
  private readonly focused = target();
  private readonly half = target();
  private readonly gathered = target();
  private readonly glowA = [target(), target()];
  private readonly glowB = [target(), target()];
  private readonly setMap = (() => {
    const t = new THREE.WebGLRenderTarget(SET_SHADOW_SIZE, SET_SHADOW_SIZE, { stencilBuffer: false });
    t.depthTexture = new THREE.DepthTexture(SET_SHADOW_SIZE, SET_SHADOW_SIZE, THREE.UnsignedIntType);
    t.depthTexture.compareFunction = THREE.LessEqualCompare;
    t.depthTexture.minFilter = t.depthTexture.magFilter = THREE.LinearFilter;
    return t;
  })();
  private readonly setMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  private readonly normalMaterial = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private readonly quadScene = new THREE.Scene();
  private readonly m = {
    ink: pass(INK_FRAG, { tNormal: u(null), tWorldDepth: u(null), tDepth: u(null), texel: u(new THREE.Vector2()), width: u(4), upView: u(new THREE.Vector3(0, 1, 0)), ...depthUniforms() }),
    combine: pass(COMBINE_FRAG, {
      tColor: u(null), tInk: u(null), tDepth: u(null), texel: u(new THREE.Vector2()), inkColor: u(new THREE.Color()),
      fogColor: u(new THREE.Color()), fogRange: u(new THREE.Vector2(50, 300)), inkOn: u(1), ...depthUniforms(),
    }),
    prefilter: pass(PREFILTER_FRAG, { tColor: u(null), tDepth: u(null), texel: u(new THREE.Vector2()), ...depthUniforms(), ...cocUniforms() }),
    gather: pass(GATHER_FRAG, { tHalf: u(null), texel: u(new THREE.Vector2()), maxR: u(10) }),
    focus: pass(FOCUS_FRAG, { tColor: u(null), tBlur: u(null), tDepth: u(null), texel: u(new THREE.Vector2()), ...depthUniforms(), ...cocUniforms() }),
    bright: pass(BRIGHT_FRAG, { tColor: u(null), texel: u(new THREE.Vector2()) }),
    spread: pass(SPREAD_FRAG, { tColor: u(null), dir: u(new THREE.Vector2()) }),
    down: pass(DOWN_FRAG, { tColor: u(null), texel: u(new THREE.Vector2()) }),
    grade: pass(GRADE_FRAG, {
      tColor: u(null), tGlowA: u(null), tGlowB: u(null), bloom: u(0.5), exposure: u(1), saturation: u(1), contrast: u(1),
      shadowTint: u(new THREE.Vector3()), highlightTint: u(new THREE.Vector3()), vignette: u(0),
    }),
  };
  private readonly size = new THREE.Vector2();
  /** Stand-ins for the shadow map's depth materials, kept while the pipeline lives: a program nothing uses is deleted. */
  private readonly depths = new Map<string, THREE.MeshDepthMaterial>();
  /** Set when the world goes: a warm-up still on its way stops at its next frame. */
  private gone = false;
  /** Where `rehearse` draws: nothing shows, only the work gets done. */
  private readonly tiny = new THREE.WebGLRenderTarget(2, 2, { stencilBuffer: false });
  /**
   * What the sun's shadow map is drawn in, for building its programs: three draws it before it counts the lights
   * and with no scene (no fog), but with shadows on. A plain Light casts a shadow and counts as no kind of light.
   */
  private readonly shadowStage = (() => {
    const stage = new THREE.Scene();
    // Abstract only in three's types: the class itself makes a light of no kind.
    const caster = new (THREE.Light as unknown as new () => THREE.Light)();
    caster.castShadow = true;
    caster.layers.set(SET);
    stage.add(caster);
    return stage;
  })();
  private software: boolean | undefined;
  private readonly forward = new THREE.Vector3();
  private readonly focusPoint = new THREE.Vector3();

  /** `plain`: the card didn't have the memory to draw finer, so the render asked for the plain size. */
  constructor(private readonly rendering: boolean, private readonly plain = false) {
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
    this.normals.texture.minFilter = this.normals.texture.magFilter = THREE.NearestFilter;
  }

  private draw(gl: THREE.WebGLRenderer, material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.quad.material = material;
    gl.setRenderTarget(to);
    gl.render(this.quadScene, this.camera);
  }

  /**
   * How much finer than the picture the scene is drawn when rendering: smooth ink, outlines and shadow
   * edges cost a graphics card next to nothing. Never past 2160 px, where its memory would run out; not
   * on the CPU, which would take four times longer.
   */
  private finer(gl: THREE.WebGLRenderer, w: number, h: number) {
    if (!this.rendering || this.plain) return 1;
    if (this.software === undefined) {
      const ctx = gl.getContext();
      const info = ctx.getExtension("WEBGL_debug_renderer_info");
      this.software = /swiftshader|swangle|llvmpipe|softpipe|basic render|software/i.test(String(info ? ctx.getParameter(info.UNMASKED_RENDERER_WEBGL) : ""));
    }
    return this.software ? 1 : Math.min(2, Math.max(1, 2160 / Math.min(w, h)));
  }

  private resize(w: number, h: number, outW: number, outH: number) {
    if (this.color.width === w && this.color.height === h && this.small.width === outW && this.small.height === outH) return false;
    // Half as many samples when there are four times the pixels: the edge is as fine and the memory, half.
    this.color.samples = w > outW * 1.9 ? 2 : 4;
    this.color.dispose();
    for (const t of [this.color, this.normals, this.ink, this.inked, this.focused]) t.setSize(w, h);
    this.small.setSize(outW, outH);
    const at = (t: THREE.WebGLRenderTarget, k: number) => t.setSize(Math.max(1, Math.round(outW / k)), Math.max(1, Math.round(outH / k)));
    for (const t of [this.half, this.gathered]) at(t, 2);
    for (const t of this.glowA) at(t, 4);
    for (const t of this.glowB) at(t, 12);
    return true;
  }

  /** A target that didn't fit draws nothing, and the frame would come out black as if it were fine. */
  private assertFits(gl: THREE.WebGLRenderer) {
    const ctx = gl.getContext();
    for (let i = 0; i < 8; i++) {
      const e = ctx.getError();
      if (e === ctx.NO_ERROR) return;
      if (e === ctx.OUT_OF_MEMORY || e === ctx.INVALID_FRAMEBUFFER_OPERATION) throw new Error("The graphics card is out of video memory.");
    }
  }

  /**
   * Gets a new world ready to draw without standing still: has the graphics card build every program `render`
   * will use, all at once and without waiting for them, then sends its textures a few at a time between the
   * editor's frames, and does it again for what mounted meanwhile. A new world built them on its first frame,
   * one after the other, and the editor stood still for half a second at each change of scene (shed-dulwich,
   * 2026-12-06: 285 ms of 480 were programs, 60 textures).
   */
  async warm(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): Promise<void> {
    try {
      await this.warmUp(gl, scene, camera);
    } catch (e) {
      if (e !== GONE) throw e;
    }
  }

  /** Waits for the next frames, and stops the warm-up there if the world has gone meanwhile. */
  private readonly pause = async (n = 1) => {
    await frames(n);
    if (this.gone) throw GONE;
  };

  private async warmUp(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    const seen = new Set<string>();
    for (let round = 0; round < 4; round++) {
      const meshes: THREE.Mesh[] = [];
      scene.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
      });
      const fresh = meshes.filter((m) => !seen.has(stamp(m)));
      if (round > 0 && !fresh.length) return;
      fresh.forEach((m) => seen.add(stamp(m)));
      await ready(gl, await this.build(gl, scene, camera, meshes), this.pause);
      await sendTextures(gl, meshes, this.pause);
      await this.rehearse(gl, scene, camera, fresh);
      // Some things mount a frame or two later (an animal's skin); they get the next round.
      await this.pause(2);
    }
  }

  /**
   * Draws the scene a few meshes at a time, one group a frame, into a target of 2 px: what a first draw does
   * besides programs (geometry sent to the card, the sun's shadow map and the odd program `build` can't foresee)
   * is spread over frames instead of falling on one.
   */
  private async rehearse(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, meshes: THREE.Mesh[]) {
    const per = Math.max(8, Math.ceil(meshes.length / 8));
    for (let i = 0; i < meshes.length; i += per) {
      const group = new Set(meshes.slice(i, i + per));
      // Read now: between two frames the scene may have shown or hidden something.
      const all: THREE.Mesh[] = [];
      scene.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) all.push(o as THREE.Mesh);
      });
      const shown = all.map((m) => m.visible);
      const before = gl.getRenderTarget();
      try {
        all.forEach((m, k) => (m.visible = shown[k] && group.has(m)));
        gl.setRenderTarget(this.tiny);
        gl.render(scene, camera);
      } finally {
        all.forEach((m, k) => (m.visible = shown[k]));
        gl.setRenderTarget(before);
      }
      await this.pause();
    }
  }

  /**
   * Starts building the programs: each as `render` will use it, into a target (linear) for the scene and the
   * passes and to the screen for the last one, with the pipeline's own materials and the shadow map's on every
   * mesh, one kind a frame (each goes over the whole scene). Answers the materials whose programs are on their way.
   */
  private async build(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, meshes: THREE.Mesh[]): Promise<Set<THREE.Material>> {
    const materials = new Set<THREE.Material>();
    const take = (built: Set<THREE.Material>) => built.forEach((m) => materials.add(m));
    const into = async (target: THREE.WebGLRenderTarget | null, work: () => void) => {
      const before = gl.getRenderTarget();
      gl.setRenderTarget(target);
      try {
        work();
      } finally {
        gl.setRenderTarget(before);
      }
      await this.pause();
    };
    await into(this.inked, () => take(gl.compile(scene, camera)));
    // The set's shadow and the sun's are drawn by cameras that see no light, and a program counts the lights.
    const unlit = camera.clone();
    unlit.layers.set(SET);
    const swap = (pick: (m: THREE.Mesh, material: THREE.Material) => THREE.Material | null, seenBy = camera, stage = scene) => {
      // Read now: between two frames a mesh may have got another material.
      const own = meshes.map((m) => m.material);
      meshes.forEach((m, i) => {
        const first = Array.isArray(own[i]) ? (own[i] as THREE.Material[])[0] : (own[i] as THREE.Material);
        const p = first ? pick(m, first) : null;
        // Left out of this pass: it keeps a material whose program is already built.
        m.material = p ?? this.setMaterial;
      });
      try {
        take(gl.compile(scene, seenBy, stage));
      } finally {
        meshes.forEach((m, i) => (m.material = own[i]));
      }
    };
    await into(this.inked, () => swap(() => this.normalMaterial));
    await into(this.inked, () => swap(() => this.setMaterial, unlit));
    // As WebGLShadowMap picks them: the mesh's own depth material (plants that move in the wind have one), or one
    // depth material with its side turned, and the map when it cuts a shape out.
    const flip: Record<number, THREE.Side> = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide };
    await into(this.inked, () => swap((m, material) => {
      if (!m.castShadow) return null;
      if (m.customDepthMaterial) return m.customDepthMaterial;
      const mat = material as THREE.Material & { map?: THREE.Texture | null; alphaMap?: THREE.Texture | null };
      const cut = mat.alphaTest > 0 && Boolean(mat.map || mat.alphaMap);
      const side = mat.shadowSide ?? flip[mat.side];
      const key = `${side}|${cut && Boolean(mat.map)}|${cut && Boolean(mat.alphaMap)}`;
      let depth = this.depths.get(key);
      if (!depth) {
        depth = new THREE.MeshDepthMaterial({ side });
        if (cut) Object.assign(depth, { map: mat.map ?? null, alphaMap: mat.alphaMap ?? null, alphaTest: mat.alphaTest });
        this.depths.set(key, depth);
      }
      return depth;
    }, unlit, this.shadowStage));
    await into(this.inked, () => {
      for (const pass of Object.values(this.m)) {
        if (pass === this.m.grade) continue;
        this.quad.material = pass;
        take(gl.compile(this.quadScene, this.camera));
      }
    });
    await into(null, () => {
      this.quad.material = this.m.grade;
      take(gl.compile(this.quadScene, this.camera));
    });
    return materials;
  }

  render(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, shot: CameraState, light: Light, ink: InkOptions, shade: SetShadow) {
    gl.getDrawingBufferSize(this.size);
    const { x: outW, y: outH } = this.size;
    if (outW < 2 || outH < 2) return;
    const finer = this.finer(gl, outW, outH);
    const w = Math.round(outW * finer);
    const h = Math.round(outH * finer);
    const resized = this.resize(w, h, outW, outH);
    const px = Math.min(w, h) / 1080;
    const outPx = Math.min(outW, outH) / 1080;
    const outTexel = new THREE.Vector2(1 / outW, 1 / outH);
    const texel = new THREE.Vector2(1 / w, 1 / h);
    const autoClear = gl.autoClear;
    const autoUpdate = gl.shadowMap.autoUpdate;
    gl.autoClear = true;

    scene.traverse((o) => {
      if (!(o as THREE.Mesh).isMesh) return;
      if (o.castShadow && (o.layers.isEnabled(0) || o.userData.set)) o.layers.enable(SET);
      else o.layers.disable(SET);
    });
    shade.camera.layers.set(SET);
    gl.shadowMap.autoUpdate = false;
    scene.overrideMaterial = this.setMaterial;
    gl.setRenderTarget(this.setMap);
    gl.render(scene, shade.camera);
    scene.overrideMaterial = null;
    gl.shadowMap.autoUpdate = autoUpdate;
    shade.map.value = this.setMap.depthTexture;

    camera.layers.enable(NO_INK);
    gl.setRenderTarget(this.color);
    gl.setClearColor(light.horizon, 1);
    gl.render(scene, camera);

    const width = ink.width ?? 4.2;
    const m = this.m;
    const depth = { cNear: camera.near, cFar: camera.far };
    const set = (mat: THREE.ShaderMaterial, values: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(values)) mat.uniforms[k].value = v;
    };
    if (width > 0) {
      camera.layers.disable(NO_INK);
      gl.shadowMap.autoUpdate = false;
      scene.overrideMaterial = this.normalMaterial;
      gl.setRenderTarget(this.normals);
      gl.setClearColor(0x8080ff, 0);
      gl.render(scene, camera);
      scene.overrideMaterial = null;
      gl.shadowMap.autoUpdate = autoUpdate;
      camera.layers.enable(NO_INK);
      set(m.ink, {
        tNormal: this.normals.texture, tWorldDepth: this.normals.depthTexture, tDepth: this.color.depthTexture,
        texel, width: width * px, ...depth,
      });
      (m.ink.uniforms.upView.value as THREE.Vector3).set(0, 1, 0).transformDirection(camera.matrixWorldInverse);
      this.draw(gl, m.ink, this.ink);
    }
    (m.combine.uniforms.inkColor.value as THREE.Color).set(ink.color ?? "#14101c");
    (m.combine.uniforms.fogColor.value as THREE.Color).set(light.horizon);
    (m.combine.uniforms.fogRange.value as THREE.Vector2).set(light.fogNear, light.fogFar);
    set(m.combine, { tColor: this.color.texture, tInk: this.ink.texture, tDepth: this.color.depthTexture, texel, inkOn: width > 0 ? 1 : 0, ...depth });
    this.draw(gl, m.combine, this.inked);

    let picture = this.inked.texture;
    if (shot.blur > 0.3) {
      camera.getWorldDirection(this.forward);
      const focus = Math.max(0.3, this.focusPoint.set(...(shot.focus as [number, number, number])).sub(camera.position).dot(this.forward));
      // Sizes of the blur in px of the picture, however fine it is drawn.
      const coc = { focus, blur: shot.blur, pxScale: outPx };
      const halfTexel = new THREE.Vector2(1 / this.half.width, 1 / this.half.height);
      set(m.prefilter, { tColor: picture, tDepth: this.color.depthTexture, texel: outTexel, ...depth, ...coc });
      this.draw(gl, m.prefilter, this.half);
      set(m.gather, { tHalf: this.half.texture, texel: halfTexel, maxR: Math.max(1, Math.min(26, shot.blur * 1.6) * outPx * 0.5) });
      this.draw(gl, m.gather, this.gathered);
      set(m.focus, { tColor: picture, tBlur: this.gathered.texture, tDepth: this.color.depthTexture, texel: halfTexel, ...depth, ...coc });
      this.draw(gl, m.focus, this.focused);
      picture = this.focused.texture;
    }
    if (finer > 1) {
      set(m.down, { tColor: picture, texel: outTexel });
      this.draw(gl, m.down, this.small);
      picture = this.small.texture;
    }

    const glow = (pair: THREE.WebGLRenderTarget[], from: THREE.Texture, size: number) => {
      const [a, b] = pair;
      set(m.bright, { tColor: from, texel: outTexel });
      this.draw(gl, size === 4 ? m.bright : m.spread, a);
      for (let i = 0; i < 2; i++) {
        set(m.spread, { tColor: a.texture, dir: new THREE.Vector2(1 / a.width, 0) });
        this.draw(gl, m.spread, b);
        set(m.spread, { tColor: b.texture, dir: new THREE.Vector2(0, 1 / a.height) });
        this.draw(gl, m.spread, a);
      }
      return a.texture;
    };
    const glowA = glow(this.glowA, picture, 4);
    set(m.spread, { tColor: glowA, dir: new THREE.Vector2(1 / this.glowA[0].width, 0) });
    const glowB = glow(this.glowB, glowA, 12);

    const tint = (name: "shadowTint" | "highlightTint", hex: string) => {
      const c = new THREE.Color().setStyle(hex, THREE.LinearSRGBColorSpace);
      (m.grade.uniforms[name].value as THREE.Vector3).set(c.r, c.g, c.b);
    };
    tint("shadowTint", light.shadowTint);
    tint("highlightTint", light.highlightTint);
    set(m.grade, {
      tColor: picture, tGlowA: glowA, tGlowB: glowB, bloom: light.bloom, exposure: light.exposure, saturation: light.saturation,
      contrast: light.contrast, vignette: light.vignette,
    });
    this.draw(gl, m.grade, null);
    gl.autoClear = autoClear;
    if (resized && this.rendering) this.assertFits(gl);
  }

  dispose() {
    for (const t of [this.color, this.normals, this.ink, this.inked, this.focused, this.small, this.half, this.gathered, ...this.glowA, ...this.glowB]) {
      t.depthTexture?.dispose();
      t.dispose();
    }
    for (const mat of Object.values(this.m)) mat.dispose();
    this.normalMaterial.dispose();
    this.setMaterial.dispose();
    this.depths.forEach((d) => d.dispose());
    this.tiny.dispose();
    this.gone = true;
    this.setMap.depthTexture?.dispose();
    this.setMap.dispose();
    this.quad.geometry.dispose();
  }
}

/** What a mesh is drawn with: a new material on an old mesh is new work. */
const stamp = (m: THREE.Mesh) => `${m.uuid}:${(Array.isArray(m.material) ? m.material : [m.material]).map((x) => x.uuid).join(",")}`;

const frames = (n: number) => new Promise<void>((resolve) => {
  const next = (left: number) => (left <= 0 ? resolve() : requestAnimationFrame(() => next(left - 1)));
  next(n);
});

/** A warm-up whose world went. */
const GONE = Symbol("gone");

/** When the programs of these materials are built, asked once a frame without waiting for the card. */
async function ready(gl: THREE.WebGLRenderer, materials: Set<THREE.Material>, pause: () => Promise<void>) {
  for (;;) {
    for (const m of materials) {
      const program = (gl.properties.get(m) as { currentProgram?: { isReady: () => boolean } }).currentProgram;
      if (!program || program.isReady()) materials.delete(m);
    }
    if (!materials.size) return;
    await pause();
  }
}

/** Bytes of textures sent between two of the editor's frames: a few milliseconds' worth. Counted, not timed, so
 *  the kit has no clock (a test keeps it so); this only decides when the preview starts drawing, never what. */
const SEND_BUDGET = 6 * 1024 * 1024;

/** Sends the textures these meshes draw with to the card, a few between two frames, so none waits for them on its first draw. */
async function sendTextures(gl: THREE.WebGLRenderer, meshes: THREE.Mesh[], pause: () => Promise<void>) {
  const all = new Set<THREE.Texture>();
  const look = (v: unknown) => {
    if (v instanceof THREE.Texture && !(v as { isRenderTargetTexture?: boolean }).isRenderTargetTexture) all.add(v);
  };
  for (const m of meshes) {
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      for (const v of Object.values(mat)) look(v);
      const uniforms = (mat as THREE.ShaderMaterial).uniforms;
      if (uniforms) for (const u of Object.values(uniforms)) look(u?.value);
    }
  }
  const sent = (t: THREE.Texture) => (gl.properties.get(t) as { __version?: number }).__version === t.version;
  const bytes = (t: THREE.Texture) => {
    const image = t.image as { width?: number; height?: number } | null;
    return (image?.width ?? 1) * (image?.height ?? 1) * 4;
  };
  let sending = 0;
  for (const t of all) {
    if (sent(t) || !t.image) continue;
    if (sending > 0 && sending + bytes(t) > SEND_BUDGET) {
      await pause();
      sending = 0;
    }
    gl.initTexture(t);
    sending += bytes(t);
  }
}
