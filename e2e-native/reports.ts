// The error reports of the real app: its main thread is stopped from outside, and what reaches the
// service says for how long, where the thread was and what the app was doing. Then it's stopped for
// good and the app killed, as a user would a frozen one, and the next start tells of it.
// Windows only (src-tauri/src/stall_watch/stack.rs). See e2e-native/README.md.
//
//   node e2e-native/reports.ts             build the test app, then run
//   node e2e-native/reports.ts --no-build

import { spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { APP_EXE, SERVER_PORT, build } from "./build.mjs";
import { nativeDriver } from "./drivers.mjs";
import { FakeServer, type SentReport } from "./fakeServer.ts";
import { Session, sessionToken, startDriver } from "./webdriver.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Stops the main thread (the first one) of the test app, `ms` or until it's killed. */
function freeze(ms: number | "for good"): void {
  const script = `
$ErrorActionPreference = "Stop"
Add-Type -Namespace N -Name T -MemberDefinition '
[DllImport("kernel32.dll")] public static extern IntPtr OpenThread(uint a, bool b, uint id);
[DllImport("kernel32.dll")] public static extern uint SuspendThread(IntPtr h);
[DllImport("kernel32.dll")] public static extern uint ResumeThread(IntPtr h);'
$p = Get-Process app | Where-Object { $_.Path -eq '${APP_EXE.replaceAll("/", "\\")}' } | Select-Object -First 1
$t = $p.Threads | Sort-Object StartTime | Select-Object -First 1
$h = [N.T]::OpenThread(2, $false, $t.Id)
[void][N.T]::SuspendThread($h)
${ms === "for good" ? "Start-Sleep -Seconds 8; Stop-Process -Id $p.Id -Force" : `Start-Sleep -Milliseconds ${ms}; [void][N.T]::ResumeThread($h)`}`;
  const run = spawnSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8" });
  if (run.status !== 0) throw new Error(`Couldn't stop the app's thread: ${run.stderr}`);
}

async function open(): Promise<Session> {
  const s = await Session.start(APP_EXE);
  await s.waitFor("the app to load", "return !!window.__TAURI_INTERNALS__ && location.protocol.startsWith('http') && document.readyState === 'complete'", 60_000);
  await s.executeAsync<unknown>(
    `const [token, done] = arguments;
     window.__TAURI_INTERNALS__.invoke("nyxs_secret_set", { account: "auth:session", secret: token }).then(() => done(true), (e) => done(String(e)));`,
    sessionToken(),
  );
  await s.execute("location.reload()");
  return s;
}

async function main() {
  if (process.platform !== "win32") return console.log("Windows only.");
  if (!process.argv.includes("--no-build")) build();
  if (!existsSync(APP_EXE)) throw new Error(`${APP_EXE} is missing: run without --no-build.`);
  const root = mkdtempSync(path.join(tmpdir(), "nyxs-e2e-reports-"));
  const dataDir = path.join(root, "data");
  mkdirSync(dataDir, { recursive: true });

  const server = new FakeServer();
  const report = async (what: string, is: (r: SentReport) => boolean): Promise<SentReport> => {
    const deadline = Date.now() + 60_000;
    for (;;) {
      const found = server.reports.find(is);
      if (found) return found;
      if (Date.now() > deadline) throw new Error(`No report of ${what}. Got: ${JSON.stringify(server.reports).slice(0, 2000)}`);
      await sleep(500);
    }
  };
  const expect = (ok: boolean, what: string, r: SentReport) => {
    if (!ok) throw new Error(`${what}: ${JSON.stringify(r, null, 2).slice(0, 4000)}`);
  };

  let driver: ChildProcess | null = null;
  let session: Session | null = null;
  try {
    await server.start(SERVER_PORT);
    driver = await startDriver(dataDir, await nativeDriver());
    session = await open();
    // Past the watcher's first look (`SETTLED` in stall_watch.rs).
    await sleep(15_000);
    // Nothing was wrong until now: a report here is a false alarm.
    if (server.reports.length) throw new Error(`Reports of nothing: ${JSON.stringify(server.reports, null, 2).slice(0, 4000)}`);

    freeze(2_500);
    const block = await report("the freeze", (r) => r.kind === "freeze" && r.cause === "main-thread");
    const d = block.detail;
    expect(d.duration > 1_000 && d.duration < 6_000, "how long it was", block);
    expect(d.mainCpu < 20, "the thread ran", block);
    expect(d.seen?.[0] > 1 && /(^|\n)(ntdll|win32u|USER32)!/.test(block.stack ?? ""), "where the thread was", block);
    expect(d.trail?.length > 0 && d.uptime > 0 && !!d.window && d.freeMb > 0, "what was going on", block);
    // It went on as if nothing had happened.
    if ((await session.execute("return 1 + 1")) !== 2) throw new Error("the app doesn't answer after the freeze");
    console.log(`✓ a freeze is told with its cause\n${JSON.stringify(block, null, 2)}`);

    freeze("for good");
    await session.end();
    session = await open();
    const gone = await report("the run that never came back", (r) => r.cause === "never-back:main-thread");
    expect(gone.detail.duration >= 5_000 && !gone.detail.window, "what the last run left", gone);
    console.log("✓ a freeze the app never came back from is told by the next start");
  } finally {
    await session?.end();
    driver?.kill();
    await server.stop();
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
}

await main();
