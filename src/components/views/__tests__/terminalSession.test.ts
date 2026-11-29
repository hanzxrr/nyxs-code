import { describe, expect, it, vi } from "vitest";

// A stand-in for Tauri's Channel: the test delivers messages as the backend would.
vi.mock("@tauri-apps/api/core", () => ({
  Channel: class {
    id = 7;
    onmessage: (m: unknown) => void;
    constructor(onmessage: (m: unknown) => void) {
      this.onmessage = onmessage;
    }
  },
}));

const { openTerminal, terminalChannel } = await import("@/components/views/terminalSession");

describe("a terminal being opened", () => {
  it("passes the output's bytes and then the exit code", () => {
    const written: number[][] = [];
    const exits: (number | null)[] = [];
    const channel = terminalChannel((b) => written.push([...b]), (c) => exits.push(c)) as unknown as {
      onmessage: (m: unknown) => void;
    };
    channel.onmessage(new Uint8Array([104, 105]).buffer);
    channel.onmessage(new Uint8Array([0, 1, 2, 3]).subarray(1, 3));
    channel.onmessage({ exit: 0 });
    channel.onmessage({ exit: null });
    expect(written).toEqual([[104, 105], [1, 2]]);
    expect(exits).toEqual([0, null]);
  });

  it("closes the shell it opened when the terminal was closed meanwhile", async () => {
    let closed = false;
    const invoke = vi.fn(async (cmd: string) => (cmd === "term_open" ? "t9" : undefined));
    expect(await openTerminal(invoke, { cwd: null, rows: 24, cols: 80 }, () => closed)).toBe("t9");
    closed = true;
    expect(await openTerminal(invoke, { cwd: null, rows: 24, cols: 80 }, () => closed)).toBeNull();
    expect(invoke).toHaveBeenLastCalledWith("term_close", { id: "t9" });
  });
});
