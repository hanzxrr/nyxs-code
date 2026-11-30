import { ConfirmDialog } from "@/components/ConfirmDialog";
import { getLanguage, useTranslations } from "@/lib/i18n";
import { answerMissedRuns, useMissedRuns } from "@/lib/scheduler";

/** Routines whose time went by with the app closed or the PC asleep, when the Routines setting
 *  says to ask: run them now or let them go. */
export function MissedRoutines() {
  const t = useTranslations();
  const tm = t.missedRuns;
  const runs = useMissedRuns();
  if (!runs.length) return null;
  const when = (ms: number) =>
    new Date(ms).toLocaleString(getLanguage(), { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const list = runs.map((r) => `${r.task.name} (${when(r.at)})`).join(", ");
  return (
    <ConfirmDialog
      title={tm.title}
      message={tm.body.replace("{list}", list)}
      cancelLabel={tm.skip}
      confirmLabel={tm.runNow}
      // Skipping lets the runs go for good: only the button does it, not a stray click outside.
      dismissible={false}
      onConfirm={() => void answerMissedRuns(true)}
      onCancel={() => void answerMissedRuns(false)}
    />
  );
}
