import { DEFAULT_MARKETPLACES } from "./defaults";
import { readInstalled, uninstallPlugin } from "./install";
import { isTauri, pluginsRoot, readJsonFile, writeJsonFile } from "./paths";
import { clearPluginLoaderCache } from "./pluginLoader";
import { pluginId } from "./schema";

/**
 * Plugins earlier releases installed on their own: the themes of /custom-theme (theme-examples and
 * Nyxs' nyxs-themes). Nyxs' themes now live in the app (`src/themes`, Settings › Appearance), so
 * these are uninstalled once on every machine that has them, whoever installed them. A copy the user
 * installs again afterwards from the marketplace stays.
 */
const RETIRED = ["theme-examples", "nyxs-themes"] as const;
const MARKETPLACE = DEFAULT_MARKETPLACES[0].name;
const DONE_FILE = "retired-plugins.json";

let running: Promise<void> | null = null;

/** Uninstalls the retired plugins the first time it runs on a machine. Safe to call at every start. */
export function retirePlugins(): Promise<void> {
  if (!isTauri) return Promise.resolve();
  running ??= (async () => {
    const file = `${await pluginsRoot()}/${DONE_FILE}`;
    const done = await readJsonFile<{ retired?: unknown }>(file);
    const retired = Array.isArray(done?.retired) ? done.retired.filter((s): s is string => typeof s === "string") : [];
    const ids = RETIRED.map((name) => pluginId(name, MARKETPLACE)).filter((id) => !retired.includes(id));
    if (!ids.length) return;
    const installed = (await readInstalled()).plugins.map((p) => p.id);
    let changed = false;
    for (const id of ids) {
      if (installed.includes(id)) {
        await uninstallPlugin(id);
        changed = true;
      }
      retired.push(id);
    }
    await writeJsonFile(file, { retired });
    if (changed) clearPluginLoaderCache();
  })().catch((e) => {
    // The next start tries again.
    running = null;
    console.warn("uninstalling the retired plugins failed", e);
  });
  return running;
}
