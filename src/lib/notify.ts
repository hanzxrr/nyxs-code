import { invoke } from "@/lib/ipc";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import {
  getNotificationLevel,
  getNotificationSound,
  isNotificationEnabled,
  isScheduledChat,
  type LevelKind,
  type NotificationKind,
} from "@/lib/notificationPrefs";
import { playNotificationSound } from "@/lib/notificationSounds";
import { projectAllowsNotification } from "@/lib/projects/projectNotify";
import { projectRoleOf } from "@/lib/projects/projectDirectory";
import { getAppearance } from "@/lib/appearance";
import { getLanguage, getTranslations } from "@/lib/i18n";
import { wrapUpLabel, wrapUpStatus } from "@/lib/turnWrapUp";
import { takeSleepCut } from "@/lib/interruptedTurns";
import { CONTINUE_CUT_ACTION, markCutBySleep, WRAP_UP_ACTION_PREFIX } from "@/lib/sessionHost";

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

async function requestWindowAttention(): Promise<void> {
  if (!isTauri || !getAppearance().requestAttention) return;
  try {
    const { getCurrentWindow, UserAttentionType } = await import("@tauri-apps/api/window");
    await getCurrentWindow().requestUserAttention(UserAttentionType.Critical);
  } catch {
    // Best-effort: not all platforms/window managers support it.
  }
}

/** A button on a system notification (Windows): the app hears which was clicked (`notification-action`,
 *  usePermissionPrompts) without coming to the front. */
export interface NotifyButton {
  id: string;
  label: string;
}

async function systemNotify(title: string, body: string, chatId?: string, actions?: NotifyButton[]): Promise<void> {
  if (!isTauri) return;
  try {
    const handled = await invoke<boolean>("nyxs_notify", { title, body, chatId: chatId ?? null, actions: actions ?? null }).catch(() => false);
    if (handled) return;
    let granted = await isPermissionGranted();
    if (!granted) granted = (await requestPermission()) === "granted";
    if (granted) sendNotification({ title, body });
  } catch {
    // Notifications are best-effort.
  }
}

/** The session on screen and the sessions' titles, given by the app. */
let activeChatId: string | null = null;
let titleOf: (chatId: string) => string | undefined = () => undefined;

export function setNotifyContext(active: string | null, lookup: (chatId: string) => string | undefined): void {
  const opened = active !== activeChatId;
  activeChatId = active;
  titleOf = lookup;
  hookFocus();
  if (opened) clearShown(active);
}

/** Removes the session's notification once the user has it on screen (Windows; elsewhere the
 *  system keeps its own). */
function clearShown(chatId: string | null): void {
  if (!isTauri || !chatId || typeof document === "undefined" || document.hidden || !document.hasFocus()) return;
  void invoke("nyxs_notify_clear", { chatId }).catch(() => {});
}

let focusHooked = false;
/** Coming back to the window shows the open session again: its notification has been seen. */
function hookFocus(): void {
  if (focusHooked || typeof window === "undefined") return;
  focusHooked = true;
  window.addEventListener("focus", () => clearShown(activeChatId));
}

/** Whether the system shows Nyxs' notifications: "enabled", "disabledForApp", "disabledForUser",
 *  "disabledByPolicy", or "unknown" (not Windows, or it didn't say). */
export type NotifySetting = "enabled" | "disabledForApp" | "disabledForUser" | "disabledByPolicy" | "unknown";

export async function systemNotifySetting(): Promise<NotifySetting> {
  if (!isTauri) return "unknown";
  return invoke<NotifySetting>("nyxs_notify_setting").catch(() => "unknown" as const);
}

/** Whether the user is looking at this session: the window is in front and shows it. */
function lookingAt(chatId: string | undefined): boolean {
  if (typeof document === "undefined" || document.hidden || !document.hasFocus()) return false;
  // Settings can keep notifications to when Nyxs is in the background, as it used to be.
  if (!isNotificationEnabled("otherSessions")) return true;
  return !chatId || chatId === activeChatId;
}

const clip = (s: string) => (s.length > 120 ? `${s.slice(0, 117)}…` : s);

/** The switch a session's finished turn or update goes by: a scheduled task's session goes by
 *  "Scheduled tasks", a project's by "Projects", any other by its own kind. */
export function activityKind(kind: "responseCompletions" | "codeUpdates", chatId?: string): NotificationKind {
  if (isScheduledChat(chatId)) return "scheduledTasks";
  if (projectRoleOf(chatId)) return "projects";
  return kind;
}

/** A session that finishes or needs you while you aren't looking at it
 *  (the window in the background, or another session on screen) sends a system notification
 *  titled with its name. One you're looking at only chimes. `needsYou` (a permission or a
 *  question) also flashes the taskbar button when Nyxs is in the background. */
async function alertUser(
  kind: NotificationKind,
  body: string,
  chatId?: string,
  actions?: NotifyButton[],
  needsYou = false,
): Promise<void> {
  if (!isNotificationEnabled(kind) || !projectAllowsNotification(chatId, kind)) return;
  playNotificationSound(getNotificationSound());
  if (lookingAt(chatId)) return;
  if (needsYou && typeof document !== "undefined" && !document.hasFocus()) await requestWindowAttention();
  const title = (chatId && titleOf(chatId)?.trim()) || "Nyxs";
  await systemNotify(title, clip(body), chatId, actions);
}

/** A permission request or a question: nothing when its level is off, only the taskbar count
 *  (attentionBadge) at "badge only", the banner at "banners". */
async function alertNeedsYou(level: LevelKind, body: string, chatId?: string, actions?: NotifyButton[]): Promise<void> {
  if (getNotificationLevel(level) !== "banner") return;
  await alertUser(level === "permission" ? "codePermissionRequests" : "questions", body, chatId, actions, true);
}

const tr = () => getTranslations(getLanguage()).notify;

/** Takes a chat's "finished" alert to give it later, or answers false to let it go now. */
export type TurnDoneHold = (chatId: string, alert: () => void) => boolean;
let turnDoneHold: TurnDoneHold | null = null;

/** A voice call in a chat gives its "finished" alert itself, once Claude's voice has read the reply. */
export function holdTurnDone(hold: TurnDoneHold | null): void {
  turnDoneHold = hold;
}

/** A turn that ended with a wrap-up says where it stands instead of "finished", and its next
 *  steps come as buttons that send them to the session without opening it. */
export async function notifyTurnDone(chatId?: string): Promise<void> {
  const wrapUp = chatId ? wrapUpStatus(chatId) : undefined;
  const actions = wrapUp?.actions?.map((a) => ({ id: WRAP_UP_ACTION_PREFIX + a, label: wrapUpLabel(a) }));
  const alert = () => alertUser(activityKind("responseCompletions", chatId), wrapUp?.line || tr().taskFinished, chatId, actions?.length ? actions : undefined);
  if (chatId && turnDoneHold?.(chatId, () => void alert())) return;
  await alert();
}

/** A turn the computer's sleep cut fails once it wakes: its reply is marked as cut instead, and
 *  the notification offers to continue it. */
export async function notifyTurnError(body: string, chatId?: string): Promise<void> {
  const cut = chatId ? takeSleepCut(chatId) : null;
  if (chatId && cut && markCutBySleep(chatId, cut)) {
    const label = getTranslations(getLanguage()).chatUi.continueReply;
    await alertUser(activityKind("codeUpdates", chatId), tr().cutBySleep, chatId, [{ id: CONTINUE_CUT_ACTION, label }]);
    return;
  }
  await alertUser(activityKind("codeUpdates", chatId), body, chatId);
}

export async function notifyQuestion(question: string, chatId?: string): Promise<void> {
  await alertNeedsYou("question", question.trim() || tr().question, chatId);
}

/** A thread's reminder came due (its menu's "Add reminder"): it comes back as a finished turn does. */
export async function notifyThreadReminder(title: string, chatId: string): Promise<void> {
  const body = getTranslations(getLanguage()).projects.panel.reminderNotice.replace("{title}", title);
  await alertUser(activityKind("responseCompletions", chatId), body, chatId);
}

/** The buttons of a permission's notification, and what usePermissionPrompts does with each. */
export const PERMISSION_ACTIONS = { approve: "approve", deny: "deny" } as const;

export async function notifyPermissionRequest(label: string, chatId?: string): Promise<void> {
  const tb = getTranslations(getLanguage()).systemNotify;
  const actions = chatId
    ? [
        { id: PERMISSION_ACTIONS.approve, label: tb.approve },
        { id: PERMISSION_ACTIONS.deny, label: tb.deny },
      ]
    : undefined;
  await alertNeedsYou("permission", tr().permission.replace("{action}", label), chatId, actions);
}
