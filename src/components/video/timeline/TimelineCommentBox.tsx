import { useLayoutEffect, useRef, useState } from "react";
import { MessageSquare } from "lucide-react";
import { useTranslations } from "@/lib/i18n";
import { formatTimecode } from "../timecode";

/** Writes or edits one timeline note, where the user right-clicked. Enter saves, Esc cancels. */
export function TimelineCommentBox({ x, y, frame, fps, initial = "", onSave, onClose }: { x: number; y: number; frame: number; fps: number; initial?: string; onSave(note: string): void; onClose(): void }) {
  const t = useTranslations().videoTimeline;
  const ref = useRef<HTMLDivElement>(null);
  const [text, setText] = useState(initial);
  // Kept inside the window once its size is known, as the context menu is.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.left = `${Math.max(4, Math.min(x, window.innerWidth - r.width - 4))}px`;
    el.style.top = `${Math.max(4, Math.min(y, window.innerHeight - r.height - 4))}px`;
  }, [x, y]);

  const save = () => {
    const note = text.trim();
    if (!note) return;
    onSave(note);
    onClose();
  };

  return (
    <>
      <div className="fixed inset-0 z-[90]" onPointerDown={onClose} aria-hidden />
      <div
        ref={ref}
        role="dialog"
        aria-label={t.comment}
        data-webview-hole
        onPointerDown={(e) => e.stopPropagation()}
        className="fixed z-[91] w-[320px] rounded-[8px] border border-bg-300 bg-bg-100 p-2.5 shadow-2xl"
        style={{ left: x, top: y }}
      >
        <p className="mb-1.5 flex min-w-0 items-center gap-1.5 text-[12px] text-text-400">
          <MessageSquare className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <span className="truncate">
            {t.comment} · <span className="font-mono">{formatTimecode(frame, fps)}</span>
          </span>
        </p>
        <textarea
          autoFocus
          value={text}
          placeholder={t.commentPlaceholder}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") onClose();
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              save();
            }
          }}
          rows={3}
          className="w-full resize-none rounded-[6px] border border-bg-300 bg-bg-0 p-2 text-[13px] text-text-100 outline-none placeholder:text-text-400 focus:border-accent"
        />
        <div className="mt-2 flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="h-7 rounded-[6px] px-2 text-[12.5px] text-text-300 hover:bg-bg-200 hover:text-text-100">
            {t.askCancel}
          </button>
          <button type="button" disabled={!text.trim()} onClick={save} className="h-7 rounded-[6px] bg-text-100 px-2.5 text-[12.5px] font-medium text-bg-0 disabled:opacity-40">
            {t.commentSave}
          </button>
        </div>
      </div>
    </>
  );
}
