// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LongFrame, PcLoad } from "@/lib/perfWatch";

const fake = vi.hoisted(() => ({
  allowed: true,
  status: 200,
  token: "token" as string | null,
  sent: [] as Record<string, unknown>[],
  faults: [] as unknown[],
  onFault: null as (() => void) | null,
  severe: null as ((f: LongFrame, line: string, load: PcLoad | null, shaders: boolean, front: boolean) => void) | null,
  trail: [] as { what: string; ago: number; times: number }[],
}));
vi.mock("@tauri-apps/plugin-http", () => ({
  fetch: async (url: string, init: { body: string }) => {
    if (!url.endsWith("/api/error-report")) throw new Error(`unexpected request to ${url}`);
    if (fake.status === 0) throw new Error("offline");
    fake.sent.push(JSON.parse(init.body) as Record<string, unknown>);
    return { ok: fake.status === 200, status: fake.status };
  },
}));
vi.mock("@/lib/auth", () => ({ AUTH_BASE: "https://example.invalid", getToken: async () => fake.token }));
vi.mock("@/lib/settingsRuntime", () => ({ getSettingsForSource: async () => ({ privacy: { errorReports: fake.allowed } }) }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "0.8.99" }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async (_: string, cb: () => void) => { fake.onFault = cb; return () => {}; } }));
vi.mock("@/lib/ipc", async (original) => ({
  ...(await original<typeof import("@/lib/ipc")>()),
  invoke: async (cmd: string) =>
    cmd === "nyxs_take_faults" ? fake.faults.splice(0) : cmd === "nyxs_trail" ? fake.trail : cmd === "device_info" ? { os: "Windows 11 Pro", hostname: "ana-pc", hwid: "abc" } : null,
}));
vi.mock("@/lib/perfWatch", async (original) => ({
  ...(await original<typeof import("@/lib/perfWatch")>()),
  onSevereBlock: (cb: typeof fake.severe) => { fake.severe = cb; },
}));

type Module = typeof import("@/lib/errorReports");
/** The module as a new run of the app has it. */
async function start(dev = false): Promise<Module> {
  vi.resetModules();
  const m = await import("@/lib/errorReports");
  // Loaded beforehand: a module's import doesn't wait for the fake clock.
  await Promise.all([import("@/lib/telemetry"), import("@/lib/privacySettings")]);
  m.installErrorReports(dev);
  await pass(0);
  return m;
}

/** Lets `ms` go by, with what it set off finished. */
async function pass(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  await vi.dynamicImportSettled();
  await vi.advanceTimersByTimeAsync(0);
}

const boom = (cause = "boom") => ({ kind: "error" as const, cause, message: cause });

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(fake, { allowed: true, status: 200, token: "token", sent: [], faults: [], onFault: null, severe: null, trail: [] });
  localStorage.clear();
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
});
afterEach(() => {
  vi.useRealTimers();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

describe("what leaves the computer", () => {
  it("has no paths, addresses, e-mails, keys or quoted text", async () => {
    const { scrub } = await start(true);
    const out = [
      "C:\\Users\\Ana Ruiz\\acme\\secret plan.ts not found",
      "can't read /home/ana/acme/main.rs",
      "ENOENT: ~/acme/notes.md",
      "in src/billing/stripe.ts",
      "\\\\server\\share\\acme",
      "fetch https://acme.example/x?token=1 failed",
      "ana@acme.com isn't allowed",
      "key sk-ant-REDACTED",
      'Unexpected token \'h\', "hola acme" is not valid JSON',
      "couldn't open 'the acme file'",
      "no `acme thing` here",
    ].map(scrub).join("\n");
    expect(out).not.toMatch(/acme|ana|ruiz|secret|billing|server|api03/i);
    // What says which bug it is stays.
    expect(scrub("Cannot read properties of undefined (reading 'id')")).toBe("Cannot read properties of undefined (reading 'id')");
    expect(scrub("[ui-block] 5144 ms frame: 4885 ms in MessagePort.onmessage (ie main-d8gXQUfO.js:21635) [CPU 97%, rustc ×13 71%]"))
      .toBe("[ui-block] 5144 ms frame: 4885 ms in MessagePort.onmessage (ie main-d8gXQUfO.js:21635) [CPU 97%, rustc ×13 71%]");
    expect(scrub("running `save_window_state`")).toBe("running `save_window_state`");
    expect(scrub("4 ms in http://tauri.localhost/assets/main-d8gXQUfO.js (x)")).toBe("4 ms in main-d8gXQUfO.js (x)");
  });

  it("keeps an engine error's text and only the start of any other", async () => {
    const { reportOfError } = await start(true);
    const error = new TypeError("Cannot read properties of undefined (reading 'id')");
    error.stack = "TypeError: secret\n    at Chat (http://tauri.localhost/assets/index-Be63HE18.js:21:635)\n    at async http://tauri.localhost/assets/a.js:1:2\n    at secret text";
    expect(reportOfError(error)).toEqual({
      kind: "error",
      cause: "TypeError: Cannot read properties of undefined (reading 'id')",
      message: "TypeError: Cannot read properties of undefined (reading 'id')",
      stack: "at Chat (index-Be63HE18.js:21:635)\nat async (a.js:1:2)",
    });
    expect(reportOfError("git failed: pathspec acme-secret")?.message).toBe("Rejected: git failed");
    expect(reportOfError(new Error("Provider said no: write me a poem about acme"))?.message).toBe("Error: Provider said no");
    expect(reportOfError({ prompt: "acme" })?.message).toBe("Rejected: object");
  });

  it("leaves out what isn't a failure", async () => {
    const { reportOfError } = await start(true);
    expect(reportOfError("ResizeObserver loop completed with undelivered notifications.")).toBeNull();
    expect(reportOfError(new DOMException("The user aborted a request.", "AbortError"))).toBeNull();
  });
});

describe("a freeze's cause", () => {
  const frame = (over: Partial<LongFrame>): LongFrame => ({ startTime: 0, duration: 2_000, blockingDuration: 1_950, ...over });
  const url = "http://tauri.localhost/assets/nativeContextMenu-BNBkalF3.js";

  it("is the script that took most of the frame, the same in every version", async () => {
    const { freezeCause } = await start(true);
    expect(freezeCause(frame({ scripts: [{ duration: 1_900, sourceFunctionName: "loadChats", sourceURL: url }] }))).toBe("script:loadChats (nativeContextMenu)");
    expect(freezeCause(frame({ scripts: [{ duration: 1_900, sourceFunctionName: "ie", invoker: "MessagePort.onmessage", sourceURL: url }] }))).toBe("script:React render");
    expect(freezeCause(frame({ scripts: [{ duration: 1_900, invoker: "IMG[src=https://acme.example/a.png].onload" }] }))).toBe("script:IMG.onload");
  });

  it("is the wait to be drawn when no script explains it", async () => {
    const { freezeCause } = await start(true);
    expect(freezeCause(frame({ blockingDuration: 0, scripts: [{ duration: 8, sourceFunctionName: "tick" }] }))).toBe("render");
    expect(freezeCause(frame({}))).toBe("unknown");
  });
});

describe("sending", () => {
  it("sends the first at once and joins its repeats for ten minutes", async () => {
    const m = await start();
    m.queueReport(boom());
    await pass(5_000);
    expect(fake.sent).toEqual([{ kind: "error", cause: "boom", message: "boom", count: 1, detail: { os: "Windows 11 Pro" }, appVersion: "0.8.99" }]);
    for (let i = 0; i < 7; i++) m.queueReport(boom());
    await pass(60_000);
    expect(fake.sent).toHaveLength(1);
    await pass(11 * 60_000);
    expect(fake.sent.map((s) => s.count)).toEqual([1, 7]);
    expect(localStorage.getItem("nyxs.errorReports.pending")).toBeNull();
  });

  it("sends nothing, and forgets it, when turned off", async () => {
    fake.allowed = false;
    const m = await start();
    m.queueReport(boom());
    await pass(5_000);
    expect(fake.sent).toEqual([]);
    expect(localStorage.getItem("nyxs.errorReports.pending")).toBeNull();
  });

  it("keeps what couldn't go for the next run, with the version it happened in", async () => {
    fake.status = 0;
    const m = await start();
    m.queueReport(boom());
    await pass(5_000);
    const saved = JSON.parse(localStorage.getItem("nyxs.errorReports.pending")!) as { version: string }[];
    expect(saved).toHaveLength(1);
    localStorage.setItem("nyxs.errorReports.pending", JSON.stringify([{ ...saved[0], version: "0.8.90" }]));
    fake.status = 200;
    await start();
    await pass(5_000);
    expect(fake.sent.map((s) => [s.cause, s.count, s.appVersion])).toEqual([["boom", 1, "0.8.90"]]);
  });

  it("waits for an account, and gives up on a report the service refuses", async () => {
    fake.token = null;
    const m = await start();
    m.queueReport(boom());
    await pass(5_000);
    expect(fake.sent).toEqual([]);
    fake.token = "token";
    fake.status = 400;
    await pass(10 * 60_000);
    expect(fake.sent).toHaveLength(1);
    expect(localStorage.getItem("nyxs.errorReports.pending")).toBeNull();
  });

  it("stops at twenty problems waiting and forty reports sent", async () => {
    const m = await start();
    for (let i = 0; i < 30; i++) m.queueReport(boom(`a${i}`));
    await pass(5_000);
    expect(fake.sent).toHaveLength(20);
    for (let i = 0; i < 30; i++) m.queueReport(boom(`b${i}`));
    await pass(11 * 60_000);
    for (let i = 0; i < 30; i++) m.queueReport(boom(`c${i}`));
    await pass(60 * 60_000);
    expect(fake.sent).toHaveLength(40);
  });

  it("says which view failed, the same error in two views being two problems", async () => {
    const m = await start();
    m.reportCaughtError(new TypeError("x is null"), { view: "room" });
    m.reportCaughtError(new TypeError("x is null"), { view: "diff" });
    m.reportCaughtError(new TypeError("x is null"));
    await pass(5_000);
    expect(fake.sent.map((s) => [s.cause, s.message])).toEqual(
      ["[room] TypeError: x is null", "[diff] TypeError: x is null", "TypeError: x is null"].map((c) => [c, c]),
    );
  });

  it("reports nothing from a development build", async () => {
    const m = await start(true);
    m.reportCaughtError(new TypeError("x"));
    expect(fake.severe).toBeNull();
    await pass(60_000);
    expect(fake.sent).toEqual([]);
  });

  it("takes the native faults from before and while it runs, and the interface's freezes", async () => {
    const load: PcLoad = { cpu: 97, memory: null, own: 80, work: [{ name: "rustc", count: 13, cpu: 71, mb: 900 }] };
    const clues = { task: null, mainCpu: null, stack: [], seen: null, trail: [] };
    fake.faults = [{ kind: "crash", cause: "gpu:crashed", message: "[webview-process] the GPU process ended", duration: null, load: null, clues, version: "0.8.99" }];
    await start();
    fake.faults = [{
      kind: "freeze", cause: "task:open-browser-page", message: "[native-block] …", duration: 1_600, load, version: "0.8.99",
      clues: { task: "open-browser-page", mainCpu: 3, stack: ["ntdll!NtWaitForSingleObject", "app+0x1a2b"], seen: [4, 6], trail: [{ what: "preview_open", ago: 40, times: 1 }] },
    }];
    fake.onFault!();
    fake.severe!({ startTime: 0, duration: 5_144.4, blockingDuration: 0, renderStart: 5_100 }, "[ui-block] 5144 ms frame", null, false, true);
    fake.severe!({ startTime: 0, duration: 11_720, blockingDuration: 0 }, "[ui-block] 11720 ms frame", null, true, false);
    await pass(5_000);
    const now = { os: "Windows 11 Pro", uptime: expect.any(Number) as number };
    expect(fake.sent.map((s) => [s.kind, s.cause, s.stack, s.detail])).toEqual([
      ["crash", "gpu:crashed", undefined, { ...now, window: expect.any(String) as string, trail: [] }],
      ["freeze", "render", undefined, { ...now, window: "front", duration: 5_144, waited: 5_100, blocking: 0 }],
      ["freeze", "render:shaders", undefined, { ...now, window: "behind", duration: 11_720, blocking: 0 }],
      ["freeze", "task:open-browser-page", "ntdll!NtWaitForSingleObject\napp+0x1a2b", {
        ...now, window: expect.any(String) as string, duration: 1_600, cpu: 97, own: 80, work: load.work,
        task: "open-browser-page", mainCpu: 3, seen: [4, 6], trail: [{ what: "preview_open", ago: 40, times: 1 }],
      }],
    ]);
  });

  it("leaves out freezes that weren't the app's: a frame waiting behind other windows, a PC other programs had", async () => {
    const others: PcLoad = { cpu: 100, memory: 70, own: 3, work: [] };
    const ours: PcLoad = { cpu: 100, memory: 70, own: 80, work: [] };
    const clues = { task: null, mainCpu: 0, stack: [], seen: null, trail: [] };
    fake.faults = [
      { kind: "freeze", cause: "main-thread:pc-busy", message: "[native-block] waited", duration: 6_500, load: others, clues, version: "0.9.7" },
      { kind: "freeze", cause: "main-thread", message: "[native-block] ran", duration: 2_000, load: ours, clues, version: "0.9.7" },
    ];
    await start();
    const waiting = { startTime: 0, duration: 3_000, blockingDuration: 0, renderStart: 2_990 };
    fake.severe!(waiting, "[ui-block] behind", null, false, false);
    fake.severe!(waiting, "[ui-block] PC saturated", others, false, true);
    fake.severe!(waiting, "[ui-block] slow to draw", ours, false, true);
    // A script of ours that ran long is the app's even on a saturated PC.
    fake.severe!({ startTime: 0, duration: 1_750, blockingDuration: 1_460, scripts: [{ duration: 1_250, sourceFunctionName: "tickClock" }] }, "[ui-block] clock", others, false, false);
    await pass(5_000);
    expect(fake.sent.map((s) => [s.cause, s.message])).toEqual([
      ["main-thread", "[native-block] ran"],
      ["render", "[ui-block] slow to draw"],
      ["script:tickClock", "[ui-block] clock"],
    ]);
  });

  it("tells what a run that never came back left, as that run's", async () => {
    fake.faults = [{
      kind: "freeze", cause: "never-back:main-thread", message: "[native-block] still", duration: 25_000, load: null, version: "0.8.98",
      clues: { task: null, mainCpu: 0, stack: [], seen: null, trail: [] },
    }];
    await start();
    await pass(5_000);
    expect(fake.sent.map((s) => [s.cause, s.appVersion, s.detail])).toEqual([["never-back:main-thread", "0.8.98", { duration: 25_000, mainCpu: 0, trail: [], os: "Windows 11 Pro" }]]);
  });

  it("takes what a panic says about the user's work out of it", async () => {
    fake.faults = [{ kind: "error", cause: "panic:fs.rs:12", message: "[panic] at fs.rs:12: no C:\\Users\\ana\\x.ts", duration: null, load: null, version: "0.8.99", clues: { task: null, mainCpu: null, stack: [], seen: null, trail: [] } }];
    await start();
    await pass(5_000);
    expect(fake.sent.map((s) => [s.cause, s.message])).toEqual([["panic:fs.rs:12", "[panic] at fs.rs:12: no <path>"]]);
  });

  it("adds what was going on when an error was thrown", async () => {
    fake.trail = [{ what: "git_status", ago: 120, times: 3 }];
    const m = await start();
    const { renderHook } = await import("@testing-library/react");
    const { useReportContext } = await import("@/lib/reportContext");
    renderHook(() => useReportContext("code", ["files"], 2));
    m.reportCaughtError(new TypeError("x is null"), { view: "files", componentStack: "\n    at Tree (https://tauri.localhost/assets/FilesView-abc.js:1:20)\n    at div" });
    await pass(5_000);
    expect(fake.sent[0].detail).toMatchObject({ section: "code", views: ["files"], working: 2, component: "at Tree (FilesView-abc.js:1:20)" });
    // The interface's own steps go with the native ones, newest first.
    expect((fake.sent[0].detail as { trail: { what: string }[] }).trail.map((s) => s.what)).toEqual(["ui:view code", "git_status"]);
  });
});
