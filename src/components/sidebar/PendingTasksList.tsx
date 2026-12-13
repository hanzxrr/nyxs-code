import { useState } from "react";
import { ListTodo, MessageSquarePlus, Play, X, type LucideIcon } from "lucide-react";
import { PendingTaskDetail } from "@/components/sidebar/PendingTaskDetail";
import { useTranslations } from "@/lib/i18n";
import { setPendingTaskStatus, usePendingTasks, type PendingTask } from "@/lib/pendingTasks";
import { startSessionWith } from "@/lib/sessionHost";
import { checkTaskPrompt, takeTaskHere } from "@/lib/takeTask";
import { cn } from "@/lib/utils";

/** How many show before "Show N more". */
const SHOWN = 5;

/** What the user can do with a task, from its row or its whole text. */
export type TaskAction = "here" | "new" | "check" | "dismiss";

function RowButton({ label, icon: Icon, onClick }: { label: string; icon: LucideIcon; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} data-tooltip={label} className="rounded-[5px] p-1 text-text-400 hover:bg-bg-300 hover:text-text-100">
      <Icon className="h-3.5 w-3.5" />
    </button>
  );
}

/** The sidebar's pending tasks of the open folder: the tasks agents proposed (ProposeTask) that
 *  the user hasn't taken. A click shows the whole task beside the list (PendingTaskDetail); the
 *  buttons do it in the open session (`activeChatId`) or a new one, or dismiss it. Nothing when
 *  there are none. */
export function PendingTasksList({ workspace, activeChatId }: { workspace: string | null; activeChatId: string | null }) {
  const t = useTranslations().sidebar;
  const tc = useTranslations().chatUi;
  const pending = usePendingTasks(workspace).filter((task) => task.status === "pending");
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<{ id: string; row: DOMRect } | null>(null);
  // One that was taken or solved meanwhile closes by itself.
  const opened = open && pending.find((task) => task.id === open.id);
  if (!workspace || !pending.length) return null;
  const shown = all ? pending : pending.slice(0, SHOWN);

  const run = (task: PendingTask, action: TaskAction) => {
    setOpen(null);
    if (action === "dismiss") return void setPendingTaskStatus(workspace, task.id, "dismissed");
    if (action === "check") {
      // It stays in the list: the agent takes it off if it's done (ResolveTask).
      const line = t.pendingTaskCheckShown.replace("{title}", task.title);
      const prompt = checkTaskPrompt(task);
      if (activeChatId) takeTaskHere(activeChatId, { message: prompt }, line);
      else startSessionWith(line, prompt);
      return;
    }
    if (action === "here" && activeChatId) {
      if (takeTaskHere(activeChatId, task, tc.proposalDoHereShown.replace("{title}", task.title))) void setPendingTaskStatus(workspace, task.id, "here", activeChatId);
      return;
    }
    if (startSessionWith(task.title, task.message)) void setPendingTaskStatus(workspace, task.id, "started");
  };

  return (
    <div className="pb-4">
      <p className="px-2 pb-1 text-[13px] text-text-400">
        {t.pendingTasks} · {pending.length}
      </p>
      {shown.map((task) => {
        const active = opened?.id === task.id;
        return (
          <div key={task.id} className={cn("group relative flex items-center rounded-[5px]", active ? "bg-bg-200" : "hover:bg-bg-200")}>
            <button
              type="button"
              aria-haspopup="dialog"
              aria-expanded={active}
              // The press would close it as one outside, and the click open it again.
              onMouseDown={(e) => active && e.stopPropagation()}
              onClick={(e) => setOpen(active ? null : { id: task.id, row: e.currentTarget.parentElement!.getBoundingClientRect() })}
              className={cn("flex min-w-0 flex-1 items-center gap-2.5 px-2 py-1 text-left text-sm leading-5", active ? "text-text-100" : "text-text-300")}
            >
              <ListTodo className="h-4 w-4 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1 truncate">{task.title}</span>
            </button>
            <div className="hidden shrink-0 items-center gap-0.5 pr-1 group-focus-within:flex group-hover:flex">
              {activeChatId && <RowButton label={tc.proposalDoHere} icon={Play} onClick={() => run(task, "here")} />}
              <RowButton label={t.pendingTaskStart} icon={MessageSquarePlus} onClick={() => run(task, "new")} />
              <RowButton label={t.pendingTaskDismiss} icon={X} onClick={() => run(task, "dismiss")} />
            </div>
          </div>
        );
      })}
      {pending.length > SHOWN && (
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          className="px-2 py-0.5 text-[12px] text-text-500 hover:text-text-300"
        >
          {all ? t.pendingTasksLess : t.pendingTasksMore.replace("{n}", String(pending.length - SHOWN))}
        </button>
      )}
      {open && opened && (
        <PendingTaskDetail key={opened.id} task={opened} row={open.row} activeChatId={activeChatId} onRun={(action) => run(opened, action)} onClose={() => setOpen(null)} />
      )}
    </div>
  );
}
