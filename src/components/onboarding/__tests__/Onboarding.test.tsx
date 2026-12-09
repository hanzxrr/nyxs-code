// @vitest-environment jsdom
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getTranslations } from "@/lib/i18n";
import { PROVIDERS } from "@/lib/models";

vi.mock("@/components/TitleBar", () => ({ TitleBar: () => null }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), getSession: async () => ({ id: 1, email: "ana@example.com", name: "Ana Pérez" }) }));
const updateGeneralPreferences = vi.fn(async (_p: unknown) => ({}));
vi.mock("@/lib/globalConfig", async (orig) => ({
  ...(await orig<typeof import("@/lib/globalConfig")>()),
  updateGeneralPreferences: (p: unknown) => updateGeneralPreferences(p),
}));
const finishOnboarding = vi.fn(async (_skipped: boolean) => {});
const openSettingsAfterOnboarding = vi.fn();
vi.mock("@/lib/onboarding", async (orig) => ({
  ...(await orig<typeof import("@/lib/onboarding")>()),
  finishOnboarding: (s: boolean) => finishOnboarding(s),
  openSettingsAfterOnboarding: (s: string) => openSettingsAfterOnboarding(s),
}));
const savePermissionMode = vi.fn();
vi.mock("@/lib/workspace", async (orig) => ({ ...(await orig<typeof import("@/lib/workspace")>()), savePermissionMode: (...a: unknown[]) => savePermissionMode(...a) }));
vi.mock("@/lib/useClaudeCodeStatus", () => ({
  useClaudeCodeStatus: () => ({ status: { installed: true, loggedIn: true, version: "2.1.34" }, phase: "ready" }),
}));
vi.mock("@/lib/useAgentCliStatus", () => ({
  useAgentCliStatus: () => ({ status: { installed: false, path: null, version: null, loggedIn: null }, error: "" }),
}));
const connectAgents = vi.fn(async (_ids: string[]) => {});
vi.mock("../connectAgents", () => ({ connectAgents: (ids: string[]) => connectAgents(ids) }));

const { Onboarding } = await import("../Onboarding");
const tr = getTranslations("en-US");
const t = tr.onboarding;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Onboarding", () => {
  it("saves the profile, the mode and the agents found when the last page is done", async () => {
    const done = vi.fn();
    const view = render(<Onboarding onDone={done} />);

    // The first name on the account fills the field.
    await view.findByDisplayValue("Ana");
    fireEvent.click(view.getByRole("radio", { name: tr.settings.generalPage.workRoles.engineering }));
    fireEvent.click(view.getByRole("button", { name: t.next }));

    view.getByText(t.styleTitle);
    fireEvent.click(view.getByRole("button", { name: t.next }));

    // Claude Code is installed and signed in: it starts on. The other CLIs aren't shown.
    view.getByText(t.toolsTitle);
    const name = PROVIDERS["claude-code"].name;
    await waitFor(() => expect(view.getByRole("switch", { name: `${t.useAsAgent}: ${name}` }).getAttribute("aria-checked")).toBe("true"));
    expect(view.queryByText(t.toolsSearching)).toBeNull();
    fireEvent.click(view.getByRole("button", { name: t.apiKeysAction }));
    view.getByText(t.apiKeysLater);

    fireEvent.click(view.getByRole("button", { name: t.finish }));
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(updateGeneralPreferences).toHaveBeenCalledWith({ displayName: "Ana", workRole: "engineering", notifications: { responseCompletions: true } });
    expect(savePermissionMode).toHaveBeenCalledWith("acceptEdits", null);
    expect(connectAgents).toHaveBeenCalledWith(["claude-code"]);
    expect(openSettingsAfterOnboarding).toHaveBeenCalledWith("providers");
    expect(finishOnboarding).toHaveBeenCalledWith(false);
  });

  it("skipping marks it done without saving a profile", async () => {
    const done = vi.fn();
    const view = render(<Onboarding onDone={done} />);
    fireEvent.click(view.getByRole("button", { name: t.skip }));
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(finishOnboarding).toHaveBeenCalledWith(true);
    expect(updateGeneralPreferences).not.toHaveBeenCalled();
  });
});
