// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

/** The merged settings: the project's values are mixed in with the user's. */
const merged = {
  rag: { enabled: true, topK: 99 },
  workflow: { enabled: true, maxAgents: 40 },
  lsp: { enabled: true, diagnosticsWaitMs: 9000 },
  pullRequests: { autoFix: true },
  worktree: { location: "D:/project-worktrees" },
};
const update = vi.fn(async () => {});
vi.mock("@/lib/useSettings", () => ({ useSettings: () => ({ settings: merged, update }) }));

const { CodeSettingsSection } = await import("../CodeSettingsSection");
const { getTranslations } = await import("@/lib/i18n");

afterEach(() => {
  cleanup();
  update.mockClear();
});

const flip = (view: ReturnType<typeof render>, label: string) => fireEvent.click(view.getAllByRole("switch", { name: label })[0]);

describe("a settings switch", () => {
  it("writes only its own key to the user's settings, not the project's values beside it", () => {
    const c = getTranslations("en-US");
    const view = render(<CodeSettingsSection />);
    flip(view, c.ragSettings.title);
    expect(update).toHaveBeenLastCalledWith({ rag: { enabled: false } }, "user");
    flip(view, c.settings.codePane.dynamicWorkflows);
    expect(update).toHaveBeenLastCalledWith({ workflow: { enabled: false } }, "user");
    flip(view, c.settings.codePane.prOpen);
    expect(update).toHaveBeenLastCalledWith({ pullRequests: { autoCreate: true } }, "user");
    flip(view, c.settings.codePane.autoMemory);
    expect(update).toHaveBeenLastCalledWith({ memory: { autoMemory: false } }, "user");
    flip(view, c.settings.codePane.keepAwakeBattery);
    expect(update).toHaveBeenLastCalledWith({ sessions: { keepAwakeOnBattery: false } }, "user");
  });

  it("greys out drafts until pull requests open by themselves", () => {
    const c = getTranslations("en-US");
    const view = render(<CodeSettingsSection />);
    expect((view.getByRole("switch", { name: c.settings.codePane.prDraft }) as HTMLButtonElement).disabled).toBe(true);
  });
});
