// The plugins Nyxs ships, as someone updating from an older version gets them: the real app,
// built like a release (the production build is what dropped `.claude-plugin/` in 0.8.90), starts
// on a data folder that already has theme-examples installed and enabled and has never seen
// nyxs-themes. It must install nyxs-themes on that first start and answer
// `/custom-theme sakura-drift` with it. See e2e-native/README.md.
//
//   node e2e-native/bundledPlugins.ts             build the test app, then run
//   node e2e-native/bundledPlugins.ts --no-build

import type { ChildProcess } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { APP_EXE, ROOT, SERVER_PORT, build } from "./build.mjs";
import { nativeDriver } from "./drivers.mjs";
import { FakeServer, USER } from "./fakeServer.ts";
import { ENTER, Session, sessionToken, startDriver, type ElementRef } from "./webdriver.ts";

const MARKETPLACE = "claude-plugins-official";
const EXAMPLES = `theme-examples@${MARKETPLACE}`;
const OURS = `nyxs-themes@${MARKETPLACE}`;

/** `~/.nyxs` of someone on 0.8.89: theme-examples installed, seeded and enabled, nothing else. */
function seedOlderInstall(home: string): string {
  const nyxs = path.join(home, ".nyxs");
  const plugins = path.join(nyxs, "plugins");
  // NYXS_THEME_EXAMPLES_DIR: another copy, such as the marketplace's newer one an older Nyxs updated to.
  const source = process.env.NYXS_THEME_EXAMPLES_DIR ?? path.join(ROOT, "resources/plugins/theme-examples");
  const version = JSON.parse(readFileSync(path.join(source, ".claude-plugin/plugin.json"), "utf8")).version as string;
  const location = path.join(plugins, "cache", MARKETPLACE, "theme-examples", version.replace(/[^\w.-]/g, "_"));
  cpSync(source, location, { recursive: true });
  writeFileSync(
    path.join(plugins, "installed_plugins.json"),
    JSON.stringify({ version: 1, plugins: [{ id: EXAMPLES, plugin: "theme-examples", marketplace: MARKETPLACE, version, installLocation: location, installedAt: Date.now() }] }, null, 2),
  );
  writeFileSync(path.join(plugins, "bundled-seeded.json"), JSON.stringify({ seeded: [EXAMPLES] }));
  writeFileSync(path.join(nyxs, "settings.json"), JSON.stringify({ enabledPlugins: [EXAMPLES] }, null, 2));
  return plugins;
}

async function main() {
  if (!process.argv.includes("--no-build")) build();
  if (!existsSync(APP_EXE)) throw new Error(`${APP_EXE} is missing: run without --no-build.`);

  const root = mkdtempSync(path.join(tmpdir(), "nyxs-e2e-plugins-"));
  const dataDir = path.join(root, "data");
  const project = path.join(root, "project");
  mkdirSync(path.join(dataDir, "home", ".nyxs", "plugins"), { recursive: true });
  mkdirSync(project, { recursive: true });
  const plugins = seedOlderInstall(path.join(dataDir, "home"));

  const server = new FakeServer();
  let driver: ChildProcess | null = null;
  let session: Session | null = null;
  let keep = !!process.env.NYXS_E2E_NATIVE_KEEP;
  let failed = false;
  try {
    await server.start(SERVER_PORT);
    driver = await startDriver(dataDir, await nativeDriver());
    session = await Session.start(APP_EXE);
    const s = session;
    await s.waitFor("the app to load", "return !!window.__TAURI_INTERNALS__ && location.protocol.startsWith('http') && document.readyState === 'complete'", 60_000);
    const uid = String(USER.id);
    const signedIn = await s.executeAsync<unknown>(
      `const [token, uid, ws, done] = arguments;
       const invoke = window.__TAURI_INTERNALS__.invoke;
       (async () => {
         await invoke("nyxs_secret_set", { account: "auth:session", secret: token });
         localStorage.setItem("nyxs.language.v1", "en-US");
         localStorage.setItem("optimicer.providers.adopted.v1", "1");
         localStorage.setItem("optimicer.workspace.v1::" + uid, ws);
         localStorage.setItem("optimicer.recentWorkspaces.v1::" + uid, JSON.stringify([ws]));
         done(true);
       })().catch((e) => done(String(e)));`,
      sessionToken(),
      uid,
      project,
    );
    if (signedIn !== true) throw new Error(`Couldn't sign in: ${String(signedIn)}`);
    await s.execute("location.reload()");

    const checks: { name: string; run: () => Promise<void> }[] = [
      {
        name: "the first start installs and turns on nyxs-themes, with its manifest",
        run: async () => {
          const deadline = Date.now() + 60_000;
          let last = "";
          while (Date.now() < deadline) {
            last = readFileSync(path.join(plugins, "installed_plugins.json"), "utf8");
            const entry = (JSON.parse(last).plugins as { id: string; installLocation: string }[]).find((p) => p.id === OURS);
            if (entry && existsSync(path.join(entry.installLocation, ".claude-plugin", "plugin.json"))) {
              const settings = readFileSync(path.join(dataDir, "home", ".nyxs", "settings.json"), "utf8");
              if (!settings.includes(OURS)) throw new Error(`installed but not turned on: ${settings}`);
              return;
            }
            await new Promise((r) => setTimeout(r, 500));
          }
          // Why: a failed install is only a console warning, and the next session switch tries again.
          await s.execute(`window.__warns = []; const w = console.warn; console.warn = (...a) => { window.__warns.push(a.map((x) => x instanceof Error ? x.stack || x.message : String(x)).join(" ")); w(...a); };`);
          const fresh = await s.button("New session", 5000).catch(() => null);
          if (fresh) await s.click(fresh);
          await new Promise((r) => setTimeout(r, 5000));
          const warns = await s.execute<string[]>("return window.__warns");
          throw new Error(`nyxs-themes wasn't installed: ${last}\n      console: ${JSON.stringify(warns).slice(0, 1500)}`);
        },
      },
      {
        name: "/custom-theme sakura-drift applies Sakura Drift",
        run: async () => {
          const box = await s.waitFor<ElementRef>("the composer", `return document.querySelector('textarea[aria-label="Type your coding request…"]')`, 60_000);
          const notNow = await s.button("Not now", 3000).catch(() => null);
          if (notNow) await s.click(notNow);
          await s.type(box, "/custom-theme sakura-drift");
          await new Promise((r) => setTimeout(r, 500));
          await s.type(box, ENTER);
          await s.waitForText("Sakura Drift applied", 30_000);
        },
      },
    ];

    for (const check of checks) {
      try {
        await check.run();
        console.log(`  ✓ ${check.name}`);
      } catch (e) {
        failed = true;
        console.log(`  ✗ ${check.name}\n      ${e instanceof Error ? e.message : e}`);
        try {
          writeFileSync(path.join(root, "failure.png"), await s.screenshot());
          writeFileSync(path.join(root, "failure.txt"), await s.execute<string>("return document.body.innerText"));
          console.log(`      screenshot and text in ${root}`);
          keep = true;
        } catch {
          // The window may be gone already.
        }
        break;
      }
    }
  } finally {
    await session?.end();
    // Only processes this run started, by handle: never anything by name.
    driver?.kill();
    await server.stop();
    if (!keep) rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    else console.log(`  kept ${root}`);
  }
  process.exitCode = failed ? 1 : 0;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
