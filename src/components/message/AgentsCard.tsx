import { memo, useEffect, useState, useSyncExternalStore } from "react";
import { motion } from "motion/react";
import { CheckCircle2, ChevronDown, ChevronRight, CircleSlash, CornerDownRight, Loader2, Square, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTranslations } from "@/lib/i18n";
import { TextShimmer } from "@/components/ui/text-shimmer";
import { AgentActivityLog } from "@/components/AgentActivityLog";
import type { ActivityEntry } from "@/lib/agentActivity";
import { stopClaudeCodeTask } from "@/lib/claudeCode";
import { getClaudeCodeTasks, markClaudeCodeTaskStopped, subscribeClaudeCodeTasks, type ClaudeCodeTask } from "@/lib/claudeCodeTasks";
import { formatTaskDuration } from "@/components/views/bgShells";

/** A sub-agent, as opposed to a background command or monitor. */
function isAgent(task: ClaudeCodeTask): boolean {
  return /agent|^task$/i.test(task.tool);
}

/** What an agent's log says it is doing: its latest step, or the last line it wrote. */
function lastStep(activity: ActivityEntry[] | undefined): string | undefined {
  for (let i = (activity?.length ?? 0) - 1; i >= 0; i--) {
    const a = activity![i];
    if (a.kind === "tool") return `${a.name} ${a.detail}`.trim();
    const line = a.text.trim().split("\n").pop()?.trim();
    if (line) return plainLine(line);
  }
  return undefined;
}

/** A one-line summary as plain text: its markdown marks (bold, code, headings, links) dropped. */
function plainLine(text: string): string {
  return text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^#+\s*/gm, "")
    .replace(/(\*\*|__|`)/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function useSecondTicker(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

function StatusIcon({ status }: { status: ClaudeCodeTask["status"] }) {
  if (status === "running") return <Loader2 className="w-3.5 h-3.5 shrink-0 text-accent animate-spin" />;
  if (status === "completed") return <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-green-400" />;
  if (status === "failed") return <XCircle className="w-3.5 h-3.5 shrink-0 text-red-400" />;
  return <CircleSlash className="w-3.5 h-3.5 shrink-0 text-text-400" />;
}

function AgentRow({ task, now }: { task: ClaudeCodeTask; now: number }) {
  const t = useTranslations().chatUi;
  const tv = useTranslations().views;
  const [open, setOpen] = useState(false);
  const running = task.status === "running";
  const Chevron = open ? ChevronDown : ChevronRight;
  const toggle = () => setOpen((o) => !o);
  const stop = () =>
    void (task.stop ? task.stop() : stopClaudeCodeTask(task.runId, task.id)).then((ok) => ok && markClaudeCodeTaskStopped(task.id));
  const summary = task.summary ? plainLine(task.summary) : undefined;
  const line = running
    ? task.progress || lastStep(task.activity)
    : task.status === "failed"
      ? summary || tv.failed
      : task.status === "completed"
        ? summary
        : tv.stopped;
  return (
    <li>
      <div
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={toggle}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), toggle())}
        className="group flex items-center gap-2 rounded-[6px] text-[13px] py-0.5 -mx-1 px-1 cursor-pointer hover:bg-bg-200 transition-colors"
      >
        <StatusIcon status={task.status} />
        <span className="min-w-0 truncate text-text-100">{task.title}</span>
        <span className="ml-auto" />
        {running && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              stop();
            }}
            aria-label={task.stopsTurn ? tv.stopWholeTurn : t.stopAgent}
            className="shrink-0 p-0.5 rounded-[6px] text-text-400 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-red-400 transition-opacity"
          >
            <Square className="w-3 h-3" fill="currentColor" />
          </button>
        )}
        <span className="shrink-0 text-[11px] tabular-nums text-text-400">
          {formatTaskDuration((task.endedAt ?? now) - task.startedAt)}
        </span>
        <Chevron className="w-3.5 h-3.5 shrink-0 text-text-400" />
      </div>
      {/* Under the title, in line with it: what it is doing now (shimmering, each new line slides
          in), or what it found once it finished. */}
      {line && (
        <div className="flex items-center gap-1.5 pl-[22px] pb-0.5 text-[12px]">
          <CornerDownRight className="w-3 h-3 shrink-0 text-text-500" aria-hidden />
          {running ? (
            <motion.span
              key={line}
              initial={{ opacity: 0, y: 3 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: "easeOut" }}
              className="flex min-w-0"
            >
              <TextShimmer className="max-w-full truncate">{line}</TextShimmer>
            </motion.span>
          ) : (
            <span className={cn("min-w-0 truncate", task.status === "failed" ? "text-red-300" : "text-text-400")}>{line}</span>
          )}
        </div>
      )}
      {open && (
        <div className="pt-1 pb-2">
          <AgentActivityLog activity={task.activity ?? []} running={running} />
        </div>
      )}
    </li>
  );
}

/**
 * The sub-agents a stretch of the reply started (`toolIds`, its tool calls joined by spaces), one
 * row each: what it is doing now, how long it has run, a stop on hover and its steps on a click.
 * Background ones carry on after the turn ends, and the card keeps following them.
 */
function AgentsCardView({ toolIds }: { toolIds: string }) {
  const t = useTranslations().chatUi;
  const all = useSyncExternalStore(subscribeClaudeCodeTasks, getClaudeCodeTasks);
  const ids = new Set(toolIds.split(" "));
  const agents = all.filter((task) => task.toolUseId && ids.has(task.toolUseId) && isAgent(task)).sort((a, b) => a.startedAt - b.startedAt);
  const running = agents.filter((a) => a.status === "running").length;
  const now = useSecondTicker(running > 0);
  if (!agents.length) return null;
  return (
    <div className="my-2 w-[36rem] max-w-full rounded-[8px] border border-bg-300 bg-bg-0 px-3 py-2">
      <div className="mb-1 flex items-center justify-between text-[12px] text-text-400">
        <span>{t.agentsCard}</span>
        <span className="tabular-nums">
          {agents.length - running}/{agents.length}
          {running > 0 && <span className="text-accent"> · {t.agentsRunning.replace("{n}", String(running))}</span>}
        </span>
      </div>
      <ul className="flex flex-col gap-0.5">
        {agents.map((task) => (
          <AgentRow key={task.id} task={task} now={now} />
        ))}
      </ul>
    </div>
  );
}

// Memoized: the streaming message draws its cards again on every tick, with the same props.
export const AgentsCard = memo(AgentsCardView);
