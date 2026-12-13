import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { MessageSquarePlus, Play, SearchCheck, X } from "lucide-react";
import { MarkdownText } from "@/components/message/markdown";
import { useMenuDismiss } from "@/components/projects/projectMenuKit";
import type { TaskAction } from "@/components/sidebar/PendingTasksList";
import { Button } from "@/components/ui/button";
import { getLanguage, useTranslations } from "@/lib/i18n";
import type { PendingTask } from "@/lib/pendingTasks";
import { openSession, useSessionDirectory } from "@/lib/sessionDirectory";
import { relativeTime, useMinuteClock } from "@/lib/time";
import { cn } from "@/lib/utils";

const WIDTH = 520;
/** From the sidebar's rows to the card, and from the card to the window's edges. */
const GAP = 16;
const EDGE = 8;

/** The chat's Markdown at the card's size, without the space above the first line. */
const TEXT =
  "[&_:is(p,li,h1,h2,h3,h4)]:text-[13px] [&_:is(p,li,h1,h2,h3,h4)]:leading-5 [&_:is(p,li)]:text-text-200 [&_p]:my-2.5 [&>:first-child]:mt-0 [&>:last-child]:mb-0";

/** `text` with `{name}` drawn as `node`. */
function around(text: string, name: string, node: ReactNode): ReactNode {
  const [before, after = ""] = text.split(`{${name}}`);
  return <>{before}{node}{after}</>;
}

/** A pending task whole, beside its row in the sidebar: what the session that takes it is told,
 *  who proposed it and when, and what to do with it. "Do it here" says which session that is. */
export function PendingTaskDetail({ task, row, activeChatId, onRun, onClose }: {
  task: PendingTask;
  /** Where its row is on screen. */
  row: DOMRect;
  activeChatId: string | null;
  onRun: (action: TaskAction) => void;
  onClose: () => void;
}) {
  const t = useTranslations().sidebar;
  const tc = useTranslations().chatUi;
  const tm = useTranslations().modals;
  const now = useMinuteClock();
  const sessions = useSessionDirectory();
  const from = sessions.find((s) => s.id === task.fromSession);
  const here = sessions.find((s) => s.id === activeChatId);
  const ref = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(row.top - 12);
  useMenuDismiss(true, ref, onClose);
  useLayoutEffect(() => {
    const height = ref.current?.offsetHeight ?? 0;
    setTop(Math.max(EDGE, Math.min(row.top - 12, window.innerHeight - height - EDGE)));
  }, [row]);
  // Its row moves with the window.
  useEffect(() => {
    window.addEventListener("resize", onClose);
    return () => window.removeEventListener("resize", onClose);
  }, [onClose]);
  // A keyboard goes on from the row once it closes, unless a click took the focus elsewhere.
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    return () => {
      if (document.activeElement === document.body) back?.focus({ preventScroll: true });
    };
  }, []);

  const width = Math.min(WIDTH, window.innerWidth - 2 * EDGE);
  const left = Math.max(EDGE, Math.min(row.right + GAP, window.innerWidth - width - EDGE));
  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label={task.title}
      tabIndex={-1}
      data-mod-menu
      style={{ top, left, width }}
      className="fixed z-[80] flex max-h-[min(470px,calc(100vh-16px))] flex-col rounded-[8px] border border-bg-300 bg-bg-100 shadow-xl outline-none"
    >
      <div className="flex items-start gap-2 border-b border-bg-300 pb-2.5 pl-3.5 pr-2 pt-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium leading-5 text-text-100">{task.title}</p>
          <p className="mt-0.5 text-[12px] leading-[18px] text-text-400">
            {from && (
              <>
                {around(
                  t.pendingTaskFrom,
                  "session",
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      openSession(from.id);
                    }}
                    className="text-left text-text-300 underline underline-offset-2 hover:text-text-100"
                  >
                    {from.title}
                  </button>,
                )}
                {" · "}
              </>
            )}
            {relativeTime(task.createdAt, getLanguage(), now)}
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label={tm.close} className="rounded-[5px] p-1 text-text-400 hover:bg-bg-300 hover:text-text-100">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className={cn("custom-scrollbar min-h-0 flex-1 overflow-y-auto break-words px-3.5 py-3", TEXT)}>
        <MarkdownText text={task.message} />
      </div>
      <div className="border-t border-bg-300 px-3 py-2.5">
        {here && (
          <p className="mb-2 truncate text-[12px] leading-4 text-text-400">
            {around(t.pendingTaskGoesTo.replace("{action}", tc.proposalDoHere), "session", <span className="text-text-200">{here.title}</span>)}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          <Button variant="ghost" className="px-2" onClick={() => onRun("check")}>
            <SearchCheck className="h-3.5 w-3.5" aria-hidden />
            {t.pendingTaskCheck}
          </Button>
          <Button variant="ghost" className="px-2" onClick={() => onRun("dismiss")}>
            {t.pendingTaskDismiss}
          </Button>
          {/* Together at the right, also on a line of their own where the labels are long. */}
          <div className="ml-auto flex items-center gap-1.5">
            <Button variant={activeChatId ? "secondary" : "primary"} className="px-2.5" onClick={() => onRun("new")}>
              <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden />
              {tc.proposalNewSession}
            </Button>
            {activeChatId && (
              <Button variant="primary" className="px-2.5" onClick={() => onRun("here")}>
                <Play className="h-3.5 w-3.5" aria-hidden />
                {tc.proposalDoHere}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
