// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ModelSelector } from "@/components/ui/chat-input/ModelSelector";
import type { Model } from "@/components/ui/chat-input/types";
import { noteUltracodeAvailable, setUltracode, ultracodeOn } from "@/lib/ultracode";

const models = [
  { id: "claude-code:opus", name: "Opus 5.5", provider: "claude-code", providerName: "Claude Code" },
  { id: "openai:gpt", name: "GPT", provider: "openai", providerName: "OpenAI" },
] as Model[];

const selector = (selectedModel: string, allowUltracode = true) => (
  <ModelSelector
    models={models}
    selectedModel={selectedModel}
    onSelect={() => {}}
    effort="medium"
    onEffortChange={() => {}}
    effortLevels={["low", "medium", "high"]}
    allowUltracode={allowUltracode}
  />
);

const openMenu = () => fireEvent.click(screen.getByText("Opus 5.5"));

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
  localStorage.clear();
  setUltracode(false);
});
afterEach(cleanup);

describe("Ultracode in the model menu", () => {
  it("turns on from its switch, and the model button says so", () => {
    render(selector("claude-code:opus"));
    openMenu();
    const sw = screen.getByRole("switch", { name: "Ultracode" });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(sw);
    expect(ultracodeOn()).toBe(true);
    expect(screen.getByText("· Ultracode")).toBeTruthy();
  });

  it("isn't offered for other providers, in the side chat, or where Claude Code says it can't apply", () => {
    const other = render(selector("openai:gpt"));
    fireEvent.click(screen.getByText("GPT"));
    expect(screen.queryByRole("switch", { name: "Ultracode" })).toBeNull();
    other.unmount();

    const side = render(selector("claude-code:opus", false));
    openMenu();
    expect(screen.queryByRole("switch", { name: "Ultracode" })).toBeNull();
    side.unmount();

    render(selector("claude-code:opus"));
    act(() => noteUltracodeAvailable("opus", { response: { applied: { ultracodeAvailable: false } } }));
    openMenu();
    expect(screen.queryByRole("switch", { name: "Ultracode" })).toBeNull();
  });
});
