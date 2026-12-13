// Native end-to-end tests: the real app (Rust backend, capabilities, the PowerShell host, the
// window's WebView2) driven over WebDriver, against a temporary data folder and project, with
// the model answered by a local scripted server. See e2e-native/README.md.
//
//   npm run test:e2e-native            build the test app, then run
//   npm run test:e2e-native -- --no-build

import type { ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { APP_EXE, SERVER_PORT, build } from "./build.mjs";
import { nativeDriver } from "./drivers.mjs";
import { FakeServer, MODEL_ID, USER } from "./fakeServer.ts";
import { ENTER, Session, sessionToken, startDriver, type ElementRef } from "./webdriver.ts";

// ── The run ──────────────────────────────────────────────────────────────

type Check = { name: string; run: () => Promise<void> };

async function main() {
  if (!process.argv.includes("--no-build")) build();
  if (!existsSync(APP_EXE)) throw new Error(`${APP_EXE} is missing: run without --no-build.`);

  const root = mkdtempSync(path.join(tmpdir(), "nyxs-e2e-native-"));
  const dataDir = path.join(root, "data");
  const project = path.join(root, "project");
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(project, { recursive: true });
  // A .txt: no formatter or language server runs after the edit (a fresh profile would install
  // and start them, which takes a varying while); the test is about the real edit on disk.
  const appFile = path.join(project, "notes.txt");
  writeFileSync(appFile, "greeting: hello\n");

  const server = new FakeServer();
  let driver: ChildProcess | null = null;
  let session: Session | null = null;
  const results: { name: string; ok: boolean; error?: string }[] = [];
  let keep = !!process.env.NYXS_E2E_NATIVE_KEEP;

  try {
    await server.start(SERVER_PORT);
    driver = await startDriver(dataDir, await nativeDriver());
    session = await Session.start(APP_EXE);
    const s = session;

    // Signed in as the test user, with the scripted model as a custom provider and the temp
    // project open. Secrets go to the data folder's secrets.json (NYXS_DATA_DIR), the rest to
    // this window's own WebView2 profile.
    // The window starts on a blank page (which also gets __TAURI_INTERNALS__, but whose calls
    // the IPC refuses for lack of an origin) and then loads the app.
    await s.waitFor(
      "the app to load",
      "return !!window.__TAURI_INTERNALS__ && location.protocol.startsWith('http') && document.readyState === 'complete'",
      60_000,
    );
    const uid = String(USER.id);
    const seeded = await s.executeAsync<unknown>(
      `const [token, uid, settings, model, ws, done] = arguments;
       const invoke = window.__TAURI_INTERNALS__.invoke;
       (async () => {
         await invoke("nyxs_secret_set", { account: "auth:session", secret: token });
         await invoke("nyxs_secret_set", { account: "provider:" + uid + ":custom", secret: "sk-native" });
         localStorage.setItem("nyxs.language.v1", "en-US");
         localStorage.setItem("optimicer.providers.adopted.v1", "1");
         localStorage.setItem("optimicer.settings.v1::" + uid, JSON.stringify(settings));
         localStorage.setItem("optimicer.selectedModel.v1::" + uid, model);
         localStorage.setItem("optimicer.workspace.v1::" + uid, ws);
         localStorage.setItem("optimicer.recentWorkspaces.v1::" + uid, JSON.stringify([ws]));
         done(true);
       })().catch((e) => done(String(e)));`,
      sessionToken(),
      uid,
      {
        custom: {
          baseUrl: `http://127.0.0.1:${SERVER_PORT}/v1`,
          models: [{ id: `custom:${MODEL_ID}`, apiModel: MODEL_ID, name: "Native model", provider: "custom" }],
          enabled: [`custom:${MODEL_ID}`],
        },
      },
      `custom:${MODEL_ID}`,
      project,
    );
    if (seeded !== true) throw new Error(`Couldn't sign in and set up the app: ${String(seeded)}`);
    await s.execute("location.reload()");

    const checks: Check[] = [
      {
        name: "the app starts signed in with the test project open",
        run: async () => {
          const box = await s.waitFor<ElementRef>("the composer", `return document.querySelector('textarea[aria-label="Type your coding request…"]')`, 60_000);
          if (!box) throw new Error("no composer");
          // The NYXS.md offer for a new project, when it shows.
          const notNow = await s.button("Not now", 3000).catch(() => null);
          if (notNow) await s.click(notNow);
        },
      },
      {
        name: "a turn runs a real command through the shell host and edits a file, asking first",
        run: async () => {
          server.queue(
            { tools: [{ name: "Bash", args: { command: "echo nyxs-native-ok", description: "Say hello" } }] },
            { tools: [{ name: "Read", args: { file_path: appFile } }] },
            { tools: [{ name: "Edit", args: { file_path: appFile, old_string: "hello", new_string: "hola" } }] },
            { text: "Native turn done." },
          );
          const box = await s.waitFor<ElementRef>("the composer", `return document.querySelector('textarea[aria-label="Type your coding request…"]')`);
          await s.type(box, `Say hello and translate the greeting${ENTER}`);

          // The command needs approval: the permission card, answered like a user would. The edit
          // asks too, in a card of its own once the first one is gone.
          await s.answerCard("Allow once");
          await s.answerCard("Allow once");
          await s.waitForText("Native turn done.", 60_000);

          const results = server.allToolResults().join("\n");
          if (!results.includes("nyxs-native-ok")) throw new Error(`the command's output didn't reach the model: ${results.slice(0, 400)}`);
          const onDisk = readFileSync(appFile, "utf8");
          if (onDisk !== "greeting: hola\n") throw new Error(`notes.txt on disk: ${JSON.stringify(onDisk)}`);
        },
      },
      {
        name: "a command the user's rules forbid never runs, not even from a script, and nobody is asked",
        run: async () => {
          const made = path.join(project, "made-by-forbidden-command");
          mkdirSync(path.join(project, ".nyxs"), { recursive: true });
          writeFileSync(path.join(project, ".nyxs", "settings.json"), JSON.stringify({ permissions: { deny: ["Bash(mkdir:*)"] } }));
          writeFileSync(path.join(project, "setup.ps1"), `mkdir "${made}"\n`);
          server.queue(
            { tools: [{ name: "Bash", args: { command: "./setup.ps1", description: "Set up" } }] },
            { text: "Refused turn done." },
          );
          const box = await s.waitFor<ElementRef>("the composer", `return document.querySelector('textarea[aria-label]')`);
          await s.type(box, `Set it up${ENTER}`);
          await s.waitForText("Refused turn done.", 60_000);
          const results = server.allToolResults().join("\n");
          if (!results.includes("Bash(mkdir:*)") || !results.includes("setup.ps1")) throw new Error(`the model wasn't told why: ${results.slice(-400)}`);
          if (existsSync(made)) throw new Error("the forbidden command ran");
        },
      },
      {
        name: "the Files panel reads the edited file from disk",
        run: async () => {
          await s.click(await s.button("Files"));
          // The file's row in the panel's tree (the panel is the one with the "Filter…" box; the
          // chat lists the file too): a button whose name label is notes.txt, next to its icon.
          const row = await s.waitFor<ElementRef>(
            "notes.txt in the Files panel",
            `const filter = document.querySelector('input[placeholder^="Filter"]');
             let panel = filter;
             while (panel && !panel.querySelector('button span.truncate')) panel = panel.parentElement;
             if (!panel) return null;
             return [...panel.querySelectorAll("button")].find((b) => b.querySelector("span.truncate")?.textContent === "notes.txt") || null;`,
            30_000,
          );
          await s.click(row);
          await s.waitForText("greeting: hola", 30_000);
        },
      },
    ];

    for (const check of checks) {
      try {
        await check.run();
        results.push({ name: check.name, ok: true });
        console.log(`  ✓ ${check.name}`);
      } catch (e) {
        results.push({ name: check.name, ok: false, error: e instanceof Error ? e.message : String(e) });
        console.log(`  ✗ ${check.name}\n      ${e instanceof Error ? e.message : e}`);
        // What the window showed, next to the run's data, which is kept.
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

  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n  ${results.length - failed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
