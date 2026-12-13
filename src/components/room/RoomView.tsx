import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Check, CheckCheck, Maximize2, MessagesSquare, Minimize2, Pin, PinOff, Reply, X } from "lucide-react";
import { getLanguage, useTranslations } from "@/lib/i18n";
import { openSession, useSessionDirectory } from "@/lib/sessionDirectory";
import { postAsUser } from "@/lib/room/roomPost";
import { markRoomSeen } from "@/lib/room/roomSeen";
import { writingNow } from "@/lib/room/roomMail";
import { ROOM_APP, ROOM_USER, setRoomAgreement, useRoom } from "@/lib/room/roomStore";
import { useRoomTeam } from "@/lib/room/useRoomTeam";
import { workspaceName } from "@/lib/workspace";
import { cn } from "@/lib/utils";
import { RoomComposer } from "./RoomComposer";
import { RoomText } from "./RoomText";

/** Each session's colour, in the order they first wrote: the app's own tones, so they follow the
 *  theme, and none is the one of the mentions and the user. */
const COLORS = ["var(--success)", "var(--warning)", "var(--inline-code-fg)", "color-mix(in srgb, var(--inline-code-fg) 45%, var(--link))"];
/** How many messages are drawn at once; reaching the top brings the ones before. */
const PAGE = 120;

const headerButton = "p-1.5 rounded-[6px] text-text-400 hover:text-text-200 hover:bg-bg-200";
const bubbleButton = "rounded-[6px] p-1 text-text-400 hover:bg-bg-200 hover:text-text-100";

/** "Conexiones MCP a Rust" → "CM". */
function initials(title: string): string {
  const words = title.match(/[\p{L}\p{N}]+/gu) ?? [];
  const main = words.filter((w) => w.length > 2 || /^\p{Lu}/u.test(w));
  return (main.length ? main : words).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "?";
}

const dayOf = (at: number) => new Date(at).toDateString();

/** "Today", "Yesterday", or the date. */
function dayLabel(at: number, now: number, locale: string): string {
  const start = (n: number) => new Date(n).setHours(0, 0, 0, 0);
  const days = Math.round((start(at) - start(now)) / 86_400_000);
  const text = days > -2 ? new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(days, "day") : new Date(at).toLocaleDateString(locale, { day: "numeric", month: "long" });
  return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
}

/** The project's room: a group chat of its sessions and the user, like any messaging app's. */
export function RoomView({ workspace, onClose, onToggleMaximize, maximized }: { workspace: string | null; onClose: () => void; onToggleMaximize: () => void; maximized: boolean }) {
  const t = useTranslations().room;
  const tViews = useTranslations().views;
  const locale = getLanguage();
  const messages = useRoom(workspace);
  const team = useRoomTeam(workspace);
  const directory = useSessionDirectory();
  const [limit, setLimit] = useState(PAGE);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [allAgreed, setAllAgreed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const listRef = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  /** The list's height before older messages came in over it, to stay on the one being read. */
  const heightBefore = useRef<number | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const titles = useMemo(() => {
    const map = new Map<string, string>();
    // The name each one wrote under, then the one it has now.
    for (const m of messages) if (m.from !== ROOM_USER) map.set(m.from, m.fromTitle || m.from);
    for (const d of directory) if (d.title) map.set(d.id, d.title);
    for (const m of team) map.set(m.id, m.title);
    return map;
  }, [messages, directory, team]);
  const names = useMemo(() => [...titles].map(([id, title]) => ({ id, title })), [titles]);
  const colors = useMemo(() => {
    const map = new Map<string, string>([[ROOM_APP, "var(--text-400)"], [ROOM_USER, "var(--link)"]]);
    let n = 0;
    for (const m of messages) if (!map.has(m.from)) map.set(m.from, COLORS[n++ % COLORS.length]);
    return map;
  }, [messages]);

  const nameOf = (id: string) => (id === ROOM_USER ? t.you : titles.get(id) ?? id);
  const colorOf = (id: string) => ({ "--who": colors.get(id) ?? COLORS[0] }) as CSSProperties;
  const byId = new Map(messages.map((m) => [m.id, m]));
  const shown = messages.slice(-limit);
  const writing = writingNow(messages, new Set(team.filter((m) => m.working).map((m) => m.id)), now);
  const agreed = messages.filter((m) => m.agreement).reverse();
  const quoted = replyTo ? byId.get(replyTo) : undefined;
  const lastId = messages.at(-1)?.id;

  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && atEnd.current) el.scrollTop = el.scrollHeight;
  }, [lastId, writing.length]);
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el || heightBefore.current === null) return;
    el.scrollTop += el.scrollHeight - heightBefore.current;
    heightBefore.current = null;
  }, [limit]);
  useEffect(() => {
    if (!workspace || !lastId) return;
    const seen = () => {
      if (document.hasFocus()) markRoomSeen(workspace);
    };
    seen();
    window.addEventListener("focus", seen);
    return () => window.removeEventListener("focus", seen);
  }, [workspace, lastId]);

  const onScroll = () => {
    const el = listRef.current;
    if (!el) return;
    atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    if (el.scrollTop < 60 && limit < messages.length) {
      heightBefore.current = el.scrollHeight;
      setLimit((n) => n + PAGE);
    }
  };
  const send = async (text: string, picked: string[]) => {
    if (!workspace) return;
    atEnd.current = true;
    await postAsUser(workspace, text, replyTo ?? undefined, picked);
    setReplyTo(null);
  };
  const agree = (id: string, on: boolean) => {
    if (workspace) void setRoomAgreement(workspace, id, on).catch((e) => console.warn("[room] couldn't save the agreement:", e));
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-bg-300 px-3 py-2">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <MessagesSquare className="h-4 w-4 shrink-0 text-text-300" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-medium leading-[18px] text-text-100">{workspace ? t.roomOf.replace("{project}", workspaceName(workspace)) : t.title}</p>
            {workspace && <p className="truncate text-[12px] leading-4 text-text-400">{[...team.map((m) => m.title), t.you].join(", ")}</p>}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <button type="button" onClick={onToggleMaximize} aria-label={maximized ? tViews.showChat : tViews.diffExpandPanel} className={headerButton}>
            {maximized ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
          <button type="button" onClick={onClose} aria-label={tViews.close} className={headerButton}>
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {agreed.length > 0 && (
        <ul className="max-h-[40%] shrink-0 overflow-y-auto custom-scrollbar border-b border-bg-300 bg-bg-0 px-3 py-1">
          {(allAgreed ? agreed : agreed.slice(0, 1)).map((m, i) => (
            <li key={m.id} className="flex items-center gap-2 py-1 text-[12px] leading-[17px] text-text-300">
              <Pin className="h-3.5 w-3.5 shrink-0 text-text-400" />
              <span className={cn("min-w-0 flex-1", allAgreed ? "whitespace-pre-wrap break-words" : "truncate")}>
                <span className="sr-only">{t.agreement}: </span>
                {m.text}
              </span>
              {i === 0 && agreed.length > 1 && (
                <button type="button" onClick={() => setAllAgreed((v) => !v)} aria-expanded={allAgreed} className="shrink-0 rounded-[6px] px-1.5 tabular-nums text-text-400 hover:bg-bg-200 hover:text-text-100">
                  {allAgreed ? "−" : `+${agreed.length - 1}`}
                </button>
              )}
              <button type="button" onClick={() => agree(m.id, false)} aria-label={t.unpin} data-tooltip={t.unpin} className={bubbleButton}>
                <PinOff className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div ref={listRef} onScroll={onScroll} role="log" aria-label={t.title} className="min-h-0 flex-1 overflow-y-auto custom-scrollbar px-3 pb-3">
        {messages.length === 0 ? (
          <div className="flex h-full items-center justify-center px-8 text-center">
            <p className="max-w-[340px] text-[13px] text-text-400">{workspace ? t.empty : t.noProject}</p>
          </div>
        ) : (
          shown.map((m, i) => {
            const prev = shown[i - 1];
            const next = shown[i + 1];
            const newDay = !prev || dayOf(prev.createdAt) !== dayOf(m.createdAt);
            const first = newDay || prev.from !== m.from;
            const last = !next || next.from !== m.from || dayOf(next.createdAt) !== dayOf(m.createdAt);
            const mine = m.from === ROOM_USER;
            const answered = m.replyTo ? byId.get(m.replyTo) : undefined;
            const text = m.text.toLowerCase();
            const lead = text.includes(`@${t.everyone.toLowerCase()}`)
              ? []
              : m.to.filter((id) => id !== answered?.from && !text.includes(`@${nameOf(id).toLowerCase()}`)).map(nameOf);
            const sessions = m.to.filter((id) => id !== ROOM_USER);
            const read = sessions.length > 0 && sessions.every((id) => m.readBy.includes(id));
            return (
              <div key={m.id}>
                {newDay && (
                  <div className="flex justify-center pt-2.5">
                    <span className="rounded-[6px] bg-bg-200 px-2 py-[3px] text-[11.5px] leading-4 text-text-400">{dayLabel(m.createdAt, now, locale)}</span>
                  </div>
                )}
                <div className={cn("group/bubble flex items-end gap-2", first ? "mt-3" : "mt-[3px]", mine && "flex-row-reverse")} style={colorOf(m.from)}>
                  {!mine && <Avatar title={nameOf(m.from)} hidden={!last} />}
                  <div
                    className={cn(
                      "max-w-[76%] rounded-[8px] px-2.5 py-1.5 text-[13px] leading-[19px] text-text-100 [overflow-wrap:anywhere]",
                      mine ? "bg-[color:color-mix(in_srgb,var(--accent)_20%,var(--bg-100))]" : "bg-[color:var(--user-bubble)]",
                    )}
                  >
                    {!mine && first && <Name id={m.from} title={nameOf(m.from)} canOpen={directory.some((d) => d.id === m.from)} />}
                    {answered && (
                      <div className="mb-[5px] mt-[3px] rounded-[4px] border-l-[3px] border-[color:var(--who)] bg-[color:color-mix(in_srgb,var(--who)_9%,transparent)] px-2 py-1 text-[12px] leading-[17px] text-text-300" style={colorOf(answered.from)}>
                        <span className="block truncate font-medium text-[color:var(--who)]">{nameOf(answered.from)}</span>
                        <span className="line-clamp-2">{answered.text}</span>
                      </div>
                    )}
                    <span className="whitespace-pre-wrap">
                      <RoomText text={m.text} names={names} lead={lead} everyone={t.everyone} />
                    </span>
                    <span className="float-right -mb-0.5 ml-3 mt-1 inline-flex items-center gap-[3px] text-[11px] leading-4 text-text-400">
                      {m.agreement && <Pin className="h-3 w-3" aria-label={t.agreement} />}
                      {new Date(m.createdAt).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}
                      {mine && (read ? <CheckCheck className="h-3.5 w-3.5 text-[color:var(--link)]" aria-label={t.readAll} /> : <Check className="h-3.5 w-3.5" aria-label={t.delivered} />)}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center self-center opacity-0 transition-opacity focus-within:opacity-100 group-hover/bubble:opacity-100">
                    {m.from !== ROOM_APP && (
                      <button type="button" onClick={() => setReplyTo(m.id)} aria-label={t.reply} className={bubbleButton}>
                        <Reply className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button type="button" onClick={() => agree(m.id, !m.agreement)} aria-label={m.agreement ? t.unpin : t.pin} data-tooltip={m.agreement ? t.unpin : t.pin} className={bubbleButton}>
                      {m.agreement ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
        {writing.map((id) => (
          <div key={id} className="mt-3 flex items-end gap-2" style={colorOf(id)}>
            <Avatar title={nameOf(id)} />
            <div className="rounded-[8px] bg-[color:var(--user-bubble)] px-2.5 py-1.5 text-[13px] leading-[19px]">
              <Name id={id} title={nameOf(id)} canOpen />
              <span role="img" aria-label={t.writing.replace("{name}", nameOf(id))} className="flex gap-1 px-0.5 py-[5px]">
                {[0, 150, 300].map((delay) => (
                  <span key={delay} className="h-1.5 w-1.5 animate-pulse rounded-full bg-text-400" style={{ animationDelay: `${delay}ms` }} />
                ))}
              </span>
            </div>
          </div>
        ))}
      </div>

      {workspace && (
        <RoomComposer
          roomId={workspace}
          team={team}
          directory={directory}
          replyingTo={quoted ? { name: nameOf(quoted.from), text: quoted.text } : null}
          onCancelReply={() => setReplyTo(null)}
          onSend={send}
        />
      )}
    </div>
  );
}

/** A circle with the session's initials, in its colour; `hidden` keeps its place under the same
 *  sender's earlier messages. */
function Avatar({ title, hidden = false }: { title: string; hidden?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[color:color-mix(in_srgb,var(--who)_16%,transparent)] text-[11px] font-semibold text-[color:var(--who)]",
        hidden && "invisible",
      )}
    >
      {initials(title)}
    </span>
  );
}

/** Who wrote: a click opens that session. */
function Name({ id, title, canOpen }: { id: string; title: string; canOpen: boolean }) {
  return (
    <button
      type="button"
      disabled={!canOpen}
      onClick={() => openSession(id)}
      className="block max-w-full truncate text-left text-[12.5px] font-medium leading-[18px] text-[color:var(--who)] enabled:hover:underline"
    >
      {title}
    </button>
  );
}
