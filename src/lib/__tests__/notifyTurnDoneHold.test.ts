import { afterEach, describe, expect, it, vi } from "vitest";

const chime = vi.hoisted(() => vi.fn());
vi.mock("@/lib/notificationSounds", () => ({ playNotificationSound: chime }));
vi.mock("@/lib/notificationPrefs", () => ({
  isNotificationEnabled: () => true,
  getNotificationSound: () => "chime",
  getNotificationLevel: () => "banner",
  isScheduledChat: () => false,
}));
vi.mock("@/lib/projects/projectNotify", () => ({ projectAllowsNotification: () => true }));
vi.mock("@/lib/turnWrapUp", () => ({ wrapUpStatus: () => undefined, wrapUpLabel: (a: string) => a }));
vi.mock("@/lib/sessionHost", () => ({ CONTINUE_CUT_ACTION: "continue", WRAP_UP_ACTION_PREFIX: "wrap:", markCutBySleep: () => false }));
vi.mock("@/lib/interruptedTurns", () => ({ takeSleepCut: () => null }));
vi.mock("@/lib/ipc", () => ({ invoke: vi.fn(async () => false) }));
vi.mock("@tauri-apps/plugin-notification", () => ({ isPermissionGranted: vi.fn(), requestPermission: vi.fn(), sendNotification: vi.fn() }));

const { holdTurnDone, notifyTurnDone } = await import("@/lib/notify");

afterEach(() => {
  holdTurnDone(null);
  chime.mockReset();
});

describe("a finished turn in a voice call", () => {
  it("hands its alert to the call of that chat, which gives it later", async () => {
    let later: (() => void) | null = null;
    holdTurnDone((chatId, alert) => {
      if (chatId !== "c1") return false;
      later = alert;
      return true;
    });
    await notifyTurnDone("c1");
    expect(chime).not.toHaveBeenCalled();
    later!();
    await Promise.resolve();
    expect(chime).toHaveBeenCalledOnce();
  });

  it("chimes at once in a chat without a call", async () => {
    holdTurnDone((chatId) => chatId === "c1");
    await notifyTurnDone("c2");
    expect(chime).toHaveBeenCalledOnce();
  });
});
