import { useState } from "react";
import { ChevronRight, CircleCheck, CircleDot, CirclePause, CirclePlay, CircleX, Hourglass, type LucideIcon } from "lucide-react";
import type { GoalNotice } from "@/lib/goal";
import { useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { goalDuration, goalMeta, goalWork } from "./goalText";

/** What a goal check found, as one line in the chat (as Claude Code's goal status): an icon, what
 *  happened, and the goal's time, turns and tokens so far. The check's reason opens under it. */
export function GoalNoticeLine({ notice }: { notice: GoalNotice }) {
  const t = useTranslations().goal;
  const [open, setOpen] = useState(false);
  const time = notice.durationMs !== undefined ? goalDuration(t, notice.durationMs) : undefined;
  const meta = goalMeta(t, { time, turns: notice.turns, tokens: notice.tokens });
  const work = goalWork(t, notice.agents, notice.shells);

  let Icon: LucideIcon = CircleDot;
  let tone = "text-accent";
  let label = t.noticeNotMetLine;
  let detail = meta ? `(${meta})` : "";
  let reason = notice.reason;
  switch (notice.state) {
    case "waiting":
      Icon = Hourglass;
      tone = "text-text-400";
      label = t.noticeWaiting;
      detail = `· ${t.noticeWaitingMeta.replace("{work}", work)}`;
      break;
    case "checkin":
      Icon = Hourglass;
      tone = "text-text-400";
      label = t.noticeCheckin;
      detail = `· ${t.noticeCheckinMeta.replace("{time}", goalDuration(t, notice.waitedMs ?? 0)).replace("{work}", work)}${notice.last ? ` ${t.noticeCheckinLast}` : ""}`;
      break;
    case "resumed":
      Icon = CirclePlay;
      label = t.noticeResumed;
      detail = `· ${t.noticeResumedMeta}`;
      break;
    case "retry":
      Icon = CirclePlay;
      label = t.noticeResumed;
      detail = `· ${t.noticeRetryMeta.replace("{cause}", notice.cause || t.checkFailedCause)}`;
      break;
    case "met":
      Icon = CircleCheck;
      tone = "text-success";
      label = t.titleAchieved;
      break;
    case "failed":
      Icon = CircleX;
      tone = "text-danger";
      label = t.titleFailed;
      detail = notice.reason ? `· ${notice.reason}` : "";
      reason = undefined;
      break;
    case "limit":
      Icon = CirclePause;
      tone = "text-warning";
      label = t.titlePaused;
      detail = `· ${t.noticeLimitMeta.replace("{count}", String(notice.turns))}`;
      break;
    case "paused":
      Icon = CirclePause;
      tone = "text-warning";
      label = t.titlePaused;
      detail = `· ${notice.pausedBy === "unchecked" ? t.unchecked : notice.pausedBy === "usage" ? t.pausedByUsage : t.pausedByError}`;
      break;
  }
  const colored = notice.state === "met" || notice.state === "failed" || notice.state === "limit" || notice.state === "paused";

  return (
    <div className="px-4 py-1.5">
      <div className="flex min-w-0 items-center gap-1.5 text-[12.5px] leading-[18px] text-text-400">
        <Icon className={cn("h-3.5 w-3.5 shrink-0", tone)} aria-hidden />
        <span className={cn("shrink-0", colored ? tone : "text-text-300")}>{label}</span>
        {detail && <span className="min-w-0 truncate text-text-500">{detail}</span>}
        {reason && (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-label={t.showReason}
            className="shrink-0 rounded-[4px] p-0.5 text-text-500 transition-colors hover:bg-bg-200 hover:text-text-200"
          >
            <ChevronRight className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-90")} />
          </button>
        )}
      </div>
      {open && reason && <p className="mt-1 pl-5 text-[12.5px] leading-[18px] text-text-300 [overflow-wrap:anywhere]">{reason}</p>}
    </div>
  );
}
