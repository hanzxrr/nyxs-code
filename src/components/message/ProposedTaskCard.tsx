import { useState } from "react";
import { ListPlus, MessageSquarePlus, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranslations } from "@/lib/i18n";
import { setPendingTaskStatus, useProposal, type PendingTaskStatus } from "@/lib/pendingTasks";
import { startSessionWith } from "@/lib/sessionHost";
import { takeTaskHere } from "@/lib/takeTask";

/** A task the agent proposed (ProposeTask, proposeTask.ts), inside the turn's card over the
 *  composer (WrapUpTray): its title and what it would do, with "New session" and "Do it here".
 *  Untaken, it waits in the sidebar's pending tasks; once taken or dismissed (here or there) the
 *  row says so instead of offering it again. */
export function ProposedTaskRow({ chatId, title, message }: { chatId?: string; title: string; message: string }) {
  const t = useTranslations().chatUi;
  const found = useProposal(chatId, title);
  // Taken here before its folder's list was read (or after it expired): the row still says so.
  const [taken, setTaken] = useState<"started" | "here" | null>(null);
  const status: PendingTaskStatus = taken ?? found?.task.status ?? "pending";
  const take = (next: "started" | "here") => {
    // "Do it here" shows a short line in the chat; the agent gets the whole task.
    const done = next === "started" ? startSessionWith(title, message) : !!chatId && takeTaskHere(chatId, { message }, t.proposalDoHereShown.replace("{title}", title));
    if (!done) return;
    setTaken(next);
    if (found) void setPendingTaskStatus(found.workspace, found.task.id, next, next === "here" ? chatId : undefined);
  };
  const handled: Record<Exclude<PendingTaskStatus, "pending">, string> = {
    started: t.proposalStarted,
    // From the sidebar it can go to another session than the one that proposed it.
    here: found?.task.takenBy && found.task.takenBy !== chatId ? t.proposalElsewhere : t.proposalHere,
    dismissed: t.proposalDismissed,
    done: t.proposalDone,
  };

  return (
    <div className="min-w-0">
      <span className="mb-0.5 flex items-center gap-1.5 text-[12px] text-text-400">
        <ListPlus className="h-3.5 w-3.5 shrink-0" aria-hidden />
        {t.proposedTask}
      </span>
      <p className="font-medium text-text-100">{title}</p>
      <p className="mt-0.5 line-clamp-2 whitespace-pre-line text-[12.5px] text-text-300">{message}</p>
      {status === "pending" ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Button onClick={() => take("started")} className="h-7 px-2.5 text-[12.5px]">
            <MessageSquarePlus className="h-3.5 w-3.5 text-text-300" aria-hidden />
            {t.proposalNewSession}
          </Button>
          <Button onClick={() => take("here")} disabled={!chatId} className="h-7 px-2.5 text-[12.5px]">
            <Play className="h-3.5 w-3.5 text-text-300" aria-hidden />
            {t.proposalDoHere}
          </Button>
        </div>
      ) : (
        <p className="mt-1.5 text-[12px] text-text-400">{handled[status]}</p>
      )}
    </div>
  );
}
