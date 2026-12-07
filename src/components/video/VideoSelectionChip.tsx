import { useEffect, useRef, useState } from "react";
import { Film } from "lucide-react";
import { useTranslations } from "@/lib/i18n";
import type { VideoSelection } from "@/lib/video/editorSelection";
import { formatDuration } from "./timecode";
import { selectionWhat, selectionWhen } from "./videoSelectionLabel";

/** A message sent with "Ask Nyxs…": "2 clips 0:04 – 0:07", and while the pointer is over it, a
 *  card with what Nyxs got (the same data as the block it reads). */
export function VideoSelectionChip({ selection }: { selection: VideoSelection }) {
  const t = useTranslations().videoTimeline;
  const [open, setOpen] = useState(false);
  const closeTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(closeTimer.current), []);
  const show = () => {
    window.clearTimeout(closeTimer.current);
    setOpen(true);
  };
  // A short delay lets the pointer travel from the chip to the card without closing it.
  const hide = () => {
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setOpen(false), 150);
  };
  const when = selectionWhen(selection, formatDuration);
  const s = selection;
  const inOut = s.inPoint === null && s.outPoint === null ? "–" : `${s.inPoint ?? 0}–${s.outPoint ?? "…"}`;
  return (
    <div className="relative max-w-full animate-fade-in" onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}>
      <div tabIndex={0} className="inline-flex max-w-[260px] items-center gap-1.5 rounded-[6px] border border-bg-300 bg-bg-100 px-3 py-2 text-[13px] text-text-200 outline-none focus-visible:ring-1 focus-visible:ring-accent">
        <Film className="h-3.5 w-3.5 shrink-0 text-text-300" aria-hidden />
        <span className="min-w-0 truncate">{selectionWhat(s, t)}</span>
        {when && <span className="shrink-0 text-text-400">{when}</span>}
      </div>
      {open && (
        <div className="absolute bottom-full right-0 z-50 pb-2">
          <div className="w-80 max-h-[340px] overflow-y-auto rounded-[8px] border border-bg-300 bg-bg-100 p-3 text-left text-[13px] shadow-lg custom-scrollbar">
            <p className="text-text-300">{t.selTitle}</p>
            <dl className="mt-2 grid grid-cols-[86px_minmax(0,1fr)] gap-x-3 gap-y-1">
              <dt className="text-text-400">{t.selProject}</dt>
              <dd className="break-words font-mono text-[12px] text-text-100">
                {s.slug} · {s.compositionId}
              </dd>
              {s.clips.length > 0 && (
                <>
                  <dt className="text-text-400">{t.selClipsRow}</dt>
                  <dd className="break-words font-mono text-[12px] text-text-100">
                    {s.clips.map((c) => (
                      <span key={c.id} className="block">
                        {c.id} {t.clipTypes[c.type]}, {t.selTrack.replace("{track}", c.trackId)}, {c.from}–{c.to}
                      </span>
                    ))}
                  </dd>
                </>
              )}
              {s.point && (
                <>
                  <dt className="text-text-400">{t.selPoint}</dt>
                  <dd className="break-words font-mono text-[12px] text-text-100">
                    {s.point.frame}
                    {s.point.trackId && `, ${t.selTrack.replace("{track}", s.point.trackId)}`}
                  </dd>
                </>
              )}
              {s.marker && (
                <>
                  <dt className="text-text-400">{t.marker}</dt>
                  <dd className="break-words font-mono text-[12px] text-text-100">
                    {s.marker.id} · {s.marker.frame}
                    {s.marker.label && ` «${s.marker.label}»`}
                  </dd>
                </>
              )}
              <dt className="text-text-400">{t.selPlayhead}</dt>
              <dd className="font-mono text-[12px] text-text-100">{s.playhead}</dd>
              <dt className="text-text-400">{t.selInOut}</dt>
              <dd className="font-mono text-[12px] text-text-100">{inOut}</dd>
            </dl>
          </div>
        </div>
      )}
    </div>
  );
}
