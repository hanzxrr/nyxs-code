// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useState, type SetStateAction } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ProvidersSection } from "@/components/settings/ProvidersSection";
import { loadSettings, type Settings } from "@/lib/settings";
import { getTranslations } from "@/lib/i18n";
import { fetchProviderModelsWithRetry } from "@/lib/providerModels";
import { forgetModelsRead } from "@/lib/modelsFreshness";

// Showing a connected provider refreshes its models: answer with one, without the network.
vi.mock("@/lib/providerModels", () => ({
  fetchProviderModels: vi.fn(async () => []),
  fetchProviderModelsWithRetry: vi.fn(async (provider: { id: string }) => [
    { id: `${provider.id}:gpt-test`, name: "GPT Test", apiModel: "gpt-test-2026-01-01", provider: provider.id },
  ]),
}));

afterEach(cleanup);
// Each test opens Settings on a fresh run: no list read a moment ago by the test before.
beforeEach(() => forgetModelsRead());

const tr = getTranslations("en-US");
const t = tr.settings;

function withKeys(): Settings {
  const s = loadSettings();
  return { ...s, openai: { ...s.openai, apiKey: "sk-test" }, nvidia: { ...s.nvidia, apiKey: "nv-test" } };
}

function Harness({ onChange }: { onChange?: (s: Settings) => void }) {
  const [settings, setSettings] = useState(withKeys);
  return (
    <ProvidersSection
      settings={settings}
      onChange={(action: SetStateAction<Settings>) =>
        setSettings((prev) => {
          const next = typeof action === "function" ? action(prev) : action;
          onChange?.(next);
          return next;
        })
      }
    />
  );
}

/** Lets the models fetched on showing a provider come in. */
const settle = () => act(async () => {});
const detailTitle = () => screen.getAllByRole("heading", { level: 3 })[0].textContent;
const p = t.providersPane;
const group = (name: string) => screen.getByRole("heading", { level: 3, name }).closest("section")!;
/** Opens a provider's page from the list: "Manage" when connected, its arrow otherwise. */
const open = async (name: string) => {
  fireEvent.click(screen.getByRole("button", { name: t.agents.details.replace("{name}", name) }));
  await settle();
};
const back = () => fireEvent.click(screen.getByRole("button", { name: t.providers }));

describe("ProvidersSection", () => {
  it("opens on the list: agents, the connected providers and the ones to add", async () => {
    render(<Harness />);
    await settle();
    const headings = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual([p.codingAgents, t.connectedProviders, p.addProvider]);
    const connected = within(group(t.connectedProviders)).getAllByRole("button", { name: /^.+/ });
    expect(connected.map((b) => b.getAttribute("aria-label"))).toEqual([
      t.agents.details.replace("{name}", "OpenAI"),
      t.agents.details.replace("{name}", "NVIDIA"),
    ]);
    // The connected ones aren't offered again to add.
    expect(within(group(p.addProvider)).queryByText("OpenAI")).toBeNull();
    expect(within(group(p.addProvider)).getByText("Anthropic")).toBeTruthy();
  });

  it("shows the Nyxs model only to an account that has it, with nothing to connect or disconnect", async () => {
    const { unmount } = render(<Harness />);
    await settle();
    expect(screen.queryByText("Nyxs")).toBeNull();
    unmount();

    const s = withKeys();
    render(<ProvidersSection settings={{ ...s, nyxs: { apiKey: "account", models: [], enabled: [] } }} onChange={() => undefined} />);
    await settle();
    expect(within(group(t.connectedProviders)).getByText("Nyxs")).toBeTruthy();
    await open("Nyxs");
    expect(detailTitle()).toBe(`Nyxs${p.included}`);
    expect(screen.queryByRole("button", { name: t.disconnect })).toBeNull();
    expect(screen.queryByRole("button", { name: t.connect })).toBeNull();
  });

  it("folds the agents past the first few that aren't connected", async () => {
    render(<Harness />);
    await settle();
    const more = screen.getByRole("button", { name: /^Show \d+ more$/ });
    fireEvent.click(more);
    expect(screen.getByRole("button", { name: p.showLess })).toBeTruthy();
  });

  it("lists a provider's models as switches with the name alone, and goes back to the list", async () => {
    render(<Harness />);
    await settle();
    await open("OpenAI");
    expect(detailTitle()).toContain("OpenAI");
    const row = screen.getByRole("switch", { name: `${tr.models.enable} GPT Test` });
    expect(row.textContent).toBe("GPT Test");
    fireEvent.click(row);
    expect(screen.getByRole("switch", { name: `${tr.models.disable} GPT Test` }).getAttribute("aria-checked")).toBe("true");
    back();
    expect(screen.getByRole("heading", { level: 3, name: p.codingAgents })).toBeTruthy();
  });

  it("fetches a provider's models once, not again when going back to it", async () => {
    const fetchModels = vi.mocked(fetchProviderModelsWithRetry);
    fetchModels.mockClear();
    render(<Harness />);
    await settle();
    await open("OpenAI");
    back();
    await open("NVIDIA");
    back();
    await open("OpenAI");
    expect(fetchModels.mock.calls.map(([provider]) => provider.id)).toEqual(["openai", "nvidia"]);
  });

  it("tries a failed read again the next time the provider is shown, without staying loading", async () => {
    const fetchModels = vi.mocked(fetchProviderModelsWithRetry);
    fetchModels.mockClear();
    fetchModels.mockRejectedValueOnce(new Error("network down"));
    render(<Harness />);
    await settle();
    await open("OpenAI");
    // The failure shows over the empty list and the read doesn't stay marked as done.
    expect(screen.getByText("network down")).toBeTruthy();
    expect(screen.queryByText(tr.models.loading)).toBeNull();
    back();
    await open("NVIDIA");
    back();
    await open("OpenAI");
    expect(fetchModels.mock.calls.map(([provider]) => provider.id)).toEqual(["openai", "nvidia", "openai"]);
    expect(screen.queryByText(tr.models.loading)).toBeNull();
    expect(screen.getByRole("switch", { name: `${tr.models.enable} GPT Test` })).toBeTruthy();
  });

  it("shows a provider that isn't connected with a way to connect it", async () => {
    render(<Harness />);
    await settle();
    await open("Anthropic");
    expect(detailTitle()).toContain("Anthropic");
    expect(screen.getByRole("button", { name: t.connect })).toBeTruthy();
    expect(screen.queryByRole("button", { name: t.disconnect })).toBeNull();
  });

  it("filters the providers to add by name", async () => {
    render(<Harness />);
    await settle();
    fireEvent.change(screen.getByRole("textbox", { name: p.searchProviders }), { target: { value: "anthr" } });
    const add = group(p.addProvider);
    expect(within(add).getByText("Anthropic")).toBeTruthy();
    expect(within(add).queryByText("Groq")).toBeNull();
    fireEvent.change(screen.getByRole("textbox", { name: p.searchProviders }), { target: { value: "zzzz" } });
    expect(within(group(p.addProvider)).getByText(t.noResults)).toBeTruthy();
  });

  it("keeps a disconnected provider open, now to connect it again", async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await settle();
    await open("OpenAI");
    fireEvent.click(screen.getByRole("button", { name: t.disconnect }));
    expect(onChange.mock.lastCall![0].openai.apiKey).toBe("");
    expect(detailTitle()).toContain("OpenAI");
    expect(screen.getByRole("button", { name: t.connect })).toBeTruthy();
  });
});
