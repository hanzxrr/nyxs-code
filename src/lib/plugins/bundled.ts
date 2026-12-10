import { invoke } from "@/lib/ipc";
import { DEFAULT_MARKETPLACES } from "./defaults";
import { readInstalled, setEnabled } from "./install";
import { installedPluginsPath, isTauri, pluginInstallDir, pluginsRoot, readJsonFile, writeJsonFile } from "./paths";
import { clearPluginLoaderCache } from "./pluginLoader";
import { pluginId } from "./schema";

/**
 * Plugins Nyxs ships installed: copies of plugins from a default marketplace, kept in
 * `resources/plugins/<name>/` as the marketplace has them. On the first start they are written
 * to the plugin cache and recorded as installed from that marketplace, so the Plugins panel shows
 * them, the user can turn them off or uninstall them, and updates come from the marketplace.
 * Each is installed once: one the user uninstalled stays uninstalled.
 */

const MARKETPLACE = DEFAULT_MARKETPLACES[0].name;
const BUNDLED = ["theme-examples", "nyxs-themes"] as const;
const SEEDED_FILE = "bundled-seeded.json";
/**
 * Versions earlier releases shipped. A copy still at one of them gets the one this release ships
 * (which carries Nyxs' changes, `+nyxs.N`); one the user updated from the marketplace stays.
 */
const SHIPPED_BEFORE: Record<string, string[]> = { "theme-examples": ["0.4.3"] };
/**
 * Nyxs' own plugins, on no marketplace: nothing else would ever update them, so the installed copy is
 * brought to the one this build ships whenever any file differs, at every start, same version or not.
 * One the user uninstalled stays uninstalled, and turning it off is kept.
 */
const OWNED = new Set<string>(["nyxs-themes"]);

// Loaded only when a plugin is installed: they never reach the app's start.
const FILES = import.meta.glob("/resources/plugins/**/*", { query: "?raw", import: "default" }) as Record<string, () => Promise<string>>;
/**
 * The manifests, imported one by one: the production build's glob leaves out `.claude-plugin/`
 * (a dot folder) even when the pattern names it, while the dev server and the tests keep it. In
 * 0.8.90 that made every install of a bundled plugin fail in the published app, so nyxs-themes
 * never got installed there. Typed by BUNDLED, so a plugin added there without its line fails tsc.
 */
const MANIFESTS: Record<(typeof BUNDLED)[number], () => Promise<string>> = {
  "theme-examples": () => import("../../../resources/plugins/theme-examples/.claude-plugin/plugin.json?raw").then((m) => m.default),
  "nyxs-themes": () => import("../../../resources/plugins/nyxs-themes/.claude-plugin/plugin.json?raw").then((m) => m.default),
};

/** A bundled plugin's files, relative to its folder. */
export function bundledFiles(name: string): Record<string, () => Promise<string>> {
  const prefix = `/resources/plugins/${name}/`;
  const out: Record<string, () => Promise<string>> = {};
  for (const [path, load] of Object.entries(FILES)) {
    if (path.startsWith(prefix)) out[path.slice(prefix.length)] = load;
  }
  const manifest = (MANIFESTS as Record<string, () => Promise<string>>)[name];
  if (manifest) out[".claude-plugin/plugin.json"] = manifest;
  return out;
}

async function seededList(): Promise<string[]> {
  const v = await readJsonFile<{ seeded?: unknown }>(`${await pluginsRoot()}/${SEEDED_FILE}`);
  return Array.isArray(v?.seeded) ? v.seeded.filter((s): s is string => typeof s === "string") : [];
}

let running: Promise<void> | null = null;

/**
 * Writes a bundled plugin into the cache; its version, folder and whether any file was written. With
 * `onlyChanged`, a file already there with the same text is left alone.
 */
async function writeBundled(name: string, onlyChanged = false): Promise<{ version: string; dest: string; wrote: boolean }> {
  const files = bundledFiles(name);
  const manifest = JSON.parse(await files[".claude-plugin/plugin.json"]()) as { version?: string };
  const version = manifest.version ?? "0.0.0";
  const dest = await pluginInstallDir(MARKETPLACE, name, version);
  let wrote = false;
  for (const [rel, load] of Object.entries(files)) {
    const path = `${dest}/${rel}`;
    const content = await load();
    if (onlyChanged && (await invoke<string>("nyxs_read_text", { path }).catch(() => null)) === content) continue;
    await invoke("agent_write_file", { path, content });
    wrote = true;
  }
  return { version, dest, wrote };
}

/**
 * Installs the bundled plugins this machine never had, and brings a copy an earlier release
 * shipped up to this release's. Safe to call at every start.
 */
export function installBundledPlugins(): Promise<void> {
  if (!isTauri) return Promise.resolve();
  running ??= (async () => {
    const seeded = await seededList();
    let changed = false;
    for (const name of BUNDLED) {
      const id = pluginId(name, MARKETPLACE);
      if (seeded.includes(id)) {
        const entry = (await readInstalled()).plugins.find((p) => p.id === id);
        const owned = OWNED.has(name);
        if (!entry || (!owned && !SHIPPED_BEFORE[name]?.includes(entry.version ?? ""))) continue;
        const { version, dest, wrote } = await writeBundled(name, owned);
        if (wrote) changed = true;
        const file = await readInstalled();
        const now = file.plugins.find((p) => p.id === id);
        if (now && (now.version !== version || now.installLocation !== dest)) {
          now.version = version;
          now.installLocation = dest;
          await writeJsonFile(await installedPluginsPath(), file);
          changed = true;
        }
        continue;
      }
      const installed = await readInstalled();
      if (!installed.plugins.some((p) => p.id === id)) {
        const { version, dest } = await writeBundled(name);
        // Read again: another window may have written the list meanwhile.
        const file = await readInstalled();
        if (!file.plugins.some((p) => p.id === id)) {
          file.plugins.push({ id, plugin: name, marketplace: MARKETPLACE, version, installLocation: dest, installedAt: Date.now() });
          await writeJsonFile(await installedPluginsPath(), file);
        }
        await setEnabled(id, true);
        changed = true;
      }
      seeded.push(id);
      await writeJsonFile(`${await pluginsRoot()}/${SEEDED_FILE}`, { seeded });
    }
    if (changed) clearPluginLoaderCache();
  })().catch((e) => {
    // The next start tries again.
    running = null;
    console.warn("installing the bundled plugins failed", e);
  });
  return running;
}
