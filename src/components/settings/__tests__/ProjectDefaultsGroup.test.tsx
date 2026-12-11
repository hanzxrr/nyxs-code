// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { getTranslations } from "@/lib/i18n";

const state = vi.hoisted(() => ({ settings: {} as Record<string, unknown>, update: vi.fn(), reset: vi.fn(async () => 2) }));

vi.mock("@/lib/useSettings", () => ({ useSettings: () => ({ settings: state.settings, update: state.update }) }));
vi.mock("@/lib/projects/projectModelDefaults", async (orig) => ({
  ...(await orig<typeof import("@/lib/projects/projectModelDefaults")>()),
  resetActiveThreadsToDefault: state.reset,
}));

const { ProjectDefaultsGroup } = await import("@/components/settings/ProjectDefaultsGroup");

afterEach(() => {
  cleanup();
  state.update.mockReset();
  state.reset.mockClear();
  state.settings = {};
});

const all = getTranslations("en-US");
const t = all.settings.projectDefaultsPane;

describe("the projects group", () => {
  it("shows the defaults unset, and writes only the key changed to the user's settings", async () => {
    render(<ProjectDefaultsGroup />);
    const effort = screen.getByRole("button", { name: `${t.threadModel}: ${t.effort}` });
    expect(effort.textContent).toContain(t.effortDefault);
    fireEvent.click(effort);
    fireEvent.click(await screen.findByRole("menuitemradio", { name: all.chatInput.effortHigh }));
    expect(state.update).toHaveBeenCalledWith({ projects: { threadEffort: "high" } }, "user");
  });

  it("clears a model by choosing the default again", async () => {
    state.settings = { projects: { coordinatorModel: "a:gone" } };
    render(<ProjectDefaultsGroup />);
    const model = screen.getByRole("button", { name: t.coordinatorModel });
    // A model no longer offered still shows as itself.
    expect(model.textContent).toContain("a:gone");
    fireEvent.click(model);
    fireEvent.click(await screen.findByRole("menuitemradio", { name: t.appModel }));
    expect(state.update).toHaveBeenCalledWith({ projects: { coordinatorModel: undefined } }, "user");
  });

  it("resets the active threads only once the user confirms, and says how many", async () => {
    render(<ProjectDefaultsGroup />);
    fireEvent.click(screen.getByRole("button", { name: t.resetThreads }));
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: all.modals.cancel }));
    await act(async () => {});
    expect(state.reset).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: t.resetThreads }));
    await act(async () => {});
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t.resetConfirm }));
    await act(async () => {});
    expect(state.reset).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status").textContent).toBe(t.resetDone.replace("{count}", "2"));
  });
});
