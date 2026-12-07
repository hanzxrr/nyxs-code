import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AudioLines, Loader2 } from "lucide-react";
import { getLanguage, useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { FrameRange } from "@/lib/video/cutRanges";
import { detectSilences } from "@/lib/video/videoApi";
import type { Composition } from "@/lib/video/timelineSchema";
import { timelineActions, useTimelineStore } from "@/lib/video/timelineStore";
import {
  cutSilences,
  framesSeconds,
  silenceFrames,
  silenceTarget,
  SILENCE_DEFAULTS,
  SILENCE_MIN_MS,
  SILENCE_PADDING_MS,
  SILENCE_THRESHOLDS,
  type MediaClip,
} from "@/lib/video/silences";
import { setSilencePreview } from "@/lib/video/silencePreview";
import { Button } from "@/components/ui/button";

const PANEL_W = 300;

/** The parameters a detection was asked with. */
interface SilenceRequest {
  clipId: string;
  threshold: number;
  min: number;
}

interface DetectState {
  /** The latest request; a response from any other is dropped. */
  req: SilenceRequest | null;
  result: (SilenceRequest & { ranges: FrameRange[]; error: string | null }) | null;
}

/** The timeline's "Remove silences" button and its preview: it detects the silent stretches of
 *  the clip, marks the frames they would remove on every track, and cuts them only when the user
 *  says so. The cut is `cutSilences`, the same one the agent's `remove_silences` makes. */
export function SilenceButton({ workspace, slug, comp }: { workspace: string; slug: string; comp: Composition }) {
  const t = useTranslations().videoTimeline;
  const lang = getLanguage();
  const selectedIds = useTimelineStore((s) => s.selection.clipIds);
  const [open, setOpen] = useState(false);
  const [clip, setClip] = useState<MediaClip | null>(null);
  const [detectState, setDetectState] = useState<DetectState>({ req: null, result: null });
  const [thresholdDb, setThresholdDb] = useState<number>(SILENCE_DEFAULTS.thresholdDb);
  const [minMs, setMinMs] = useState<number>(SILENCE_DEFAULTS.minMs);
  const [paddingMs, setPaddingMs] = useState<number>(SILENCE_DEFAULTS.paddingMs);
  const [pos, setPos] = useState<{ left: number; bottom: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const assetFps = useTimelineStore((s) => s.timeline?.assets.find((a) => a.id === clip?.assetId)?.fps);

  // A response only counts for the request it answers: changing a setting drops the old one and
  // the panel goes back to "looking for silences" until the new answer arrives.
  const req = detectState.req;
  const res = detectState.result;
  const answered = !!req && !!res && req.clipId === res.clipId && req.threshold === res.threshold && req.min === res.min;
  const matches = answered && !!clip && req!.clipId === clip.id && req!.threshold === thresholdDb && req!.min === minMs;
  const silences = matches ? res!.ranges : null;
  const busy = !!clip && !matches;
  const error = matches ? res!.error : null;

  const ranges = useMemo(
    () => (clip && silences ? silenceFrames(clip, comp.fps, assetFps || comp.fps, silences, paddingMs) : []),
    [clip, silences, assetFps, comp.fps, paddingMs],
  );

  const detect = useCallback(
    (c: MediaClip, threshold: number, min: number) => {
      const asked = { clipId: c.id, threshold, min };
      setDetectState((s) => ({ ...s, req: asked }));
      detectSilences(workspace, slug, c.assetId, threshold, min)
        .then((found) => {
          setDetectState((s) =>
            s.req && s.req.clipId === asked.clipId && s.req.threshold === asked.threshold && s.req.min === asked.min
              ? { ...s, result: { ...asked, ranges: found as FrameRange[], error: null } }
              : s,
          );
        })
        .catch((e: unknown) => {
          setDetectState((s) =>
            s.req && s.req.clipId === asked.clipId && s.req.threshold === asked.threshold && s.req.min === asked.min
              ? { ...s, result: { ...asked, ranges: [], error: e instanceof Error ? e.message : String(e) } }
              : s,
          );
        });
    },
    [workspace, slug],
  );

  const close = useCallback(() => setOpen(false), []);

  // The preview lives while the panel is open: the timeline marks exactly what would be cut.
  useEffect(() => {
    if (!open) return;
    setSilencePreview(ranges);
    return () => setSilencePreview([]);
  }, [open, ranges]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    const place = () => {
      const r = buttonRef.current?.getBoundingClientRect();
      if (r) setPos({ left: Math.max(4, Math.min(r.left, window.innerWidth - PANEL_W - 4)), bottom: window.innerHeight - r.top + 4 });
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", place);
    };
  }, [open, close]);

  const toggle = () => {
    if (open) return close();
    const r = buttonRef.current?.getBoundingClientRect();
    if (r) setPos({ left: Math.max(4, Math.min(r.left, window.innerWidth - PANEL_W - 4)), bottom: window.innerHeight - r.top + 4 });
    const target = silenceTarget(comp, selectedIds);
    setClip(target);
    setDetectState({ req: null, result: null });
    setOpen(true);
    if (target) detect(target, thresholdDb, minMs);
  };

  const chooseThreshold = (v: number) => {
    setThresholdDb(v);
    if (clip) detect(clip, v, minMs);
  };

  const chooseMin = (v: number) => {
    setMinMs(v);
    if (clip) detect(clip, thresholdDb, v);
  };

  const apply = () => {
    if (!clip || !silences || ranges.length === 0) return;
    const fps = assetFps || comp.fps;
    timelineActions.apply((tl, compId) => {
      const cut = cutSilences(tl, compId, clip.id, fps, silences, paddingMs);
      return cut ? cut.timeline : tl;
    });
    close();
  };

  const num = (v: number) => v.toLocaleString(lang, { maximumFractionDigits: 2 });
  const secs = (ms: number) => (ms / 1000).toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const db = (v: number) => t.silencesDb.replace("{n}", String(v).replace("-", "−"));
  const duration = (frames: number) => t.silencesSecs.replace("{n}", (frames / comp.fps).toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
  const clock = (frames: number) => {
    const s = frames / comp.fps;
    const m = Math.floor(s / 60);
    return `${m}:${(s - m * 60).toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).padStart(4, "0")}`;
  };
  const chip = (label: string, active: boolean, onSelect: () => void) => (
    <button
      key={label}
      type="button"
      aria-pressed={active}
      onClick={onSelect}
      className={cn(
        "rounded-[5px] px-1.5 py-0.5 font-mono text-[11px] tabular-nums hover:bg-bg-200",
        active ? "bg-accent/12 text-accent" : "text-text-300",
      )}
    >
      {label}
    </button>
  );
  const settings = (
    <div>
      <div className="flex h-[26px] items-center gap-2">
        <span className="flex-1 text-[12px] text-text-300">{t.silencesThreshold}</span>
        <span className="flex gap-0.5">{SILENCE_THRESHOLDS.map((v) => chip(db(v), thresholdDb === v, () => chooseThreshold(v)))}</span>
      </div>
      <div className="flex h-[26px] items-center gap-2">
        <span className="flex-1 text-[12px] text-text-300">{t.silencesMinLength}</span>
        <span className="flex gap-0.5">{SILENCE_MIN_MS.map((v) => chip(t.silencesSecs.replace("{n}", num(v / 1000)), minMs === v, () => chooseMin(v)))}</span>
      </div>
      <div className="flex h-[26px] items-center gap-2">
        <span className="flex-1 text-[12px] text-text-300">{t.silencesPadding}</span>
        <span className="flex gap-0.5">{SILENCE_PADDING_MS.map((v) => chip(t.silencesSecs.replace("{n}", num(v / 1000)), paddingMs === v, () => setPaddingMs(v)))}</span>
      </div>
    </div>
  );

  const total = framesSeconds(ranges, comp.fps);
  const count = ranges.length;
  const applyLabel = count === 1 ? t.silencesApplyOne : t.silencesApply.replace("{n}", String(count));

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-label={t.silences}
        aria-expanded={open}
        onClick={toggle}
        className={cn(
          "flex h-6 items-center gap-1.5 rounded-[6px] px-1.5 text-[12px]",
          open ? "bg-accent/12 text-accent hover:bg-accent/18" : "text-text-300 hover:bg-bg-200 hover:text-text-100",
        )}
      >
        <AudioLines className="h-3.5 w-3.5" />
        <span>{t.silences}</span>
      </button>
      {open && pos && (
        <>
          <div className="fixed inset-0 z-[90]" onPointerDown={close} aria-hidden />
          <div
            data-mod-menu
            data-webview-hole
            className="fixed z-[91] w-[300px] rounded-[8px] border border-bg-300 bg-bg-100 p-2 shadow-lg"
            style={{ left: pos.left, bottom: pos.bottom }}
          >
            <div className="flex items-center gap-2">
              <p className="text-[12px] font-medium text-text-200">{t.silences}</p>
              <span className="ml-auto max-w-[120px] truncate text-[11px] text-text-400">{clip?.name ?? clip?.id ?? ""}</span>
            </div>
            {!clip ? (
              <p className="mt-1 text-[12px] text-text-300">{t.silencesNoClip}</p>
            ) : busy ? (
              <p className="mt-1 flex items-center gap-1.5 text-[12px] text-text-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {t.silencesDetecting}
              </p>
            ) : error ? (
              <p className="mt-1 text-[12px] leading-snug text-danger">{t.silencesFailed.replace("{error}", error)}</p>
            ) : count > 0 ? (
              <>
                <p className="mt-1 text-[12px] text-text-300">{(count === 1 ? t.silencesCountOne : t.silencesCount).replace("{n}", String(count)).replace("{secs}", secs(total * 1000))}</p>
                <p className="text-[11px] text-text-400">{t.silencesAllTracks}</p>
                <div className="mt-1.5 max-h-[132px] overflow-y-auto border-y border-bg-300/70 py-0.5">
                  {ranges.map(([s, e]) => (
                    <div key={`${s}-${e}`} className="flex h-[22px] items-center px-1">
                      <span className="font-mono text-[11.5px] tabular-nums text-text-300">
                        {clock(s)} – {clock(e)}
                      </span>
                      <span className="ml-auto font-mono text-[11.5px] tabular-nums text-text-400">{duration(e - s)}</span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <>
                <p className="mt-1 text-[12px] leading-snug text-text-300">{t.silencesNone.replace("{secs}", secs(minMs)).replace("{db}", String(thresholdDb).replace("-", "−"))}</p>
                <p className="mt-0.5 text-[11px] text-text-400">{t.silencesNoneHint}</p>
              </>
            )}
            {clip && !error && <div className="mt-1.5">{settings}</div>}
            <div className="mt-2 flex justify-end gap-1.5 border-t border-bg-300/70 pt-2">
              <Button variant="secondary" className="h-7 px-2.5 text-[12px]" onClick={close}>
                {count > 0 && !busy && !error ? t.silencesCancel : t.silencesClose}
              </Button>
              {clip && !error && count > 0 && (
                <Button variant="primary" className="h-7 px-2.5 text-[12px]" disabled={busy} onClick={apply}>
                  {applyLabel}
                </Button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
