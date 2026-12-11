// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ipc", async (original) => ({ ...(await original<typeof import("@/lib/ipc")>()), invoke }));
const openExternal = vi.hoisted(() => vi.fn());
vi.mock("@/lib/openExternal", () => ({
  handleExternalLinkClick: (e: { preventDefault: () => void; currentTarget: { href?: string } }) => {
    e.preventDefault();
    openExternal(e.currentTarget.href);
  },
}));

const { VoiceSettingsSection } = await import("../VoiceSettingsSection");
const { BackendError } = await import("@/lib/ipc");
const { getTranslations } = await import("@/lib/i18n");
const { resolveSection } = await import("../settingsNav");
const t = getTranslations("en-US");

const settle = () => act(async () => {});
let saved: string[];
let connect: (args: { service: string; key: string }) => unknown;

beforeEach(() => {
  saved = [];
  connect = ({ service }) => void saved.push(service);
  invoke.mockReset();
  openExternal.mockReset();
  invoke.mockImplementation(async (command: string, args: { service: string; key: string }) => {
    if (command === "video_voice_connected") return [...saved];
    if (command === "video_voice_connect") return connect(args);
    if (command === "video_voice_disconnect") saved = saved.filter((s) => s !== args.service);
    return null;
  });
});
afterEach(cleanup);

const button = (action: string, name: string) => screen.getByRole("button", { name: `${action} ${name}` });

async function openDialog(name = "ElevenLabs") {
  render(<VoiceSettingsSection />);
  await settle();
  fireEvent.click(button(t.settings.connect, name));
  await settle();
  return screen.getByRole("dialog");
}

describe("VoiceSettingsSection", () => {
  it("is in Settings › Capabilities, where its old link still leads", () => {
    expect(resolveSection("voz")).toEqual({ section: "capacidades", anchor: "voice" });
  });

  it("shows the free voice and which services are connected", async () => {
    saved = ["elevenlabs"];
    render(<VoiceSettingsSection />);
    // Nothing to press until it's known.
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    await settle();
    expect(screen.getByText(t.voiceSettings.nyxsVoice)).toBeTruthy();
    expect(screen.getByText(t.settings.providerConnected)).toBeTruthy();
    expect(button(t.settings.disconnect, "ElevenLabs")).toBeTruthy();
    expect(button(t.settings.connect, "Cartesia")).toBeTruthy();
    expect(screen.getByText(t.voiceSettings.cartesiaDesc)).toBeTruthy();
  });

  it("checks the key and closes once the service takes it", async () => {
    let accept = () => {};
    connect = ({ service }) => new Promise<void>((ok) => (accept = () => (saved.push(service), ok())));
    const dialog = await openDialog();
    const input = within(dialog).getByLabelText<HTMLInputElement>(t.settings.apiKey);
    expect(document.activeElement).toBe(input);
    expect(input.type).toBe("password");
    const go = within(dialog).getByRole<HTMLButtonElement>("button", { name: t.settings.connect });
    expect(go.disabled).toBe(true);
    fireEvent.change(input, { target: { value: "  sk_abc " } });
    fireEvent.click(go);
    await settle();
    expect(within(dialog).getByRole<HTMLButtonElement>("button", { name: t.voiceSettings.checking }).disabled).toBe(true);
    expect(invoke).toHaveBeenCalledWith("video_voice_connect", expect.objectContaining({ service: "elevenlabs", key: "sk_abc" }));
    await act(async () => accept());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(button(t.settings.disconnect, "ElevenLabs")).toBeTruthy();
    // The key isn't kept anywhere in the page.
    expect(document.body.innerHTML).not.toContain("sk_abc");
  });

  it("says why a key doesn't work and lets the user fix it", async () => {
    connect = () => {
      throw new BackendError({ code: "voiceKeyRejected", message: "raw", params: { name: "ElevenLabs" } });
    };
    const dialog = await openDialog();
    const input = within(dialog).getByLabelText<HTMLInputElement>(t.settings.apiKey);
    fireEvent.change(input, { target: { value: "bad" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await settle();
    expect(within(dialog).getByRole("alert").textContent).toBe(t.errors.voiceKeyRejected.replace("{name}", "ElevenLabs"));
    expect(input.getAttribute("aria-invalid")).toBe("true");
    fireEvent.change(input, { target: { value: "better" } });
    expect(within(dialog).queryByRole("alert")).toBeNull();
  });

  it("opens the service's own page for keys, and says to limit it", async () => {
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole("link", { name: t.settings.getKey }));
    expect(openExternal).toHaveBeenCalledWith("https://elevenlabs.io/app/settings/api-keys");
    expect(dialog.textContent).toContain(t.voiceSettings.limitTip);
  });

  it("shows the key only when asked", async () => {
    const dialog = await openDialog("Cartesia");
    const input = within(dialog).getByLabelText<HTMLInputElement>(t.settings.apiKey);
    fireEvent.click(within(dialog).getByRole("button", { name: t.settings.showApiKey }));
    expect(input.type).toBe("text");
    fireEvent.click(within(dialog).getByRole("button", { name: t.settings.hideApiKey }));
    expect(input.type).toBe("password");
  });

  it("disconnects, or says it couldn't", async () => {
    saved = ["cartesia", "elevenlabs"];
    render(<VoiceSettingsSection />);
    await settle();
    await act(async () => void fireEvent.click(button(t.settings.disconnect, "Cartesia")));
    expect(invoke).toHaveBeenCalledWith("video_voice_disconnect", expect.objectContaining({ service: "cartesia" }));
    expect(button(t.settings.connect, "Cartesia")).toBeTruthy();
    invoke.mockRejectedValueOnce(new Error("locked"));
    await act(async () => void fireEvent.click(button(t.settings.disconnect, "ElevenLabs")));
    expect(screen.getByRole("alert").textContent).toBe("locked");
    expect(button(t.settings.disconnect, "ElevenLabs")).toBeTruthy();
  });
});
