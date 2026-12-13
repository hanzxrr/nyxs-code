// The shaders of the ink splash (scene.ts). They do what InkBloom's SVG filters did, with the same
// noise: feTurbulence's, seeds included. Those filters took a third of a second to get going and,
// on an integrated GPU, most of every frame.
//
// `area` is the part of the scene a target covers: its corner and its size, in the scene's units.

const HEADER = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
`;

/** Covers the target; \`uv\` goes from 0 to 1, down as the scene does. */
export const COVER = `${HEADER}
out vec2 uv;
void main() {
  uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}`;

/** One dab: the cloud's share of it in red, the accent's in green. */
export const DABS_VERTEX = `${HEADER}
layout(location = 0) in vec3 dab;
layout(location = 1) in vec2 opacity;
uniform vec4 area;
out vec2 at;
flat out vec2 strength;
void main() {
  at = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  strength = opacity;
  gl_Position = vec4((dab.xy + at * dab.z - area.xy) / area.zw * 2.0 - 1.0, 0.0, 1.0);
}`;
export const DABS = `${HEADER}
in vec2 at;
flat in vec2 strength;
out vec4 color;
float soft(float far, float middle) {
  return far < 0.5 ? mix(1.0, middle, far * 2.0) : mix(middle, 0.0, min(1.0, far * 2.0 - 1.0));
}
void main() {
  float far = length(at);
  color = vec4(soft(far, 0.6) * strength.x, soft(far / 0.9, 0.55) * strength.y, 0.0, 0.0);
}`;

/** Two channels of feTurbulence's noise, from one \`lattice\`. */
const NOISE = `
vec2 corner(vec4 gradients, vec2 from) { return vec2(dot(gradients.xy, from), dot(gradients.zw, from)); }
vec2 perlin(sampler2D lattice, vec2 p) {
  vec2 cell = floor(p);
  vec2 f = p - cell;
  ivec2 i = ivec2(cell);
  vec2 s = f * f * (3.0 - 2.0 * f);
  vec2 top = mix(
    corner(texelFetch(lattice, i & 255, 0), f),
    corner(texelFetch(lattice, (i + ivec2(1, 0)) & 255, 0), f - vec2(1.0, 0.0)), s.x);
  vec2 bottom = mix(
    corner(texelFetch(lattice, (i + ivec2(0, 1)) & 255, 0), f - vec2(0.0, 1.0)),
    corner(texelFetch(lattice, (i + 1) & 255, 0), f - 1.0), s.x);
  return mix(top, bottom, s.y);
}
`;

/** The broad currents that swirl the ink (red across, green down; 0.5 is still). Two fields of
 *  noise mixed in a proportion that changes: they churn instead of sliding. */
export const CURRENTS = `${HEADER}${NOISE}
in vec2 uv;
uniform sampler2D redA, greenA, redB, greenB;
uniform vec4 area;
uniform float freq, share;
out vec4 color;
vec2 fractal(sampler2D lattice, vec2 p) {
  return clamp((perlin(lattice, p) + perlin(lattice, p * 2.0) / 2.0) * 0.5 + 0.5, 0.0, 1.0);
}
void main() {
  vec2 p = (area.xy + uv * area.zw) * freq;
  vec2 redAlphaA = fractal(redA, p), redAlphaB = fractal(redB, p * 1.21);
  float a = redAlphaA.y * share, b = redAlphaB.y * (1.0 - share);
  vec2 sum = vec2(redAlphaA.x, fractal(greenA, p).x) * a + vec2(redAlphaB.x, fractal(greenB, p * 1.21).x) * b;
  color = vec4(sum / max(a + b, 1e-4), 0.0, 1.0);
}`;

export const SWIRL = `${HEADER}
in vec2 uv;
uniform sampler2D image, currents;
uniform vec4 area;
uniform float warp;
out vec4 color;
void main() {
  color = textureLod(image, uv + warp * (textureLod(currents, uv, 0.0).rg - 0.5) / area.zw, 0.0);
}`;

/** A Gaussian blur along one axis; \`sigma\` and \`axis\` are in texels of the image. */
export const BLUR = `${HEADER}
in vec2 uv;
uniform sampler2D image;
uniform vec2 axis;
uniform float sigma;
out vec4 color;
void main() {
  vec4 sum = textureLod(image, uv, 0.0);
  float total = 1.0;
  for (int i = 1; i < 80; i += 2) {
    float a = float(i), b = a + 1.0;
    if (a > sigma * 3.0) break;
    float wa = exp(-a * a / (2.0 * sigma * sigma)), wb = exp(-b * b / (2.0 * sigma * sigma)), w = wa + wb;
    // Two texels in one read, from between them.
    vec2 far = axis * (a * wa + b * wb) / w;
    sum += (textureLod(image, uv + far, 0.0) + textureLod(image, uv - far, 0.0)) * w;
    total += 2.0 * w;
  }
  color = sum / total;
}`;

/** The cloud: fine noise, swirled by the same currents, frays the dabs' edges and opens veins in
 *  them, and the density that is left picks the colour. */
export const CLOUD = `${HEADER}${NOISE}
in vec2 uv;
uniform sampler2D dabs, currents, fineA, fineB;
uniform vec4 area, view;
uniform float freq, share, warp, fray, strength;
uniform vec3 shades[6], accent;
out vec4 color;
vec2 turbulence(sampler2D lattice, vec2 p) {
  vec2 sum = abs(perlin(lattice, p)) + abs(perlin(lattice, p * 2.0)) / 2.0;
  return min(sum + abs(perlin(lattice, p * 4.0)) / 4.0 + abs(perlin(lattice, p * 8.0)) / 8.0, 1.0);
}
void main() {
  vec2 p = view.xy + uv * view.zw;
  vec2 at = (p - area.xy) / area.zw;
  vec2 q = (p + warp * (textureLod(currents, at, 0.0).rg - 0.5)) * freq;
  vec2 redAlphaA = turbulence(fineA, q), redAlphaB = turbulence(fineB, q * 0.9);
  // At least 0.08: where one had no weight at all the other took over at once, and left a speck.
  float a = max(redAlphaA.y, 0.08) * share, b = max(redAlphaB.y, 0.08) * (1.0 - share);
  float noise = (redAlphaA.x * a + redAlphaB.x * b) / (a + b);
  float veins = clamp(1.3 - 3.0 * noise, 0.0, 1.0);
  vec2 ink = textureLod(dabs, at + fray * (noise - 0.5) / area.zw, 0.0).rg * (0.85 * veins + 0.473);
  ink = min(ink, 1.0);
  int shade = min(int(ink.r * 5.0), 4);
  vec4 cloud = vec4(mix(shades[shade], shades[shade + 1], ink.r * 5.0 - float(shade)), 1.0) * ink.r * strength;
  color = cloud + vec4(accent, 1.0) * ink.g * strength * 0.9 * (1.0 - cloud.a);
}`;

/** The name before it condenses: each bit of it thrown to where the noise says. */
export const SCATTER = `${HEADER}${NOISE}
in vec2 uv;
uniform sampler2D image, lattice;
uniform vec4 area;
uniform float freq, far;
out vec4 color;
void main() {
  vec2 p = (area.xy + uv * area.zw) * freq;
  vec2 noise = perlin(lattice, p) + perlin(lattice, p * 2.0) / 2.0 + perlin(lattice, p * 4.0) / 4.0;
  noise = clamp(noise * 0.5 + 0.5, 0.0, 1.0);
  color = textureLod(image, uv + far * (noise - 0.5) / area.zw, 0.0);
}`;

/** An image on the window. \`spot\`: its corner and size, in pixels of the canvas. */
export const PICTURE_VERTEX = `${HEADER}
uniform vec4 spot;
uniform vec2 canvas;
out vec2 uv;
void main() {
  uv = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 p = (spot.xy + uv * spot.zw) / canvas * 2.0 - 1.0;
  gl_Position = vec4(p.x, -p.y, 0.0, 1.0);
}`;
export const PICTURE = `${HEADER}
in vec2 uv;
uniform sampler2D image;
uniform float opacity;
out vec4 color;
void main() { color = textureLod(image, uv, 0.0) * opacity; }`;
