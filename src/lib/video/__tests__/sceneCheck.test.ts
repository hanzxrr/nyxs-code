import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SERVE = path.resolve("src-tauri/resources/video-template/nyxs/serve.mjs");

// The video runtime's packages aren't installed here, so a stand-in for esbuild keeps the one rule
// that made every scene fail. The real one runs in src-tauri/src/video/tools_e2e_tests.rs.
const ESBUILD = `
exports.build = async (o) => {
  const fail = (text, location = null) => { throw Object.assign(new Error(text), { errors: [{ text, location }] }); };
  if (o.write !== false) fail("the check must not write");
  if (!o.outdir && !o.outfile && Object.values(o.loader ?? {}).includes("file")) fail('Cannot use the "file" loader without an output path');
  const lines = o.stdin.contents.split("\\n");
  const line = lines.findIndex((l) => l.includes("(;"));
  if (line >= 0) fail('Unexpected ";"', { file: "scenes/" + require("node:path").basename(o.stdin.sourcefile), line: line + 1, column: lines[line].indexOf("(;") + 1, lineText: lines[line] });
  return { errors: [], warnings: [], outputFiles: [] };
};
`;

let root: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "nyxs-scene-check-"));
  const pkg = (name: string, files: Record<string, string> = {}) => {
    const dir = path.join(root, "project", "node_modules", name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name, version: "4.0.0", main: "index.js" }));
    for (const [file, text] of Object.entries(files)) writeFileSync(path.join(dir, file), text);
  };
  // A project with the whole Remotion family brings its own core, so the check builds none first.
  for (const name of ["remotion", "react-dom", "@remotion/player", "@remotion/transitions", "@remotion/captions", "@remotion/google-fonts"]) pkg(name);
  pkg("esbuild", { "index.js": ESBUILD });
  writeFileSync(path.join(root, "project", "package.json"), "{}");
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

function check(file: string, source: string) {
  const r = spawnSync(process.execPath, [SERVE, "--project", path.join(root, "project"), "--outdir", path.join(root, "out"), "--check-scene", file], { input: source, encoding: "utf8" });
  const line = r.stdout.split("\n").find((l) => l.startsWith("NYXS_SCENE_CHECK="));
  if (!line) throw new Error(`no result: ${r.stderr}`);
  return JSON.parse(line.slice("NYXS_SCENE_CHECK=".length));
}

describe("checking a scene before it is written", () => {
  it("accepts a valid scene and writes no file", () => {
    expect(check("Good.tsx", "export default () => null;\n")).toEqual({ ok: true, errors: [] });
    expect(existsSync(path.join(root, "project", "scenes"))).toBe(false);
    expect(readdirSync(path.join(root, "out"), { recursive: true, withFileTypes: true }).filter((e) => e.isFile())).toEqual([]);
  });

  it("says the file, line and column of a syntax error", () => {
    expect(check("Bad.tsx", "const a = 1;\nexport default () => (;\n")).toEqual({
      ok: false,
      errors: [{ file: "scenes/Bad.tsx", line: 2, column: 23, text: 'Unexpected ";"', lineText: "export default () => (;" }],
    });
  });
});
