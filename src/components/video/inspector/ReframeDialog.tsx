import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { Crop, Loader2 } from "lucide-react";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { getLanguage, useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { Composition, Timeline, VideoClip } from "@/lib/video/timelineSchema";
import { newId } from "@/lib/video/timelineSchema";
import { assetFrame, onToolProgress } from "@/lib/video/videoApi";
import { detectFaces, type ReframeDetectRequest } from "@/lib/video/reframeApi";
import {
  applyReframe,
  centerAt,
  cropAt,
  mainFace,
  planReframe,
  REFRAME_DEFAULTS,
  REFRAME_HEIGHT,
  REFRAME_SAMPLE_FPS,
  REFRAME_SMOOTHING_MS,
  REFRAME_WIDTH,
  REFRAME_ZOOM,
  trackOf,
  type ReframeAnalysis,
  type ReframeMode,
} from "@/lib/video/reframe";
import { timelineActions, usePlayhead } from "@/lib/video/timelineStore";

const PREVIEW_W = 162;
const PREVIEW_H = 288;

/** The clip's asset range, in milliseconds: what the detector looks at. */
function windowOf(clip: VideoClip, fps: number): { fromMs: number; toMs: number } {
  const rate = clip.playbackRate ?? 1;
  return { fromMs: (clip.trimStart / fps) * 1000, toMs: ((clip.trimStart + clip.durationInFrames * rate) / fps) * 1000 };
}

const videoClipsOf = (comp: Composition) => comp.tracks.flatMap((t) => t.clips).filter((c): c is VideoClip => c.type === "video");

/** The 9:16 reframe: the dialog previews the crop following the face and applies the same plan the
 *  agent's `reframe` makes from the same frames. */
export function ReframeDialog({ workspace, slug, comp, clip, onClose }: { workspace: string; slug: string; comp: Composition; clip: VideoClip; onClose: () => void }) {
  const t = useTranslations().videoPanel;
  const lang = getLanguage();
  const playhead = usePlayhead();
  const [mode, setMode] = useState<ReframeMode>(REFRAME_DEFAULTS.mode);
  const [smoothingMs, setSmoothingMs] = useState<number>(REFRAME_DEFAULTS.smoothingMs);
  const [zoom, setZoom] = useState<number>(REFRAME_DEFAULTS.zoom);
  const [allClips, setAllClips] = useState(false);
  const [analyses, setAnalyses] = useState<Map<string, ReframeAnalysis>>(new Map());
  const [progress, setProgress] = useState(0);
  const [analyzing, setAnalyzing] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [scrubMs, setScrubMs] = useState(() => windowOf(clip, comp.fps).fromMs + ((Math.max(clip.from, Math.min(playhead, clip.from + clip.durationInFrames - 1)) - clip.from) / comp.fps) * 1000);
  const [frame, setFrame] = useState<string | null>(null);
  const [jobId] = useState(() => newId("reframe"));
  const frames = useRef(new Map<string, string>());
  const started = useRef(false);

  const window = windowOf(clip, comp.fps);
  const analysis = analyses.get(clip.assetId) ?? null;
  const track = useMemo(() => (analysis ? trackOf(analysis, mode, smoothingMs) : null), [analysis, mode, smoothingMs]);

  // Progress of the detection that is running (its job id is ours).
  useEffect(() => {
    const un = onToolProgress((p) => {
      if (p.jobId !== jobId) return;
      if (typeof p.progress === "number") setProgress((was) => Math.max(was, p.progress!));
    });
    return () => {
      void un.then((fn) => fn());
    };
  }, [jobId]);

  const analyze = useCallback(
    async (scopeAll: boolean) => {
      const clips = scopeAll ? videoClipsOf(comp) : [clip];
      const byAsset = new Map<string, { fromMs: number; toMs: number }>();
      for (const c of clips) {
        const w = windowOf(c, comp.fps);
        const was = byAsset.get(c.assetId);
        byAsset.set(c.assetId, was ? { fromMs: Math.min(was.fromMs, w.fromMs), toMs: Math.max(was.toMs, w.toMs) } : w);
      }
      setAnalyzing(true);
      setError(null);
      setProgress(0);
      const found = new Map<string, ReframeAnalysis>();
      let i = 0;
      try {
        for (const [assetId, range] of byAsset) {
          const request: ReframeDetectRequest = { assetId, fromMs: range.fromMs, toMs: range.toMs, fps: REFRAME_SAMPLE_FPS };
          setProgress(i / byAsset.size);
          const result = await detectFaces(workspace, slug, request, jobId);
          found.set(assetId, result);
          i++;
        }
        setAnalyses(found);
        setProgress(1);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setAnalyzing(false);
      }
    },
    [comp, clip, workspace, slug, jobId],
  );

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void analyze(false);
  }, [analyze]);

  // Closing stops whatever the detector is doing (a model download included).
  useEffect(
    () => () => {
      void import("@/lib/video/reframeApi").then((m) => m.cancelReframe(jobId));
    },
    [jobId],
  );

  // The frame under the scrubber, cached: the preview needs the picture the crop is computed on.
  useEffect(() => {
    let alive = true;
    const secs = Math.round(scrubMs / 10) / 100;
    const key = `${clip.assetId}@${secs}`;
    const had = frames.current.get(key);
    const timer = setTimeout(() => {
      if (had) {
        setFrame(had);
        return;
      }
      assetFrame(workspace, slug, clip.assetId, secs)
        .then((path) => {
          const url = convertFileSrc(path);
          frames.current.set(key, url);
          if (alive) setFrame(url);
        })
        .catch(() => alive && setFrame(null));
    }, 150);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [scrubMs, clip.assetId, workspace, slug]);

  const chooseScope = (all: boolean) => {
    setAllClips(all);
    void analyze(all);
  };

  const apply = () => {
    const ids = allClips ? videoClipsOf(comp).map((c) => c.id) : [clip.id];
    timelineActions.apply((tl: Timeline, compId) => {
      const plan = planReframe(tl, compId, { clipIds: ids, mode, smoothingMs, zoom }, analyses);
      return plan ? applyReframe(tl, compId, plan) : tl;
    });
    onClose();
  };

  // The preview: the source drawn at the vertical composition's scale, inside the crop.
  const analysisNow = analysis;
  const center = analysisNow ? (track ? centerAt(track, scrubMs) : null) ?? { cx: analysisNow.width / 2, cy: analysisNow.height / 2 } : null;
  const crop = analysisNow && center ? cropAt(REFRAME_WIDTH, REFRAME_HEIGHT, analysisNow.width, analysisNow.height, center.cx, center.cy, zoom) : null;
  const f = PREVIEW_W / REFRAME_WIDTH;
  const assetW = analysisNow?.width ?? 0;
  const assetH = analysisNow?.height ?? 0;
  const s = analysisNow ? Math.max(REFRAME_WIDTH / analysisNow.width, REFRAME_HEIGHT / analysisNow.height) * (zoom / 100) : 0;
  const box = analysisNow?.frames.length ? mainFace(analysisNow.frames.reduce((best, x) => (Math.abs(x.ms - scrubMs) < Math.abs(best.ms - scrubMs) ? x : best), analysisNow.frames[0])) : null;
  const imgW = assetW * s * f;
  const imgH = assetH * s * f;
  const imgLeft = crop ? (crop.x - (assetW * s) / 2) * f : 0;
  const imgTop = crop ? (crop.y - (assetH * s) / 2) * f : 0;
  const faceLeft = crop && box ? (crop.x + (box.x - assetW / 2) * s) * f : 0;
  const faceTop = crop && box ? (crop.y + (box.y - assetH / 2) * s) * f : 0;
  const faceW = box ? box.w * s * f : 0;
  const faceH = box ? box.h * s * f : 0;
  const noFace = mode === "face" && track && track.followed !== "face";
  const seconds = (v: number) => v.toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const time = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;
  const chip = (label: string, active: boolean, onSelect: () => void) => (
    <button
      key={label}
      type="button"
      aria-pressed={active}
      onClick={onSelect}
      className={cn("rounded-[5px] px-1.5 py-0.5 font-mono text-[11px] tabular-nums hover:bg-bg-200", active ? "bg-accent/12 text-accent" : "text-text-300")}
    >
      {label}
    </button>
  );
  const segment = (label: string, active: boolean, onSelect: () => void) => (
    <button
      key={label}
      type="button"
      aria-pressed={active}
      onClick={onSelect}
      className={cn("flex-1 truncate rounded-[4px] px-1 text-[11.5px]", active ? "bg-bg-200 text-text-100" : "text-text-300")}
    >
      {label}
    </button>
  );

  return (
    <Dialog open onClose={onClose} className="max-w-2xl">
      <DialogHeader>
        <Crop className="h-4 w-4 text-accent" />
        <DialogTitle>{t.reframeTitle}</DialogTitle>
      </DialogHeader>
      <div className="grid grid-cols-[162px_minmax(0,1fr)] gap-5 px-4 pb-2">
        <div>
          <div className="relative w-[162px] overflow-hidden rounded-[8px] bg-bg-200" style={{ height: PREVIEW_H }}>
            {frame && crop && analysisNow ? (
              <img
                src={frame}
                alt=""
                className="absolute max-w-none"
                style={{ width: imgW, height: imgH, left: imgLeft, top: imgTop }}
              />
            ) : (
              <div className="flex h-full items-center justify-center">
                <Loader2 className="h-4 w-4 animate-spin text-text-400" />
              </div>
            )}
            {box && s > 0 ? (
              <>
                <div
                  className="pointer-events-none absolute rounded-[6px] border border-dashed border-accent"
                  style={{ left: faceLeft, top: faceTop, width: faceW, height: faceH }}
                />
                <span className="pointer-events-none absolute rounded-[4px] bg-accent/15 px-1 py-px text-[10px] text-accent" style={{ left: faceLeft, top: faceTop + faceH }}>
                  {t.reframeFace.replace("{pct}", String(Math.round(box.score * 100)))}
                </span>
              </>
            ) : null}
          </div>
          <input
            type="range"
            min={Math.round(window.fromMs)}
            max={Math.round(window.toMs)}
            value={Math.round(scrubMs)}
            onChange={(e) => setScrubMs(Number(e.target.value))}
            className="mt-2 w-[162px] accent-accent"
            aria-label={t.reframePreview}
          />
          <div className="mt-1 flex justify-between font-mono text-[11px] tabular-nums text-text-400">
            <span>{time(scrubMs - window.fromMs)}</span>
            <span>{time(window.toMs - window.fromMs)}</span>
          </div>
        </div>
        <div className="pt-0.5">
          <div className="mb-2 grid grid-cols-[84px_minmax(0,1fr)] items-center gap-2">
            <span className="text-[12px] text-text-300">{t.reframeFollow}</span>
            <div className="flex h-6 gap-0.5 rounded-[6px] border border-bg-300 bg-bg-0 p-0.5">
              {segment(t.reframeModeFace, mode === "face", () => setMode("face"))}
              {segment(t.reframeModeSubject, mode === "subject", () => setMode("subject"))}
              {segment(t.reframeModeCenter, mode === "center", () => setMode("center"))}
            </div>
          </div>
          <div className="mb-2 grid grid-cols-[84px_minmax(0,1fr)] items-center gap-2">
            <span className="text-[12px] text-text-300">{t.reframeSmoothing}</span>
            <span className="flex gap-0.5">{REFRAME_SMOOTHING_MS.map((v) => chip(t.reframeSecs.replace("{n}", seconds(v / 1000)), smoothingMs === v, () => setSmoothingMs(v)))}</span>
          </div>
          <div className="mb-2 grid grid-cols-[84px_minmax(0,1fr)] items-center gap-2">
            <span className="text-[12px] text-text-300">{t.reframeZoom}</span>
            <span className="flex min-w-0 items-center gap-2">
              <input type="range" min={REFRAME_ZOOM.min} max={REFRAME_ZOOM.max} step={5} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="min-w-0 flex-1 accent-accent" aria-label={t.reframeZoom} />
              <span className="w-11 text-right font-mono text-[11.5px] tabular-nums text-text-300">{t.reframePercent.replace("{n}", String(zoom))}</span>
            </span>
          </div>
          <div className="mb-2 grid grid-cols-[84px_minmax(0,1fr)] items-center gap-2">
            <span className="text-[12px] text-text-300">{t.reframeClips}</span>
            <div className="flex h-6 gap-0.5 rounded-[6px] border border-bg-300 bg-bg-0 p-0.5">
              {segment(t.reframeThisClip, !allClips, () => chooseScope(false))}
              {segment(t.reframeAllClips, allClips, () => chooseScope(true))}
            </div>
          </div>
          {analyzing ? (
            <p className="flex items-center gap-1.5 text-[12px] text-text-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {t.reframeAnalyzing.replace("{pct}", String(Math.round(progress * 100)))}
            </p>
          ) : error ? (
            <p className="text-[12px] leading-snug text-danger">{t.reframeFailed.replace("{error}", error)}</p>
          ) : noFace ? (
            <p className="text-[12px] leading-snug text-text-300">{track!.followed === "subject" ? t.reframeNoFace : t.reframeNoSubject}</p>
          ) : (
            <p className="text-[11.5px] leading-snug text-text-400">{t.reframeNote}</p>
          )}
        </div>
      </div>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          {t.reframeCancel}
        </Button>
        <Button variant="primary" disabled={analyzing || !!error || !analysisNow} onClick={apply}>
          {analyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {t.reframeApply}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
