import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

// What the app's start loads is what src/main.tsx reaches through static imports. These modules
// load later, each through its own `import()`; one static import of them from anything the start
// reaches puts them back in the main bundle, and nothing else would say so.
const LOADED_LATER = [
  // The agent (agentLoader.ts).
  "src/lib/ai.ts",
  "src/lib/agentTurn.ts",
  "src/lib/agentTools.ts",
  "src/lib/turnRequest.ts",
  "src/lib/modelClient.ts",
  "src/lib/callModel.ts",
  // The video tools and the editor's engine (videoToolCatalog.ts).
  "src/lib/videoTools.ts",
  "src/lib/video/videoControl.ts",
  // The Design editor's icons (claudeIconsBasic.tsx has the start's).
  "src/components/artifacts/design/claudeIcons.tsx",
  // A project's overview and settings (ProjectFrame.tsx).
  "src/components/projects/ProjectOverview.tsx",
  "src/components/projects/ProjectSettingsDialog.tsx",
  // Every language, English too: only the one shown loads (i18nLocales.ts).
  ...["en-US", "es-ES", "fr-FR", "de-DE", "hi-IN", "id-ID", "it-IT", "ja-JP", "ko-KR", "pt-BR"].map((l) => `src/locales/${l}.ts`),
];

const ROOT = path.resolve(import.meta.dirname, "../../..");
const SRC = path.join(ROOT, "src");
const EXTS = [".ts", ".tsx", "/index.ts", "/index.tsx"];
const rel = (f: string) => path.relative(ROOT, f).replace(/\\/g, "/");

function resolve(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = path.join(SRC, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
  else return null;
  base = base.replace(/\?.*$/, "");
  if (fs.existsSync(base) && fs.statSync(base).isFile()) return base;
  for (const e of EXTS) if (fs.existsSync(base + e)) return base + e;
  return null;
}

/** A module's static imports and re-exports, without the type-only ones (erased). */
function staticImports(file: string): string[] {
  if (!/\.tsx?$/.test(file)) return [];
  const text = fs.readFileSync(file, "utf8");
  const out: string[] = [];
  const re = /^\s*(import|export)\s+(?!type\b)([\s\S]*?)\bfrom\s+["']([^"']+)["']|^\s*import\s+["']([^"']+)["']/gm;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const clause = (m[2] ?? "").trim();
    const names = clause.replace(/[{}\s]/g, "").split(",").filter(Boolean);
    if (m[1] && /^\{[^}]*\}$/.test(clause) && names.every((n) => n.startsWith("type"))) continue;
    const target = resolve(file, m[3] ?? m[4]);
    if (target) out.push(target);
  }
  return out;
}

/** Every module the start reaches, each with the one that brought it in. */
function startupGraph(): Map<string, string | null> {
  const start = path.join(SRC, "main.tsx");
  const from = new Map<string, string | null>([[start, null]]);
  const queue = [start];
  while (queue.length) {
    const file = queue.shift()!;
    for (const next of staticImports(file)) {
      if (from.has(next)) continue;
      from.set(next, file);
      queue.push(next);
    }
  }
  return from;
}

describe("what the app's start loads", () => {
  it("leaves out what loads later", () => {
    const graph = startupGraph();
    expect(graph.size).toBeGreaterThan(300);
    const found = LOADED_LATER.flatMap((target) => {
      const file = path.join(ROOT, target);
      if (!graph.has(file)) return [];
      const chain: string[] = [];
      for (let f: string | null | undefined = file; f; f = graph.get(f)) chain.unshift(rel(f));
      return [chain.join(" → ")];
    });
    expect(found, "a static import brings these into the start; import() them instead").toEqual([]);
  });
});
