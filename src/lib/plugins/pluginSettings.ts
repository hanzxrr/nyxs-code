import {
  getSettingsForSource,
  saveSettingsForSource,
  loadMergedSettings,
  type NyxsSettings,
} from "@/lib/configStore";
import { LocalizedError } from "@/lib/localizedError";

function asStringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : [];
}

/** The user's settings, to change and save back. When they can't be read the change is refused
 *  with a message that says so, rather than the raw read or JSON error. */
export async function userSettingsToChange(): Promise<NyxsSettings> {
  try {
    return await getSettingsForSource("user", null);
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    throw new LocalizedError("settingsUnreadable", { error }, `Nothing was changed: the settings file couldn't be read (${error}).`, { cause: e });
  }
}

export async function getEnabledPlugins(): Promise<string[]> {
  return asStringArray((await loadMergedSettings(null)).enabledPlugins);
}

export async function setPluginEnabled(id: string, on: boolean): Promise<void> {
  const user = await userSettingsToChange();
  const set = new Set(asStringArray(user.enabledPlugins));
  if (on) set.add(id);
  else set.delete(id);
  await saveSettingsForSource("user", null, { ...user, enabledPlugins: [...set] });
}

export async function getDeclaredMarketplaces(): Promise<Record<string, string>> {
  const m = (await loadMergedSettings(null)).marketplaces;
  if (!m || typeof m !== "object" || Array.isArray(m)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(m as Record<string, unknown>)) {
    if (typeof v === "string" && v.trim()) out[k] = v;
  }
  return out;
}
