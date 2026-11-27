import { useTranslations } from "@/lib/i18n";
import type { ThreadEntry } from "./projectDirectory";

/** "Trabajando · rama fix/x": a thread's state and branch, as its card and row say it. */
export function useThreadLine() {
  const t = useTranslations().projects;
  const group = { waiting: t.statusNeedsInput, working: t.statusWorking, review: t.statusReview, resolved: t.statusResolved, failed: t.statusFailed };
  return (thread: Pick<ThreadEntry, "group" | "status" | "branch"> & { replies?: number }) => {
    // Just opened, nothing back from it yet: "Abierto", as Claude's cards say.
    const state =
      thread.group === "resolved" && thread.status === "idle" ? t.statusIdle : thread.group === "working" && thread.replies === 0 ? t.statusOpen : group[thread.group];
    return thread.branch ? `${state} · ${t.branch.replace("{branch}", thread.branch)}` : state;
  };
}

type AgeLabels = { timeNow: string; timeMinutes: string; timeHours: string; timeYesterday: string; timeDays: string };

/** How long ago a thread changed, as short as its row has room for: "ahora", "12 min", "1 h",
 *  "ayer", "3 d", then the date. */
export function threadAge(t: AgeLabels, ms: number, now: number, locale?: string): string {
  const min = Math.floor(Math.max(0, now - ms) / 60_000);
  if (min < 1) return t.timeNow;
  if (min < 60) return t.timeMinutes.replace("{n}", String(min));
  const hr = Math.floor(min / 60);
  if (hr < 24) return t.timeHours.replace("{n}", String(hr));
  const day = Math.floor(hr / 24);
  if (day < 2) return t.timeYesterday;
  if (day < 7) return t.timeDays.replace("{n}", String(day));
  return new Date(ms).toLocaleDateString(locale, { day: "numeric", month: "short" });
}

export function repliesLabel(t: { replies: string; reply1: string }, n: number): string {
  return n === 1 ? t.reply1 : t.replies.replace("{count}", String(n));
}
