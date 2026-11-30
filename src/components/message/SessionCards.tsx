import { memo, useState } from "react";
import { motion } from "motion/react";
import { ChevronRight, MessagesSquare } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTranslations } from "@/lib/i18n";
import { TextShimmer } from "@/components/ui/text-shimmer";
import { findCreatedSession, openSession, useSessionDirectory, type DirectoryEntry } from "@/lib/sessionDirectory";
import { useWrapUpStatuses, type WrapUpStatus } from "@/lib/turnWrapUp";
import { MarkdownText } from "./markdown";

/** The quoted text of a message from another session, without its header (see
 *  attributedMessage). */
function quotedBody(content: string): string {
  const start = content.indexOf("\n\n");
  const body = start >= 0 ? content.slice(start + 2) : content;
  return body
    .split("\n")
    .map((l) => l.replace(/^> ?/, ""))
    .join("\n")
    .trim();
}

/** Sessions seen at work: one that stopped working since is done, while one that hasn't started
 *  yet has no state to show. */
const seenWorking = new Set<string>();

type SessionState = "working" | "waiting" | "done";

function stateOf(session: DirectoryEntry, wrapUp: WrapUpStatus | undefined): SessionState | null {
  if (session.waiting || wrapUp?.blocked) return "waiting";
  if (session.working) {
    seenWorking.add(session.id);
    return "working";
  }
  return seenWorking.has(session.id) || wrapUp ? "done" : null;
}

const STATE_CLASS: Record<SessionState, string> = {
  working: "bg-accent/10 text-accent",
  waiting: "bg-orange-400/10 text-orange-300",
  done: "bg-green-400/10 text-green-300",
};

function CreatedSessionRow({ chatId, title, statuses }: { chatId?: string; title: string; statuses: Record<string, WrapUpStatus> }) {
  const t = useTranslations().chatUi;
  const session = findCreatedSession(useSessionDirectory(), chatId, title);
  const wrapUp = session && !session.working && statuses[session.id]?.line ? statuses[session.id] : undefined;
  const state = session ? stateOf(session, wrapUp) : null;
  const line = session?.working ? session.activity : wrapUp?.line;
  const label = state === "working" ? t.sessionWorking : state === "waiting" ? t.sessionWaiting : t.sessionDone;
  return (
    <button
      type="button"
      disabled={!session}
      onClick={() => session && openSession(session.id)}
      aria-label={`${t.openSession}: ${session?.title || title}`}
      className="-mx-1 flex w-[calc(100%+0.5rem)] items-center gap-2 rounded-[6px] px-1 py-1 text-left text-[13px] transition-colors enabled:hover:bg-bg-200 disabled:opacity-60"
    >
      <MessagesSquare className="h-4 w-4 shrink-0 text-text-400" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-text-100">{session?.title || title}</span>
        {line &&
          (session?.working ? (
            <motion.span
              key={line}
              initial={{ opacity: 0, y: 3 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: "easeOut" }}
              className="flex min-w-0 text-[12px]"
            >
              <TextShimmer className="max-w-full truncate">{line}</TextShimmer>
            </motion.span>
          ) : (
            <span className="truncate text-[12px] text-text-400">{line}</span>
          ))}
      </span>
      {state && <span className={cn("shrink-0 rounded-[4px] px-1.5 py-px text-[11px]", STATE_CLASS[state])}>{label}</span>}
      <ChevronRight className="h-4 w-4 shrink-0 text-text-400" />
    </button>
  );
}

/** The sessions an agent created (CreateSession) in one card, as Claude Code Desktop follows
 *  them: each one's title, what it is doing now or where it ended, and whether it is at work,
 *  waiting for the user or done. A click opens it. `titles` are joined by new lines. */
function CreatedSessionsCardView({ chatId, titles }: { chatId?: string; titles: string }) {
  const t = useTranslations().chatUi;
  const statuses = useWrapUpStatuses();
  const directory = useSessionDirectory();
  const list = titles.split("\n");
  const done = list.filter((title) => {
    const s = findCreatedSession(directory, chatId, title);
    return !!s && !s.working && !s.waiting && seenWorking.has(s.id);
  }).length;
  return (
    <div className="my-2 w-[36rem] max-w-full rounded-[8px] border border-bg-300 bg-bg-0 px-3 py-2">
      <div className="mb-1 flex items-center justify-between text-[12px] text-text-400">
        <span>{t.newSessions}</span>
        <span className="tabular-nums">{t.sessionsDone.replace("{done}", String(done)).replace("{total}", String(list.length))}</span>
      </div>
      <div className="flex flex-col">
        {list.map((title) => (
          <CreatedSessionRow key={title} chatId={chatId} title={title} statuses={statuses} />
        ))}
      </div>
    </div>
  );
}

/** A message another session sent here: "Message received from <session>", folded, with the
 *  text it sent underneath. */
function SessionMessageCardView({ from, content }: { from: { id: string; title: string; reply?: boolean }; content: string }) {
  const t = useTranslations().chatUi;
  const [open, setOpen] = useState(false);
  const live = useSessionDirectory().find((e) => e.id === from.id);
  const title = live?.title || from.title || from.id;
  const body = quotedBody(content);
  return (
    <div className="px-4 py-2">
      <div className="mx-auto max-w-3xl">
        <div className="flex items-center gap-1 text-[13px] text-text-400">
          <span>{from.reply ? t.sessionReplyFrom : t.sessionMessageFrom}</span>
          <button
            type="button"
            onClick={() => openSession(from.id)}
            disabled={!live}
            className="min-w-0 truncate text-text-200 underline decoration-text-500/50 underline-offset-2 enabled:hover:text-text-100 disabled:no-underline"
          >
            {title}
          </button>
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-label={open ? t.hideSessionMessage : t.showSessionMessage}
            className="shrink-0 rounded-[6px] p-0.5 text-text-400 hover:bg-bg-200 hover:text-text-100"
          >
            <ChevronRight className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-90")} />
          </button>
        </div>
        {open && (
          <div className="mt-1.5 break-words border-l-2 border-bg-300 pl-3 text-text-300">
            <MarkdownText text={body} />
          </div>
        )}
      </div>
    </div>
  );
}

// Memoized: the streaming message draws its cards again on every tick, with the same props.
export const CreatedSessionsCard = memo(CreatedSessionsCardView);
export const SessionMessageCard = memo(SessionMessageCardView);
