import { envForSession } from "./environments";
import { settingsFor, type NyxsSettings } from "./settingsRuntime";

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * The `env` of a folder's settings, as the processes of its turns get it: the user's, with the
 * project's over it. `settingsFor` leaves the project's out until the user trusts the folder
 * (`env` is in PROJECT_TRUST_GATED_KEYS), so an untrusted project can't set PATH, NODE_OPTIONS
 * or anything else. A name a shell can't take is dropped; numbers and booleans become text, as
 * Claude Code takes them. The values are often keys: never log them.
 */
export function settingsEnv(settings: NyxsSettings | null | undefined): Record<string, string> {
  const raw = settings?.env;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!NAME.test(name)) continue;
    if (typeof value === "string") out[name] = value;
    else if (typeof value === "number" || typeof value === "boolean") out[name] = String(value);
  }
  return out;
}

/** Each object's variables over the ones before it; undefined when there are none. */
export function layerEnv(...layers: (Record<string, string> | undefined)[]): Record<string, string> | undefined {
  const out = Object.assign({}, ...layers.filter(Boolean)) as Record<string, string>;
  return Object.keys(out).length ? out : undefined;
}

/**
 * The variables a turn's processes run with: the settings' `env` (user, then a trusted project),
 * and over them the saved environment the session started from. Read at the start of each turn,
 * so an edited settings file applies from the next turn on.
 */
export async function turnEnv(
  workspace: string | null | undefined,
  sessionKey: string | undefined,
  folderSettings?: NyxsSettings | null,
): Promise<Record<string, string> | undefined> {
  const settings = folderSettings ?? (await settingsFor(workspace ?? undefined).catch(() => null))?.merged;
  const session = await envForSession(sessionKey).catch(() => undefined);
  return layerEnv(settingsEnv(settings), session);
}
