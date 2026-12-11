import { afterEach, describe, expect, it, vi } from "vitest";

const chime = vi.hoisted(() => vi.fn());
const roles = vi.hoisted(() => new Map<string, { projectId: string; role: "coordinator" | "thread" }>());
vi.mock("@/lib/notificationSounds", () => ({ playNotificationSound: chime, DEFAULT_NOTIFICATION_SOUND: "classic", isNotificationSoundId: () => true }));
vi.mock("@/lib/projects/projectNotify", () => ({ projectAllowsNotification: () => true }));
vi.mock("@/lib/projects/projectDirectory", () => ({ projectRoleOf: (id?: string) => (id && roles.get(id)) || null }));
vi.mock("@/lib/turnWrapUp", () => ({ wrapUpStatus: () => undefined, wrapUpLabel: (a: string) => a }));
vi.mock("@/lib/sessionHost", () => ({ CONTINUE_CUT_ACTION: "continue", WRAP_UP_ACTION_PREFIX: "wrap:", markCutBySleep: () => false }));
vi.mock("@/lib/interruptedTurns", () => ({ takeSleepCut: () => null }));
vi.mock("@/lib/ipc", () => ({ invoke: vi.fn(async () => false) }));
vi.mock("@/lib/globalConfig", () => ({ loadGlobalConfig: async () => ({}) }));
vi.mock("@tauri-apps/plugin-notification", () => ({ isPermissionGranted: vi.fn(), requestPermission: vi.fn(), sendNotification: vi.fn() }));

const { activityKind, notifyPermissionRequest, notifyQuestion, notifyTurnDone } = await import("@/lib/notify");
const { __notificationPrefsForTests: prefs, markScheduledChat } = await import("@/lib/notificationPrefs");

afterEach(() => {
  prefs.reset();
  roles.clear();
  chime.mockReset();
});

describe("which switch an alert goes by", () => {
  it("sends a scheduled task's session to Scheduled tasks and a project's to Projects", () => {
    markScheduledChat("routine");
    roles.set("coord", { projectId: "p", role: "coordinator" });
    expect(activityKind("responseCompletions", "routine")).toBe("scheduledTasks");
    expect(activityKind("codeUpdates", "coord")).toBe("projects");
    expect(activityKind("responseCompletions", "plain")).toBe("responseCompletions");
  });

  it("keeps a scheduled task quiet when Scheduled tasks is off, even with finished turns on", async () => {
    markScheduledChat("routine");
    prefs.set({ notifications: { scheduledTasks: false } });
    await notifyTurnDone("routine");
    expect(chime).not.toHaveBeenCalled();
    await notifyTurnDone("plain");
    expect(chime).toHaveBeenCalledOnce();
  });

  it("gives a permission or a question no sound unless its level shows banners", async () => {
    prefs.set({ notificationLevels: { permission: "badge", question: "off" } });
    await notifyPermissionRequest("Bash", "c1");
    await notifyQuestion("Which one?", "c1");
    expect(chime).not.toHaveBeenCalled();
    prefs.set({ notificationLevels: { permission: "banner", question: "banner" } });
    await notifyPermissionRequest("Bash", "c1");
    await notifyQuestion("Which one?", "c1");
    expect(chime).toHaveBeenCalledTimes(2);
  });
});
