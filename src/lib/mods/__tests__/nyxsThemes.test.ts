import path from "node:path";
import { describe, expect, it } from "vitest";
import { isElement, type RenderElement, type RenderNode } from "../types";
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

    const miss = String(await host.runCommand("chat-1", "custom-theme", "zzz-nothing"));
    expect(miss).toMatch(/^No theme named "zzz-nothing"/);
    expect(miss).toContain("Nyxs adds: sakura-drift");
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
