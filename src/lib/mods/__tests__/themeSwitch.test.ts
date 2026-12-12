// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { ModRef } from "../compile";
import { paintModTheme } from "../paint";
import type { StandingTheme } from "../types";
import { makeHost } from "./harness";

const ROOT = "/plugins/looks";
const REF: ModRef = { plugin: "looks", root: ROOT, entry: "hooks/register.ts", options: {}, source: "installed" };
/** A mod that keeps the chosen theme in its store, shared by every session, as /custom-theme does. */
const FILES = {
  [`${ROOT}/hooks/register.ts`]: `
export const register = (on) => {
  const show = ($, scene) => $.theme.set({ backdrop: { scene } })
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'look', description: '' })
    const scene = await $.store.get('scene')
    if (scene) await show($, scene)
    return next(e)
  })
  on('command.run', { command: 'look' }, async ($, e) => {
    await $.store.set('scene', e.args)
    await show($, e.args)
    return {}
  })
}
`,
};

const sceneOf = (t: StandingTheme | null) => (t?.args.backdrop ? t.args.backdrop.scene : null);

/** Every look the app would paint for `key` while it opens, from the moment it's on screen. */
async function looksOpening(host: ReturnType<typeof makeHost>["host"], key: string) {
  const seen: unknown[] = [];
  const look = () => {
    if (!host.isLookKnown(key)) return;
    const scene = sceneOf(host.theme(key));
    if (seen.at(-1) !== scene || !seen.length) seen.push(scene);
  };
  // The app renders the new session before its mods are told (useMods' effect).
  look();
  const off = host.subscribe(look);
  await host.activate(key);
  off();
  look();
  return seen;
}

describe("going back to a session whose look is old (the new session, after deleting the open one)", () => {
  for (const before of [null, "reef"]) {
    it(`never paints ${before ?? "the app's own look"} before the theme chosen since`, async () => {
      const { host } = makeHost({ mods: [REF], files: FILES });
      await host.activate("draft:/proj");
      if (before) await host.runCommand("draft:/proj", "look", before);
      await host.activate("chat-1");
      await host.runCommand("chat-1", "look", "lagoon");
      expect(await looksOpening(host, "draft:/proj")).toEqual(["lagoon"]);
      expect(host.isSettled("draft:/proj")).toBe(true);
    });
  }

  it("shows a session that is up to date at once", async () => {
    const { host } = makeHost({ mods: [REF], files: FILES });
    await host.activate("chat-1");
    await host.runCommand("chat-1", "look", "lagoon");
    await host.activate("chat-2");
    expect(host.isLookKnown("chat-1")).toBe(true);
    expect(await looksOpening(host, "chat-1")).toEqual(["lagoon"]);
  });

  it("keeps answering for the open session when another one chooses a theme", async () => {
    const { host } = makeHost({ mods: [REF], files: FILES });
    await host.activate("chat-1");
    await host.activate("chat-2");
    await host.runCommand("chat-1", "look", "lagoon");
    expect(host.isSettled("chat-2")).toBe(true);
  });
});

describe("painting the same look for another session", () => {
  it("leaves the window alone, and still paints a different one", () => {
    const look = (scene: string) => ({ plugin: "looks", root: ROOT, args: { backdrop: { scene }, overrideColorScheme: "dark" } }) as unknown as StandingTheme;
    paintModTheme(look("lagoon"));
    const set = vi.spyOn(document.documentElement.style, "setProperty");
    paintModTheme(look("lagoon"));
    expect(set).not.toHaveBeenCalled();
    paintModTheme(look("reef"));
    expect(set).toHaveBeenCalled();
    paintModTheme(null);
    expect(document.documentElement.classList.contains("mod-backdrop")).toBe(false);
  });
});
