import { useEffect, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@/lib/ipc";
import { setUnread } from "@/lib/sessionMarks";
import { notifyThreadReminder } from "@/lib/notify";
import { onProjectDirectory, projectEntries } from "./projectDirectory";
import type { ThreadSettings } from "./types";

type SaveThread = (threadId: string, next: { title: string; settings?: ThreadSettings }) => Promise<unknown>;

const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** Reminders already fired in this run, by thread and time: the save that clears one takes a
 *  moment to reach the directory. */
const fired = new Set<string>();
const keyOf = (id: string, at: number) => `${id}:${at}`;

/** Whether this window is the one to show the reminder: each is shown once on this PC, also with
 *  another Nyxs open or after a reload. When that can't be told, it's shown. */
async function claim(threadId: string, at: number): Promise<boolean> {
  if (!isTauri()) return true;
  return invoke<boolean>("reminder_claim", { threadId, at }).catch((e: unknown) => {
    console.warn("[projects] couldn't note a reminder as shown:", e);
    return true;
  });
}

/** Brings back every thread whose reminder is due: marked unread, a notification, and the
 *  reminder cleared through the thread's settings, as its settings panel saves them. */
export async function fireDueReminders(save: SaveThread, now = Date.now()): Promise<void> {
  const due = projectEntries()
    .flatMap((e) => e.threads)
    .filter((t) => {
      const at = t.settings?.remindAt;
      return !!at && at <= now && !fired.has(keyOf(t.id, at));
    });
  for (const t of due) fired.add(keyOf(t.id, t.settings!.remindAt!));
  for (const thread of due) {
    const { remindAt, ...rest } = thread.settings!;
    if (await claim(thread.id, remindAt!)) {
      setUnread(thread.id, true);
      void notifyThreadReminder(thread.title, thread.id);
    }
    // Also one shown already: it's still set because clearing it failed, or is being cleared.
    await save(thread.id, { title: thread.title, settings: Object.keys(rest).length ? rest : undefined }).catch((e) =>
      console.warn("[projects] couldn't clear a thread's reminder:", e),
    );
  }
}

let watched = "";

/** Tells the backend's clock (routines.rs) when the next reminders are due. */
function watch(): void {
  if (!isTauri()) return;
  const times = projectEntries()
    .flatMap((e) => e.threads)
    .flatMap((t) => (t.settings?.remindAt && !fired.has(keyOf(t.id, t.settings.remindAt)) ? [t.settings.remindAt] : []))
    .sort((a, b) => a - b);
  const key = times.join();
  if (key === watched) return;
  watched = key;
  void invoke("reminders_watch", { times }).catch((e: unknown) => {
    watched = "";
    console.warn("[projects] couldn't set the reminders' clock:", e);
  });
}

/** Watches the threads' reminders: on launch (once the threads are listed), on every change of
 *  the directory, and when the backend's clock says one is due. Mounted once, in App. */
export function useThreadReminders(save: SaveThread): void {
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });
  useEffect(() => {
    const check = () => {
      void fireDueReminders(saveRef.current);
      watch();
    };
    check();
    const off = onProjectDirectory(check);
    const clock = isTauri() ? listen("reminders:due", check) : null;
    return () => {
      off();
      void clock?.then((fn) => fn());
    };
  }, []);
}

export function resetThreadRemindersForTests(): void {
  fired.clear();
  watched = "";
}
