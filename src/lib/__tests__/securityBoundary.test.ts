import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, posix, relative } from "node:path";

// The app's real security boundary is that no foreign code runs in its own webview: any script
// there can call Rust, run shell commands included. Its CSP keeps scripts to the app's bundle
// (tested in src-tauri/src/security_config.rs); these checks keep the HTML it shows from
// others (the agent's visuals and mockups, pages, markdown) out of it too.

const SRC = join(__dirname, "..", "..");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return e.name === "__tests__" ? [] : sourceFiles(path);
    return /\.(tsx?|jsx?)$/.test(e.name) ? [path] : [];
  });
}

const files = sourceFiles(SRC).map((path) => ({ path: relative(SRC, path).replace(/\\/g, "/"), text: readFileSync(path, "utf8") }));

/** Each `<iframe …>` element in the source, up to its closing `>` or `/>`. */
function iframes(text: string): string[] {
  return [...text.matchAll(/<iframe\b[\s\S]*?\/?>/g)].map((m) => m[0]);
}

/** Files whose iframe sandbox keeps the page's own origin on purpose, and why that is safe. */
const SAME_ORIGIN: Record<string, string> = {
  // The local page preview: a page of the user's project on the preview host
  // (nyxspreview.localhost:<port>), which isn't the app's origin, so its own origin can't reach
  // the app's window; pages need it for storage, cookies and module scripts.
  "components/views/preview/PreviewPage.tsx": "local page preview",
};

/** Scripts bundled with `?page-script` (vite.config.ts) to run in a webview's own page, not in the
 *  app's, so what they evaluate can't reach Rust; and why they evaluate code. */
const PAGE_SCRIPTS: Record<string, string> = {
  // The YouTube Music engine, in the hidden music webview on YouTube's origin: youtubei.js runs the
  // deciphering functions it cuts out of YouTube's player script.
  "lib/music/youtubeEngine/page.ts": "youtubei.js deciphering in the music webview",
};

describe("security boundary", () => {
  it("sandboxes every iframe that shows foreign HTML, without allow-same-origin", () => {
    const found = files.flatMap(({ path, text }) => iframes(text).map((tag) => ({ path, tag })));
    expect(found.length).toBeGreaterThan(0);
    for (const { path, tag } of found) {
      expect(tag, `${path}: iframe without sandbox`).toMatch(/\bsandbox=/);
      if (SAME_ORIGIN[path]) continue;
      expect(tag, `${path}: iframe must not get allow-same-origin`).not.toMatch(/allow-same-origin/);
    }
  });

  it("never lets a framed page navigate the app's window", () => {
    for (const { path, text } of files) {
      expect(text, `${path}: a sandbox must not allow top navigation`).not.toMatch(/allow-top-navigation/);
    }
  });

  it("keeps the page's own origin only where it is listed", () => {
    for (const path of Object.keys(SAME_ORIGIN)) {
      const file = files.find((f) => f.path === path);
      expect(file, `${path} no longer exists: drop it from SAME_ORIGIN`).toBeTruthy();
      expect(iframes(file!.text).length, `${path}: expected one preview iframe`).toBe(1);
    }
    const others = files.filter(({ path, text }) => !SAME_ORIGIN[path] && /["'`\s]allow-same-origin\b/.test(text)).map((f) => f.path);
    expect(others).toEqual([]);
  });

  it("never writes raw HTML into the app's own page", () => {
    const offenders = files
      .filter(({ text }) => /dangerouslySetInnerHTML|\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write\(/.test(text))
      .map((f) => f.path);
    expect(offenders).toEqual([]);
  });

  it("doesn't evaluate strings as code", () => {
    const offenders = files.filter(({ path, text }) => !PAGE_SCRIPTS[path] && /\beval\(|new Function\(/.test(text)).map((f) => f.path);
    expect(offenders).toEqual([]);
  });

  it("loads the page scripts only into a webview's page, never into the app's", () => {
    // Every import of each file, resolved to its path under src/ (relative or "@/"), with its query.
    const imports = files.flatMap((f) =>
      [...f.text.matchAll(/(?:from\s*|import\(\s*)["']([^"']+)["']/g)].map((m) => {
        const [spec, query = ""] = m[1].split("?");
        const base = spec.startsWith("@/") ? spec.slice(2) : spec.startsWith(".") ? posix.join(posix.dirname(f.path), spec) : null;
        return { from: f.path, target: base?.replace(/\.(tsx?|jsx?)$/, ""), query };
      }),
    );
    for (const path of Object.keys(PAGE_SCRIPTS)) {
      const target = path.replace(/\.ts$/, "");
      const importers = imports.filter((i) => i.target === target);
      expect(importers.length, `${path} is imported nowhere`).toBeGreaterThan(0);
      for (const i of importers) expect(i.query, `${i.from} imports ${path} into the app`).toBe("page-script");
    }
  });
});
