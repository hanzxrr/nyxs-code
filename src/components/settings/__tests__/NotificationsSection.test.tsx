// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const general = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
const updateGeneral = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock("@/lib/globalConfig", () => ({
  loadGlobalConfig: async () => ({ general: general.value }),
  updateGeneralPreferences: updateGeneral,
}));
vi.mock("@/lib/notificationSounds", () => ({
  NOTIFICATION_SOUND_IDS: ["classic", "none"],
  DEFAULT_NOTIFICATION_SOUND: "classic",
  isNotificationSoundId: (v: unknown) => v === "classic" || v === "none",
  playNotificationSound: vi.fn(),
}));
vi.mock("../SystemNotifyWarning", () => ({ SystemNotifyWarning: () => null }));

const { NotificationsSection } = await import("../NotificationsSection");
const { getTranslations } = await import("@/lib/i18n");
const p = getTranslations("en-US").settings.notificationsPane;

afterEach(() => {
  cleanup();
  updateGeneral.mockClear();
  general.value = {};
});

async function show() {
  const view = render(<NotificationsSection />);
  await act(async () => {});
  return view;
}

describe("Settings › Notifications", () => {
  it("groups the events under Sessions, Activity and On this computer", async () => {
    const view = await show();
    const headings = view.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual([p.sessions, p.activity, p.thisComputer]);
    expect(view.getByRole("switch", { name: p.scheduledTasks }).getAttribute("aria-checked")).toBe("true");
    expect(view.getByRole("switch", { name: p.projects }).getAttribute("aria-checked")).toBe("true");
  });

  it("saves a permission request's level on its own", async () => {
    const view = await show();
    fireEvent.click(view.getByRole("button", { name: p.levelAria.replace("{type}", p.permission) }));
    fireEvent.click(view.getByText(p.levelBadge));
    expect(updateGeneral).toHaveBeenLastCalledWith({ notificationLevels: { permission: "badge" } });
  });

  it("makes the taskbar flash unavailable while permission requests and questions are both off", async () => {
    general.value = { notificationLevels: { permission: "off", question: "off" } };
    const view = await show();
    const flash = view.getByRole("switch", { name: p.drawAttention });
    expect(flash.closest("[inert]")).not.toBeNull();
    expect(flash.closest("[data-tooltip]")?.getAttribute("data-tooltip")).toBe(p.drawAttentionOff);
  });
});
