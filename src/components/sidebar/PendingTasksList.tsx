import { useState } from "react";
import { ListTodo, Play, X } from "lucide-react";
import { useTranslations } from "@/lib/i18n";
import { setPendingTaskStatus, usePendingTasks } from "@/lib/pendingTasks";
import { openSession } from "@/lib/sessionDirectory";
import { startSessionWith } from "@/lib/sessionHost";

/** How many show before "Show N more". */
const SHOWN = 5;

/** The sidebar's pending tasks of the open folder: the tasks agents proposed (ProposeTask) that
 *  the user hasn't taken. A click opens the session that proposed it; the buttons start it in a
 *  new session or dismiss it. Nothing when there are none. */
export function PendingTasksList({ workspace }: { workspace: string | null }) {
  const t = useTranslations().sidebar;
  const pending = usePendingTasks(workspace).filter((task) => task.status === "pending");
  const [all, setAll] = useState(false);
  if (!workspace || !pending.length) return null;
  const shown = all ? pending : pending.slice(0, SHOWN);
  return (
    <div className="pb-4">
      <p className="px-2 pb-1 text-[13px] text-text-400">
        {t.pendingTasks} · {pending.length}
      </p>
      {shown.map((task) => (
        <div key={task.id} className="group relative flex items-center rounded-[5px] hover:bg-bg-200">
          <button
            type="button"
            onClick={() => task.fromSession && openSession(task.fromSession)}
            className="flex min-w-0 flex-1 items-center gap-2.5 px-2 py-1 text-left text-sm leading-5 text-text-300"
          >
            <ListTodo className="h-4 w-4 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1 truncate">{task.title}</span>
          </button>
          <div className="flex shrink-0 items-center gap-0.5 pr-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
            <button
              type="button"
              onClick={() => {
                if (startSessionWith(task.title, task.message)) void setPendingTaskStatus(workspace, task.id, "started");
              }}
              aria-label={t.pendingTaskStart}
              data-tooltip={t.pendingTaskStart}
              className="rounded-[5px] p-1 text-text-400 hover:bg-bg-300 hover:text-text-100"
            >
              <Play className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void setPendingTaskStatus(workspace, task.id, "dismissed")}
              aria-label={t.pendingTaskDismiss}
              data-tooltip={t.pendingTaskDismiss}
              className="rounded-[5px] p-1 text-text-400 hover:bg-bg-300 hover:text-text-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ))}
      {pending.length > SHOWN && (
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          className="px-2 py-0.5 text-[12px] text-text-500 hover:text-text-300"
        >
          {all ? t.pendingTasksLess : t.pendingTasksMore.replace("{n}", String(pending.length - SHOWN))}
        </button>
      )}
    </div>
  );
}
