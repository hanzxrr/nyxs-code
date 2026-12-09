// Builds the WhatsApp helper (src-tauri/whatsapp, Go + whatsmeow) into
// src-tauri/whatsapp/dist/nyxs-whatsapp[.exe], which `bundle.resources` carries in the app.
//
// `--target <rust triple>` builds for that desktop target (release.yml, one per build job);
// without it, for this computer. `--if-stale` is what `tauri dev` runs: it builds only when the
// binary is older than the Go sources, and a missing Go or a failed build doesn't stop the app
// from starting (the WhatsApp connector just says the helper is missing).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "src-tauri", "whatsapp");
const dist = join(root, "dist");
const args = process.argv.slice(2);
const onlyIfStale = args.includes("--if-stale");
const targetAt = args.indexOf("--target");
const target = targetAt >= 0 ? args[targetAt + 1] : undefined;

/** GOOS/GOARCH for a Rust target triple, or for this computer without one. */
function goTarget(triple) {
  if (!triple) {
    const goos = { win32: "windows", darwin: "darwin", linux: "linux" }[process.platform];
    const goarch = { x64: "amd64", arm64: "arm64" }[process.arch];
    return { goos, goarch };
  }
  const goarch = triple.startsWith("aarch64") ? "arm64" : "amd64";
  const goos = triple.includes("windows") ? "windows" : triple.includes("apple") ? "darwin" : "linux";
  return { goos, goarch };
}

function findGo() {
  const candidates = ["go"];
  if (process.platform === "win32") candidates.push("C:\\Program Files\\Go\\bin\\go.exe");
  else candidates.push("/usr/local/go/bin/go", "/opt/homebrew/bin/go");
  for (const go of candidates) {
    try {
      execFileSync(go, ["version"], { stdio: "ignore" });
      return go;
    } catch {
      // Not this one.
    }
  }
  return null;
}

function newestSource() {
  const files = readdirSync(root)
    .filter((f) => f.endsWith(".go") || f === "go.mod" || f === "go.sum")
    .map((f) => join(root, f));
  return Math.max(...files.map((f) => statSync(f).mtimeMs));
}

const { goos, goarch } = goTarget(target);
const out = join(dist, goos === "windows" ? "nyxs-whatsapp.exe" : "nyxs-whatsapp");

try {
  // A stale check only makes sense for this computer's own build.
  if (onlyIfStale && existsSync(out) && statSync(out).mtimeMs >= newestSource()) process.exit(0);
  const go = findGo();
  if (!go) throw new Error("Go isn't installed (https://go.dev/dl/)");
  mkdirSync(dist, { recursive: true });
  execFileSync(go, ["build", "-trimpath", "-ldflags", "-s -w", "-o", out, "."], {
    cwd: root,
    stdio: "inherit",
    // Pure Go (modernc SQLite): no C toolchain, so any runner can build any target.
    env: { ...process.env, CGO_ENABLED: "0", GOOS: goos, GOARCH: goarch },
  });
  console.log(`built ${out} (${goos}/${goarch})`);
} catch (err) {
  if (!onlyIfStale) throw err;
  console.warn(`Couldn't build the WhatsApp helper; the WhatsApp connector won't work: ${err.message}`);
}
