import { LocalizedError } from "@/lib/localizedError";
import { UnreadableFileError } from "@/lib/safeJsonFile";
import { getSettingsForSource, updateSettingsForSource, type SettingsChange } from "@/lib/settingsRuntime";

function asStringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : [];
}

/** Changes the user's settings. When they can't be read the change is refused with a message
 *  that says so, rather than the raw read or JSON error. */
export async function changeUserSettings(change: SettingsChange): Promise<void> {
  try {
    await updateSettingsForSource("user", change);
  } catch (e) {
    if (!(e instanceof UnreadableFileError)) throw e;
    const error = e.reason;
    throw new LocalizedError("settingsUnreadable", { error }, `Nothing was changed: the settings file couldn't be read (${error}).`, { cause: e });
  }
}

export async function getEnabledPlugins(): Promise<string[]> {
  return asStringArray((await getSettingsForSource("user")).enabledPlugins);
}

export async function setPluginEnabled(id: string, on: boolean): Promise<void> {
  await changeUserSettings((user) => {
    const set = new Set(asStringArray(user.enabledPlugins));
    if (on) set.add(id);
    else set.delete(id);
    return { enabledPlugins: [...set] };
  });
}

export async function getDeclaredMarketplaces(): Promise<Record<string, string>> {
  const m = (await getSettingsForSource("user")).marketplaces;
  if (!m || typeof m !== "object" || Array.isArray(m)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(m as Record<string, unknown>)) {
    if (typeof v === "string" && v.trim()) out[k] = v;
  }
  return out;
}
