import { memo, useState } from "react";
import { ListPlus, MessageSquarePlus, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranslations } from "@/lib/i18n";
import { findProposal, setPendingTaskStatus, usePendingTasksVersion, type PendingTaskStatus } from "@/lib/pendingTasks";
import { sendAsUser, startSessionWith } from "@/lib/sessionHost";

/** A task the agent proposed (ProposeTask, proposeTask.ts): its title and what it would do, with
 *  "New session" and "Do it here". Untaken, it waits in the sidebar's pending tasks; once taken
 *  or dismissed (here or there) the card says so instead of offering it again. */
function ProposedTaskCardView({ chatId, title, message }: { chatId?: string; title: string; message: string }) {
  const t = useTranslations().chatUi;
  usePendingTasksVersion();
  const found = findProposal(chatId, title);
  // Taken here before its folder's list was read (or after it expired): the card still says so.
  const [taken, setTaken] = useState<"started" | "here" | null>(null);
  const status: PendingTaskStatus = taken ?? found?.task.status ?? "pending";
  const take = (next: "started" | "here") => {
    const done = next === "started" ? startSessionWith(title, message) : !!chatId && sendAsUser(chatId, message);
    if (!done) return;
    setTaken(next);
    if (found) void setPendingTaskStatus(found.workspace, found.task.id, next);
  };
  const handled: Record<Exclude<PendingTaskStatus, "pending">, string> = {
    started: t.proposalStarted,
    here: t.proposalHere,
    dismissed: t.proposalDismissed,
  };

  return (
    <div className="my-2 max-w-xl rounded-[8px] border border-bg-300 bg-bg-100 p-3">
      <span className="mb-1 flex items-center gap-1.5 text-[12px] text-text-400">
        <ListPlus className="h-3.5 w-3.5 shrink-0" aria-hidden />
        {t.proposedTask}
      </span>
      <p className="text-[13px] font-medium leading-5 text-text-100">{title}</p>
      <p className="mt-0.5 line-clamp-2 whitespace-pre-line text-[12.5px] leading-5 text-text-300">{message}</p>
      {status === "pending" ? (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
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
        <p className="mt-2 text-[12px] text-text-400">{handled[status]}</p>
      )}
    </div>
  );
}

// Memoized: the streaming message draws its cards again on every tick, with the same props.
export const ProposedTaskCard = memo(ProposedTaskCardView);
