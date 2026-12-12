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
  severe: null as ((f: LongFrame, line: string, load: PcLoad | null, shaders: boolean) => void) | null,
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
    cmd === "nyxs_take_faults" ? fake.faults.splice(0) : cmd === "device_info" ? { os: "Windows 11 Pro", hostname: "ana-pc", hwid: "abc" } : null,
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
  Object.assign(fake, { allowed: true, status: 200, token: "token", sent: [], faults: [], onFault: null, severe: null });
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
    expect(freezeCause(frame({ scripts: [{ duration: 1_900, sourceFunctionName: "ie", invoker: "MessagePort.onmessage", sourceURL: url }] }))).toBe("script:MessagePort.onmessage (nativeContextMenu)");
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

  it("reports nothing from a development build", async () => {
    const m = await start(true);
    m.reportCaughtError(new TypeError("x"));
    expect(fake.severe).toBeNull();
    await pass(60_000);
    expect(fake.sent).toEqual([]);
  });

  it("takes the native faults from before and while it runs, and the interface's freezes", async () => {
    const load: PcLoad = { cpu: 97, memory: null, work: [{ name: "rustc", count: 13, cpu: 71 }] };
    fake.faults = [{ kind: "crash", cause: "gpu:crashed", message: "[webview-process] the GPU process ended", duration: null, load: null }];
    await start();
    fake.faults = [{ kind: "freeze", cause: "command:save_window_state", message: "[native-block] …", duration: 1_600, load }];
    fake.onFault!();
    fake.severe!({ startTime: 0, duration: 5_144.4, blockingDuration: 0 }, "[ui-block] 5144 ms frame", null, false);
    fake.severe!({ startTime: 0, duration: 11_720, blockingDuration: 0 }, "[ui-block] 11720 ms frame", null, true);
    await pass(5_000);
    expect(fake.sent.map((s) => [s.kind, s.cause, s.detail])).toEqual([
      ["crash", "gpu:crashed", { os: "Windows 11 Pro" }],
      ["freeze", "render", { duration: 5_144, os: "Windows 11 Pro" }],
      ["freeze", "render:shaders", { duration: 11_720, os: "Windows 11 Pro" }],
      ["freeze", "command:save_window_state", { duration: 1_600, cpu: 97, work: load.work, os: "Windows 11 Pro" }],
    ]);
  });
});
