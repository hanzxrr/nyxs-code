import { useSyncExternalStore } from "react";
import { loadGlobalConfig, type GeneralPreferences } from "@/lib/globalConfig";
import { DEFAULT_NOTIFICATION_SOUND, isNotificationSoundId, type NotificationSoundId } from "@/lib/notificationSounds";

export type NotificationKind = keyof NonNullable<GeneralPreferences["notifications"]>;
/** How a permission request or a question reaches the user. */
export type NotificationLevel = "off" | "badge" | "banner";
export type LevelKind = "permission" | "question";

/** Every kind is on until the user turns it off. */
export const NOTIFICATION_DEFAULTS: Record<NotificationKind, boolean> = {
  responseCompletions: true,
  codeUpdates: true,
  codePermissionRequests: true,
  otherSessions: true,
  questions: true,
  scheduledTasks: true,
  projects: true,
};

type Saved = Pick<GeneralPreferences, "notifications" | "notificationLevels">;

/** Whether a kind is on in these saved preferences. A question went by the permission switch
 *  before it had its own. */
export function notificationEnabledIn(saved: Saved, kind: NotificationKind): boolean {
  const n = saved.notifications;
  const own = n?.[kind];
  if (typeof own === "boolean") return own;
  if (kind === "questions" && typeof n?.codePermissionRequests === "boolean") return n.codePermissionRequests;
  return NOTIFICATION_DEFAULTS[kind];
}

/** The level a permission request or a question has in these saved preferences: its own choice,
 *  or the old on/off switch for it (on shows the banner). */
export function notificationLevelIn(saved: Saved, kind: LevelKind): NotificationLevel {
  const own = saved.notificationLevels?.[kind];
  if (own === "off" || own === "badge" || own === "banner") return own;
  return notificationEnabledIn(saved, kind === "permission" ? "codePermissionRequests" : "questions") ? "banner" : "off";
}

let cached: Saved = {};
let cachedSound: NotificationSoundId = DEFAULT_NOTIFICATION_SOUND;
let version = 0;
const listeners = new Set<() => void>();

export function isNotificationEnabled(kind: NotificationKind): boolean {
  return notificationEnabledIn(cached, kind);
}

export function getNotificationLevel(kind: LevelKind): NotificationLevel {
  return notificationLevelIn(cached, kind);
}

/** The sound chosen in Settings. */
export function getNotificationSound(): NotificationSoundId {
  return cachedSound;
}

/** An unknown saved value (a sound since removed, a hand edit) falls back to the default. */
export function resolveNotificationSound(saved: unknown): NotificationSoundId {
  return isNotificationSoundId(saved) ? saved : DEFAULT_NOTIFICATION_SOUND;
}

export async function refreshNotificationPrefs(): Promise<void> {
  const cfg = await loadGlobalConfig();
  cached = { notifications: cfg.general?.notifications, notificationLevels: cfg.general?.notificationLevels };
  cachedSound = resolveNotificationSound(cfg.general?.notificationSound);
  version += 1;
  for (const l of listeners) l();
}

/** Re-renders when the saved preferences change (the taskbar count follows the levels). */
export function useNotificationPrefsVersion(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => version,
    () => version,
  );
}

/** Sessions a scheduled task started in this run of the app: their alerts go by the
 *  "Scheduled tasks" switch. */
const scheduledChats = new Set<string>();

export function markScheduledChat(chatId: string): void {
  scheduledChats.add(chatId);
}

export function isScheduledChat(chatId: string | undefined): boolean {
  return !!chatId && scheduledChats.has(chatId);
}

/** Test hook: a clean slate between cases. */
export const __notificationPrefsForTests = {
  set(saved: Saved) {
    cached = saved;
    version += 1;
    for (const l of listeners) l();
  },
  reset() {
    cached = {};
    cachedSound = DEFAULT_NOTIFICATION_SOUND;
    scheduledChats.clear();
  },
};
