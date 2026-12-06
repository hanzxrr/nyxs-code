import { useEffect, useState } from "react";
import { CircleCheck, CircleX, Pencil, Target, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ChatGoal } from "@/lib/goal";
import { goalTokens } from "@/lib/goal";
import { useGoalChecking } from "@/lib/goalMode";
import { useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { goalDuration, goalMeta, goalWork } from "./goalText";

const SPARKS = [0, 45, 90, 135, 180, 225, 270, 315];

/** The time now, a minute at a time while `on`: the card's "running 38 min". */
function useMinuteClock(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [on]);
  return now;
}

/** The goal set with `/goal`, above the composer, as Claude Code's goal panel: whether it's active,
 *  paused, achieved or couldn't be achieved, with its time, turns and tokens; what happens now
 *  (checking, waiting for background work, why it paused) and what the last check said. While the
 *  agent works toward it a light runs around the border; once met the border turns green and
 *  sparks fly from the icon. Edit puts `/goal …` back in the composer; the X clears it. */
export function GoalCard({
  chatId,
  goal,
  working,
  sessionOutput,
  onEdit,
  onClear,
}: {
  chatId: string;
  goal: ChatGoal;
  /** A turn runs in the chat. */
  working: boolean;
  /** The session's output tokens so far (its usage totals), for the goal's own. */
  sessionOutput?: number;
  onEdit: () => void;
  onClear: () => void;
}) {
  const t = useTranslations().goal;
  const checking = useGoalChecking(chatId);
  const met = goal.status === "met";
  const failed = goal.status === "failed";
  const ended = met || failed;
  const paused = goal.status === "paused";
  const waiting = !ended && !paused ? goal.waiting : undefined;
  const live = goal.status === "active" && (working || checking || !!waiting);
  const now = useMinuteClock(goal.status === "active");

  // The sparks fly when the goal is met while the card is on screen, not when a met goal shows up.
  const [seen, setSeen] = useState(goal.status);
  const [burst, setBurst] = useState(false);
  if (seen !== goal.status) {
    setSeen(goal.status);
    setBurst(goal.status === "met");
  }

  const endedAt = met ? goal.metAt : failed ? goal.failedAt : undefined;
  const time = goalDuration(t, (endedAt ?? now) - goal.setAt);
  const meta = goalMeta(t, {
    // Like Claude's panel: a paused goal shows no running clock.
    time: paused ? undefined : ended ? time : t.running.replace("{time}", time),
    turns: goal.turns,
    tokens: goalTokens(goal, sessionOutput),
  });
  const title = met ? t.titleAchieved : failed ? t.titleFailed : paused ? t.titlePaused : t.titleActive;

  let nowLine: string | undefined;
  if (checking) nowLine = t.checking;
  else if (waiting) nowLine = t.waitingNow.replace("{work}", goalWork(t, waiting.agents, waiting.shells));
  else if (paused) {
    nowLine =
      goal.pausedBy === "limit"
        ? t.pausedByLimit.replace("{count}", String(goal.turns))
        : goal.pausedBy === "error"
          ? t.pausedByError
          : goal.pausedBy === "unchecked"
            ? t.unchecked
            : goal.pausedBy === "usage"
              ? t.pausedByUsage
              : t.pausedByUser;
  } else if (goal.status === "active" && goal.turns === 0) nowLine = t.notChecked;

  return (
    <div
      role="group"
      aria-label={t.cardLabel}
      className={cn(
        "goal-card relative z-0 mx-2 md:mx-0 mb-2 rounded-[8px] p-[1.5px]",
        live && "goal-card-live",
        met ? "bg-success" : failed ? "bg-danger/60" : !live && "bg-bg-300/70",
      )}
    >
      <div className="relative flex items-start gap-3 rounded-[7px] bg-bg-200 py-1.5 pl-3 pr-1.5">
        <span className="relative mt-1 h-[22px] w-[22px] shrink-0">
          {failed ? (
            <CircleX className="absolute inset-0 h-[22px] w-[22px] text-danger" aria-hidden />
          ) : (
            <>
              <Target className={cn("absolute inset-0 h-[22px] w-[22px] transition-all duration-200", paused ? "text-text-400" : "text-accent", met && "scale-50 opacity-0")} aria-hidden />
              <CircleCheck className={cn("goal-check absolute inset-0 h-[22px] w-[22px] text-success", met ? "goal-check-on" : "scale-50 opacity-0")} aria-hidden />
            </>
          )}
          {burst &&
            SPARKS.map((r) => <i key={r} className="goal-spark" style={{ "--r": `${r}deg` } as React.CSSProperties} onAnimationEnd={r === 0 ? () => setBurst(false) : undefined} />)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex min-w-0 items-baseline gap-1.5 text-[13px] leading-[18px]">
            <span className={cn("shrink-0 font-medium", met ? "text-success" : failed ? "text-danger" : "text-text-100")}>{title}</span>
            {meta && <span className="min-w-0 truncate text-[12px] text-text-400">· {meta}</span>}
          </p>
          <p className="mt-0.5 text-[13px] leading-snug text-text-100 [overflow-wrap:anywhere]">{goal.text}</p>
          {nowLine && (
            <p className={cn("mt-[3px] truncate text-[12px] leading-[17px]", live && (checking || waiting) ? "goal-shimmer" : "text-text-400")} role="status">
              {nowLine}
            </p>
          )}
          {goal.lastReason && (
            <p className="mt-[3px] text-[12px] leading-[17px] text-text-400 [overflow-wrap:anywhere]">
              <span className="text-text-300">{t.lastCheckLabel}</span> {goal.lastReason}
            </p>
          )}
        </div>
        {!ended && (
          <Button variant="ghost" icon onClick={onEdit} aria-label={t.edit} data-tooltip={t.edit}>
            <Pencil className="h-3.5 w-3.5" />
          </Button>
        )}
        <Button variant="ghost" icon onClick={onClear} aria-label={t.clear} data-tooltip={t.clear}>
          <X className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
