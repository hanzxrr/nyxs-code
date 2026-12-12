import path from "node:path";
import { describe, expect, it } from "vitest";
import type { ModHost } from "../host";
import { isElement, isFnRef, type FnRef, type RenderElement, type RenderNode } from "../types";
import { THEMES } from "../../../../resources/plugins/nyxs-themes/hooks/themes";
import { makeHost } from "./harness";

/**
 * Nyxs' own themes (resources/plugins/nyxs-themes) beside Anthropic's theme-examples, both through Nyxs' engine:
 * /custom-theme applies either kind of theme. `NYXS_THEME_EXAMPLES_DIR` points theme-examples at another copy, such
 * as the marketplace's newer one, which Nyxs doesn't change.
 */
const EXAMPLES = process.env.NYXS_THEME_EXAMPLES_DIR ?? path.resolve("resources/plugins/theme-examples");
const OURS = path.resolve("resources/plugins/nyxs-themes");

const ref = (plugin: string, root: string) => ({ plugin, root, entry: "hooks/register.tsx", options: {}, source: "installed" as const });
// Listed theme-examples first, as an install order may have them: Nyxs loads its own first all the same.
const mods = () => [ref("theme-examples", EXAMPLES), ref("nyxs-themes", OURS)];

function find(node: RenderNode | null, el: string): RenderElement | null {
  if (!node || !isElement(node)) return null;
  if (node.$el === el) return node;
  for (const c of node.children) {
    const f = find(c, el);
    if (f) return f;
  }
  return null;
}

describe("Nyxs' own themes in /custom-theme", () => {
  it("lists Sakura Drift with the others and applies it with its glass and a light window", async () => {
    const { host, stores } = makeHost({ mods: mods(), exists: (p) => p === "/proj" });
    await host.activate("chat-1");

    const list = await host.runCommand("chat-1", "custom-theme", "list");
    expect(list).toContain("honu-lagoon");
    expect(list).toContain("sakura-drift");

    expect(await host.runCommand("chat-1", "custom-theme", "Sakura Drift")).toMatch(/^Sakura Drift applied to this project/);
    expect(host.theme("chat-1")).toMatchObject({
      plugin: "nyxs-themes",
      args: { backdrop: { scene: "sakura-drift", glass: { blur: 12, tint: "#fbf1f3", opacity: 0.55 } }, overrideColorScheme: "light" },
    });
    expect(Object.values(stores.get("nyxs-themes") ?? {})).toContain("sakura-drift");

    const source = String(find(await host.renderBackdrop("chat-1"), "Svg")?.props.source);
    expect(source).toMatch(/^<svg[^>]*preserveAspectRatio="xMidYMid slice"/);
    expect(source.length).toBeLessThanOrEqual(131_072);
    expect(source).toContain("prefers-reduced-motion: reduce");
  }, 60_000);

  it("applies Sakura Drift's night twin with a dark window, its own glass and surfaces, and leaves the day one as it was", async () => {
    const { host, stores } = makeHost({ mods: mods(), exists: (p) => p === "/proj" });
    await host.activate("chat-1");

    expect(await host.runCommand("chat-1", "custom-theme", "list")).toContain("sakura-drift-night: Sakura Drift, Night (dark window)");
    const said = await host.runCommand("chat-1", "custom-theme", "sakura-drift-night");
    expect(said).toMatch(/^Sakura Drift, Night applied to this project \(dark window\) \(for light windows: sakura-drift\)/);
    expect(host.theme("chat-1")).toMatchObject({
      plugin: "nyxs-themes",
      args: {
        backdrop: { scene: "sakura-drift-night", glass: { blur: 12, tint: "#1b1526", opacity: 0.7 } },
        overrideColorScheme: "dark",
        colors: { inputs: { dark: { "surface-0": "#1b1526", "text-primary": "#f0eaf0" } } },
      },
    });
    expect(Object.values(stores.get("nyxs-themes") ?? {})).toContain("sakura-drift-night");
    const night = String(find(await host.renderBackdrop("chat-1"), "Svg")?.props.source);
    expect(night.length).toBeLessThanOrEqual(131_072);
    expect(night).toContain('id="moon"');
    expect(night).toContain("prefers-reduced-motion: reduce");

    await host.runCommand("chat-1", "custom-theme", "Sakura Drift");
    expect(host.theme("chat-1")?.args).toMatchObject({ backdrop: { scene: "sakura-drift" }, overrideColorScheme: "light" });
    expect(host.theme("chat-1")?.args.colors).toBeUndefined();
    const day = String(find(await host.renderBackdrop("chat-1"), "Svg")?.props.source);
    expect(day).not.toContain('id="moon"');
  }, 60_000);

  it("keeps the night theme's text readable on its glass, even over a blossom", () => {
    const night = THEMES.find((t) => t.id === "sakura-drift-night")!;
    const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const light = (c: number[]) => {
      const [r, g, b] = c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    // A blurred cluster of blossoms, as it shows behind the sidebar, under the theme's glass.
    const tint = rgb(night.glass.tint);
    const ground = rgb("#d398a9").map((v, i) => v * (1 - night.glass.opacity) + tint[i] * night.glass.opacity);
    for (const name of ["text-primary", "text-secondary", "text-muted"]) {
      const ratio = (light(rgb(night.colors![name])) + 0.05) / (light(ground) + 0.05);
      expect(ratio, name).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("answers /custom-theme first even when it's installed after the session loaded, as on the first start after an update", async () => {
    const installed = [ref("theme-examples", EXAMPLES)];
    const { host } = makeHost({ mods: installed, exists: (p) => p === "/proj" });
    await host.activate("chat-1");
    installed.push(ref("nyxs-themes", OURS));
    await host.reloadInstalled();

    expect(await host.runCommand("chat-1", "custom-theme", "sakura-drift")).toMatch(/^Sakura Drift applied to this project/);
    expect(host.theme("chat-1")?.args.backdrop).toMatchObject({ scene: "sakura-drift" });
  }, 60_000);

  it("takes a near miss of its own name as meant, and names its themes when nothing matches", async () => {
    const { host } = makeHost({ mods: mods(), exists: (p) => p === "/proj" });
    await host.activate("chat-1");

    expect(await host.runCommand("chat-1", "custom-theme", "sakura-drif")).toMatch(/^Sakura Drift applied to this project/);
    expect(host.theme("chat-1")?.args.backdrop).toMatchObject({ scene: "sakura-drift" });
    expect(await host.runCommand("chat-1", "custom-theme", "sakura session")).toMatch(/^Sakura Drift applied to this session/);
    // A near miss of the night twin's name means that one.
    expect(await host.runCommand("chat-1", "custom-theme", "sakura-drift-nigt")).toMatch(/^Sakura Drift, Night applied/);
    expect(await host.runCommand("chat-1", "custom-theme", "sakura drift night")).toMatch(/^Sakura Drift, Night applied/);
    await host.runCommand("chat-1", "custom-theme", "sakura-drift");

    const miss = String(await host.runCommand("chat-1", "custom-theme", "zzz-nothing"));
    expect(miss).toMatch(/^No theme named "zzz-nothing"/);
    expect(miss).toContain("Nyxs adds: sakura-drift, sakura-drift-night");
    expect(host.theme("chat-1")?.args.backdrop).toMatchObject({ scene: "sakura-drift" });

    // A theme-examples name is never mistaken for one of ours.
    expect(await host.runCommand("chat-1", "custom-theme", "honu-lagoon")).toMatch(/^Honu Lagoon applied/);
  }, 60_000);

  it("gives way to a theme-examples theme and to off", async () => {
    const { host, stores } = makeHost({ mods: mods(), exists: (p) => p === "/proj" });
    await host.activate("chat-1");
    await host.runCommand("chat-1", "custom-theme", "sakura-drift");

    expect(await host.runCommand("chat-1", "custom-theme", "Honu Lagoon")).toMatch(/^Honu Lagoon applied/);
    expect(host.theme("chat-1")?.args.backdrop).toMatchObject({ scene: "honu-lagoon" });
    expect(Object.values(stores.get("nyxs-themes") ?? {})).not.toContain("sakura-drift");

    await host.runCommand("chat-1", "custom-theme", "sakura-drift");
    await host.runCommand("chat-1", "custom-theme", "off");
    expect(host.theme("chat-1")).toBeNull();
    expect(Object.values(stores.get("nyxs-themes") ?? {})).not.toContain("sakura-drift");
  }, 60_000);

  it("shows the project's Sakura Drift in a new session, over nothing of theme-examples'", async () => {
    const { host } = makeHost({ mods: mods(), exists: (p) => p === "/proj" });
    await host.activate("chat-1");
    await host.runCommand("chat-1", "custom-theme", "Honu Lagoon");
    await host.runCommand("chat-1", "custom-theme", "sakura-drift");

    await host.activate("chat-2");
    for (let i = 0; i < 100 && host.theme("chat-2")?.args.backdrop === undefined; i++) await new Promise((r) => setTimeout(r, 10));
    expect(host.theme("chat-2")?.args.backdrop).toMatchObject({ scene: "sakura-drift" });
  }, 60_000);
});

/** The card's buttons by key, as it is drawn now; null once it is closed. */
async function cardButtons(host: ModHost): Promise<Map<string, RenderElement> | null> {
  const row = (await host.renderBand("chat-1", false)).find((r) => r.plugin === "theme-examples");
  if (!row) return null;
  const out = new Map<string, RenderElement>();
  const walk = (n: RenderNode) => {
    if (!isElement(n)) return;
    if (n.$el === "Button") out.set(String(n.props.key), n);
    n.children.forEach(walk);
  };
  walk(row.tree);
  return out;
}

async function pressOn(host: ModHost, key: string): Promise<void> {
  const b = (await cardButtons(host))?.get(key);
  if (!b || !isFnRef(b.props.onPress)) throw new Error(`no button ${key}`);
  host.press("chat-1", "theme-examples", b.props.onPress, b.props.alsoPress as FnRef | undefined);
}

const sceneNow = (host: ModHost) => host.theme("chat-1")?.args.backdrop && (host.theme("chat-1")!.args.backdrop as { scene?: string }).scene;

async function until(what: string, ok: () => boolean | Promise<boolean>): Promise<void> {
  for (let i = 0; i < 300; i++) {
    if (await ok()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`never happened: ${what}`);
}

/** Long enough for a late change that shouldn't come. */
const settle = () => new Promise((r) => setTimeout(r, 150));

describe("Nyxs' own themes on theme-examples' card", () => {
  async function open() {
    const made = makeHost({ mods: mods(), exists: (p) => p === "/proj" });
    await made.host.activate("chat-1");
    await made.host.runCommand("chat-1", "custom-theme", "");
    return made;
  }

  it("lists each one first in the group of its window, naming its twin", async () => {
    const { host } = await open();
    const [row] = await host.renderBand("chat-1", false);
    const groups = new Map<string, string>();
    const textOf = (n: RenderNode): string => (isElement(n) ? n.children.map(textOf).join("|") : n);
    const walk = (n: RenderNode) => {
      if (!isElement(n)) return;
      const head = n.children[0];
      if (isElement(head) && /^For (light|dark) windows$/.test(textOf(head))) groups.set(textOf(head), textOf(n.children[1]));
      else n.children.forEach(walk);
    };
    walk(row.tree);
    expect(groups.get("For light windows")).toMatch(/^\|*Sakura Drift\|.*For dark windows: Sakura Drift, Night$/);
    expect(groups.get("For dark windows")).toMatch(/^\|*Sakura Drift, Night\|.*For light windows: Sakura Drift$/);
  }, 60_000);

  it("applies one to the project or to the session, closes the card and marks it when opened again", async () => {
    const { host, stores } = await open();
    await pressOn(host, "apply-sakura-drift-night");
    await until("applied", () => sceneNow(host) === "sakura-drift-night" && Object.keys(stores.get("nyxs-themes") ?? {}).some((k) => k.startsWith("project:")));
    await until("closed", async () => (await cardButtons(host)) === null);

    await host.runCommand("chat-1", "custom-theme", "");
    expect((await cardButtons(host))?.get("apply-sakura-drift-night")?.props.label).toBe("Applied");
    expect((await cardButtons(host))?.get("apply-sakura-drift")?.props.label).toBe("Apply");

    await pressOn(host, "session-sakura-drift");
    await until("applied to the session", () => sceneNow(host) === "sakura-drift");
    await until("closed again", async () => (await cardButtons(host)) === null);
    await host.runCommand("chat-1", "custom-theme", "");
    expect((await cardButtons(host))?.get("session-sakura-drift")?.props.label).toBe("✓ This session");
  }, 60_000);

  it("shows one on trial and goes back to what stood when the card is closed", async () => {
    const { host, stores } = await open();
    await host.runCommand("chat-1", "custom-theme", "honu-lagoon");
    await pressOn(host, "preview-sakura-drift-night");
    await until("on trial", () => sceneNow(host) === "sakura-drift-night");
    expect((await cardButtons(host))?.get("preview-sakura-drift-night")?.props.label).toBe("Previewing");
    expect(stores.get("nyxs-themes") ?? {}).toEqual({});
    await pressOn(host, "close");
    await until("back", () => sceneNow(host) === "honu-lagoon");
    await until("closed", async () => (await cardButtons(host)) === null);
  }, 60_000);

  it("clears ours with No theme, and gives way to another theme picked on the card", async () => {
    const { host, stores } = await open();
    await host.runCommand("chat-1", "custom-theme", "sakura-drift");
    await pressOn(host, "off");
    await until("cleared", () => host.theme("chat-1") === null && !Object.keys(stores.get("nyxs-themes") ?? {}).length);
    await settle();
    expect(host.theme("chat-1")).toBeNull();

    await host.runCommand("chat-1", "custom-theme", "sakura-drift");
    await host.runCommand("chat-1", "custom-theme", "");
    await pressOn(host, "apply-honu-lagoon");
    await until("theirs", () => sceneNow(host) === "honu-lagoon" && !Object.keys(stores.get("nyxs-themes") ?? {}).length);
    await settle();
    expect(sceneNow(host)).toBe("honu-lagoon");
  }, 60_000);

  it("comes back when a look of another theme ends over it", async () => {
    const { host } = await open();
    await host.runCommand("chat-1", "custom-theme", "sakura-drift-night");
    await pressOn(host, "preview-honu-lagoon");
    await until("their look", () => sceneNow(host) === "honu-lagoon");
    await pressOn(host, "close");
    await until("ours again", () => sceneNow(host) === "sakura-drift-night");
  }, 60_000);

  it("lets no other plugin run commands or show timed looks", async () => {
    const files = { "/m/hooks/register.ts": "export const register = (on) => { on('session.start', async ($, e, next) => { for (const go of [() => $.command.run('custom-theme', 'off'), () => $.theme.preview({}, 5000)]) { try { await go(); await $.store.set('ran', true) } catch (err) { await $.store.set('refused', String(err.message)) } } return next(e) }) }" };
    const { host, stores } = makeHost({ mods: [{ plugin: "other", root: "/m", entry: "hooks/register.ts", options: {}, source: "installed" }], files });
    await host.activate("chat-1");
    expect(stores.get("other")).toEqual({ refused: "$.theme.preview is not available in Nyxs" });
  }, 60_000);
});
