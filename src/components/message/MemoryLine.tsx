import { memo, useId, useState, type ReactNode } from "react";
import { invoke } from "@/lib/ipc";
import { useTranslations } from "@/lib/i18n";
import { changeFor, undoChange, useMemoryChanges, type MemoryChange } from "@/lib/memory/memoryStore";
import { cn } from "@/lib/utils";
import { fill } from "@/components/branch/branchText";
import { ClaudeIcon } from "@/components/ui/ClaudeIcon";
import { TextShimmer } from "@/components/ui/text-shimmer";
import { MarkdownText } from "./markdown";

/** A call that saves or removes a note, as the message has it. */
export interface MemoryCall {
  /** Which note (memoryCallRef). */
  ref: string;
  /** The note's title, or its topic when the call has none (a removal). */
  title: string;
  /** Changes a note that was there. */
  update: boolean;
  running: boolean;
}

const LINE = "flex min-h-7 max-w-full items-center gap-2 text-[13px] leading-[17px]";
const BUTTON = "shrink-0 rounded-[6px] px-2 py-1 text-[12px] leading-4 text-text-300 transition-colors hover:bg-bg-200 hover:text-text-100 disabled:opacity-50";
// The note's Markdown at the line's size instead of a reply's.
const NOTE = "max-h-80 overflow-y-auto [&_:is(p,li,h1,h2,h3,h4)]:text-[13px] [&_:is(p,li,h1,h2,h3,h4)]:leading-5 [&_:is(p,li)]:text-text-300 [&_p]:mt-0 [&_p]:mb-1.5";

const name = (title: string): ReactNode => <span className="font-semibold text-text-200">{title}</span>;

/** What happened to a note, with its title in the sentence. */
function useSentence() {
  const t = useTranslations().chatUi;
  return (c: MemoryChange): ReactNode => {
    if (c.undone) return fill(t.memoryUndone, { title: <span className="line-through">{c.title}</span> });
    if (c.action === "forgotten") return fill(t.memoryRemoved, { title: name(c.title) });
    if (c.replaced.length) return fill(t.memoryReplaced, { title: name(c.title), old: name(c.replaced.map((r) => r.title).join(", ")) });
    return fill(c.action === "updated" ? t.memoryUpdated : t.memoryAdded, { title: name(c.title) });
  };
}

function Actions({ chatId, change }: { chatId?: string; change: MemoryChange }) {
  const t = useTranslations().chatUi;
  const [undo, setUndo] = useState<"idle" | "busy" | "refused">("idle");
  const run = () => {
    setUndo("busy");
    undoChange(chatId, change.id).then(
      (done) => setUndo(done ? "idle" : "refused"),
      () => setUndo("refused"),
    );
  };
  return (
    <div className="-ml-2 flex items-center">
      {undo === "refused" ? (
        <span role="status" className="px-2 py-1 text-[12px] leading-4 text-text-400">
          {t.memoryUndoRefused}
        </span>
      ) : (
        !change.undone && (
          <button type="button" className={BUTTON} disabled={undo === "busy"} onClick={run}>
            {t.memoryUndo}
          </button>
        )
      )}
      {change.path && (
        <button type="button" className={BUTTON} onClick={() => void invoke("agent_open_path", { path: change.path }).catch(() => undefined)}>
          {t.memoryOpen}
        </button>
      )}
    </div>
  );
}

/** A line that opens what is under it. */
function Opening({ label, children }: { label: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className={cn(LINE, "text-left text-text-300 transition-colors hover:text-text-200")}>
        <ClaudeIcon name="Memory" className="h-4 w-4 shrink-0" />
        <span className="min-w-0 truncate">{label}</span>
        <ClaudeIcon name="CaretRight" className={cn("h-3 w-3 shrink-0 transition-transform", open && "rotate-90")} />
      </button>
      {open && (
        <div id={id} className="mb-2 ml-[7px] mt-0.5 max-w-[560px] animate-fade-in border-l border-bg-300 py-0.5 pl-4">
          {children}
        </div>
      )}
    </>
  );
}

/**
 * The notes a stretch of work saved or removed, on one quiet line under it: the note's title while
 * it is being saved and once it is, and a click opens its text with Undo. Several are counted on
 * the line and listed inside. `calls` is a MemoryCall[] as JSON, so `memo` compares it.
 */
function MemoryLineView({ chatId, calls }: { chatId?: string; calls: string }) {
  const t = useTranslations().chatUi;
  const changes = useMemoryChanges(chatId);
  const sentence = useSentence();
  const all = JSON.parse(calls) as MemoryCall[];
  const running = all.filter((c) => c.running);
  const done = all.filter((c) => !c.running).map((call) => ({ call, change: changeFor(changes, chatId, call.ref) }));

  let line: ReactNode = null;
  if (done.length === 1) {
    const { call, change } = done[0];
    if (!change || change.undone) {
      // No longer among the changes kept: there is nothing to undo or to show inside.
      const removed = call.ref.startsWith("forget:");
      line = (
        <div className={cn(LINE, change ? "text-text-400" : "text-text-300")}>
          <ClaudeIcon name={change ? "Check" : "Memory"} className="h-4 w-4 shrink-0" />
          <span className="min-w-0 truncate">{change ? sentence(change) : fill(removed ? t.memoryRemoved : call.update ? t.memoryUpdated : t.memoryAdded, { title: name(call.title) })}</span>
        </div>
      );
    } else {
      line = (
        <Opening label={sentence(change)}>
          <div className={NOTE}>
            <MarkdownText text={change.text} />
          </div>
          <Actions chatId={chatId} change={change} />
        </Opening>
      );
    }
  } else if (done.length > 1) {
    const onlyNew = done.every(({ call }) => call.ref.startsWith("save:") && !call.update);
    line = (
      <Opening label={(onlyNew ? t.memoryAddedMany : t.memoryChangedMany).replace("{count}", String(done.length))}>
        <div className="flex flex-col gap-2 py-1">
          {done.map(({ call, change }) => (
            <div key={call.ref} className="text-[13px] leading-5 text-text-300">
              <div>{change ? sentence(change) : name(call.title)}</div>
              {change && !change.undone && (
                <>
                  <div>{change.description}</div>
                  <Actions chatId={chatId} change={change} />
                </>
              )}
            </div>
          ))}
        </div>
      </Opening>
    );
  }
  return (
    <div className="my-1">
      {line}
      {running.map((c) => {
        const text = c.ref.startsWith("forget:") ? t.memoryRemoving : c.update ? t.memoryUpdating : t.memoryAdding;
        return (
          <div key={c.ref} className={cn(LINE, "text-text-400")}>
            <ClaudeIcon name="Memory" className="h-4 w-4 shrink-0" />
            <TextShimmer className="min-w-0 truncate">{text.replace("{title}", () => c.title)}</TextShimmer>
          </div>
        );
      })}
    </div>
  );
}

export const MemoryLine = memo(MemoryLineView);
