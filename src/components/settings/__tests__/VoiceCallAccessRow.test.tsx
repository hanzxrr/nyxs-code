// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ipc", async (original) => ({ ...(await original<typeof import("@/lib/ipc")>()), invoke }));

const { VoiceCallAccessRow } = await import("../VoiceCallAccessRow");
const { BackendError } = await import("@/lib/ipc");
const { getTranslations } = await import("@/lib/i18n");
const t = getTranslations("en-US");
const cp = t.settings.capabilitiesPane;

const settle = () => act(async () => {});
let access: { signedIn: boolean; voice: boolean };
let enable: () => unknown;

beforeEach(() => {
  access = { signedIn: true, voice: false };
  enable = () => {
    access = { signedIn: true, voice: true };
    return access;
  };
  invoke.mockReset();
  invoke.mockImplementation(async (command: string) => {
    if (command === "claude_voice_access") return access;
    if (command === "claude_voice_enable") return enable();
    return null;
  });
});
afterEach(cleanup);

describe("VoiceCallAccessRow", () => {
  it("turns voice calls on with one press and then shows them on", async () => {
    render(<VoiceCallAccessRow />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: cp.voiceCallsEnable }));
    await settle();
    expect(invoke).toHaveBeenCalledWith("claude_voice_enable");
    expect(screen.getByText(cp.voiceCallsOn)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("offers nothing to press when they are already on", async () => {
    access = { signedIn: true, voice: true };
    render(<VoiceCallAccessRow />);
    await settle();
    expect(screen.getByText(cp.voiceCallsOn)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("asks to sign in to Claude Code first when there's no login", async () => {
    access = { signedIn: false, voice: false };
    render(<VoiceCallAccessRow />);
    await settle();
    expect(screen.getByText(cp.voiceCallsSignIn)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says in the user's words why it couldn't, and that the login is untouched", async () => {
    enable = () => {
      throw new BackendError({ code: "voiceLoginLocked", message: "x", params: { detail: "Access denied" } });
    };
    render(<VoiceCallAccessRow />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: cp.voiceCallsEnable }));
    await settle();
    expect(screen.getByRole("alert").textContent).toBe(t.errors.voiceLoginLocked.replace("{detail}", "Access denied"));
  });
});
