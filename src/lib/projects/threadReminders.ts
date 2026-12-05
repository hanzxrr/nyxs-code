import { useEffect, useRef } from "react";
import { setUnread } from "@/lib/sessionMarks";
import { notifyThreadReminder } from "@/lib/notify";
import { onProjectDirectory, projectEntries } from "./projectDirectory";
import type { ThreadSettings } from "./types";

type SaveThread = (threadId: string, next: { title: string; settings?: ThreadSettings }) => Promise<unknown>;

export const REMINDER_CHECK_MS = 30_000;

/** Reminders already fired in this run, by thread and time: the save that clears one takes a
 *  moment to reach the directory, and a failed save mustn't notify every 30 s. */
const fired = new Set<string>();

/** Brings back every thread whose reminder is due: marked unread, a notification, and the
 *  reminder cleared through the thread's settings, as its settings panel saves them. */
export async function fireDueReminders(save: SaveThread, now = Date.now()): Promise<void> {
  for (const thread of projectEntries().flatMap((e) => e.threads)) {
    const at = thread.settings?.remindAt;
    if (!at || at > now || fired.has(`${thread.id}:${at}`)) continue;
    fired.add(`${thread.id}:${at}`);
    setUnread(thread.id, true);
    void notifyThreadReminder(thread.title, thread.id);
    const { remindAt: _done, ...rest } = thread.settings!;
    await save(thread.id, { title: thread.title, settings: Object.keys(rest).length ? rest : undefined }).catch((e) =>
      console.warn("[projects] couldn't clear a thread's reminder:", e),
    );
  }
}

/** Watches the threads' reminders: on launch (once the threads are listed), on every change of
 *  the directory, and every 30 s. Mounted once, in App. */
export function useThreadReminders(save: SaveThread): void {
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });
  useEffect(() => {
    const check = () => void fireDueReminders(saveRef.current);
    check();
    const off = onProjectDirectory(check);
    const timer = setInterval(check, REMINDER_CHECK_MS);
    return () => {
      off();
      clearInterval(timer);
    };
  }, []);
}

export function resetThreadRemindersForTests(): void {
  fired.clear();
}
