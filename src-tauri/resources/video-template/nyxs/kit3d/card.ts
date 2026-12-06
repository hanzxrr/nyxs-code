import * as THREE from "three";

/**
 * The edge of a drawing as it was drawn. three's own sharpens it around the alpha test before turning it
 * into samples, which on a drawing shown at its own size leaves all or nothing: teeth.
 */
export function smoothAlpha(sh: { fragmentShader: string }) {
  sh.fragmentShader = sh.fragmentShader.replace("#include <alphatest_fragment>", "if (diffuseColor.a < 0.03) discard;");
}

// A drawn face has to stay readable: cards take cast shadows at part strength.
const lights = THREE.ShaderChunk.lights_fragment_begin.replace(
  /directLight\.color \*= \( directLight\.visible && receiveShadow \) \? (getShadow\( directionalShadowMap[^;]+) : 1\.0;/,
  "directLight.color *= mix( uShadow, 1.0, ! directLight.visible ? 1.0 : receiveShadow ? $1 : setShadow() );",
);

/**
 * The shadows of the set alone. Characters take these and not the sun's own map, which also has every
 * character: one passing by would blacken another's face, and their shadows belong on the ground.
 */
export type SetShadow = {
  map: { value: THREE.DepthTexture | null };
  matrix: { value: THREE.Matrix4 };
  texel: { value: number };
  camera: THREE.OrthographicCamera;
};
export const newSetShadow = (): SetShadow => ({
  map: { value: null }, matrix: { value: new THREE.Matrix4() }, texel: { value: 1 / SET_SHADOW_SIZE }, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 220),
});
export const SET_SHADOW_SIZE = 2048;

const SET_SHADOW_FRAG = /* glsl */ `
uniform highp sampler2DShadow uSetMap;
uniform float uSetTexel;
varying vec4 vSetCoord;
float setShadow() {
  vec3 p = vSetCoord.xyz / vSetCoord.w;
  if (p.x <= 0.0 || p.x >= 1.0 || p.y <= 0.0 || p.y >= 1.0 || p.z >= 1.0) return 1.0;
  vec2 o = vec2(uSetTexel * 1.3, 0.0);
  float z = p.z - 0.0012;
  return (textureLod(uSetMap, vec3(p.xy, z), 0.0) * 2.0 + textureLod(uSetMap, vec3(p.xy + o.xy, z), 0.0) + textureLod(uSetMap, vec3(p.xy - o.xy, z), 0.0)
    + textureLod(uSetMap, vec3(p.xy + o.yx, z), 0.0) + textureLod(uSetMap, vec3(p.xy - o.yx, z), 0.0)) / 6.0;
}`;

/**
 * A card that is drawn flat but stands in the scene's light. Its normals don't come from its plane
 * (they would change with the camera) but from the sun, rounded from left to right, so the far side
 * of a body is softly darker; cast shadows fall on it as on anything else.
 */
export function litCardMaterial(map: THREE.Texture, shade: SetShadow, o: { side?: THREE.Side; /** One plain colour in the drawing's shape. */ plain?: string } = {}) {
  const uniforms = {
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uRight: { value: new THREE.Vector3(1, 0, 0) },
    uRound: { value: 0.75 },
    uShadow: { value: 0.42 },
    uPlain: { value: new THREE.Color(o.plain ?? "#ffffff") },
    uSetMap: shade.map,
    uSetMatrix: shade.matrix,
    uSetTexel: shade.texel,
  };
  const material = new THREE.MeshLambertMaterial({ map, alphaTest: 0.5, alphaToCoverage: true, side: o.side ?? THREE.DoubleSide });
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    smoothAlpha(sh);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uSunDir;\nuniform vec3 uRight;\nuniform float uRound;\nuniform mat4 uSetMatrix;\nvarying vec4 vSetCoord;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSetCoord = uSetMatrix * modelMatrix * vec4(transformed, 1.0);")
      .replace(
        "#include <defaultnormal_vertex>",
        `vec3 cardN = normalize(uSunDir * 0.9 + uRight * (uv.x - 0.5) * 2.0 * uRound + vec3(0.0, 0.35, 0.0));
        vec3 transformedNormal = normalize((viewMatrix * vec4(cardN, 0.0)).xyz);`,
      );
    // three flips the normal of back faces; these are already the right way round.
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uShadow;\nuniform vec3 uPlain;\n" + SET_SHADOW_FRAG)
      .replace("#include <map_fragment>", o.plain ? "#include <map_fragment>\ndiffuseColor.rgb = uPlain;" : "#include <map_fragment>")
      .replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;")
      .replace("#include <lights_fragment_begin>", lights);
  };
  material.customProgramCacheKey = () => (o.plain ? "nyxs-card-plain" : "nyxs-card");
  return { material, uniforms };
}

/** Cells across the taller side when a drawing's outline is traced. */
const TRACE = 220;

/**
 * The outline of a drawing, as pairs of points in 0..1 (y down): marching squares over its alpha.
 * `alpha(x, y)` is asked on a `w` × `h` grid; outside it there is nothing.
 */
export function traceOutline(alpha: (x: number, y: number) => number, w: number, h: number): number[] {
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : alpha(x, y));
  const out: number[] = [];
  for (let y = -1; y < h; y++) {
    for (let x = -1; x < w; x++) {
      const a = at(x, y);
      const b = at(x + 1, y);
      const c = at(x + 1, y + 1);
      const d = at(x, y + 1);
      const kind = (a > 0.5 ? 1 : 0) | (b > 0.5 ? 2 : 0) | (c > 0.5 ? 4 : 0) | (d > 0.5 ? 8 : 0);
      if (kind === 0 || kind === 15) continue;
      const cut = (p: number, q: number) => (0.5 - p) / (q - p);
      const top = [x + cut(a, b), y];
      const right = [x + 1, y + cut(b, c)];
      const bottom = [x + cut(d, c), y + 1];
      const left = [x, y + cut(a, d)];
      const add = (p: number[], q: number[]) => out.push((p[0] + 0.5) / w, (p[1] + 0.5) / h, (q[0] + 0.5) / w, (q[1] + 0.5) / h);
      // Always with the drawing on the same hand, so the whole wall looks outwards.
      if (kind === 1) add(left, top);
      else if (kind === 14) add(top, left);
      else if (kind === 2) add(top, right);
      else if (kind === 13) add(right, top);
      else if (kind === 4) add(right, bottom);
      else if (kind === 11) add(bottom, right);
      else if (kind === 8) add(bottom, left);
      else if (kind === 7) add(left, bottom);
      else if (kind === 3) add(left, right);
      else if (kind === 12) add(right, left);
      else if (kind === 6) add(top, bottom);
      else if (kind === 9) add(bottom, top);
      else if (kind === 5) (add(left, top), add(right, bottom));
      else (add(top, right), add(bottom, left));
    }
  }
  return out;
}

const scratch = { canvas: null as HTMLCanvasElement | null };

/**
 * The cut side of a card: a wall along the drawing's outline. `box` is where the drawing is on the
 * card's plane, [left, bottom, width, height].
 */
export function edgeGeometry(image: CanvasImageSource & { width: number; height: number }, box: readonly [number, number, number, number], thickness: number) {
  const k = TRACE / Math.max(image.width, image.height);
  const w = Math.max(2, Math.round(image.width * k));
  const h = Math.max(2, Math.round(image.height * k));
  const c = (scratch.canvas ??= document.createElement("canvas"));
  c.width = w;
  c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(image, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data;
  const pts = traceOutline((x, y) => px[(y * w + x) * 4 + 3] / 255, w, h);
  const position = new Float32Array((pts.length / 4) * 18);
  let i = 0;
  const put = (u: number, v: number, z: number) => {
    position[i++] = box[0] + u * box[2];
    position[i++] = box[1] + (1 - v) * box[3];
    position[i++] = z;
  };
  const z = thickness / 2;
  for (let n = 0; n < pts.length; n += 4) {
    const [u0, v0, u1, v1] = [pts[n], pts[n + 1], pts[n + 2], pts[n + 3]];
    put(u0, v0, z);
    put(u0, v0, -z);
    put(u1, v1, -z);
    put(u0, v0, z);
    put(u1, v1, -z);
    put(u1, v1, z);
  }
  // Smoothed along the outline: one normal per traced step would stripe the edge.
  const sums = new Map<string, [number, number]>();
  const id = (x: number, y: number) => `${x.toFixed(4)},${y.toFixed(4)}`;
  for (let n = 0; n < position.length; n += 18) {
    const ends = [id(position[n], position[n + 1]), id(position[n + 6], position[n + 7])];
    const nx = position[n + 7] - position[n + 1];
    const ny = position[n] - position[n + 6];
    for (const e of ends) {
      const s = sums.get(e);
      if (s) (s[0] += nx), (s[1] += ny);
      else sums.set(e, [nx, ny]);
    }
  }
  const normal = new Float32Array(position.length);
  for (let n = 0; n < position.length; n += 3) {
    const [nx, ny] = sums.get(id(position[n], position[n + 1]))!;
    const l = Math.hypot(nx, ny) || 1;
    normal[n] = nx / l;
    normal[n + 1] = ny / l;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  return geo;
}

/** Steps the seen part grows by, as shares of the card: smaller would change the canvas's size every frame. */
const WINDOW_STEP = 1 / 24;

/**
 * The part of a card the camera sees, in px of its whole canvas (`full`): left, top, width, height. `box` is where
 * the canvas lies on the card's plane (left, bottom, width, height). Found by meeting the rays through the
 * picture's corners with the plane, with a step of margin all round.
 */
export function seenWindow(g: THREE.Object3D, camera: THREE.Camera, full: { w: number; h: number }, box: readonly [number, number, number, number]): [number, number, number, number] {
  const all: [number, number, number, number] = [0, 0, full.w, full.h];
  const inv = new THREE.Matrix4().copy(g.matrixWorld).invert();
  const eye = camera.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv);
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [nx, ny] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const p = new THREE.Vector3(nx, ny, 0.5).unproject(camera).applyMatrix4(inv);
    const dz = p.z - eye.z;
    if (Math.abs(dz) < 1e-9) return all;
    const t = -eye.z / dz;
    if (t <= 0) return all;
    const u = (eye.x + (p.x - eye.x) * t - box[0]) / box[2];
    const v = 1 - (eye.y + (p.y - eye.y) * t - box[1]) / box[3];
    [x0, y0, x1, y1] = [Math.min(x0, u), Math.min(y0, v), Math.max(x1, u), Math.max(y1, v)];
  }
  const snap = (v: number, up: boolean) => Math.min(1, Math.max(0, (up ? Math.ceil(v / WINDOW_STEP + 1) : Math.floor(v / WINDOW_STEP - 1)) * WINDOW_STEP));
  const [a, b, c, d] = [snap(x0, false), snap(y0, false), snap(x1, true), snap(y1, true)];
  // Nothing of it in the picture: one pixel, until it comes in.
  if (c <= a || d <= b) return [0, 0, 1, 1];
  const left = Math.floor(a * full.w);
  const top = Math.floor(b * full.h);
  return [left, top, Math.max(1, Math.ceil(c * full.w) - left), Math.max(1, Math.ceil(d * full.h) - top)];
}
