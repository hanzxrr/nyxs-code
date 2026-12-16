import { invoke } from "@/lib/ipc";
import { loadGlobalConfig, updateGlobalConfig, type GlobalConfig } from "@/lib/globalConfig";
import { LANGUAGES, LANG_KEY, type LangCode } from "@/lib/i18n";
import { loadSelectedModel } from "@/lib/settings";
import { loadWorkspace } from "@/lib/workspace";

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** The work the profile page offers; the same ids as Settings › General's "work role". */
export const WORK_ROLES = ["engineering", "design", "product", "research", "education", "other"] as const;
export type WorkRole = (typeof WORK_ROLES)[number];

/** Whether this account has a chat saved. Unknown (null) when the index can't be read. */
async function hasChats(): Promise<boolean | null> {
  if (!isTauri) return false;
  try {
    const raw = await invoke<string>("nyxs_load_chat_index");
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { chats?: unknown[] } | null;
    return (parsed?.chats?.length ?? 0) > 0;
  } catch {
    return null;
  }
}

/** An account that was used before the welcome pages existed: it has a chat, a folder, a model
 *  picked or preferences saved. Those people already know the app and never see them. */
async function usedBefore(cfg: GlobalConfig): Promise<boolean> {
  if (cfg.general && Object.keys(cfg.general).length > 0) return true;
  if (Object.keys(cfg.projects ?? {}).length > 0) return true;
  if (loadWorkspace() || loadSelectedModel()) return true;
  return (await hasChats()) === true;
}

/** Whether the signed-in account still has to see the welcome pages. An account used before
 *  them is marked as done here, so the question isn't asked again. */
export async function needsOnboarding(): Promise<boolean> {
  if (!isTauri) return false;
  const cfg = await loadGlobalConfig();
  if (cfg.onboarding) return false;
  if (await usedBefore(cfg)) {
    await updateGlobalConfig({ onboarding: { completedAt: Date.now(), existing: true } });
    return false;
  }
  return true;
}

/** The answer of `needsOnboarding` started with the rest of the start-up (main.tsx), so the gate
 *  doesn't ask again after the app mounts. Null where it wasn't asked (no account). */
let startCheck: Promise<boolean | null> | null = null;

export function setOnboardingCheck(check: Promise<boolean | null>): void {
  startCheck = check;
}

/** For the gate: the start's answer, taken once, else a fresh `needsOnboarding`. */
export async function onboardingNeeded(): Promise<boolean> {
  const started = startCheck;
  startCheck = null;
  const answer = started ? await started.catch(() => null) : null;
  return answer ?? (await needsOnboarding());
}

export async function finishOnboarding(skipped: boolean): Promise<void> {
  await updateGlobalConfig({ onboarding: { completedAt: Date.now(), ...(skipped ? { skipped: true } : {}) } });
}

/** Settings › General's "Show the welcome again": the pages come back on the next start. */
export async function resetOnboarding(): Promise<void> {
  // Undefined is dropped when the file is written.
  await updateGlobalConfig({ onboarding: undefined });
}

/** The system's language among the app's, for an account that never picked one (the app
 *  otherwise starts in English). Null when none of them matches. */
export function systemLanguage(): LangCode | null {
  const wanted = typeof navigator === "undefined" ? [] : navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const tag of wanted) {
    if (!tag) continue;
    const exact = LANGUAGES.find((l) => l.code.toLowerCase() === tag.toLowerCase());
    if (exact) return exact.code;
    const base = tag.split("-")[0].toLowerCase();
    const same = LANGUAGES.find((l) => l.code.split("-")[0] === base);
    if (same) return same.code;
  }
  return null;
}

/** Whether the user ever chose the app's language. */
export function languageChosen(): boolean {
  try {
    return !!localStorage.getItem(LANG_KEY);
  } catch {
    return true;
  }
}

const OPEN_SETTINGS_KEY = "nyxs.onboarding.openSettings";
let startupSection: string | undefined | null = null;

/** The last page asked to open a Settings section once the app is up (adding API keys). */
export function openSettingsAfterOnboarding(section: string): void {
  try {
    sessionStorage.setItem(OPEN_SETTINGS_KEY, section);
  } catch {
    /* storage unavailable: the app opens on a new session as usual */
  }
}

/** The Settings section the welcome asked for, read once: later calls (StrictMode runs state
 *  initializers twice) get the same answer, and a reload doesn't open it again. */
export function startupSettingsSection(): string | undefined {
  if (startupSection !== null) return startupSection;
  try {
    startupSection = sessionStorage.getItem(OPEN_SETTINGS_KEY) ?? undefined;
    sessionStorage.removeItem(OPEN_SETTINGS_KEY);
  } catch {
    startupSection = undefined;
  }
  return startupSection;
}
