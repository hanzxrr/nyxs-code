import { useEffect, type RefObject } from "react";
import { listen } from "@tauri-apps/api/event";
import { WRAP_UP_ACTIONS, wrapUpPrompt, type WrapUpAction } from "@/lib/turnWrapUp";

/** What the app does for one session on behalf of a card in the chat or a button on a system
 *  notification, whichever session is open. App fills it in (useSessionHost). */
export interface SessionHost {
  /** Sends `text` to the session as if the user had typed it there: right away, or once its
   *  running turn ends. */
  /** `shown`, when given, is what the chat shows for it (the agent still gets all of `text`). */
  sendAsUser(chatId: string, text: string, shown?: string): void;
  /** Marks the session's last reply as cut by the computer going to sleep, so it offers to
   *  continue (chatWake.markCutBySleep). */
  markCutBySleep(chatId: string, turn: { modelId: string; thinking: boolean }): void;
  /** Continues the session's cut reply (chatWake.continueCutTurn). */
  continueCut(chatId: string): void;
  /** Opens a new session in the open folder and sends it `prompt` as its first message. */
  startSession(title: string, prompt: string): void;
}

/** The ids of the buttons on system notifications (notify.ts): a wrap-up's next step is
 *  `wrap-up:<action>`. */
export const WRAP_UP_ACTION_PREFIX = "wrap-up:";
export const CONTINUE_CUT_ACTION = "continue-cut";

let host: RefObject<SessionHost | null> | null = null;

/** Sends `text` to session `chatId` as the user's next message. False when the app can't (it
 *  isn't up yet, or there is nothing to send). */
export function sendAsUser(chatId: string, text: string, shown?: string): boolean {
  const h = host?.current;
  if (!h || !chatId || !text.trim()) return false;
  h.sendAsUser(chatId, text, shown);
  return true;
}

/** Starts a new session on `prompt` (a proposed task the user took). False when the app can't. */
export function startSessionWith(title: string, prompt: string): boolean {
  const h = host?.current;
  if (!h || !prompt.trim()) return false;
  h.startSession(title, prompt);
  return true;
}

export function markCutBySleep(chatId: string, turn: { modelId: string; thinking: boolean }): boolean {
  const h = host?.current;
  if (!h) return false;
  h.markCutBySleep(chatId, turn);
  return true;
}

/** What a notification's button does, by its id: a wrap-up's next step, or continuing a reply
 *  the computer's sleep cut. */
export function runNotificationAction(chatId: string, action: string): boolean {
  if (action.startsWith(WRAP_UP_ACTION_PREFIX)) {
    const step = action.slice(WRAP_UP_ACTION_PREFIX.length);
    if (!(WRAP_UP_ACTIONS as readonly string[]).includes(step)) return false;
    return sendAsUser(chatId, wrapUpPrompt(step as WrapUpAction));
  }
  if (action === CONTINUE_CUT_ACTION) {
    const h = host?.current;
    if (!h) return false;
    h.continueCut(chatId);
    return true;
  }
  return false;
}

/** The app's side: `ref` holds what it does (filled in an effect, so the turn code isn't read
 *  during render), and the buttons of the system notifications act through it. */
export function useSessionHost(ref: RefObject<SessionHost | null>): void {
  useEffect(() => {
    host = ref;
    return () => {
      if (host === ref) host = null;
    };
  }, [ref]);
  useEffect(() => {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return;
    const off = listen<{ chatId: string; action: string }>("notification-action", (e) => {
      const { chatId, action } = e.payload ?? {};
      if (chatId && action) runNotificationAction(chatId, action);
    });
    return () => {
      void off.then((fn) => fn());
    };
  }, []);
}
