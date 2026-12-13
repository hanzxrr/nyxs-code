import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Grid3x3,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  ScanLine,
  SkipBack,
  SkipForward,
  StepBack,
  StepForward,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { ACTIVE_TOGGLE } from "@/lib/uiClasses";
import { usePlayhead, useSelection, useTimeline, useTimelineStore } from "@/lib/video/timelineStore";
import { Button } from "@/components/ui/button";
import { DEFAULT_SPLIT, MAX_SPLIT, MIN_SPLIT, comparableClip, setCompare, useCompare, withoutEffects, type CompareState } from "@/lib/video/compare";
import type { Composition } from "@/lib/video/timelineSchema";
import { shortcutAction } from "@/lib/video/shortcuts";
import { runVideoCommandHere } from "@/lib/video/commands";
import { useMissingPreview } from "@/lib/video/scenePreviewFeed";
import { setPlayerFullscreen, usePlayerFullscreen } from "@/lib/video/playerView";
import { formatTimecode, parseTimecode } from "./timecode";
import { SceneIssues } from "./SceneIssues";
import { useComparePlayer } from "./useComparePlayer";
import { PLAYBACK_RATES, type PlayerActions, type PlayerState, type PlayerZoom } from "./usePlayer";

const ZOOMS: PlayerZoom[] = ["fit", 0.5, 1, 2];

interface Props {
  iframeRef: React.RefObject<HTMLIFrameElement | null>;
  state: PlayerState;
  actions: PlayerActions;
  /** The project's latest still, shown until the player is ready. */
  poster: string | null;
}

/** The center of the editor: the player iframe and its transport. */
export function PlayerPane({ iframeRef, state, actions, poster }: Props) {
  const t = useTranslations().videoPanel;
  const boxRef = useRef<HTMLDivElement>(null);
  const fullscreen = usePlayerFullscreen();
  const comp = useTimelineStore((s) => s.timeline?.compositions.find((c) => c.id === s.compositionId) ?? null);
  const inPoint = useTimelineStore((s) => s.inPoint);
  const outPoint = useTimelineStore((s) => s.outPoint);
  const fps = comp?.fps ?? 30;
  const duration = comp?.durationInFrames ?? 1;

  const selection = useSelection();
  const compare = useCompare();
  const stageRef = useRef<HTMLDivElement>(null);
  const selected = comparableClip(comp, selection.clipIds);

  // The comparison follows the selection, and goes away with it.
  useEffect(() => {
    if (!compare) return;
    if (!selected) setCompare(null);
    else if (selected.id !== compare.clipId) setCompare({ clipId: selected.id, split: compare.split });
  }, [compare, selected]);

  // The store is what the transport's button, F and the agent set; the DOM follows it.
  useEffect(() => {
    const box = boxRef.current;
    const actual = document.fullscreenElement === box;
    if (fullscreen && box && !actual) void box.requestFullscreen().catch(() => setPlayerFullscreen(false));
    else if (!fullscreen && actual) void document.exitFullscreen().catch(() => {});
  }, [fullscreen]);
  useEffect(() => {
    const on = () => setPlayerFullscreen(document.fullscreenElement === boxRef.current);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  const toggleFullscreen = useCallback(() => void runVideoCommandHere("player.fullscreen"), []);

  // F, as the transport button says; the editor's own handler leaves it unhandled.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || shortcutAction(e) !== "fullscreen") return;
      if ((e.target as HTMLElement | null)?.closest("input, textarea, select, [contenteditable='true']")) return;
      e.preventDefault();
      toggleFullscreen();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleFullscreen]);

  const waiting = !state.ready && !state.startError && !state.timedOut && !state.sceneError;
  const VolumeIcon = state.muted || state.volume === 0 ? VolumeX : state.volume < 0.5 ? Volume1 : Volume2;

  // A click lands inside the player's iframe, which keeps the focus and swallows the editor's
  // shortcuts; the editor gets it back right after the click is handled.
  return (
    <div ref={boxRef} className={cn("flex h-full min-h-0 flex-col", fullscreen && "bg-bg-100")}>
      <div
        ref={stageRef}
        onPointerDown={() => requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-video-keys]")?.focus())}
        className="relative min-h-0 flex-1 overflow-hidden bg-bg-200/70 dark:bg-black/30"
      >
        {state.url && !state.asleep && (
          <iframe
            ref={iframeRef}
            src={state.url}
            title={t.playerTitle}
            // The player runs the project's own code (scenes the agent wrote): scripts only, with
            // an opaque origin, so it can reach neither the app nor its own server's storage. The
            // player's server sends CORS headers for what it fetches (fonts, media data).
            sandbox="allow-scripts"
            allow="autoplay; fullscreen"
            onLoad={actions.frameLoaded}
            className={cn("absolute inset-0 h-full w-full border-0 bg-transparent transition-opacity", state.ready || state.sceneError || state.timedOut ? "opacity-100" : "opacity-0")}
          />
        )}
        {/* The clip without its effects, under the same frame, cut by the curtain. */}
        {compare && state.url && !state.asleep && (
          <CompareLayer
            url={state.url}
            compare={compare}
            comp={comp}
            playing={state.playing}
            rate={state.rate}
            zoom={state.zoom}
            t={t}
          />
        )}
        {/* The wait looks like the video: its latest still (or its background) where the canvas
            will be, fading out over the player once it has painted. */}
        <div
          aria-hidden
          style={{ containerType: "size" }}
          className={cn(
            "pointer-events-none absolute inset-0 flex items-center justify-center transition-opacity",
            waiting ? "opacity-100 duration-0" : "opacity-0 delay-100 duration-300",
          )}
        >
          {comp && (
            <div
              className="relative overflow-hidden"
              style={{
                aspectRatio: `${comp.width} / ${comp.height}`,
                width: `min(100cqw, calc(100cqh * ${comp.width / comp.height}))`,
                background: comp.background,
              }}
            >
              {poster && <img src={poster} alt="" draggable={false} className="absolute inset-0 h-full w-full object-cover" />}
            </div>
          )}
        </div>
        {waiting && (
          <div role="status" className="absolute bottom-2 right-2 flex items-center gap-1.5 rounded-[6px] bg-black/55 px-2 py-1 text-[11px] text-white/85">
            <Loader2 className="h-3 w-3 animate-spin" />
            <span>{t.playerStarting}</span>
          </div>
        )}
        {state.ready && state.playing && <PreviewNotice comp={comp} />}
        {!state.ready && !state.startError && state.timedOut && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center">
            <AlertTriangle className="h-5 w-5 text-amber-500" />
            <p className="text-[13px] font-medium text-text-100">{t.playerTimeout}</p>
            <ul className="max-w-md space-y-0.5 text-left font-mono text-[11.5px] leading-snug text-text-300">
              <li>{t.playerDiagServer}: {state.url ?? t.playerDiagNone}</li>
              <li>{t.playerDiagPage}: {state.url ? (state.loaded ? t.playerDiagLoaded : t.playerDiagNotLoaded) : "—"}</li>
              <li>{t.playerDiagMessage}: {state.lastMessage ?? t.playerDiagNone}</li>
            </ul>
            <Button variant="secondary" onClick={actions.retry}>
              <RotateCcw className="h-3.5 w-3.5" />
              {t.retry}
            </Button>
          </div>
        )}
        {state.startError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center">
            <AlertTriangle className="h-5 w-5 text-amber-500" />
            <p className="max-w-md whitespace-pre-wrap text-[12.5px] leading-relaxed text-text-200">{t.playerFailed.replace("{error}", state.startError)}</p>
            <Button variant="secondary" onClick={actions.retry}>
              <RotateCcw className="h-3.5 w-3.5" />
              {t.retry}
            </Button>
          </div>
        )}
      </div>

      <div className="@container flex h-10 shrink-0 items-center gap-1 border-t border-bg-300/70 px-2">
        <IconBtn label={t.toStart} kbd="Home" onClick={actions.toStart}>
          <SkipBack className="h-3.5 w-3.5" />
        </IconBtn>
        <IconBtn label={t.frameBack} kbd="Left" onClick={() => actions.step(-1)}>
          <StepBack className="h-3.5 w-3.5" />
        </IconBtn>
        <button
          type="button"
          onClick={actions.toggle}
          aria-label={state.playing ? t.pause : t.play}
          data-tooltip={state.playing ? t.pause : t.play}
          data-tooltip-kbd="Space"
          aria-keyshortcuts="Space"
          className="flex h-7 w-7 items-center justify-center rounded-full bg-text-100 text-bg-100 transition-opacity hover:opacity-85"
        >
          {state.playing ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />}
        </button>
        <IconBtn label={t.frameForward} kbd="Right" onClick={() => actions.step(1)}>
          <StepForward className="h-3.5 w-3.5" />
        </IconBtn>
        <IconBtn label={t.toEnd} kbd="End" onClick={actions.toEnd}>
          <SkipForward className="h-3.5 w-3.5" />
        </IconBtn>

        <PlayheadReadout fps={fps} duration={duration} onSeek={actions.seek} hint={t.timecodeHint} label={t.frame} />
        <SceneIssues issues={state.sceneIssues} />
        {state.rate !== 1 && state.playing && (
          <span className="rounded-[4px] bg-bg-200 px-1 text-[11px] font-medium tabular-nums text-text-200">{state.rate}×</span>
        )}

        <div className="ml-auto flex items-center gap-0.5">
          <IconBtn label={inPoint !== null && outPoint !== null ? t.loopInOut : t.loop} active={state.loop} onClick={() => actions.setLoop(!state.loop)}>
            <Repeat className="h-3.5 w-3.5" />
          </IconBtn>
          <MiniSelect
            label={t.playbackRate}
            value={String(Math.abs(state.rate))}
            options={PLAYBACK_RATES.map((r) => ({ value: String(r), label: `${r}×` }))}
            onChange={(v) => actions.setRate(Number(v))}
          />
          <div className="group/vol flex items-center">
            <IconBtn label={state.muted ? t.unmute : t.mute} onClick={() => actions.setMuted(!state.muted)}>
              <VolumeIcon className="h-3.5 w-3.5" />
            </IconBtn>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={state.muted ? 0 : state.volume}
              aria-label={t.volume}
              onChange={(e) => actions.setVolume(Number(e.target.value))}
              onKeyDown={(e) => e.stopPropagation()}
              className="h-1 w-0 cursor-pointer accent-[var(--color-accent,currentColor)] opacity-0 transition-all group-hover/vol:mx-1 group-hover/vol:w-16 group-hover/vol:opacity-100 focus:mx-1 focus:w-16 focus:opacity-100"
            />
          </div>
          <span className="mx-1 h-4 w-px bg-bg-300" />
          <MiniSelect
            label={t.zoom}
            value={String(state.zoom)}
            options={ZOOMS.map((z) => ({ value: String(z), label: z === "fit" ? t.zoomFit : `${z * 100}%` }))}
            onChange={(v) => actions.setZoom(v === "fit" ? "fit" : Number(v))}
          />
          <IconBtn
            label={compare || selected ? t.compareToggle : t.compareNeedsClip}
            active={!!compare}
            disabled={!compare && !selected}
            onClick={() => (compare ? setCompare(null) : selected && setCompare({ clipId: selected.id, split: DEFAULT_SPLIT }))}
          >
            <Columns2 className="h-3.5 w-3.5" />
          </IconBtn>
          <IconBtn label={t.safeAreas} active={state.safeAreas} onClick={() => actions.setSafeAreas(!state.safeAreas)}>
            <ScanLine className="h-3.5 w-3.5" />
          </IconBtn>
          <IconBtn label={t.grid} active={state.grid} onClick={() => actions.setGrid(!state.grid)}>
            <Grid3x3 className="h-3.5 w-3.5" />
          </IconBtn>
          <IconBtn label={fullscreen ? t.exitFullscreen : t.fullscreen} kbd="F" onClick={toggleFullscreen}>
            {fullscreen ? <Minimize className="h-3.5 w-3.5" /> : <Maximize className="h-3.5 w-3.5" />}
          </IconBtn>
        </div>
      </div>
    </div>
  );
}

/** While it plays a scene whose smooth preview isn't ready yet. */
function PreviewNotice({ comp }: { comp: Composition | null }) {
  const t = useTranslations().videoPanel;
  const percent = useMissingPreview(comp);
  if (percent === null) return null;
  return (
    <div role="status" className="pointer-events-none absolute bottom-2 right-2 flex items-center gap-1.5 rounded-[6px] bg-black/55 px-2 py-1 text-[11px] text-white/85">
      <Loader2 className="h-3 w-3 animate-spin" />
      <span className="tabular-nums">{t.previewPreparing.replace("{percent}", String(percent))}</span>
    </div>
  );
}

/** The playhead in the transport, on its own: playback moves it every frame and must re-render
 *  this and nothing else of the pane. */
function PlayheadReadout({ fps, duration, onSeek, hint, label }: { fps: number; duration: number; onSeek: (f: number) => void; hint: string; label: string }) {
  const frame = usePlayhead();
  return (
    <>
      <TimecodeField frame={frame} fps={fps} duration={duration} onSeek={onSeek} hint={hint} />
      <FrameField frame={frame} fps={fps} duration={duration} onSeek={onSeek} hint={hint} label={label} />
    </>
  );
}

/** The clip without its effects, under the same frame, cut by the curtain. Its own island: it
 *  follows the playhead every frame and keeps the second player alive while the curtain is open. */
function CompareLayer({ url, compare, comp, playing, rate, zoom, t }: {
  url: string;
  compare: CompareState;
  comp: Composition | null;
  playing: boolean;
  rate: number;
  zoom: PlayerZoom;
  t: ReturnType<typeof useTranslations>["videoPanel"];
}) {
  const playhead = usePlayhead();
  const timeline = useTimeline();
  const layerRef = useRef<HTMLDivElement>(null);
  // Keyed by the clip, not by the split: dragging the curtain must not reload the second player.
  const stripped = useMemo(
    () => (timeline && comp ? withoutEffects(timeline, comp.id, compare.clipId) : null),
    [timeline, comp, compare.clipId],
  );
  const { ref: beforeRef } = useComparePlayer({
    url,
    timeline: stripped,
    compositionId: comp?.id ?? null,
    frame: playhead,
    playing,
    rate,
    zoom,
    active: true,
  });
  const splitAt = (clientX: number) => {
    const box = layerRef.current?.getBoundingClientRect();
    if (!box || box.width === 0) return;
    setCompare({ clipId: compare.clipId, split: (clientX - box.left) / box.width });
  };
  const startDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    splitAt(e.clientX);
    const move = (ev: PointerEvent) => splitAt(ev.clientX);
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  return (
    <div ref={layerRef} className="pointer-events-none absolute inset-0 z-10">
      <div className="absolute inset-0" style={{ clipPath: `inset(0 ${(1 - compare.split) * 100}% 0 0)` }}>
        <iframe
          ref={beforeRef}
          src={url}
          title={`${t.playerTitle} · ${t.compareBefore}`}
          sandbox="allow-scripts"
          className="absolute inset-0 h-full w-full border-0 bg-transparent"
        />
      </div>
      <div className="absolute inset-y-0 z-20 w-px bg-accent" style={{ left: `${compare.split * 100}%` }} />
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t.compareToggle}
        aria-valuenow={Math.round(compare.split * 100)}
        aria-valuemin={MIN_SPLIT * 100}
        aria-valuemax={MAX_SPLIT * 100}
        className="pointer-events-auto absolute inset-y-0 z-30 w-6 -translate-x-1/2 touch-none cursor-ew-resize"
        style={{ left: `${compare.split * 100}%` }}
        onPointerDown={startDrag}
      >
        <span className="pointer-events-none absolute left-1/2 top-1/2 flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center gap-px rounded-full border border-bg-300 bg-bg-100/95 text-text-300">
          <ChevronLeft className="h-2.5 w-2.5" />
          <ChevronRight className="h-2.5 w-2.5" />
        </span>
      </div>
      <span className="absolute left-2 top-2 z-20 rounded-[6px] bg-black/55 px-1.5 py-1 text-[11px] leading-none text-white/85">{t.compareBefore}</span>
      <span className="absolute right-2 top-2 z-20 rounded-[6px] bg-black/55 px-1.5 py-1 text-[11px] leading-none text-white/85">{t.compareAfter}</span>
    </div>
  );
}

export function IconBtn({ label, kbd, active, onClick, children, disabled }: { label: string; kbd?: string; active?: boolean; onClick: () => void; children: ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={active}
      aria-keyshortcuts={kbd}
      data-tooltip={label}
      data-tooltip-kbd={kbd}
      className={cn(
        "flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] transition-colors disabled:pointer-events-none disabled:opacity-40",
        active ? ACTIVE_TOGGLE : "text-text-300 hover:bg-bg-200 hover:text-text-100",
      )}
    >
      {children}
    </button>
  );
}

function MiniSelect({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }) {
  const current = options.find((o) => o.value === value)?.label ?? value;
  return (
    <label data-tooltip={label} className="relative flex h-7 shrink-0 cursor-pointer items-center gap-0.5 rounded-[6px] px-1.5 text-[12px] tabular-nums text-text-200 hover:bg-bg-200">
      <span>{current}</span>
      <ChevronDown className="h-3 w-3 text-text-400" />
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => e.stopPropagation()}
        className="absolute inset-0 cursor-pointer opacity-0"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </label>
  );
}

interface SeekFieldProps {
  frame: number;
  fps: number;
  duration: number;
  onSeek: (f: number) => void;
  hint: string;
}

/** What both fields share: the text being typed, and on Enter or blur a seek read by
 *  `parseTimecode`, as the agent's `seek` reads its timecode. Escape leaves the playhead. */
function useSeekText({ fps, duration, onSeek }: SeekFieldProps) {
  const [text, setText] = useState<string | null>(null);
  const cancelled = useRef(false);
  const commit = () => {
    if (text !== null && !cancelled.current) {
      const f = parseTimecode(text, fps);
      if (f !== null) onSeek(Math.min(duration - 1, f));
    }
    cancelled.current = false;
    setText(null);
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation();
    if (e.key === "Enter") e.currentTarget.blur();
    if (e.key === "Escape") {
      cancelled.current = true;
      e.currentTarget.blur();
    }
  };
  return { text, setText, commit, onKeyDown };
}

/** HH:MM:SS:FF; click to type a timecode or a frame number. */
function TimecodeField(p: SeekFieldProps) {
  const { text, setText, commit, onKeyDown } = useSeekText(p);
  return (
    <input
      value={text ?? formatTimecode(p.frame, p.fps)}
      aria-label={p.hint}
      data-tooltip={text === null ? p.hint : undefined}
      onFocus={(e) => {
        setText(formatTimecode(p.frame, p.fps));
        requestAnimationFrame(() => e.target.select());
      }}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={onKeyDown}
      spellCheck={false}
      className="ml-1.5 h-7 w-[92px] shrink-0 rounded-[6px] border border-transparent bg-transparent px-1.5 font-mono text-[12.5px] tabular-nums text-text-100 outline-none hover:border-bg-300 focus:border-accent/70 focus:bg-bg-0"
    />
  );
}

/** «f 367» (and «/ 899» when the bar has room), always shown; click to type a frame. */
function FrameField(p: SeekFieldProps & { label: string }) {
  const { text, setText, commit, onKeyDown } = useSeekText(p);
  const last = Math.max(0, p.duration - 1);
  if (text !== null) {
    return (
      <input
        autoFocus
        value={text}
        aria-label={p.hint}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={onKeyDown}
        spellCheck={false}
        className="h-7 w-16 shrink-0 rounded-[6px] border border-accent/70 bg-bg-0 px-1.5 font-mono text-[12.5px] tabular-nums text-text-100 outline-none"
      />
    );
  }
  return (
    <button
      type="button"
      onClick={() => setText(String(p.frame))}
      aria-label={`${p.label} ${p.frame} / ${last}`}
      data-tooltip={p.hint}
      className="flex h-7 shrink-0 items-center gap-[3px] rounded-[6px] border border-transparent px-1.5 font-mono text-[12.5px] tabular-nums text-text-200 hover:border-bg-300"
    >
      <span className="text-text-400">f</span>
      {p.frame}
      <span className="hidden text-[11.5px] text-text-400 @[560px]:inline">&nbsp;/ {last}</span>
    </button>
  );
}
