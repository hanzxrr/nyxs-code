import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { compileShader, ShaderError, type ShaderProgram } from "../compile";
import { shaderPath } from "../path";

const FIXTURES = path.resolve("src/lib/mods/shader/__tests__/fixtures");
const scene = (name: string) => readFileSync(path.join(FIXTURES, `${name}.scene.txt`), "utf8");

/** The GLSL of a program's passes, joined. */
const glsl = (p: ShaderProgram) => p.passes.map((x) => ("vert" in x ? x.vert : "") + (x.frag ?? "")).join("\n");

const wrap = (body: string, imports = "picture, shader, vec4, time, sin, int, unsigned, floor, mix") =>
  `import { ${imports} } from 'claude-code/shader'\nconst p = picture(p => {\n${body}\n})\nexport default shader({ passes: [p] })\n`;

describe("the theme shader compiler", () => {
  // The nine scenes of theme-examples 0.6.0 that play a Shader in Claude's desktop app.
  const scenes = readdirSync(FIXTURES).filter((f) => f.endsWith(".scene.txt")).map((f) => f.replace(".scene.txt", ""));

  it("has the nine scenes to compile", () => {
    expect(scenes.sort()).toEqual(["duck-pond", "falling-sand", "field-lines", "garden-beetles", "koi-pond", "ripple-tank", "sea-sparkle", "semicolony", "star-chart"]);
  });

  it.each(["duck-pond", "falling-sand", "field-lines", "garden-beetles", "koi-pond", "ripple-tank", "sea-sparkle", "semicolony", "star-chart"])("compiles %s into GLSL ES 3.00 passes with one picture", (name) => {
    const p = compileShader(scene(name));
    expect(p.passes.filter((x) => x.kind === "picture")).toHaveLength(1);
    for (const pass of p.passes) {
      const text = ("vert" in pass ? pass.vert : "") + (pass.frag ?? "");
      if (!text) continue;
      expect(text.startsWith("#version 300 es")).toBe(true);
      // Every temporary and variable it reads was declared in it.
      const declared = new Set([...text.matchAll(/\b(?:float|vec[234]|int|ivec[234]|bool)\s+(_[a-z]\d+)\b/g)].map((m) => m[1]));
      const used = new Set([...text.matchAll(/\b(_[tvrdfsla]\d+)\b/g)].map((m) => m[1]));
      for (const u of used) expect(declared.has(u), `${name}: ${u} is used but never declared`).toBe(true);
    }
  });

  it("reads Koi Pond's buffers, shapes and the values the mod sets", () => {
    const p = compileShader(scene("koi-pond"));
    expect(p.fps).toBe(60);
    expect(p.values.map((v) => v.name)).toEqual(["busy", "pace", "waiting", "making", "trouble", "helpers"]);
    expect(p.buffers.length).toBe(15);
    expect(p.buffers.find((b) => b.size?.[0] === 128)).toMatchObject({ once: true, wrap: "repeat", filter: "nearest" });
    expect(p.passes.filter((x) => x.kind === "shapes").map((x) => x.kind === "shapes" && x.draw)).toContain("points");
  });

  it("makes a let set under a runtime condition a GLSL variable", () => {
    const out = glsl(compileShader(wrap(`let k = 1\nif (sin(time) > 0) k = 2\nreturn vec4(k)`)));
    expect(out).toMatch(/float (_v\d+) = 1\.0;[\s\S]*if \([^)]*\) \{[\s\S]*\1 = 2\.0;/);
  });

  it("keeps a for loop with known bounds a GLSL loop, its accumulator a variable read inside it", () => {
    const out = glsl(compileShader(wrap(`let s = 0\nfor (let i = 0; i < 8; i++) { s = s + sin(time + i) }\nreturn vec4(s)`)));
    expect(out).toMatch(/for \(int _i\d+ = 0; _i\d+ < 8;/);
    expect(out).toMatch(/(_v\d+) = \1 \+|(_v\d+) \+ /);
  });

  it("turns a return under a runtime condition into a result variable", () => {
    const out = glsl(compileShader(wrap(`const f = (x: number) => { if (x > 0.5) { return 1 } return 0 }\nreturn vec4(f(sin(time)))`)));
    expect(out).toMatch(/bool _d\d+ = false;/);
    expect(out).toMatch(/float _r\d+ = 0\.0;/);
  });

  it("folds ints as JS does and wraps them in GLSL", () => {
    const out = glsl(compileShader(wrap(`const h = int(0x9e3779b9) * 3\nconst r = int(floor(time)) * 0x6d2a9e3b\nreturn vec4(unsigned(h) / 4294967296, unsigned(r >>> 8) / 16777216, 0, 1)`)));
    // 0x9e3779b9 * 3 in 32 bits, as Math.imul gives it.
    expect(out).toContain(String((Math.imul(0x9e3779b9 | 0, 3) >>> 0) / 4294967296));
    expect(out).toMatch(/int\(uint\([^)]*\) >> 8u\)/);
  });

  it("refuses what the language refuses, naming the line", () => {
    expect(() => compileShader(wrap(`let i = 0\nwhile (i < 3) i++\nreturn vec4(1)`))).toThrow(ShaderError);
    expect(() => compileShader(wrap(`return vec4(1)`).replace("'claude-code/shader'", "'three'"))).toThrow(/import from three/);
    try {
      compileShader(wrap(`\n\nwhile (true) {}\nreturn vec4(1)`));
    } catch (e) {
      expect((e as ShaderError).line).toBe(5);
    }
  });

  it("finds a Shader's module inside the mod's folder only", () => {
    expect(shaderPath("C:/p/te", "hooks/register.tsx", "./scenes/koi-pond/scene.ts")).toBe("C:/p/te/hooks/scenes/koi-pond/scene.ts");
    expect(shaderPath("C:/p/te/", "hooks/register.tsx", "../shaders/a.ts")).toBe("C:/p/te/shaders/a.ts");
    expect(shaderPath("C:/p/te", "hooks/register.tsx", "../../outside.ts")).toBeNull();
    expect(shaderPath("C:/p/te", "hooks/register.tsx", "./scenes/x.glsl")).toBeNull();
  });
});
