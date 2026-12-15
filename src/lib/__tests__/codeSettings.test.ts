// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

const fake = vi.hoisted(() => ({ settings: {} as Record<string, unknown> }));
vi.mock("@/lib/settingsRuntime", async (orig) => ({
  ...(await orig<typeof import("@/lib/settingsRuntime")>()),
  getMergedSnapshot: () => fake.settings,
  settingsSnapshotFor: () => ({ merged: fake.settings, perSource: {}, projectTrusted: true }),
}));

const { buildSystemPromptBlocks, clearSystemPromptCache } = await import("@/lib/systemPrompt");
const { autoMemoryEnabled } = await import("@/lib/memorySettings");
const { keepAwakeOnBattery, sessionRecap, turnWrapUp } = await import("@/lib/featureSettings");
const { useOnBattery } = await import("@/lib/useKeepAwakeWhileWorking");
const { SETTINGS_FIELDS, pullRequestsSchema } = await import("@/lib/configSchema");

beforeEach(() => {
  fake.settings = {};
  clearSystemPromptCache();
});

const git = (autoPullRequestDraft?: boolean) =>
  buildSystemPromptBlocks({ workspace: "E:/proj", gitRepo: true, autoPullRequest: true, autoPullRequestDraft }).join("\n");

describe("Settings › Nyxs Code", () => {
  it("opens auto pull requests as drafts unless that is turned off", () => {
    expect(git()).toContain("gh pr create --draft");
    expect(git(true)).toContain("it starts as a draft");
    expect(git(false)).toContain("`gh pr create`");
    expect(git(false)).not.toContain("--draft");
  });

  it("keeps Claude Code's auto memory and the battery hold on until turned off", () => {
    expect(autoMemoryEnabled("E:/proj")).toBe(true);
    expect(keepAwakeOnBattery()).toBe(true);
    fake.settings = { memory: { autoMemory: false }, sessions: { keepAwakeOnBattery: false } };
    expect(autoMemoryEnabled("E:/proj")).toBe(false);
    expect(keepAwakeOnBattery()).toBe(false);
  });

  it("doesn't label sessions by state, and drafts pull requests, on a fresh install", () => {
    expect(SETTINGS_FIELDS.classifySessionStates.parse(undefined)).toBe(false);
    expect(pullRequestsSchema.parse(undefined)).toMatchObject({ autoCreate: false, draft: true });
  });

  it("keeps the turn wrap-up and the recap on coming back off until turned on", () => {
    expect(turnWrapUp()).toBe(false);
    expect(sessionRecap()).toBe(false);
    fake.settings = { chat: { turnWrapUp: true, sessionRecap: true } };
    expect(turnWrapUp()).toBe(true);
    expect(sessionRecap()).toBe(true);
  });
});

describe("useOnBattery", () => {
  it("follows the battery while watched, and says plugged in when not", async () => {
    const battery = Object.assign(new EventTarget(), { charging: false });
    Object.defineProperty(navigator, "getBattery", { configurable: true, value: () => Promise.resolve(battery) });
    const { result, rerender } = renderHook(({ watch }) => useOnBattery(watch), { initialProps: { watch: true } });
    await act(async () => {});
    expect(result.current).toBe(true);
    await act(async () => {
      battery.charging = true;
      battery.dispatchEvent(new Event("chargingchange"));
    });
    expect(result.current).toBe(false);
    rerender({ watch: false });
    expect(result.current).toBe(false);
  });

  it("says plugged in where the webview can't tell", () => {
    Object.defineProperty(navigator, "getBattery", { configurable: true, value: undefined });
    const { result } = renderHook(() => useOnBattery(true));
    expect(result.current).toBe(false);
  });
});
