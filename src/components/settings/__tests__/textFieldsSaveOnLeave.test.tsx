// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const update = vi.fn(async () => {});
vi.mock("@/lib/useSettings", () => ({ useSettings: () => ({ settings: {}, update }) }));
const setAppearance = vi.fn();
vi.mock("@/lib/appearance", async (orig) => ({ ...(await orig<typeof import("@/lib/appearance")>()), setAppearance: (p: unknown) => setAppearance(p) }));
const updateGeneralPreferences = vi.fn(async (_p: unknown) => {});
vi.mock("@/lib/globalConfig", async (orig) => ({
  ...(await orig<typeof import("@/lib/globalConfig")>()),
  loadGlobalConfig: async () => ({ general: { displayName: "Ana", customInstructions: "Be brief" } }),
  updateGeneralPreferences: (p: unknown) => updateGeneralPreferences(p),
}));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), getMe: async () => { throw new Error("offline"); } }));

const { getTranslations } = await import("@/lib/i18n");
const { CodeSettingsSection } = await import("../CodeSettingsSection");
const { AppearanceSettingsSection } = await import("../AppearanceSettingsSection");
const { ProfileRows } = await import("../AccountSection");
const { YourNyxsSection } = await import("../YourNyxsSection");

afterEach(() => {
  cleanup();
  update.mockClear();
  setAppearance.mockClear();
  updateGeneralPreferences.mockClear();
});

describe("Settings text fields", () => {
  it("write nothing when the user only passes through them", () => {
    const view = render(<CodeSettingsSection />);
    for (const placeholder of ["Nyxs"]) {
      const field = view.getByPlaceholderText(placeholder);
      fireEvent.focus(field);
      fireEvent.blur(field);
    }
    view.unmount();
    expect(update).not.toHaveBeenCalled();
  });

  it("save what was typed when Settings closes before the field lost focus", () => {
    let view = render(<CodeSettingsSection />);
    fireEvent.change(view.getByPlaceholderText("Nyxs"), { target: { value: "feat " } });
    view.unmount();
    expect(update).toHaveBeenCalledWith({ worktree: { branchPrefix: "feat" } }, "user");

    view = render(<AppearanceSettingsSection />);
    fireEvent.change(view.getByPlaceholderText("e.g. JetBrains Mono"), { target: { value: "Fira Code" } });
    view.unmount();
    expect(setAppearance).toHaveBeenCalledWith({ codeFont: "Fira Code" });
  });

  it("save the profile's name and instructions when Settings closes", async () => {
    let view = render(<ProfileRows account={null} />);
    const name = await view.findByDisplayValue("Ana");
    fireEvent.change(name, { target: { value: "Ana María" } });
    view.unmount();
    expect(updateGeneralPreferences).toHaveBeenCalledWith({ displayName: "Ana María" });

    view = render(<YourNyxsSection />);
    const instructions = await view.findByDisplayValue("Be brief");
    fireEvent.change(instructions, { target: { value: "Be brief and kind" } });
    view.unmount();
    expect(updateGeneralPreferences).toHaveBeenCalledWith({ customInstructions: "Be brief and kind" });
  });

  it("saves or discards the instructions with their buttons, shown only with changes", async () => {
    const y = getTranslations("en-US").settings.yourNyxsPane;
    const view = render(<YourNyxsSection />);
    const field = await view.findByDisplayValue("Be brief");
    expect(view.queryByText(y.saveChanges)).toBeNull();

    fireEvent.change(field, { target: { value: "Be rude" } });
    fireEvent.blur(field);
    expect(updateGeneralPreferences).not.toHaveBeenCalled();
    fireEvent.click(view.getByText(y.discard));
    expect((field as HTMLTextAreaElement).value).toBe("Be brief");
    expect(view.queryByText(y.saveChanges)).toBeNull();

    fireEvent.change(field, { target: { value: "Be kind" } });
    fireEvent.click(view.getByText(y.saveChanges));
    expect(updateGeneralPreferences).toHaveBeenCalledWith({ customInstructions: "Be kind" });
    expect(view.queryByText(y.saveChanges)).toBeNull();
    view.unmount();
    expect(updateGeneralPreferences).toHaveBeenCalledTimes(1);
  });
});
