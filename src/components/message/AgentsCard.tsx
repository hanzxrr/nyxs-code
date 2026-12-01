import { memo, useEffect, useState, useSyncExternalStore } from "react";
import { motion } from "motion/react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleSlash,
  CornerDownRight,
  FilePen,
  FileText,
  Globe,
  Minus,
  Search,
  Square,
  SquareTerminal,
  Wrench,
  X,
  XCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useTranslations } from "@/lib/i18n";
import { TextShimmer } from "@/components/ui/text-shimmer";
import { BrailleSpinner } from "@/components/ui/braille-spinner";
import { AgentActivityLog } from "@/components/AgentActivityLog";
import type { ActivityEntry } from "@/lib/agentActivity";
import { stopClaudeCodeTask } from "@/lib/claudeCode";
import { getClaudeCodeTasks, isSubagentTask, markClaudeCodeTaskStopped, subscribeClaudeCodeTasks, type ClaudeCodeTask } from "@/lib/claudeCodeTasks";
import { formatTaskDuration } from "@/components/views/bgShells";
import { tokensLabel } from "@/components/message/liveFormat";

/** What an agent is doing now: Claude Code's own line about it, else its latest step or the last
 *  line it wrote, with the tool it is about when there is one. */
function currentStep(task: ClaudeCodeTask): { text: string; tool?: string } | undefined {
  if (task.progress) return { text: task.progress, tool: task.lastTool };
  const activity: ActivityEntry[] = task.activity ?? [];
  for (let i = activity.length - 1; i >= 0; i--) {
    const a = activity[i];
    if (a.kind === "tool") return { text: `${a.name} ${a.detail}`.trim(), tool: a.name };
    const line = a.text.trim().split("\n").pop()?.trim();
    if (line) return { text: plainLine(line) };
  }
  return undefined;
}

/** The icon of the kind of tool a step uses, read from its name; nothing without a tool. */
function ToolIcon({ tool }: { tool: string | undefined }) {
  if (!tool) return null;
  const cls = "w-3 h-3 shrink-0 text-text-400";
  if (/^(read|notebookread|view)/i.test(tool)) return <FileText className={cls} aria-hidden />;
  if (/grep|glob|search|ls|listdir|find/i.test(tool)) return <Search className={cls} aria-hidden />;
  if (/bash|shell|powershell|terminal|command/i.test(tool)) return <SquareTerminal className={cls} aria-hidden />;
  if (/edit|write|patch/i.test(tool)) return <FilePen className={cls} aria-hidden />;
  if (/web|fetch|browse/i.test(tool)) return <Globe className={cls} aria-hidden />;
  return <Wrench className={cls} aria-hidden />;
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

/** The card's blue: the running spinners, the empty squares and the filled ones. */
const BLUE = "text-[#5081f7]";
/** Past this many agents their squares shrink, so the row still fits the header. */
const MANY_AGENTS = 12;

function StatusIcon({ status }: { status: ClaudeCodeTask["status"] }) {
  if (status === "running") return <BrailleSpinner className={cn("shrink-0", BLUE)} />;
  if (status === "completed") return <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-green-400" />;
  if (status === "failed") return <XCircle className="w-3.5 h-3.5 shrink-0 text-red-400" />;
  return <CircleSlash className="w-3.5 h-3.5 shrink-0 text-text-400" />;
}

/** One agent's square in the header: empty and breathing while it works, filled once it's done,
 *  red with a cross if it failed, grey with a dash if it was stopped. A ring marks the agent whose
 *  row the pointer is on. */
function AgentSquare({ status, marked, small }: { status: ClaudeCodeTask["status"]; marked: boolean; small: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center box-border",
        small ? "h-2.5 w-2.5 rounded-[3px]" : "h-[15px] w-[15px] rounded-[4px]",
        status === "running" && "border-[1.5px] border-[#5081f7] motion-safe:animate-pulse",
        status === "completed" && "bg-[#5081f7]",
        status === "failed" && "bg-red-400",
        status === "stopped" && "bg-text-500",
        marked && "ring-[1.5px] ring-[#5081f7] ring-offset-2 ring-offset-bg-0 animate-none",
      )}
    >
      {!small && status === "failed" && <X className="h-2.5 w-2.5 text-white" strokeWidth={3} />}
      {!small && status === "stopped" && <Minus className="h-2.5 w-2.5 text-white" strokeWidth={3} />}
    </span>
  );
}

function AgentRow({ task, now, onHover }: { task: ClaudeCodeTask; now: number; onHover: (id: string | null) => void }) {
  const t = useTranslations().chatUi;
  const tv = useTranslations().views;
  const [open, setOpen] = useState(false);
  const running = task.status === "running";
  const Chevron = open ? ChevronDown : ChevronRight;
  const toggle = () => setOpen((o) => !o);
  const stop = () =>
    void (task.stop ? task.stop() : stopClaudeCodeTask(task.runId, task.id)).then((ok) => ok && markClaudeCodeTaskStopped(task.id));
  const summary = task.summary ? plainLine(task.summary) : undefined;
  const step = running ? currentStep(task) : undefined;
  const line = running
    ? step?.text
    : task.status === "failed"
      ? summary || tv.failed
      : task.status === "completed"
        ? summary
        : tv.stopped;
  return (
    <li onMouseEnter={() => onHover(task.id)} onMouseLeave={() => onHover(null)}>
      <div
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={toggle}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), toggle())}
        className="group/row flex items-center gap-2 rounded-[6px] text-[13px] py-[3px] -mx-1 px-1 cursor-pointer hover:bg-bg-200 transition-colors"
      >
        <span className="grid w-3.5 h-3.5 shrink-0 place-items-center">
          <StatusIcon status={task.status} />
        </span>
        <span className="min-w-0 truncate text-text-100">{task.title}</span>
        <span className="ml-auto" />
        {running && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              stop();
            }}
            aria-label={task.stopsTurn ? tv.stopWholeTurn : t.stopAgent}
            className="shrink-0 p-0.5 rounded-[6px] text-text-400 opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 hover:text-red-400 transition-opacity"
          >
            <Square className="w-3 h-3" fill="currentColor" />
          </button>
        )}
        {task.tokens != null && <span className="shrink-0 text-[11px] tabular-nums text-text-500">{tokensLabel(task.tokens)}</span>}
        <span className="shrink-0 min-w-[52px] text-right text-[11px] tabular-nums text-text-400">
          {formatTaskDuration((task.endedAt ?? now) - task.startedAt)}
        </span>
        <Chevron className="w-3.5 h-3.5 shrink-0 text-text-400" />
      </div>
      {/* Under the title, in line with it: what it is doing now (shimmering, each new line slides
          in, with its tool's icon), or what it found once it finished. */}
      {line && (
        <div className="flex min-w-0 items-center gap-1.5 pl-[22px] pb-[3px] text-[12px]">
          <CornerDownRight className="w-3 h-3 shrink-0 text-text-500" aria-hidden />
          {running ? (
            <motion.span
              key={line}
              initial={{ opacity: 0, y: 3 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: "easeOut" }}
              className="flex min-w-0 items-center gap-1.5"
            >
              <ToolIcon tool={step?.tool} />
              <TextShimmer className="max-w-full truncate">{line}</TextShimmer>
            </motion.span>
          ) : (
            <span className={cn("min-w-0 truncate", task.status === "failed" ? "text-red-300" : "text-text-400")}>{line}</span>
          )}
        </div>
      )}
      {open && (
        <div className="pt-1 pb-2 pl-[22px]">
          <AgentActivityLog activity={task.activity ?? []} running={running} />
        </div>
      )}
    </li>
  );
}

/**
 * The sub-agents a stretch of the reply started (`toolIds`, its tool calls joined by spaces). Its
 * header says how they're doing at a glance: a square per agent, how many have finished, failed
 * or stopped, and their time and tokens together. It starts folded to that header; a click opens
 * one row per agent (what it does now, its tokens and time, a stop on hover, its steps on a click).
 * Background ones carry on after the turn ends, and the card keeps following them.
 */
function AgentsCardView({ toolIds }: { toolIds: string }) {
  const t = useTranslations().chatUi;
  const all = useSyncExternalStore(subscribeClaudeCodeTasks, getClaudeCodeTasks);
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const ids = new Set(toolIds.split(" "));
  const agents = all.filter((task) => task.toolUseId && ids.has(task.toolUseId) && isSubagentTask(task)).sort((a, b) => a.startedAt - b.startedAt);
  const running = agents.filter((a) => a.status === "running").length;
  const now = useSecondTicker(running > 0);
  if (!agents.length) return null;

  const failed = agents.filter((a) => a.status === "failed").length;
  const stopped = agents.filter((a) => a.status === "stopped").length;
  const startedAt = Math.min(...agents.map((a) => a.startedAt));
  const endedAt = running ? now : Math.max(...agents.map((a) => a.endedAt ?? now));
  const counted = agents.filter((a) => a.tokens != null);
  const tokens = counted.reduce((sum, a) => sum + (a.tokens ?? 0), 0);
  const toggle = () => setOpen((o) => !o);
  const Chevron = open ? ChevronDown : ChevronRight;

  return (
    <div className="my-2 w-[36rem] max-w-full overflow-hidden rounded-[8px] border border-bg-300 bg-bg-0">
      <div
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={toggle}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), toggle())}
        className={cn(
          "group/head flex cursor-pointer items-center gap-2.5 py-2 pl-3 pr-2.5 transition-colors hover:bg-bg-100",
          open && "border-b border-bg-200",
        )}
      >
        <span className="grid w-3.5 h-3.5 shrink-0 place-items-center">
          {running ? (
            <BrailleSpinner className={BLUE} />
          ) : failed ? (
            <XCircle className="w-3.5 h-3.5 text-red-400" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 text-green-400" />
          )}
        </span>
        <span className="shrink-0 text-[13px] font-medium text-text-100">{t.agentsCard}</span>
        <span className="min-w-0 truncate text-[12px] tabular-nums text-text-400">
          {formatTaskDuration(endedAt - startedAt)}
          {counted.length > 0 && ` · ${tokensLabel(tokens)}`}
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-3">
          <span className={cn("flex items-center", agents.length > MANY_AGENTS ? "gap-1" : "gap-1.5")}>
            {agents.map((a) => (
              <AgentSquare key={a.id} status={a.status} marked={open && hovered === a.id} small={agents.length > MANY_AGENTS} />
            ))}
          </span>
          <span className="whitespace-nowrap text-[12px] tabular-nums text-text-400">
            {agents.length - running}/{agents.length}
            {running > 0 && <span className="text-accent"> · {t.agentsRunning.replace("{n}", String(running))}</span>}
            {failed > 0 && <span className="text-red-400"> · {failed === 1 ? t.agentsFailedOne : t.agentsFailed.replace("{n}", String(failed))}</span>}
            {stopped > 0 && <span> · {stopped === 1 ? t.agentsStoppedOne : t.agentsStopped.replace("{n}", String(stopped))}</span>}
          </span>
          <Chevron className="w-4 h-4 shrink-0 text-text-400 transition-colors group-hover/head:text-text-100" />
        </span>
      </div>
      {open && (
        <ul className="flex flex-col gap-0.5 px-3 pt-1.5 pb-2">
          {agents.map((task) => (
            <AgentRow key={task.id} task={task} now={now} onHover={setHovered} />
          ))}
        </ul>
      )}
    </div>
  );
}

// Memoized: the streaming message draws its cards again on every tick, with the same props.
export const AgentsCard = memo(AgentsCardView);
