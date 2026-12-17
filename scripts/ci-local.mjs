#!/usr/bin/env node
// Runs the checks of .github/workflows/ci.yml on this PC before a push, so a red run (and the
// paid CI minutes of the fix after it) doesn't happen. Only the areas the change touches run.
//
//   node scripts/ci-local.mjs            the working tree, against origin/main
//   node scripts/ci-local.mjs --all      every area, whatever changed
//   node scripts/ci-local.mjs --no-linux without the Docker pass (vitest then runs on Windows)
//   node scripts/ci-local.mjs --e2e      also the Playwright end-to-end tests
//   node scripts/ci-local.mjs --pre-push (from .githooks/pre-push) the commits being pushed
//
// Steps that give the same on any OS (fmt, lint, types, build) run here; vitest and the ubuntu
// side of the Rust jobs run in Docker on Ubuntu 22.04, as CI does: tests that passed on Windows
// failed there on directory order (ext4 hashes it), port reuse and timing, and vitest is slower
// here than there. NYXS_CI_LINUX=0 skips the Docker pass of a pre-push.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = new Set(process.argv.slice(2));
const win = process.platform === "win32";
const ZERO = /^0+$/;

// With `stdio: "ignore"` there's no output to return: null.
const git = (argv, opts = {}) => (execFileSync("git", argv, { cwd: repo, encoding: "utf8", maxBuffer: 1 << 28, ...opts }) ?? "").trim();
const lines = (s) => s.split("\n").map((l) => l.trim()).filter(Boolean);

function fail(msg) {
  console.error(`\n✗ ci-local: ${msg}`);
  process.exit(1);
}

/** Runs one step in `cwd`, printing it like a CI step; stops everything when it fails. `tool`:
 *  a step of this script's own (the Docker image), which CI doesn't have. */
function step(name, cmd, argv, cwd, tool = false) {
  console.log(`\n▶ ${name}  (${path.relative(repo, cwd) || "."}$ ${[cmd, ...argv].join(" ")})`);
  const started = Date.now();
  const r = spawnSync(cmd, argv, { cwd, stdio: "inherit", shell: win });
  if (r.status !== 0) fail(tool ? `"${name}" failed: a problem of this script, not of the code.` : `"${name}" failed — the same step would fail on CI.`);
  console.log(`  ✓ ${name} (${Math.round((Date.now() - started) / 1000)} s)`);
}

// ---- what changed --------------------------------------------------------------------------

/** CI's `paths-ignore`: these never start a run. `*.md` there matches the repository root only. */
const ignoredByCi = (f) => f.startsWith(".claude/") || f.startsWith("docs/") || (!f.includes("/") && f.endsWith(".md"));

function areasOf(files) {
  const counted = files.filter((f) => !ignoredByCi(f));
  const inTauri = (f) => f.startsWith("src-tauri/");
  const rustOnly = (f) => /\.(rs|toml|lock)$/.test(f) || f.startsWith("src-tauri/icons/");
  return {
    // Vitest also reads files under src-tauri (the page bridge's .js, tauri.conf.json).
    web: counted.some((f) => !inTauri(f) || !rustOnly(f)),
    rust: counted.some((f) => inTauri(f) && !f.startsWith("src-tauri/remote/") && !f.startsWith("src-tauri/whatsapp/")),
    remote: counted.some((f) => f.startsWith("src-tauri/remote/")),
    whatsapp: counted.some((f) => f.startsWith("src-tauri/whatsapp/")),
    tests: counted.some((f) => /(__tests__\/|\.test\.|\.spec\.|^e2e\/)/.test(f)),
  };
}

/** The pushes git describes on a pre-push hook's stdin, without deletes and tags (CI skips tags). */
function pushedCommits() {
  const input = readFileSync(0, "utf8");
  const out = [];
  for (const line of lines(input)) {
    const [, localSha, remoteRef, remoteSha] = line.split(/\s+/);
    if (!localSha || ZERO.test(localSha) || remoteRef.startsWith("refs/tags/")) continue;
    const base = ZERO.test(remoteSha) ? git(["merge-base", localSha, "origin/main"]) : remoteSha;
    out.push({ sha: localSha, files: lines(git(["diff", "--name-only", `${base}...${localSha}`])) });
  }
  return out;
}

function workingTreeFiles() {
  const base = git(["merge-base", "HEAD", "origin/main"]);
  return [...new Set([...lines(git(["diff", "--name-only", base])), ...lines(git(["ls-files", "--others", "--exclude-standard"]))])];
}

// ---- where the checks run ------------------------------------------------------------------

/**
 * A worktree of its own (in the temp folder, kept between runs so cargo's target stays warm)
 * checked out at `sha`: the commit being pushed, not the shared checkout, where other sessions
 * may have work half done. It reuses this checkout's node_modules.
 */
function worktreeAt(sha) {
  const dir = path.join(os.tmpdir(), "nyxs-ci-local");
  if (!existsSync(path.join(dir, ".git"))) {
    rmSync(dir, { recursive: true, force: true });
    git(["worktree", "prune"]);
    git(["worktree", "add", "--detach", dir, sha], { stdio: "ignore" });
  } else {
    git(["checkout", "--detach", "--force", sha], { cwd: dir, stdio: "ignore" });
    git(["clean", "-fdq"], { cwd: dir });
  }
  const modules = path.join(dir, "node_modules");
  if (!existsSync(modules)) {
    if (win) execFileSync("cmd", ["/c", "mklink", "/J", modules, path.join(repo, "node_modules")], { stdio: "ignore" });
    else execFileSync("ln", ["-s", path.join(repo, "node_modules"), modules]);
  }
  const lockHere = git(["rev-parse", `${sha}:package-lock.json`]);
  const lockThere = git(["hash-object", path.join(repo, "package-lock.json")]);
  if (lockHere !== lockThere) console.warn("! package-lock.json differs from this checkout's: run npm ci here if a step fails on a dependency.");
  return dir;
}

// ---- the checks ----------------------------------------------------------------------------

/** CI's steps for the touched areas, cheap ones first so a slip fails in seconds. */
function runNative(cwd, areas) {
  const tauri = path.join(cwd, "src-tauri");
  const remote = path.join(tauri, "remote");
  const wa = path.join(tauri, "whatsapp");
  if (areas.rust) step("Rustfmt", "cargo", ["fmt", "--check"], tauri);
  if (areas.remote) step("Rustfmt (remote)", "cargo", ["fmt", "--check"], remote);
  if (areas.whatsapp) {
    const unformatted = spawnSync("gofmt", ["-l", "."], { cwd: wa, encoding: "utf8", shell: win });
    if (unformatted.error || unformatted.status !== 0) console.warn("! gofmt not found: the whatsapp job isn't checked here.");
    else if (unformatted.stdout.trim()) fail(`Run gofmt -w on: ${unformatted.stdout.trim()}`);
    else {
      step("Go vet", "go", ["vet", "./..."], wa);
      // Into a temp file: on Windows `go build -o NUL` can't create the device as a folder.
      const out = path.join(os.tmpdir(), `nyxs-ci-whatsapp-${process.pid}`);
      for (const target of ["windows/amd64", "darwin/arm64", "darwin/amd64", "linux/amd64"]) {
        const [goos, goarch] = target.split("/");
        const r = spawnSync("go", ["build", "-o", out, "."], { cwd: wa, stdio: "inherit", shell: win, env: { ...process.env, CGO_ENABLED: "0", GOOS: goos, GOARCH: goarch } });
        rmSync(out, { force: true });
        if (r.status !== 0) fail(`go build for ${target} failed.`);
      }
      console.log("  ✓ Go build (every target)");
    }
  }
  if (areas.web) {
    step("Lint", "npm", ["run", "lint"], cwd);
    step("Typecheck e2e", "node", ["node_modules/typescript/bin/tsc", "-p", "tsconfig.e2e.json", "--noEmit"], cwd);
    step("Typecheck and build", "npm", ["run", "build"], cwd);
    // CI runs vitest on Ubuntu only: here too, in the Linux pass. Windows is slower at some of
    // them (the diff loader's 6000 files take ~54 s of their 60 s here) and failed for nothing.
    if (!linuxWanted) {
      console.warn("! Without the Linux pass, vitest runs on Windows, which CI never does: a timeout here may pass there.");
      step("Tests (Windows)", "node", ["node_modules/vitest/vitest.mjs", "run"], cwd);
    }
    if (args.has("--e2e")) step("E2E tests", "npm", ["run", "test:e2e"], cwd);
  }
  if (areas.rust) {
    mkdirSync(path.join(cwd, "dist"), { recursive: true });
    step("Clippy", "cargo", ["clippy", "--all-targets", "--locked", "--", "-D", "warnings"], tauri);
    step("Rust tests", "cargo", ["test", "--lib", "--locked"], tauri);
  }
  if (areas.remote) {
    step("Clippy (remote)", "cargo", ["clippy", "--all-targets", "--locked", "--", "-D", "warnings"], remote);
    step("Tests (remote)", "cargo", ["test", "--locked"], remote);
  }
}

// ---- Linux, in Docker ----------------------------------------------------------------------

function dockerUp() {
  if (spawnSync("docker", ["info"], { stdio: "ignore", shell: win }).status === 0) return;
  if (!win) fail("Docker isn't running: start it and try again.");
  // Installed for all users, or for this user only (the installer's per-user option).
  const exe = [
    path.join(process.env.ProgramFiles || "C:\\Program Files", "Docker", "Docker", "Docker Desktop.exe"),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs", "DockerDesktop", "Docker Desktop.exe"),
  ].find((p) => p && existsSync(p));
  if (!exe) fail("Docker isn't running and Docker Desktop isn't installed.");
  console.log("\n▶ Starting Docker Desktop…");
  spawn(exe, [], { detached: true, stdio: "ignore" }).unref();
  const until = Date.now() + 180_000;
  while (Date.now() < until) {
    if (spawnSync("docker", ["info"], { stdio: "ignore", shell: win }).status === 0) return console.log("  ✓ Docker is up");
    spawnSync(win ? "timeout" : "sleep", win ? ["/t", "3", "/nobreak"] : ["3"], { stdio: "ignore", shell: win });
  }
  fail("Docker Desktop didn't start within 3 minutes.");
}

/** The image, rebuilt when its Dockerfile or .nvmrc change, and weekly for a current Rust stable. */
function linuxImage() {
  const dockerfile = path.join(repo, "scripts", "ci-linux", "Dockerfile");
  const node = readFileSync(path.join(repo, ".nvmrc"), "utf8").trim();
  const week = Math.floor(Date.now() / (7 * 86_400_000));
  const tag = `nyxs-ci-linux:${createHash("sha1").update(readFileSync(dockerfile)).update(node).update(String(week)).digest("hex").slice(0, 12)}`;
  if (spawnSync("docker", ["image", "inspect", tag], { stdio: "ignore", shell: win }).status !== 0) {
    step("Build the Linux image (once a week)", "docker", ["build", "-t", tag, "--build-arg", `NODE_VERSION=${node}`, path.dirname(dockerfile)], repo, true);
  }
  return tag;
}

/** A git tree of the working tree as it would be committed (LF endings, .gitignore applied). */
function workingTreeTree() {
  const index = path.join(os.tmpdir(), `nyxs-ci-index-${process.pid}`);
  const env = { ...process.env, GIT_INDEX_FILE: index };
  try {
    git(["read-tree", "HEAD"], { env });
    git(["add", "-A"], { env });
    return git(["write-tree"], { env });
  } finally {
    rmSync(index, { force: true });
  }
}

function runLinux(treeish, areas) {
  dockerUp();
  const image = linuxImage();
  const script = [
    "set -euo pipefail",
    // As on GitHub's runners: `localhost` is 127.0.0.1 alone. Docker also names ::1 localhost, so
    // a test server bound to "localhost" took ::1 while fetch went to 127.0.0.1 (devServer.test.ts).
    `printf '127.0.0.1 localhost\\n::1 ip6-localhost ip6-loopback\\n' > /etc/hosts`,
    "tar -xf - -C /work",
    // Fresh mtimes, so cargo never takes a changed file for one it already built.
    "find /work -path /work/node_modules -prune -o -path '*/target' -prune -o -type f -exec touch {} +",
    "cd /work",
    areas.web &&
      [
        `lock=$(sha1sum package-lock.json | cut -c1-40)`,
        `if [ "$(cat node_modules/.ci-lock 2>/dev/null)" != "$lock" ]; then find node_modules -mindepth 1 -maxdepth 1 -exec rm -rf {} +; npm ci --no-audit --no-fund; echo "$lock" > node_modules/.ci-lock; fi`,
        // A longer default for hooks: this pass looks for what Linux does differently (file order,
        // ports, localhost, git's answers), not for speed, and here `git remote set-head` took ~4 s
        // under vitest (3 ms from bash, fast on CI), so archiveGuard's 10 s setup timed out.
        // 4 workers, as on GitHub's 4-CPU runners: one per CPU of this bigger VM ran twice the
        // git-heavy suites at once. The CPUs stay free for cargo, which uses them all.
        `echo "▶ Tests (Linux)"; node node_modules/vitest/vitest.mjs run --hookTimeout=60000 --maxWorkers=4`,
      ].join("\n"),
    areas.rust && `mkdir -p dist; cd src-tauri; echo "▶ Clippy (Linux)"; cargo clippy --all-targets --locked -- -D warnings; echo "▶ Rust tests (Linux)"; cargo test --lib --locked; cd /work`,
    areas.remote && `cd src-tauri/remote; echo "▶ Clippy and tests (remote, Linux)"; cargo clippy --all-targets --locked -- -D warnings; cargo test --locked; cd /work`,
  ]
    .filter(Boolean)
    .join("\n");
  console.log(`\n▶ Linux (${image}): ${Object.keys(areas).filter((a) => areas[a] && a !== "tests" && a !== "whatsapp").join(", ")}`);
  const started = Date.now();
  const docker = spawn(
    "docker",
    [
      "run", "--rm", "-i",
      "-v", "nyxs-ci-node-modules:/work/node_modules",
      "-v", "nyxs-ci-npm:/root/.npm",
      "-v", "nyxs-ci-cargo-registry:/usr/local/cargo/registry",
      "-v", "nyxs-ci-target:/work/src-tauri/target",
      "-v", "nyxs-ci-remote-target:/work/src-tauri/remote/target",
      image, "bash", "-c", script,
    ],
    { stdio: ["pipe", "inherit", "inherit"] },
  );
  // CI checks out with LF endings: the archive is the repository's own bytes, not this PC's CRLF.
  const archive = spawn("git", ["-c", "core.autocrlf=false", "archive", "--format=tar", treeish], { cwd: repo, stdio: ["ignore", "pipe", "inherit"] });
  archive.stdout.pipe(docker.stdin);
  return new Promise((resolve) => {
    docker.on("close", (code) => {
      if (code !== 0) fail("the Linux pass failed — CI's Ubuntu jobs would fail the same way.");
      console.log(`  ✓ Linux (${Math.round((Date.now() - started) / 1000)} s)`);
      resolve();
    });
  });
}

// ---- one run at a time ---------------------------------------------------------------------

/**
 * Several sessions share this PC: two runs at once fought over the CPU and over the same Docker
 * caches (cargo's target, the temp worktree) and both crawled. The second waits for the first.
 */
async function oneAtATime() {
  const lock = path.join(os.tmpdir(), "nyxs-ci-local.lock");
  const alive = (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  let told = false;
  for (;;) {
    try {
      writeFileSync(lock, String(process.pid), { flag: "wx" });
      const release = () => rmSync(lock, { force: true });
      process.on("exit", release);
      for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => process.exit(130));
      return;
    } catch {
      const owner = Number(readFileSync(lock, "utf8")) || 0;
      if (!owner || !alive(owner)) {
        rmSync(lock, { force: true });
        continue;
      }
      if (!told) console.log(`ci-local: another run (pid ${owner}) is checking; waiting for it to end…`);
      told = true;
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

// ---- main ----------------------------------------------------------------------------------

await oneAtATime();

const all = { web: true, rust: true, remote: true, whatsapp: true, tests: true };
// The Linux pass is where vitest runs, as on CI, and the ubuntu side of the Rust jobs. Off only
// when asked (--no-linux, or NYXS_CI_LINUX=0 for a push).
const linuxWanted = !args.has("--no-linux") && process.env.NYXS_CI_LINUX !== "0";
const needsLinux = (a) => a.web || a.rust || a.remote;

if (args.has("--pre-push")) {
  for (const { sha, files } of pushedCommits()) {
    const areas = areasOf(files);
    if (!areas.web && !areas.rust && !areas.remote && !areas.whatsapp) {
      console.log(`ci-local: ${sha.slice(0, 8)} only touches what CI ignores; nothing to check.`);
      continue;
    }
    console.log(`ci-local: checking ${sha.slice(0, 8)} (${files.length} files changed) before the push`);
    runNative(worktreeAt(sha), areas);
    if (linuxWanted && needsLinux(areas)) await runLinux(sha, areas);
  }
} else {
  const areas = args.has("--all") ? all : areasOf(workingTreeFiles());
  if (!areas.web && !areas.rust && !areas.remote && !areas.whatsapp) {
    console.log("ci-local: nothing changed that CI checks (against origin/main). --all checks everything.");
    process.exit(0);
  }
  runNative(repo, areas);
  if (linuxWanted && needsLinux(areas)) await runLinux(workingTreeTree(), areas);
}
console.log("\n✓ ci-local: everything CI checks passed here.");
