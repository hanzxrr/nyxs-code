// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const me = { id: "u1", email: "ana@example.com", name: "Ana Pérez", orgId: "org-123" };
const sessions = [
  { id: "s1", device: "Edge (Windows)", location: "Miami, US", createdAt: "2026-12-06T11:55:00Z", updatedAt: "2026-12-10T19:13:00Z", current: true },
  { id: "s2", device: "Safari (Mac OS X)", location: "Miami, US", createdAt: "2026-12-08T16:23:00Z", updatedAt: "2026-12-08T16:23:00Z", current: false },
];
vi.mock("@/lib/auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth")>()),
  getMe: async () => me,
  listSessions: async () => sessions,
}));
vi.mock("@/lib/globalConfig", async (orig) => ({
  ...(await orig<typeof import("@/lib/globalConfig")>()),
  loadGlobalConfig: async () => ({ general: { displayName: "Ana" } }),
  updateGeneralPreferences: async () => {},
}));

const { AccountSection } = await import("../AccountSection");
const { getTranslations } = await import("@/lib/i18n");

afterEach(cleanup);

describe("Settings › Account", () => {
  const t = getTranslations("en-US").settings;

  it("lays the page out as profile, where you're signed in, and deleting the account", async () => {
    render(<AccountSection title={t.account} />);
    expect(await screen.findByDisplayValue("Ana Pérez")).toBeTruthy();
    const headings = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual([t.generalPage.profile, t.accountPage.activeSessions, t.accountPage.deleteAccount]);
    expect(screen.getByText("org-123")).toBeTruthy();
    expect(screen.getByRole("button", { name: t.accountPage.signOutAllRow })).toBeTruthy();
    expect(screen.getAllByRole("row")).toHaveLength(3);
    expect(screen.getByText(t.accountPage.current)).toBeTruthy();
    expect(screen.getByRole("button", { name: t.accountPage.deleteAccount })).toBeTruthy();
  });
});

describe("Settings › Account, opened again", () => {
  it("shows what it showed last at once, without the spinner", async () => {
    const t = getTranslations("en-US").settings;
    const first = render(<AccountSection title={t.account} />);
    await screen.findByDisplayValue("Ana Pérez");
    first.unmount();
    render(<AccountSection title={t.account} />);
    // Right away, before the refresh answers.
    expect(screen.getByDisplayValue("Ana Pérez")).toBeTruthy();
    expect(screen.getAllByRole("row")).toHaveLength(3);
  });
});
