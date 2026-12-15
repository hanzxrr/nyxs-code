import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ensureMicPermission, transcribeBlob, VoiceRecorder } from "@/lib/transcribe";
import { ArrowUp, AtSign, ChevronLeft, ChevronUp, Ellipsis, Mic, Move, ListFilter, MessageCircle, Plus, RotateCcw, Send, SmilePlus, Trash2, X } from "@/components/artifacts/design/claudeIcons";
import { Check, ChevronDown, ChevronRight } from "@/components/artifacts/design/claudeIconsBasic";
import { getLanguage } from "@/lib/i18n";
import { relativeTime, useMinuteClock } from "@/lib/time";
import { cn } from "@/lib/utils";
import type { AreaInfo } from "@/lib/artifacts/design/boardBridge";
import type { Box } from "@/lib/artifacts/design/geometry";
import type { DesignComment, DesignDoc } from "@/lib/artifacts/design/model";
import { commentPoint, commentTooLong, patchComment, removeComment, removeReply, replyToComment, toggleReaction } from "@/lib/artifacts/design/ops";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import type { View } from "@/lib/artifacts/design/viewport";
import { editDesign } from "@/lib/artifacts/design/designStore";
import { CascadeMenu, MenuItem, MenuSeparator, type MenuAnchor } from "../CascadeMenu";

/** A comment being written: where it goes and what it's on. */
export interface CommentDraft {
  x: number;
  y: number;
  area?: Box;
  boardId?: string;
  label: string;
  elements: AreaInfo["elements"];
  anchor: string;
  clientX: number;
  clientY: number;
}

/** The comments' pins on the canvas: a drop with the author inside, no number. */
/** The pins of a page's comments: resolved ones faded, the open thread marked, and a
 *  pulse while Nyxs works on one sent to it. */
export function CommentPins({ comments, doc, view, size, selected, onOpen, onMove, onJump, t }: { comments: DesignComment[]; doc: DesignDoc; view: View; /** The canvas's size on screen: pins past it gather at its edges. */ size?: { w: number; h: number }; selected?: string | null; onOpen: (c: DesignComment) => void; /** A pin dragged to a canvas point. */ onMove?: (c: DesignComment, x: number, y: number) => void; /** An edge stack pressed: go to its nearest comment. */ onJump?: (c: DesignComment) => void; t: Record<string, string> }) {
  // A pin follows the pointer once it's dragged past 4 px; the click that ends a drag doesn't open it.
  const [drag, setDrag] = useState<{ id: string; sx: number; sy: number; dx: number; dy: number; moved: boolean } | null>(null);
  const draggedRef = useRef(false);
  // Edge stacks: the threads off screen, one button per side with how many there are.
  const sides: Record<"left" | "right" | "above" | "below", { c: DesignComment; d: number }[]> = { left: [], right: [], above: [], below: [] };
  const sideOf = (x: number, y: number) => (!size || !size.w ? null : x < 0 ? "left" : x > size.w ? "right" : y < 0 ? "above" : y > size.h ? "below" : null);
  for (const c of comments) {
    const at = commentPoint(doc, c);
    const x = at.x * view.zoom + view.x;
    const y = at.y * view.zoom + view.y;
    const side = sideOf(x, y);
    if (side && size) sides[side].push({ c, d: Math.hypot(x - size.w / 2, y - size.h / 2) });
  }
  const stackPos: Record<string, CSSProperties> = { left: { left: 8, top: "50%" }, right: { right: 8, top: "50%" }, above: { top: 8, left: "50%" }, below: { bottom: 64, left: "50%" } };
  const stackArrow = { left: ChevronLeft, right: ChevronRight, above: ChevronUp, below: ChevronDown };
  return (
    <>
      {(Object.keys(sides) as (keyof typeof sides)[]).map((side) => {
        const list = sides[side];
        if (!list.length) return null;
        const Arrow = stackArrow[side];
        const nearest = list.reduce((a, b) => (b.d < a.d ? b : a)).c;
        const vertical = side === "left" || side === "right";
        return (
          <button
            key={side}
            type="button"
            aria-label={t.edgeStack.replace("{count}", String(list.length)).replace("{side}", t[`side_${side}`])}
            data-tooltip={t.moreComments}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => onJump?.(nearest)}
            className={cn("pointer-events-auto absolute z-10 flex items-center gap-1 rounded-[6px] border border-bg-300 bg-bg-100 px-2 py-1 text-[12px] text-text-100 shadow-md hover:bg-bg-200", vertical ? "-translate-y-1/2 flex-col" : "-translate-x-1/2")}
            style={stackPos[side]}
          >
            <Arrow className="h-3.5 w-3.5 text-text-300" />
            <span className="tabular-nums">{list.length > 99 ? "99+" : list.length}</span>
          </button>
        );
      })}
      {comments.map((c) => {
        const at = commentPoint(doc, c);
        if (sideOf(at.x * view.zoom + view.x, at.y * view.zoom + view.y) && drag?.id !== c.id) return null;
        const live = drag?.id === c.id && drag.moved ? drag : null;
        const x = at.x * view.zoom + view.x + (live?.dx ?? 0);
        const y = at.y * view.zoom + view.y + (live?.dy ?? 0);
        return (
          <button
            key={c.id}
            type="button"
            aria-label={`${c.author === "agent" ? t.commentFromNyxs : t.commentFromYou}${c.resolved ? t.commaResolved : ""}${working(c) ? t.commaNyxsWorking : ""}`}
            aria-pressed={selected === c.id}
            data-tooltip={c.text.slice(0, 80)}
            onPointerDown={(e) => {
              e.stopPropagation();
              if (!onMove || e.button !== 0) return;
              e.currentTarget.setPointerCapture?.(e.pointerId);
              setDrag({ id: c.id, sx: e.clientX, sy: e.clientY, dx: 0, dy: 0, moved: false });
            }}
            onPointerMove={(e) => {
              if (!drag || drag.id !== c.id) return;
              const dx = e.clientX - drag.sx;
              const dy = e.clientY - drag.sy;
              if (!drag.moved && Math.hypot(dx, dy) < 4) return;
              setDrag({ ...drag, dx, dy, moved: true });
            }}
            onPointerUp={() => {
              const d = drag;
              setDrag(null);
              if (!d?.moved || d.id !== c.id) return;
              draggedRef.current = true;
              onMove?.(c, at.x + d.dx / view.zoom, at.y + d.dy / view.zoom);
            }}
            onPointerCancel={() => setDrag(null)}
            onClick={() => {
              if (draggedRef.current) {
                draggedRef.current = false;
                return;
              }
              onOpen(c);
            }}
            className={cn(
              "pointer-events-auto absolute flex h-7 w-7 -translate-y-full items-center justify-center rounded-full rounded-bl-none text-[11px] font-medium shadow-md",
              c.sent ? "bg-[#2a78d6] text-white" : "border border-bg-300 bg-bg-100 text-text-100",
              c.resolved && "opacity-60",
              selected === c.id && "ring-2 ring-[#2a78d6] ring-offset-2 ring-offset-bg-100",
              onMove && "cursor-grab",
              live && "cursor-grabbing",
            )}
            style={{ left: x, top: y }}
          >
            {c.author === "agent" ? "N" : <MessageCircle className="h-3.5 w-3.5" />}
            {working(c) && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 animate-pulse rounded-full border-2 border-bg-100 bg-[#d97757]" />}
          </button>
        );
      })}
    </>
  );
}

/** The box a comment is written in, at its spot: what it's on, the text, and Send
 *  (to keep it) or Send to Nyxs (to have the change made). */
export function CommentComposer({ draft, view, onCancel, onPost, t }: { draft: CommentDraft; view: View; onCancel: () => void; onPost: (text: string, toNyxs: boolean) => void; t: Record<string, string> }) {
  const [text, setText] = useState("");
  const [toNyxs, setToNyxs] = useState(true);
  // The box moves: dragged by its top line, or moved with the arrow keys.
  const [moved, setMoved] = useState({ dx: 0, dy: 0 });
  const grab = useRef<{ x: number; y: number; dx: number; dy: number } | null>(null);
  // Dictating a comment: a recording, transcribed into the box when it stops.
  const [recording, setRecording] = useState<"off" | "on" | "busy">("off");
  const recorder = useRef<VoiceRecorder | null>(null);
  // A box closed while recording lets the microphone go.
  useEffect(() => () => recorder.current?.cancel(), []);
  const dictate = async () => {
    if (recording === "busy") return;
    if (recording === "on") {
      setRecording("busy");
      try {
        const said = (await transcribeBlob(await recorder.current!.stop())).trim();
        if (said) setText((cur) => `${cur}${cur && !/\s$/.test(cur) ? " " : ""}${said}`);
      } catch {
        // Nothing was heard or the service failed: the box keeps what was typed.
      }
      recorder.current = null;
      setRecording("off");
      return;
    }
    if (!(await ensureMicPermission())) return;
    const r = new VoiceRecorder();
    try {
      await r.start();
      recorder.current = r;
      setRecording("on");
    } catch {
      setRecording("off");
    }
  };
  const x = draft.x * view.zoom + view.x + 12 + moved.dx;
  const y = draft.y * view.zoom + view.y + moved.dy;
  // "@" at the start of a word offers @Nyxs: picking it
  // sends the comment to Nyxs.
  const mentioning = /(^|\s)@\w*$/.test(text) && !/@Nyxs\s*$/i.test(text);
  const mention = () => {
    setText((cur) => `${cur.replace(/@\w*$/, "")}${/(^|\s)$/.test(cur.replace(/@\w*$/, "")) ? "" : " "}@Nyxs `);
    setToNyxs(true);
  };
  return (
    <div
      role="dialog"
      aria-label={t.addComment}
      onPointerDown={(e) => e.stopPropagation()}
      className="absolute z-40 w-[320px] rounded-[8px] border border-bg-300 bg-bg-100 p-2.5 shadow-2xl"
      style={{ left: Math.max(8, x), top: Math.max(56, y) }}
    >
      <div className="mb-1.5 flex items-center gap-1">
        <p className="min-w-0 flex-1 truncate text-[12px] text-text-400" title={draft.label}>
          {draft.label}
        </p>
        <button
          type="button"
          aria-label={t.moveCommentBox}
          data-tooltip={t.moveCommentBox}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture?.(e.pointerId);
            grab.current = { x: e.clientX, y: e.clientY, dx: moved.dx, dy: moved.dy };
          }}
          onPointerMove={(e) => {
            const g = grab.current;
            if (g) setMoved({ dx: g.dx + e.clientX - g.x, dy: g.dy + e.clientY - g.y });
          }}
          onPointerUp={() => (grab.current = null)}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 40 : 10;
            const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
            if (!d) return;
            e.preventDefault();
            e.stopPropagation();
            setMoved((m) => ({ dx: m.dx + d[0], dy: m.dy + d[1] }));
          }}
          className="flex h-6 w-6 shrink-0 cursor-move items-center justify-center rounded-[5px] text-text-400 hover:bg-bg-200 hover:text-text-100"
        >
          <Move className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="relative">
        <textarea
          autoFocus
          value={text}
          placeholder={t.addCommentPlaceholder}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") onCancel();
            if (mentioning && (e.key === "Enter" || e.key === "Tab")) {
              e.preventDefault();
              mention();
              return;
            }
            if (e.key === "Enter" && !e.shiftKey && text.trim()) {
              e.preventDefault();
              onPost(text.trim(), toNyxs || /@Nyxs\b/i.test(text));
            }
          }}
          rows={3}
          className="w-full resize-none rounded-[6px] border border-bg-300 bg-bg-0 p-2 text-[13px] text-text-100 outline-none placeholder:text-text-400 focus:border-accent"
        />
        {mentioning && (
          <div role="listbox" aria-label={t.mention} className="absolute left-2 top-full z-10 mt-1 rounded-[6px] border border-bg-300 bg-bg-100 p-1 shadow-lg">
            <button type="button" role="option" aria-selected onMouseDown={(e) => e.preventDefault()} onClick={mention} className="flex items-center gap-2 rounded-[5px] bg-bg-200 px-2 py-1 text-[12px] text-text-100">
              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[#2a78d6] text-[9px] font-medium text-white">N</span>
              Nyxs
            </button>
          </div>
        )}
      </div>
      <div className="mt-2 flex items-center gap-2">
        <button type="button" aria-label={t.mention} data-tooltip={t.mention} onClick={mention} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-text-300 hover:bg-bg-200 hover:text-text-100">
          <AtSign className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label={recording === "on" ? t.stopDictating : t.dictateComment}
          aria-pressed={recording === "on"}
          data-tooltip={recording === "on" ? t.stopDictating : t.dictateComment}
          disabled={recording === "busy"}
          onClick={() => void dictate()}
          className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] hover:bg-bg-200 disabled:opacity-50", recording === "on" ? "text-[#d97757]" : "text-text-300 hover:text-text-100")}
        >
          <Mic className={cn("h-4 w-4", recording !== "off" && "animate-pulse")} />
        </button>
        <button type="button" role="checkbox" aria-checked={toNyxs} onClick={() => setToNyxs(!toNyxs)} className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[6px] px-1.5 py-1 text-[12px] text-text-200 hover:bg-bg-200">
          <span className={cn("flex h-3.5 w-3.5 items-center justify-center rounded-[3px] border", toNyxs ? "border-accent bg-accent text-white" : "border-text-500")}>{toNyxs && <Check className="h-3 w-3" strokeWidth={3} />}</span>
          {t.sendToNyxs}
        </button>
        {!toNyxs && <span className="min-w-0 truncate text-[11px] text-text-400" title={t.notGoingToNyxs}>{t.notGoingToNyxs}</span>}
        <button type="button" onClick={onCancel} aria-label={t.cancel} className="ml-auto flex h-7 w-7 items-center justify-center rounded-[6px] text-text-300 hover:bg-bg-200">
          <X className="h-4 w-4" />
        </button>
        <button type="button" disabled={!text.trim()} onClick={() => onPost(text.trim(), toNyxs || /@Nyxs\b/i.test(text))} aria-label={t.send} className="flex h-7 w-7 items-center justify-center rounded-[6px] bg-text-100 text-bg-0 disabled:opacity-40">
          <ArrowUp className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

const REACTIONS = ["👍", "❤️", "🎉", "👀", "✅"];

/** Sent to Nyxs and not answered or resolved yet: Nyxs is on it. */
const working = (c: DesignComment) => !!c.sent && !c.resolved && !c.replies.some((r) => r.author === "agent");

type Filter = { scope: "page" | "all"; resolved: boolean };

/** All the comments in a panel: filtered to this page or every page, resolved ones
 *  shown or not; each can be answered, resolved, reopened, deleted or sent to Nyxs. */
export function CommentsPanel({
  doc,
  pageId,
  focusId,
  onSelect,
  onSend,
  onSendAll,
  onToast,
  onCopyLink,
  onAddComment,
  t,
}: {
  doc: DesignDoc;
  pageId: string;
  onToast: (text: string) => void;
  onCopyLink: (c: DesignComment) => void;
  /** Starts a new comment (the Comment tool). */
  onAddComment: () => void;
  /** The thread opened from its pin: shown and marked. */
  focusId?: string | null;
  onSelect: (c: DesignComment) => void;
  /** Sends a thread to Nyxs, with the reply just written when there is one. */
  onSend: (c: DesignComment, reply?: string) => void;
  /** Sends every thread not sent yet, as one request. */
  onSendAll: (list: DesignComment[]) => void;
  t: Record<string, string>;
}) {
  const [filter, setFilter] = useState<Filter>({ scope: "page", resolved: false });
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  const [rowMenu, setRowMenu] = useState<{ id: string; anchor: MenuAnchor } | null>(null);
  const [reply, setReply] = useState<Record<string, string>>({});
  const [openReplies, setOpenReplies] = useState<Set<string>>(() => new Set());
  const [reactMenu, setReactMenu] = useState<{ id: string; anchor: MenuAnchor } | null>(null);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  // Deleting asks first: a whole thread, or one reply of it.
  const [confirm, setConfirm] = useState<{ id: string; reply?: string } | null>(null);
  const resolvedCount = doc.comments.filter((c) => c.resolved && (filter.scope === "all" || c.pageId === pageId)).length;
  const now = useMinuteClock();
  const locale = getLanguage();
  const shown = doc.comments.filter((c) => (filter.scope === "all" || c.pageId === pageId) && (filter.resolved || !c.resolved));
  const open = doc.comments.filter((c) => !c.resolved).length;
  const allResolved = doc.comments.length > 0 && open === 0;
  const unsent = doc.comments.filter((x) => !x.resolved && !x.sent);
  const sendReply = (c: DesignComment, toNyxs: boolean) => {
    const v = (reply[c.id] ?? "").trim();
    if (!v && !toNyxs) return;
    if (commentTooLong(v)) return onToast(t.commentTooLong);
    if (v) {
      editDesign((d) => replyToComment(d, c.id, v));
      if (!toNyxs) onToast(t.replyPosted);
    }
    setReply((r) => ({ ...r, [c.id]: "" }));
    if (toNyxs) onSend(c, v || undefined);
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-1 px-3 py-2">
        <p className="min-w-0 flex-1 truncate text-[12px] text-text-300">{filter.scope === "all" ? t.allComments : t.thisPage} · {(open === 1 ? t.openCommentsOne : t.openComments).replace("{count}", String(open))}</p>
        <button type="button" aria-label={t.addComment} data-tooltip={t.addComment} onClick={onAddComment} className="flex h-7 w-7 items-center justify-center rounded-[6px] text-text-300 hover:bg-bg-200 hover:text-text-100">
          <Plus className="h-4 w-4" />
        </button>
        <button type="button" data-menu-trigger aria-label={t.filterComments} data-tooltip={t.filterComments} onClick={(e) => setMenu(menu ? null : { rect: e.currentTarget.getBoundingClientRect(), align: "end" })} className="flex h-7 w-7 items-center justify-center rounded-[6px] text-text-300 hover:bg-bg-200 hover:text-text-100">
          <ListFilter className="h-4 w-4" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar px-2 pb-3" data-design-scroll>
        {!shown.length && (
          <p className="px-4 pt-10 text-center text-[12px] text-text-400">{!doc.comments.length ? t.noCommentsYet : allResolved && !filter.resolved ? t.noOpenComments : filter.scope === "page" ? t.noCommentsOnPage : t.noCommentsToShow}</p>
        )}
        {!filter.resolved && resolvedCount > 0 && (
          <button type="button" onClick={() => setFilter((f) => ({ ...f, resolved: true }))} className="mx-auto mb-2 mt-2 block text-[12px] text-text-300 underline-offset-2 hover:text-text-100 hover:underline">
            {t.showNResolved.replace("{count}", String(resolvedCount))}
          </button>
        )}
        {shown.map((c) => (
          <div
            key={c.id}
            ref={c.id === focusId ? (n) => n?.scrollIntoView({ block: "nearest" }) : undefined}
            className={cn("group/c mb-1.5 rounded-[8px] border p-2.5", c.id === focusId ? "border-[#2a78d6]" : "border-bg-300", c.resolved && "opacity-60")}
          >
            <div className="flex items-start gap-2">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full rounded-bl-none bg-[#2a78d6] text-[10px] text-white">
                <MessageCircle className="h-3 w-3" />
              </span>
              <button type="button" onClick={() => onSelect(c)} className="min-w-0 flex-1 text-left">
                <p className="truncate text-[11px] text-text-400">
                  {c.label} · {relativeTime(c.at, locale, now)}
                </p>
                {editing?.id !== c.id && (
                  <p className="whitespace-pre-wrap text-[13px] text-text-100">
                    {c.text}
                    {c.edited && <span className="ml-1 text-[11px] text-text-400">({t.edited})</span>}
                  </p>
                )}
              </button>
              <button
                type="button"
                aria-label={c.resolved ? t.reopen : t.resolve}
                data-tooltip={c.resolved ? t.reopen : t.resolve}
                onClick={() => {
                  editDesign((d) => patchComment(d, c.id, { resolved: !c.resolved }));
                  if (c.resolved) onToast(t.threadReopened);
                }}
                className="flex h-6 w-6 items-center justify-center rounded-[5px] text-text-400 hover:bg-bg-200 hover:text-text-100"
              >
                {c.resolved ? <RotateCcw className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" />}
              </button>
              <button type="button" data-menu-trigger aria-label={t.commentActions} onClick={(e) => setRowMenu({ id: c.id, anchor: { rect: e.currentTarget.getBoundingClientRect(), align: "end" } })} className="flex h-6 w-6 items-center justify-center rounded-[5px] text-text-400 hover:bg-bg-200 hover:text-text-100">
                <Ellipsis className="h-3.5 w-3.5" />
              </button>
            </div>
            {editing?.id === c.id && (
              <div className="mt-1.5">
                <textarea
                  autoFocus
                  value={editing.text}
                  aria-label={t.editComment}
                  onChange={(e) => setEditing({ id: c.id, text: e.target.value })}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Escape") setEditing(null);
                    if (e.key === "Enter" && !e.shiftKey && editing.text.trim()) {
                      e.preventDefault();
                      if (commentTooLong(editing.text.trim())) return onToast(t.commentTooLong);
                      editDesign((d) => patchComment(d, c.id, { text: editing.text.trim(), edited: true }));
                      setEditing(null);
                    }
                  }}
                  className="min-h-[56px] w-full resize-none rounded-[6px] border border-bg-300 bg-bg-0 px-2 py-1.5 text-[13px] text-text-100 outline-none focus:border-accent"
                />
                <div className="mt-1 flex justify-end gap-1">
                  <button type="button" onClick={() => setEditing(null)} className="h-7 rounded-[6px] px-2 text-[12px] text-text-300 hover:bg-bg-200">
                    {t.cancel}
                  </button>
                  <button
                    type="button"
                    disabled={!editing.text.trim()}
                    onClick={() => {
                      if (commentTooLong(editing.text.trim())) return onToast(t.commentTooLong);
                      editDesign((d) => patchComment(d, c.id, { text: editing.text.trim(), edited: true }));
                      setEditing(null);
                    }}
                    className="h-7 rounded-[6px] bg-text-100 px-2 text-[12px] text-bg-0 hover:opacity-90 disabled:opacity-40"
                  >
                    {t.save}
                  </button>
                </div>
              </div>
            )}
            {c.author === "user" && !c.resolved && (working(c) || !c.sent) && (
              <p className="mt-1 flex items-center gap-1.5 text-[11px] text-text-400">
                <span className={cn("h-1.5 w-1.5 rounded-full", working(c) ? "animate-pulse bg-[#d97757]" : "bg-text-500")} />
                {working(c) ? t.nyxsIsWorking : t.notSentToNyxs}
              </p>
            )}
            {/* Long threads fold their earlier replies behind "Show N replies". */}
            {c.replies.length > 2 && !openReplies.has(c.id) && (
              <button type="button" onClick={() => setOpenReplies((s) => new Set(s).add(c.id))} className="mt-1.5 text-[12px] text-text-300 hover:text-text-100">
                {c.replies.length - 1 === 1 ? t.showOneReply : t.showReplies.replace("{count}", String(c.replies.length - 1))}
              </button>
            )}
            {(c.replies.length > 2 && !openReplies.has(c.id) ? c.replies.slice(-1) : c.replies).map((r) => (
              <div key={r.id} className="group/r mt-1.5 flex items-start gap-1 border-l-2 border-bg-300 pl-2">
                <p className="min-w-0 flex-1 text-[12px] text-text-200">
                  {r.author === "agent" && <span className="mr-1 font-medium text-text-100">Nyxs</span>}
                  {r.text}
                </p>
                <button type="button" aria-label={t.deleteComment} data-tooltip={t.deleteComment} onClick={() => setConfirm({ id: c.id, reply: r.id })} className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] text-text-400 opacity-0 hover:bg-bg-200 hover:text-text-100 group-hover/r:opacity-100">
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              {(c.reactions ?? []).map((e) => (
                <button key={e} type="button" aria-label={t.reactionCount.replace("{emoji}", e)} onClick={() => editDesign((d) => toggleReaction(d, c.id, e))} className="flex h-6 items-center gap-1 rounded-[6px] border border-accent/40 bg-accent/10 px-1.5 text-[12px]">
                  {e} <span className="text-[11px] text-text-300">1</span>
                </button>
              ))}
              <button
                type="button"
                data-menu-trigger
                aria-label={t.addReaction}
                data-tooltip={t.addReaction}
                onClick={(e) => setReactMenu({ id: c.id, anchor: { rect: e.currentTarget.getBoundingClientRect(), align: "start" } })}
                className="flex h-6 w-6 items-center justify-center rounded-[6px] text-text-400 opacity-0 hover:bg-bg-200 hover:text-text-100 group-hover/c:opacity-100"
              >
                <SmilePlus className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-2 flex items-center gap-1">
              <input
                value={reply[c.id] ?? ""}
                placeholder={c.resolved ? t.replyToReopen : t.reply}
                onChange={(e) => setReply((r) => ({ ...r, [c.id]: e.target.value }))}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  // A reply that mentions @Nyxs goes to Nyxs too, as the comment box.
                  if (e.key === "Enter") sendReply(c, /@nyxs\b/i.test(reply[c.id] ?? ""));
                }}
                className="h-7 min-w-0 flex-1 rounded-[6px] border border-bg-300 bg-bg-0 px-2 text-[12px] text-text-100 outline-none placeholder:text-text-400 focus:border-accent"
              />
              <button type="button" aria-label={t.sendToNyxs} data-tooltip={t.sendToNyxs} onClick={() => sendReply(c, true)} className="flex h-7 w-7 items-center justify-center rounded-[6px] text-text-300 hover:bg-bg-200 hover:text-text-100">
                <Send className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ))}
        {unsent.length > 1 && (
          <button
            type="button"
            onClick={() => onSendAll(unsent)}
            className="mt-1 h-8 w-full rounded-[6px] border border-bg-300 text-[12px] text-text-100 hover:bg-bg-200"
          >
            {t.sendAllToNyxs.replace("{count}", String(unsent.length))}
          </button>
        )}
      </div>
      {menu && (
        <CascadeMenu anchor={menu} width={220} onClose={() => setMenu(null)} label={t.filterComments}>
          <MenuItem label={t.thisPage} checked={filter.scope === "page"} onSelect={() => setFilter((f) => ({ ...f, scope: "page" }))} />
          <MenuItem label={t.allPages} checked={filter.scope === "all"} onSelect={() => setFilter((f) => ({ ...f, scope: "all" }))} />
          <MenuSeparator />
          <MenuItem label={t.showResolved} check="box" checked={filter.resolved} keepOpen onSelect={() => setFilter((f) => ({ ...f, resolved: !f.resolved }))} />
        </CascadeMenu>
      )}
      {reactMenu && (
        <CascadeMenu anchor={reactMenu.anchor} width={196} onClose={() => setReactMenu(null)} label={t.addReaction}>
          <div className="flex gap-0.5">
            {REACTIONS.map((e) => (
              <button
                key={e}
                type="button"
                aria-label={t.reactWith.replace("{emoji}", e)}
                onClick={() => {
                  editDesign((d) => toggleReaction(d, reactMenu.id, e));
                  setReactMenu(null);
                }}
                className="flex h-8 w-8 items-center justify-center rounded-[6px] text-[16px] hover:bg-bg-200"
              >
                {e}
              </button>
            ))}
          </div>
        </CascadeMenu>
      )}
      {rowMenu && (
        <CascadeMenu anchor={rowMenu.anchor} width={200} onClose={() => setRowMenu(null)} label={t.commentActions}>
          <MenuItem
            label={t.editComment}
            onSelect={() => {
              const c = doc.comments.find((x) => x.id === rowMenu.id);
              if (c) setEditing({ id: c.id, text: c.text });
            }}
          />
          <MenuItem
            label={t.copyText}
            onSelect={() => {
              const c = doc.comments.find((x) => x.id === rowMenu.id);
              if (c) void navigator.clipboard?.writeText(c.text).catch(() => {});
            }}
          />
          <MenuItem
            label={t.copyLink}
            onSelect={() => {
              const c = doc.comments.find((x) => x.id === rowMenu.id);
              if (c) onCopyLink(c);
            }}
          />
          <MenuSeparator />
          <MenuItem icon={Trash2} label={t.deleteThread} danger onSelect={() => setConfirm({ id: rowMenu.id })} />
        </CascadeMenu>
      )}
      {confirm && (
        <ConfirmDialog
          title={confirm.reply ? t.deleteCommentTitle : t.deleteThreadTitle}
          message={confirm.reply ? t.deleteCommentMessage : t.deleteThreadMessage}
          confirmLabel={t.delete}
          cancelLabel={t.cancel}
          danger
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            if (confirm.reply) editDesign((d) => removeReply(d, confirm.id, confirm.reply!));
            else {
              editDesign((d) => removeComment(d, confirm.id));
              onToast(t.threadDeleted);
            }
            setConfirm(null);
          }}
        />
      )}
    </div>
  );
}
