import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  calls: [] as { cmd: string; args: Record<string, unknown> }[],
  startFails: "",
  micStarts: 0,
  micDevices: [] as (string | undefined)[],
}));

vi.mock("@/lib/ipc", () => ({
  invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
    fake.calls.push({ cmd, args });
    if (cmd === "demo_start") {
      if (fake.startFails) throw new Error(fake.startFails);
      return "demo-1";
    }
    if (cmd === "demo_stop") {
      return {
        id: "demo-1",
        durationMs: 12_000,
        frames: [{ index: 0, atMs: 0, title: "Book", process: "excel.exe", reason: "start" }],
        windows: [{ atMs: 0, title: "Book", process: "excel.exe" }],
        hitLimit: false,
      };
    }
    if (cmd === "demo_frame") return btoa("jpeg");
    return undefined;
  },
}));

// No microphone here: the recording goes on with screenshots only.
vi.mock("@/lib/transcribe", () => ({
  VoiceRecorder: class {
    async start(deviceId?: string) {
      fake.micStarts++;
      fake.micDevices.push(deviceId);
      throw new Error("no mic");
    }
  },
}));

const { askDemo, cancelDemoAsk, discardDemo, getDemoState, proposeSkill, setNarration, startDemo, stopDemo, toggleFrame } = await import(
  "@/lib/demo/demoRecording"
);

beforeEach(() => {
  fake.calls = [];
  fake.startFails = "";
  discardDemo();
  fake.calls = [];
  fake.micStarts = 0;
  fake.micDevices = [];
});

describe("recording a demonstration", () => {
  it("records nothing until the user starts it from the dialog, and nothing at all if they cancel", async () => {
    askDemo("E:/proj", "chat-1");
    expect(getDemoState()).toEqual({ phase: "confirm", workspace: "E:/proj", chatId: "chat-1" });
    expect(fake.calls).toEqual([]);
    cancelDemoAsk();
    expect(getDemoState()).toEqual({ phase: "idle" });

    askDemo("E:/proj", "chat-1");
    await startDemo("E:/proj", "chat-1", { on: false });
    expect(fake.calls.map((c) => c.cmd)).toEqual(["demo_start"]);
    expect(getDemoState()).toMatchObject({ phase: "recording", narrating: false });
    expect(fake.micStarts).toBe(0);
  });

  it("narrates with the microphone picked", async () => {
    await startDemo("E:/proj", null, { on: true, deviceId: "mic-2" });
    expect(fake.micDevices).toEqual(["mic-2"]);
  });

  it("records without a microphone, then asks the chat for a draft with the frames left in", async () => {
    await startDemo("E:/proj", "chat-1");
    expect(getDemoState()).toMatchObject({ phase: "recording", id: "demo-1", narrating: false });
    await stopDemo();
    expect(getDemoState()).toMatchObject({ phase: "review", picks: [0], narrationStatus: "none" });

    setNarration("I copy the totals");
    const send = vi.fn();
    await proposeSkill(send, "model-x", "Turn this demonstration into a skill");
    const [payload, shown, chatId] = send.mock.calls[0];
    expect(shown).toBe("Turn this demonstration into a skill");
    expect(chatId).toBe("chat-1");
    expect(payload.model).toBe("model-x");
    expect(payload.message).toContain("I copy the totals");
    expect(payload.files).toHaveLength(1);
    expect(payload.files[0].file.type).toBe("image/jpeg");
    // The frames are deleted once the chat has them.
    expect(fake.calls.at(-1)).toEqual({ cmd: "demo_discard", args: { id: "demo-1" } });
    expect(getDemoState()).toEqual({ phase: "idle" });
  });

  it("sends no frame the user left out", async () => {
    await startDemo("E:/proj", null);
    await stopDemo();
    toggleFrame(0);
    const send = vi.fn();
    await proposeSkill(send, "m", "shown");
    expect(send.mock.calls[0][0].files).toEqual([]);
    expect(fake.calls.some((c) => c.cmd === "demo_frame")).toBe(false);
  });

  it("says why it couldn't start, and throwing it away deletes its frames", async () => {
    fake.startFails = "The Computer tool only works on Windows and macOS for now.";
    await startDemo("E:/proj", null);
    expect(getDemoState()).toEqual({ phase: "error", message: fake.startFails });

    fake.startFails = "";
    await startDemo("E:/proj", null);
    discardDemo();
    expect(fake.calls.at(-1)).toEqual({ cmd: "demo_discard", args: { id: "demo-1" } });
    expect(getDemoState()).toEqual({ phase: "idle" });
  });
});
