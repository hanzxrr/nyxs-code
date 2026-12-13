import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { CornerDownLeft, Users, X } from "lucide-react";
import { BrailleSpinner } from "@/components/ui/braille-spinner";
import { useTranslations } from "@/lib/i18n";
import { isComposingKey } from "@/lib/imeKeys";
import { mentionsIn } from "@/lib/room/roomPost";
import type { TeamMember } from "@/lib/room/useRoomTeam";
import type { DirectoryEntry } from "@/lib/sessionDirectory";
import { useAutoHeight } from "@/lib/useAutoHeight";
import { cn } from "@/lib/utils";

/** What was being written in each room, kept while the panel is closed. */
const drafts = new Map<string, string>();

/** The `@` being written at the caret, and what follows it. */
function openMention(text: string, caret: number): { at: number; query: string } | null {
  const m = /(?:^|[\s(])@([^@\n]{0,60})$/.exec(text.slice(0, caret));
  return m ? { at: caret - m[1].length - 1, query: m[1].toLowerCase() } : null;
}

/** Writes in the room: Enter sends, `@` offers its sessions with what each one is doing. */
export function RoomComposer({
  roomId,
  team,
  directory,
  replyingTo,
  onCancelReply,
  onSend,
}: {
  roomId: string;
  team: TeamMember[];
  directory: DirectoryEntry[];
  /** The message the next one answers: who wrote it and its text. */
  replyingTo: { name: string; text: string } | null;
  onCancelReply: () => void;
  /** `picked`: the sessions taken from the menu. */
  onSend: (text: string, picked: string[]) => Promise<void>;
}) {
  const t = useTranslations().room;
  const tChat = useTranslations().chatUi;
  const [text, setText] = useState(() => drafts.get(roomId) ?? "");
  const [mention, setMention] = useState<{ at: number; query: string } | null>(null);
  const [index, setIndex] = useState(0);
  const [failed, setFailed] = useState(false);
  const [sending, setSending] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const caretRef = useRef<number | null>(null);
  const pickedRef = useRef<string[]>([]);

  const change = (value: string) => {
    setText(value);
    if (value) drafts.set(roomId, value);
    else drafts.delete(roomId);
  };

  useAutoHeight(ref, text);
  useLayoutEffect(() => {
    if (caretRef.current === null) return;
    ref.current?.setSelectionRange(caretRef.current, caretRef.current);
    caretRef.current = null;
  }, [text]);

  const options: { id: string; title: string; member?: TeamMember }[] = mention
    ? [...team.map((m) => ({ id: m.id, title: m.title, member: m })), ...(team.length > 1 ? [{ id: "*", title: t.everyone }] : [])].filter((o) => {
        const title = o.title.toLowerCase();
        // Once the whole name is there the menu is done: what follows is the message.
        return title.includes(mention.query) && title !== mention.query;
      })
    : [];
  const open = options.length > 0;
  const picked = Math.min(index, options.length - 1);

  const look = (el: HTMLTextAreaElement) => {
    const next = openMention(el.value, el.selectionStart);
    setMention(next);
    if (next?.query !== mention?.query) setIndex(0);
  };
  const pick = ({ id, title }: { id: string; title: string }) => {
    if (!mention) return;
    pickedRef.current.push(id);
    const end = mention.at + 1 + mention.query.length;
    const before = `${text.slice(0, mention.at)}@${title} `;
    caretRef.current = before.length;
    change(before + text.slice(end).replace(/^ /, ""));
    setMention(null);
    ref.current?.focus();
  };
  const send = async () => {
    const value = text.trim();
    if (!value || sending) return;
    setSending(true);
    setFailed(false);
    try {
      await onSend(value, pickedRef.current);
      pickedRef.current = [];
      change("");
      setMention(null);
    } catch (e) {
      console.warn("[room] couldn't send:", e);
      setFailed(true);
    }
    setSending(false);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (isComposingKey(e)) return;
    if (open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setIndex((picked + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        pick(options[picked]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setMention(null);
        return;
      }
    }
    if (e.key === "Escape" && replyingTo) {
      e.preventDefault();
      e.stopPropagation();
      onCancelReply();
    } else if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  };

  const stateOf = (m: TeamMember) => {
    const entry = directory.find((d) => d.id === m.id);
    if (entry?.waiting) return tChat.sessionWaiting;
    return m.working ? entry?.activity ?? tChat.sessionWorking : t.idle;
  };

  return (
    <div className="relative shrink-0 px-2 pb-2 pt-1">
      {open && (
        <div data-mod-menu role="listbox" aria-label={t.title} className="absolute bottom-full left-2 right-2 z-30 mb-0.5 max-h-72 overflow-y-auto custom-scrollbar rounded-[8px] border border-bg-300 bg-bg-100 py-1 shadow-lg">
          {options.map((o, i) => (
            <button
              key={o.id}
              type="button"
              role="option"
              aria-selected={i === picked}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(o);
              }}
              onMouseEnter={() => setIndex(i)}
              className={cn("flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px]", i === picked ? "bg-bg-300 text-text-100" : "text-text-200")}
            >
              <span className="flex w-4 shrink-0 items-center justify-center">
                {!o.member ? (
                  <Users className="h-4 w-4 text-text-400" />
                ) : directory.find((d) => d.id === o.id)?.waiting ? (
                  <span className="h-1.5 w-1.5 rounded-full bg-orange-400" />
                ) : o.member.working ? (
                  <BrailleSpinner className="text-text-200" />
                ) : (
                  <span className="h-1.5 w-1.5 rounded-full bg-text-500" />
                )}
              </span>
              <span className="min-w-0 shrink truncate">{o.title}</span>
              <span className="min-w-0 flex-1 truncate text-[12px] text-text-400">
                {o.member ? stateOf(o.member) : t.everyoneHint.replace("{count}", String(team.length))}
              </span>
            </button>
          ))}
        </div>
      )}
      <div className="rounded-[8px] border border-black/[0.22] bg-bg-100 shadow-[0_2px_14px_0_rgba(0,0,0,0.05)] transition-colors focus-within:border-text-500/70 hover:border-text-500/50 dark:border-white/[0.14]">
        {replyingTo && (
          <div className="mx-2 mt-2 flex items-start gap-2 rounded-[6px] bg-bg-200 px-2.5 py-1.5 text-[12px] leading-[17px]">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-text-200">{replyingTo.name}</span>
              <span className="block truncate text-text-400">{replyingTo.text}</span>
            </span>
            <button type="button" onClick={onCancelReply} aria-label={t.cancelReply} className="shrink-0 rounded-[6px] p-0.5 text-text-400 hover:bg-bg-300 hover:text-text-100">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
        <div className="flex items-end gap-1.5 px-3 py-[7px]">
          <div className="relative min-h-[19px] min-w-0 flex-1 self-center">
            <div className="relative max-h-40 overflow-y-auto custom-scrollbar">
              {/* The text again under the box's own, for its mentions' colour. */}
              <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 whitespace-pre-wrap break-words text-[13px] leading-[19px] text-text-100">
                {mentionsIn(text, team, t.everyone).parts.map((p, i) => (p.mention ? <span key={i} className="text-[color:var(--link)]">{p.text}</span> : p.text))}
              </div>
              <textarea
                ref={ref}
                rows={1}
                value={text}
                onChange={(e) => {
                  change(e.target.value);
                  look(e.target);
                }}
                onSelect={(e) => look(e.currentTarget)}
                onBlur={() => setMention(null)}
                onKeyDown={onKeyDown}
                placeholder={t.placeholder}
                aria-label={t.placeholder}
                className="relative block w-full resize-none overflow-hidden whitespace-pre-wrap break-words border-0 bg-transparent py-0 text-[13px] leading-[19px] text-transparent caret-text-100 outline-none placeholder:text-text-500"
              />
            </div>
          </div>
          <button
            type="button"
            onClick={() => void send()}
            disabled={!text.trim() || sending}
            aria-label={t.send}
            className={cn("inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-text-300 transition-colors hover:bg-bg-200 hover:text-text-100", !text.trim() && "invisible")}
          >
            <CornerDownLeft className="h-4 w-4" />
          </button>
        </div>
      </div>
      {failed && <p role="alert" className="px-1 pt-1 text-[12px] text-danger">{t.sendFailed}</p>}
    </div>
  );
}
