import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, Sparkles } from "lucide-react";
import { useLanguageSetting, useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { TimelineComment } from "@/lib/video/timelineSchema";
import { formatTimecode } from "../timecode";

export interface CommentPinProps {
  comment: TimelineComment;
  fps: number;
  zoom: number;
  selected: boolean;
  onContextMenu(e: React.MouseEvent, comment: TimelineComment): void;
  onAsk(comment: TimelineComment, x: number, y: number): void;
  onResolve(comment: TimelineComment): void;
  onReopen(comment: TimelineComment): void;
  onEdit(comment: TimelineComment, x: number, y: number): void;
}

/** "hace 2 min" in the app's language, for the comment's card. */
function ago(ms: number, locale: string | undefined): string {
  const seconds = Math.max(0, Math.round((Date.now() - ms) / 1000));
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" });
  if (seconds < 60) return rtf.format(-seconds, "second");
  if (seconds < 3600) return rtf.format(-Math.round(seconds / 60), "minute");
  if (seconds < 86400) return rtf.format(-Math.round(seconds / 3600), "hour");
  return rtf.format(-Math.round(seconds / 86400), "day");
}

export function TimelineCommentPin({ comment, fps, zoom, selected, onContextMenu, onAsk, onResolve, onReopen, onEdit }: CommentPinProps) {
  const t = useTranslations().videoTimeline;
  const locale = useLanguageSetting();
  const pinRef = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const resolved = !!comment.resolution;
  const show = () => {
    window.clearTimeout(timer.current);
    const r = pinRef.current?.getBoundingClientRect();
    if (r) setAt({ x: r.left + r.width / 2, y: r.top });
  };
  // A short delay lets the pointer travel from the pin to the card without closing it.
  const hide = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setAt(null), 150);
  };
  const color = resolved ? "var(--bg-300)" : "var(--warning)";
  const author = comment.author === "agent" ? t.commentByNyxs : t.commentByYou;
  const who = comment.resolution?.by === "agent" ? t.commentByNyxs : t.commentByYou;
  // The card is as wide as its buttons on one line (at least 320 px): placed with its real width.
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardW, setCardW] = useState(320);
  useLayoutEffect(() => {
    if (at && cardRef.current) setCardW(cardRef.current.offsetWidth);
  }, [at, resolved, t]);
  const left = Math.max(8, Math.min((at?.x ?? 0) - cardW / 2, window.innerWidth - cardW - 8));

  return (
    <>
      <div
        ref={pinRef}
        role="button"
        tabIndex={-1}
        aria-label={`#${comment.number} ${t.comment}: ${comment.note}`}
        className={cn("absolute bottom-[3px] z-[12] h-4 w-[18px] cursor-pointer rounded-[5px] text-center text-[10px] font-semibold leading-4", selected && "ring-1 ring-text-100")}
        style={{ left: comment.frame * zoom - 8, background: color, color: resolved ? "var(--text-300)" : "var(--bg-0)" }}
        onPointerDown={(e) => e.stopPropagation()}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        onClick={(e) => {
          e.stopPropagation();
          show();
        }}
        onContextMenu={(e) => onContextMenu(e, comment)}
      >
        {resolved ? "✓" : comment.number}
        <span className="absolute -bottom-[3px] left-[5px] h-1.5 w-1.5 rotate-45 rounded-[1px]" style={{ background: color }} />
      </div>
      {at && (
        <div
          ref={cardRef}
          className="fixed z-[91] w-max min-w-[320px] max-w-[min(480px,calc(100vw-16px))]"
          style={{ left, top: Math.max(8, at.y - 8), transform: "translateY(-100%)" }}
          onMouseEnter={() => window.clearTimeout(timer.current)}
          onMouseLeave={hide}
          data-webview-hole
        >
          <div className="rounded-[8px] border border-bg-300 bg-bg-100 p-3 shadow-2xl">
            <div className="flex items-center justify-between gap-2 text-[12px] text-text-400">
              <span>
                {t.comment} #{comment.number}
              </span>
              <span className="shrink-0 font-mono text-[11px]">{formatTimecode(comment.frame, fps)}</span>
            </div>
            <p className="mt-1.5 text-[13px] leading-snug text-text-100">«{comment.note}»</p>
            <p className="mt-1 text-[11.5px] text-text-400">
              {author} · {ago(comment.createdAt, locale)}
            </p>
            {resolved && (
              <p className="mt-1.5 flex items-start gap-1.5 text-[11.5px] text-text-300">
                <Check className="mt-px h-3.5 w-3.5 shrink-0 text-[color:var(--success)]" aria-hidden />
                <span className="min-w-0 break-words">
                  {t.commentResolvedBy.replace("{who}", who)}
                  {comment.resolution?.what ? `: «${comment.resolution.what}»` : ""}
                </span>
              </p>
            )}
            <div className="mx-[-12px] my-2.5 h-px bg-bg-300" />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setAt(null);
                  onAsk(comment, at.x, at.y);
                }}
                className="flex h-[26px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[6px] border border-bg-300 bg-bg-200 px-2 text-[12.5px] text-text-200 hover:bg-bg-300"
              >
                <Sparkles className="h-3.5 w-3.5 text-text-400" aria-hidden />
                {t.commentAsk}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAt(null);
                  onEdit(comment, at.x, at.y);
                }}
                className="h-[26px] shrink-0 whitespace-nowrap rounded-[6px] px-2 text-[12.5px] text-text-300 hover:bg-bg-200 hover:text-text-100"
              >
                {t.commentEdit}
              </button>
              {resolved ? (
                <button type="button" onClick={() => onReopen(comment)} className="ml-auto h-[26px] shrink-0 whitespace-nowrap rounded-[6px] px-2 text-[12.5px] text-text-300 hover:bg-bg-200 hover:text-text-100">
                  {t.commentReopen}
                </button>
              ) : (
                <button type="button" onClick={() => onResolve(comment)} className="ml-auto h-[26px] shrink-0 whitespace-nowrap rounded-[6px] px-2 text-[12.5px] text-text-300 hover:bg-bg-200 hover:text-text-100">
                  {t.commentResolve}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
