// @vitest-environment node
import path from "node:path";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import { parseAst } from "vite";
import { idleFunctions, readSceneCode, stretchCode } from "../../../../src-tauri/resources/video-template/nyxs/lib/sceneCode.mjs";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

type Files = Record<string, string>;

/** The scenes as the bundler leaves them: plain JavaScript. */
function graphOf(files: Files) {
  const dir = mkdtempSync(path.join(tmpdir(), "nyxs-code-"));
  dirs.push(dir);
  mkdirSync(path.join(dir, "scenes"));
  for (const [name, code] of Object.entries(files)) writeFileSync(path.join(dir, "scenes", name), code);
  return readSceneCode({ projectDir: dir, entry: path.join(dir, "scenes", "Short.tsx"), transform: (code: string) => code, parse: (code: string) => parseAst(code) });
}

const SHORT: Files = {
  "Short.tsx": `
    import { jsx } from "react/jsx-runtime";
    import { SEQS } from "./plan";
    import * as A from "./part-a";
    const PARTS = { 1: A.Seq1, 2: A.Seq2 };
    export const Short = () => SEQS.map((s) => jsx(PARTS[s.seq], {}));`,
  "plan.ts": `
    import words from "./words.json";
    export const SEQS = [{ seq: 1, from: 0 }, { seq: 2, from: words.length }];
    export const lengthOf = (n) => SEQS[n].from;`,
  "words.json": `[1, 2, 3]`,
  "part-a.tsx": `
    import { jsx } from "react/jsx-runtime";
    import { World } from "@nyxs/3d";
    import { lengthOf } from "./plan";
    import { DAY, NIGHT, tint } from "./common";
    const scene1 = { length: lengthOf(0), light: DAY };
    const scene2 = { length: lengthOf(1), light: NIGHT };
    export const Seq1 = () => jsx(World, { scene: scene1 });
    export const Seq2 = () => jsx(World, { scene: scene2, color: tint() });`,
  "common.tsx": `
    export const DAY = "day";
    export const NIGHT = "night";
    export const tint = () => "#fff";`,
};
/** What Chrome said while the first sequence was drawn. */
const FIRST = new Set(["Seq2", "tint"]);
const SECOND = new Set(["Seq1"]);

const codes = (files: Files) => {
  const g = graphOf(files);
  return [stretchCode(g, "Short", FIRST).hash, stretchCode(g, "Short", SECOND).hash];
};
const edited = (file: string, from: string, to: string): Files => {
  expect(SHORT[file]).toContain(from);
  return { ...SHORT, [file]: SHORT[file].replace(from, to) };
};

/** Which of the two stretches a change touches. */
function changed(files: Files, base = SHORT) {
  const [before, after] = [codes(base), codes(files)];
  return after.map((h, i) => h !== before[i]);
}

describe("what a stretch is drawn from", () => {
  it("editing one sequence leaves the other as it was", () => {
    expect(changed(edited("part-a.tsx", "color: tint()", "color: tint(), big: 1"))).toEqual([false, true]);
    expect(changed(edited("part-a.tsx", "light: DAY }", "light: DAY, fog: 1 }"))).toEqual([true, false]);
  });

  it("follows shared constants to whoever uses them, and no one else", () => {
    expect(changed(edited("common.tsx", `NIGHT = "night"`, `NIGHT = "dusk"`))).toEqual([false, true]);
    expect(changed(edited("common.tsx", `"#fff"`, `"#eee"`))).toEqual([false, true]);
  });

  it("what both use changes both", () => {
    expect(changed(edited("plan.ts", "from: 0", "from: 5"))).toEqual([true, true]);
    expect(changed({ ...SHORT, "words.json": "[1]" })).toEqual([true, true]);
  });

  it("a function that ran while loading counts, though the stretch never called it", () => {
    expect(changed(edited("plan.ts", "SEQS[n].from;", "SEQS[n].from + 1;"))).toEqual([true, true]);
  });

  it("notices a name that now comes from somewhere else", () => {
    const other: Files = { ...SHORT, "night.ts": `export const DAY = "day";` };
    expect(changed({ ...other, "part-a.tsx": other["part-a.tsx"].replace("import { DAY, NIGHT, tint }", `import { DAY } from "./night";\n import { NIGHT, tint }`) })).toEqual([true, false]);
  });

  it("without knowing what ran, everything counts", () => {
    const all = (files: Files) => stretchCode(graphOf(files), "Short").hash;
    expect(all(edited("part-a.tsx", "color: tint()", "color: 1"))).not.toBe(all(SHORT));
  });
});

describe("what could reach a stretch without being named by it", () => {
  const withCommon = (code: string, use = ""): Files => ({ ...SHORT, "common.tsx": SHORT["common.tsx"] + code, "part-a.tsx": SHORT["part-a.tsx"] + use });

  it("a statement that runs on its own counts for all", () => {
    const base = withCommon(`globalThis.mood = 1;`);
    expect(changed(withCommon(`globalThis.mood = 2;`), base)).toEqual([true, true]);
  });

  it("whoever fills a shared list while loading counts for those who read it", () => {
    const list = (n: number) => `
      export const CARS = [];
      const park = (x) => { CARS.push(x); return x; };
      export const red = park(${n});
      export const Lot = () => CARS.length;`;
    const use = `
      import { Lot } from "./common";
      const scene3 = Lot;
      scene1.lot = scene3;`;
    const base = withCommon(list(1), use);
    expect(changed(withCommon(list(2), use), base)).toEqual([true, true]);
  });

  it("follows a shared thing under another name, inside a copy, and through a function that changes what it's given", () => {
    const g = graphOf({
      "Short.tsx": `
        export const TREES = [{ x: 1 }];
        const move = (list) => { for (const t of list) t.x = 2; };
        const other = TREES;
        const a = (() => { const copy = [...TREES]; copy[0].x = 3; return copy; })();
        const b = (() => { const copy = [...TREES]; copy.push(1); copy.sort(); return copy; })();
        const c = move(TREES);
        const d = (() => { const box = {}; box.list = TREES; box.list.push(1); return 1; })();
        const e = TREES.map((t) => ({ ...t, x: 5 }));
        export const Short = () => [TREES, other];`,
    });
    const trees = g.decls.find((d: { names: string[] }) => d.names.includes("TREES"));
    const writers = [...(g.writers.get(trees) ?? [])].map((d: { names: string[] }) => d.names[0]).sort();
    expect(writers).toEqual(["a", "c", "d"]);
  });

  it("code that can't be read from outside makes the scene one piece", () => {
    const base = withCommon(`export const load = (n) => import("./" + n);`);
    expect(changed({ ...base, "part-a.tsx": base["part-a.tsx"].replace("color: tint()", "color: 1") }, base)).toEqual([true, true]);
  });
});

describe("the functions that didn't run", () => {
  const fn = (functionName: string, count: number) => ({ functionName, ranges: [{ count }] });

  it("are the ones Chrome listed without a run, under the bundle's names too", () => {
    const g = graphOf(SHORT);
    const page = [fn("Short", 1), fn("part_a_Seq1", 1), fn("Seq2", 0), fn("tint_0", 0), fn("lengthOf", 1)];
    expect([...idleFunctions(g, [page])].sort()).toEqual(["Seq2", "tint"]);
    // One tab drew what the other didn't.
    const other = [fn("Short", 1), fn("Seq1", 0), fn("Seq2", 1), fn("tint", 0), fn("lengthOf", 1)];
    expect([...idleFunctions(g, [page, other])]).toEqual(["tint"]);
  });

  it("leave out any that wasn't listed, or everything without a list", () => {
    const g = graphOf(SHORT);
    expect([...idleFunctions(g, [[fn("Seq2", 0)]])]).toEqual(["Seq2"]);
    expect(idleFunctions(g, []).size).toBe(0);
  });
});
