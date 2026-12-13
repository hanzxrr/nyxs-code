// The scheduled tasks and the saves of the real app, where only the real thing tells: the backend's
// clock (src-tauri/src/routines.rs) with the window hidden, a page that reloads before starting a
// run, two copies of the app on the same data, and a window closed with a save waiting. A task runs
// on the minute, so the whole run takes several. See e2e-native/README.md.
//
//   node e2e-native/routines.ts             build the test app, then run
//   node e2e-native/routines.ts --no-build

import type { ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { APP_EXE, SERVER_PORT, build } from "./build.mjs";
import { nativeDriver } from "./drivers.mjs";
import { FakeServer, MODEL_ID, USER } from "./fakeServer.ts";
import { ENTER, Session, sessionToken, startDriver, type ElementRef } from "./webdriver.ts";

/** The chat box, of a session or of the new-session page. */
const CHAT_BOX = "return document.querySelector('textarea[aria-label]')";
const NEW_SESSION_BOX = `return document.querySelector('textarea[aria-label="Type your coding request…"]')`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until(what: string, ok: () => boolean | Promise<boolean>, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await ok())) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await sleep(250);
  }
}

const MODEL_SETTINGS = {
  custom: {
    baseUrl: `http://127.0.0.1:${SERVER_PORT}/v1`,
    models: [{ id: `custom:${MODEL_ID}`, apiModel: MODEL_ID, name: "Native model", provider: "custom" }],
    enabled: [`custom:${MODEL_ID}`],
  },
};

/** The app, signed in with `project` open. Each start gets a new window profile from the driver, as
 *  on another PC; the data folder is the same. */
async function open(project: string, withModel = true): Promise<Session> {
  const s = await Session.start(APP_EXE);
  await s.waitFor(
    "the app to load",
    "return !!window.__TAURI_INTERNALS__ && location.protocol.startsWith('http') && document.readyState === 'complete'",
    60_000,
  );
  // A copy opened on data that's already signed in saves its own settings while these are written:
  // written again until the model is there.
  const uid = String(USER.id);
  for (let i = 1; ; i++) {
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
      withModel ? MODEL_SETTINGS : {},
      withModel ? `custom:${MODEL_ID}` : "",
      project,
    );
    if (seeded !== true) throw new Error(`Couldn't sign in and set up the app: ${String(seeded)}`);
    await reload(s);
    const shown = await s.waitForText("Native model", withModel ? 10_000 : 3000).catch(() => false);
    if (shown === withModel) break;
    if (i === 3) throw new Error(`the test model ${withModel ? "isn't" : "is"} there`);
  }
  await dismissMemoryOffer(s);
  return s;
}

/** The NYXS.md offer of a folder opened for the first time covers the rest. */
async function dismissMemoryOffer(s: Session): Promise<void> {
  const notNow = await s.button("Not now", 3000).catch(() => null);
  if (notNow) await s.click(notNow);
}

async function reload(s: Session): Promise<void> {
  await s.execute("window.__before = true; location.reload()");
  await s.waitFor<ElementRef>("the composer after a reload", `if (window.__before) return null; ${CHAT_BOX}`, 60_000);
}

async function main() {
  if (!process.argv.includes("--no-build")) build();
  if (!existsSync(APP_EXE)) throw new Error(`${APP_EXE} is missing: run without --no-build.`);

  const root = mkdtempSync(path.join(tmpdir(), "nyxs-e2e-routines-"));
  const dataDir = path.join(root, "data");
  const nyxs = path.join(dataDir, "home", ".nyxs");
  const project = path.join(root, "project");
  const other = path.join(root, "other-project");
  for (const d of [nyxs, project, other]) mkdirSync(d, { recursive: true });
  // Closing the window closes the app, instead of leaving it in the tray.
  writeFileSync(path.join(nyxs, "settings.json"), JSON.stringify({ desktop: { tray: false } }, null, 2));
  const routines = path.join(nyxs, "routines.json");

  const server = new FakeServer();
  /** How many turns the app asked the model for with this message. */
  const turns = (prompt: string) =>
    server.requests.filter((r) => r.messages.some((m) => m.role === "user" && JSON.stringify(m.content).includes(prompt))).length;

  /** Leaves only this task, due in the next minute that is at least `ahead` ms away, written to the
   *  file as an agent does (no stamps). Answers when it is due. */
  const schedule = (name: string, ahead: number, workspace?: string): number => {
    const due = new Date(Math.ceil((Date.now() + ahead) / 60_000) * 60_000);
    const task = {
      id: `task_${name}`,
      name,
      prompt: `prompt of ${name}`,
      cron: `${due.getMinutes()} ${due.getHours()} * * *`,
      enabled: true,
      createdAt: Date.now(),
      ...(workspace ? { workspace } : {}),
    };
    writeFileSync(routines, JSON.stringify({ teams: [], tasks: [task] }, null, 2));
    return due.getTime();
  };
  /** The task ran, and goes on having run once well after. */
  const ranOnce = async (name: string, due: number) => {
    await until(`${name} to run`, () => turns(`prompt of ${name}`) > 0, Math.max(0, due - Date.now()) + 45_000);
    const late = Math.round((Date.now() - due) / 1000);
    await sleep(35_000);
    const n = turns(`prompt of ${name}`);
    if (n !== 1) throw new Error(`${name} ran ${n} times`);
    return late;
  };
  const transcripts = () => {
    const projects = path.join(nyxs, "accounts", String(USER.id), "projects");
    const roots = [projects, path.join(nyxs, "projects")].filter(existsSync);
    return roots
      .flatMap((r) => (readdirSync(r, { recursive: true }) as string[]).filter((f) => f.endsWith(".jsonl")).map((f) => path.join(r, f)))
      .map((f) => readFileSync(f, "utf8"));
  };

  let driver: ChildProcess | null = null;
  let first: Session | null = null;
  let second: Session | null = null;
  let keep = !!process.env.NYXS_E2E_NATIVE_KEEP;
  const results: { name: string; ok: boolean }[] = [];

  const checks: { name: string; run: () => Promise<string | void> }[] = [
    {
      name: "a run given to a page that reloads before starting it comes back, once",
      run: async () => {
        const s = first!;
        // Its folder has never been trusted: the run waits on that question, and the page reloads.
        const due = schedule("reloaded", 20_000, other);
        await s.waitForText("Trust this workspace?", due - Date.now() + 45_000);
        if (turns("prompt of reloaded")) throw new Error("it ran before its folder was trusted");
        await reload(s);
        await s.waitForText("Trust this workspace?", 60_000);
        await s.click(await s.button("Trust workspace"));
        await ranOnce("reloaded", Date.now());
        await dismissMemoryOffer(s);
      },
    },
    {
      name: "a task that comes due while the page reloads runs, once",
      run: async () => {
        const due = schedule("loading", 20_000);
        await sleep(Math.max(0, due - 1500 - Date.now()));
        await reload(first!);
        return `${await ranOnce("loading", due)} s after its time`;
      },
    },
    {
      name: "a task whose folder is gone says it didn't run",
      run: async () => {
        const s = first!;
        const due = schedule("Weekly report", 10_000, path.join(root, "moved-project"));
        await s.waitForText("1 scheduled task didn't run", due - Date.now() + 45_000);
        await sleep(500);
        const shot = path.join(process.env.NYXS_E2E_NATIVE_SHOTS ?? root, "routine-not-run.png");
        writeFileSync(shot, await s.screenshot());
        if (turns("prompt of Weekly report")) throw new Error("it ran anyway");
        return process.env.NYXS_E2E_NATIVE_SHOTS ? shot : undefined;
      },
    },
    {
      name: "two copies of the app on the same data run a task once between them",
      run: async () => {
        second = await open(project);
        // Both listen a few seconds after their page loads.
        await sleep(8000);
        const due = schedule("shared", 15_000);
        const late = await ranOnce("shared", due);
        await second.end();
        second = null;
        return `${late} s after its time`;
      },
    },
    {
      name: "a copy with no model leaves the task to the one that has it",
      run: async () => {
        // Only the one with no model is open when the task comes due.
        await first!.end();
        first = null;
        second = await open(project, false);
        await sleep(8000);
        const due = schedule("model-less", 10_000);
        await sleep(Math.max(0, due - Date.now()) + 35_000);
        const left = JSON.parse(readFileSync(routines, "utf8")).tasks[0] as { lastRunAt?: number };
        if (turns("prompt of model-less") || left.lastRunAt) throw new Error("the copy with no model took it");
        if (await second.hasText("model-less")) throw new Error("it left a session behind");
        // The one that can run it opens a little late: it gets it.
        first = await open(project);
        const late = await ranOnce("model-less", due);
        await second.end();
        second = null;
        return `${late} s after its time, when the copy with a model opened`;
      },
    },
    {
      name: "a window closed with a save waiting keeps the whole session, and it opens again",
      run: async () => {
        const s = first!;
        await s.click(await s.button("New session"));
        const ending = "and this is the very end of the reply.";
        server.queue({ text: `${"A long reply. ".repeat(200)}${ending}` });
        const box = await s.waitFor<ElementRef>("the new session's composer", NEW_SESSION_BOX);
        await s.type(box, "Write something long");
        // Closed in the same moment the reply ends, before its save's turn comes.
        await s.execute(
          `const end = arguments[0];
           const invoke = window.__TAURI_INTERNALS__.invoke;
           const watch = setInterval(() => {
             if (!document.body.textContent.includes(end)) return;
             clearInterval(watch);
             void invoke("plugin:window|close", { label: "main" });
           }, 20);`,
          ending,
        );
        await s.type(box, ENTER);
        await until("the window to close", async () => !(await s.execute("return 1").then(() => true, () => false)), 60_000);
        await s.end();
        first = null;
        const saved = transcripts().find((t) => t.includes("Write something long"));
        if (!saved) throw new Error("the session wasn't saved");
        if (!saved.includes(ending)) throw new Error(`the reply was cut: ${JSON.stringify(saved.slice(-300))}`);
        for (const line of saved.trim().split("\n")) JSON.parse(line);

        first = await open(project);
        const row = await first.waitFor<ElementRef>(
          "the session in Recents",
          `return [...document.querySelectorAll("button, [role=button], a")].find((b) => b.offsetParent && /Write something long|Native session/.test(b.textContent)) || null`,
        );
        await first.click(row);
        await first.waitForText(ending, 30_000);
      },
    },
    {
      // Last: showing the window again would take the user's keyboard.
      name: "a task that comes due with the window hidden runs, once",
      run: async () => {
        const s = first!;
        await s.executeAsync(`const done = arguments[0]; window.__TAURI_INTERNALS__.invoke("plugin:window|hide", { label: "main" }).then(() => done(true), (e) => done(String(e)));`);
        const state = await s.execute<string>("return document.visibilityState");
        // Hidden for over five minutes, when the system slows a page's timers down to one a minute.
        const minutes = Number(process.env.NYXS_E2E_NATIVE_HIDDEN_MIN ?? 1);
        await sleep(minutes * 60_000);
        const late = await ranOnce("hidden", schedule("hidden", 10_000));
        return `${late} s after its time, hidden for ${minutes} min before it (the page says "${state}")`;
      },
    },
  ];

  // `--only <text>`: the checks whose name has it.
  const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1] : "";
  const wanted = checks.filter((c) => c.name.includes(only));

  try {
    await server.start(SERVER_PORT);
    driver = await startDriver(dataDir, await nativeDriver());
    first = await open(project);
    for (const check of wanted) {
      try {
        const note = await check.run();
        results.push({ name: check.name, ok: true });
        console.log(`  ✓ ${check.name}${note ? `\n      ${note}` : ""}`);
      } catch (e) {
        results.push({ name: check.name, ok: false });
        console.log(`  ✗ ${check.name}\n      ${e instanceof Error ? e.message : e}`);
        keep = true;
        const s = (second ?? first) as Session | null;
        try {
          if (s) {
            writeFileSync(path.join(root, "failure.png"), await s.screenshot());
            writeFileSync(path.join(root, "failure.txt"), await s.execute<string>("return document.body.innerText"));
          }
        } catch {
          // The window may be gone already.
        }
        break;
      }
    }
  } finally {
    await (second as Session | null)?.end();
    await (first as Session | null)?.end();
    // Only processes this run started, by handle: never anything by name.
    driver?.kill();
    await server.stop();
    if (!keep) rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    else console.log(`  kept ${root}`);
  }

  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n  ${results.length - failed} passed, ${failed} failed`);
  process.exitCode = failed || results.length < wanted.length ? 1 : 0;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
