// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  disk: undefined as string | undefined,
  account: "px-owl-3" as string | null | undefined,
  signedIn: true,
  saveFails: false,
  saved: [] as (string | null)[],
}));
vi.mock("@/lib/globalConfig", () => ({
  loadGlobalConfig: async () => ({ general: { avatar: state.disk } }),
  updateGeneralPreferences: async (p: { avatar?: string }) => { state.disk = p.avatar; return {}; },
}));
vi.mock("@/lib/auth", () => ({
  AUTH_CHANGED_EVENT: "test:auth",
  getAuthSnapshot: () => (state.signedIn ? { token: "t", email: "a@b.c", uid: "1" } : null),
  getMe: async () => (state.account === undefined ? { id: 1, email: "a@b.c" } : { id: 1, email: "a@b.c", avatar: state.account }),
  updateAvatar: async (a: string | null) => {
    if (state.saveFails) throw new Error("avatar_failed_500");
    state.saved.push(a);
    return { id: 1, email: "a@b.c", avatar: a };
  },
}));

beforeEach(() => {
  vi.resetModules();
  Object.assign(state, { disk: undefined, account: "px-owl-3", signedIn: true, saveFails: false, saved: [] });
});

const flush = () => new Promise((r) => setTimeout(r, 0));

async function load() {
  return { mod: await import("@/lib/userAvatar") };
}

describe("the chosen avatar", () => {
  it("shows the copy here at once, then the account's, and keeps that copy", async () => {
    state.disk = "px-cat-1";
    const { mod } = await load();
    const { renderHook, waitFor } = await import("@testing-library/react");
    const view = renderHook(() => mod.useChosenAvatar());
    await waitFor(() => expect(view.result.current).toBe("px-owl-3"));
    expect(state.disk).toBe("px-owl-3");
  });

  it("keeps the copy here when the server doesn't keep avatars yet", async () => {
    state.disk = "px-cat-1";
    state.account = undefined;
    const { mod } = await load();
    const { renderHook, waitFor } = await import("@testing-library/react");
    const view = renderHook(() => mod.useChosenAvatar());
    await waitFor(() => expect(view.result.current).toBe("px-cat-1"));
    await flush();
    expect(view.result.current).toBe("px-cat-1");
  });

  it("saves a choice on the account and here", async () => {
    const { mod } = await load();
    await mod.setChosenAvatar("px-robot-2");
    expect(state.saved).toEqual(["px-robot-2"]);
    expect(state.disk).toBe("px-robot-2");
  });

  it("puts the choice back when the account refuses it", async () => {
    const { mod } = await load();
    await mod.setChosenAvatar("px-crab-4");
    state.saveFails = true;
    await expect(mod.setChosenAvatar("px-bug-5")).rejects.toThrow("avatar_failed_500");
    expect(state.disk).toBe("px-crab-4");
  });

  it("keeps it on this computer while signed out", async () => {
    state.signedIn = false;
    const { mod } = await load();
    await mod.setChosenAvatar("px-ghost-6");
    expect(state.saved).toEqual([]);
    expect(state.disk).toBe("px-ghost-6");
  });

  it("draws only pixel avatars and photos", async () => {
    const { mod } = await load();
    expect(mod.chosenAvatarUrl("px-owl-3")).toMatch(/^data:image\/svg\+xml,/);
    expect(mod.chosenAvatarUrl("data:image/jpeg;base64,AAAA")).toBe("data:image/jpeg;base64,AAAA");
    expect(mod.chosenAvatarUrl("javascript:alert(1)")).toBeNull();
    expect(mod.chosenAvatarUrl(undefined)).toBeNull();
    await flush();
  });
});
