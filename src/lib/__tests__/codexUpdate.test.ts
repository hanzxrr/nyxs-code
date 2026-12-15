import { beforeEach, describe, expect, it, vi } from "vitest";

const status = vi.fn();
const invoke = vi.fn();
let running = 0;

vi.mock("../agentCli", () => ({ getAgentCliStatus: (...a: unknown[]) => status(...a) }));
vi.mock("../ipc", () => ({ invoke: (...a: unknown[]) => invoke(...a) }));
vi.mock("../codexCli", () => ({ codexTurnsRunning: () => running }));

const { autoUpdateCodex } = await import("../codexUpdate");

function published(version: string) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ version }))));
}

describe("autoUpdateCodex", () => {
  beforeEach(() => {
    status.mockReset();
    invoke.mockReset();
    running = 0;
  });

  it("runs `codex update` when npm has a newer version, and says the version changed", async () => {
    published("0.177.4");
    status.mockResolvedValueOnce({ installed: true, version: "0.164.0" }).mockResolvedValueOnce({ installed: true, version: "0.177.4" });
    expect(await autoUpdateCodex()).toBe(true);
    expect(invoke).toHaveBeenCalledWith("agent_cli_update", { cli: "codex" });
  });

  it("leaves a current CLI alone", async () => {
    published("0.177.4");
    status.mockResolvedValue({ installed: true, version: "0.177.4" });
    expect(await autoUpdateCodex()).toBe(false);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("waits while a Codex turn is running", async () => {
    published("0.177.4");
    status.mockResolvedValue({ installed: true, version: "0.164.0" });
    running = 1;
    expect(await autoUpdateCodex()).toBe(false);
    expect(invoke).not.toHaveBeenCalled();
  });
});
