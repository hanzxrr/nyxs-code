import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Play, Plus, Search, Volume2, X } from "lucide-react";
import { getLanguage, useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { SfxKind } from "@/lib/video/sfxTool";
import { MUSIC_MOODS, MUSIC_PREVIEW_SECS, SFX_GROUPS, SFX_LOOPS } from "@/lib/video/soundPresets";
import { getPlayhead } from "@/lib/video/timelineStore";
import type { MusicMood } from "@/lib/video/videoApi";
import { setSoundDragData } from "../timeline/dnd";
import {
  clearSoundError,
  dropSound,
  loadLibrary,
  musicPreviewUrl,
  playPreview,
  recordKind,
  soundJobKey,
  stopPreview,
  usePreviewProgress,
  useSoundJobs,
  type Library,
  type SoundDrag,
} from "./soundActions";

type Section = "effects" | "music";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** Hover this long before a sound plays, so sweeping the list stays quiet. */
const HOVER_MS = { sfx: 120, music: 250 };

/** The Sounds tab: the user's sound library and the music moods, heard on hover, dragged to a track. */
export function SoundsPanel() {
  const t = useTranslations().videoLibrary;
  const [section, setSection] = useState<Section>("effects");
  const [query, setQuery] = useState("");
  const [library, setLibrary] = useState<Library | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const jobs = useSoundJobs();

  const reload = (fresh: boolean) =>
    loadLibrary(fresh).then(
      (l) => {
        setLibrary(l);
        setLoadError(null);
      },
      (e) => setLoadError(t.loadFailed.replace("{error}", errText(e))),
    );
  useEffect(() => {
    void reload(false);
    return () => stopPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const q = query.trim().toLowerCase();
  const matches = (id: string, label: string) => !q || label.toLowerCase().includes(q) || id.replace(/_/g, " ").includes(q);
  const groups = SFX_GROUPS.map((g) => ({ id: g.id, kinds: (g.kinds as readonly SfxKind[]).filter((k) => matches(k, t.kinds[k])) })).filter((g) => g.kinds.length);
  const moods = MUSIC_MOODS.filter((m) => matches(m, t.moods[m]));
  const effectCount = SFX_GROUPS.reduce((n, g) => n + g.kinds.length, 0);
  const error = loadError ?? (jobs.error ? t.addFailed.replace("{error}", jobs.error) : null);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1 pl-3 pr-1.5">
        <span className="flex-1 truncate text-[12px] font-medium text-text-200">{t.sounds}</span>
      </div>
      <div className="shrink-0 space-y-1.5 px-2 pb-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder={t.searchSounds}
            aria-label={t.searchSounds}
            className="h-6 w-full rounded-[6px] border border-bg-300 bg-bg-0 pl-7 pr-2 text-[12px] text-text-100 outline-none placeholder:text-text-400 focus:border-accent/70"
          />
        </div>
        <div className="flex flex-wrap gap-1">
          {([
            { id: "effects", label: t.effects, n: effectCount },
            { id: "music", label: t.music, n: MUSIC_MOODS.length },
          ] as const).map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={section === f.id}
              onClick={() => setSection(f.id)}
              className={cn(
                "h-5 rounded-[6px] px-1.5 text-[11.5px] transition-colors",
                section === f.id ? "bg-bg-200 text-text-100" : "text-text-300 hover:bg-bg-200/60 hover:text-text-100",
              )}
            >
              {f.label}
              <span className="ml-1 text-text-400 tabular-nums">{f.n}</span>
            </button>
          ))}
        </div>
      </div>
      {error && (
        <div className="mx-2 mb-2 flex items-start gap-1 rounded-[6px] bg-red-500/10 px-2 py-1.5 text-[11.5px] leading-snug text-red-600 dark:text-red-400">
          <span className="min-w-0 flex-1 break-words">{error}</span>
          {!loadError && (
            <button type="button" onClick={clearSoundError} aria-label={t.dismiss} className="shrink-0 rounded-[4px] p-0.5 hover:bg-red-500/10">
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2 custom-scrollbar">
        {section === "effects" ? (
          groups.length === 0 ? (
            <p className="px-0.5 py-2 text-[11.5px] text-text-400">{t.noResults}</p>
          ) : (
            groups.map((g) => (
              <div key={g.id}>
                <div className="mb-0.5 ml-0.5 mt-1.5 text-[11px] text-text-400">{t.groups[g.id]}</div>
                {g.kinds.map((k) => (
                  <EffectRow key={k} kind={k} library={library} busy={jobs.busy.includes(soundJobKey({ type: "sfx", kind: k }))} onRecorded={() => void reload(true)} />
                ))}
              </div>
            ))
          )
        ) : (
          <>
            {moods.length === 0 ? (
              <p className="px-0.5 py-2 text-[11.5px] text-text-400">{t.noResults}</p>
            ) : (
              <div className="grid grid-cols-2 gap-1.5">
                {moods.map((m) => (
                  <MoodTile key={m} mood={m} busy={jobs.busy.includes(soundJobKey({ type: "music", mood: m }))} />
                ))}
              </div>
            )}
            <p className="mx-0.5 mt-2 text-[11px] leading-[1.35] text-text-400">{t.musicHint}</p>
          </>
        )}
      </div>
    </div>
  );
}

/** Starts a preview after a short hover, and stops it on leave. */
function useHoverPreview(id: string, delay: number, start: (isHovered: () => boolean) => void) {
  const timer = useRef(0);
  const hovered = useRef(false);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return {
    onMouseEnter: () => {
      hovered.current = true;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => start(() => hovered.current), delay);
    },
    onMouseLeave: () => {
      hovered.current = false;
      window.clearTimeout(timer.current);
      stopPreview(id);
    },
  };
}

const formatSecs = (secs: number, template: string) =>
  template.replace("{n}", new Intl.NumberFormat(getLanguage(), { maximumFractionDigits: secs < 10 ? 1 : 0, minimumFractionDigits: secs < 10 ? 1 : 0 }).format(secs));

function EffectRow({ kind, library, busy, onRecorded }: { kind: SfxKind; library: Library | null; busy: boolean; onRecorded: () => void }) {
  const t = useTranslations().videoLibrary;
  const tp = useTranslations().videoPanel;
  const id = `sfx:${kind}`;
  const take = library?.first.get(kind);
  const missing = !!library && !take;
  const progress = usePreviewProgress(id);
  const [recording, setRecording] = useState(false);
  const [recordError, setRecordError] = useState<string | null>(null);
  const hover = useHoverPreview(id, HOVER_MS.sfx, () => {
    if (take) playPreview(id, take.url);
  });
  const drag: SoundDrag = { type: "sfx", kind };
  const add = () => void dropSound(drag, getPlayhead(), errText);
  const playing = progress !== null;
  const record = async () => {
    setRecording(true);
    setRecordError(null);
    try {
      const r = await recordKind(kind);
      if (r.failed?.length) setRecordError(t.recordFailed.replace("{name}", t.kinds[kind]).replace("{error}", r.failed.join("; ")));
      onRecorded();
    } catch (e) {
      setRecordError(t.recordFailed.replace("{name}", t.kinds[kind]).replace("{error}", errText(e)));
    } finally {
      setRecording(false);
    }
  };

  return (
    <>
      <div
        {...hover}
        draggable={!missing}
        onDragStart={(e) => {
          stopPreview();
          setSoundDragData(e.dataTransfer, drag);
        }}
        onDoubleClick={missing ? undefined : add}
        className={cn(
          "group relative flex h-7 items-center gap-1.5 overflow-hidden rounded-[6px] px-1.5 text-[12px] hover:bg-bg-200",
          missing ? "text-text-400" : "cursor-grab text-text-200 active:cursor-grabbing",
        )}
      >
        {playing && <div className="pointer-events-none absolute inset-y-0 left-0 bg-accent/[0.14]" style={{ width: `${Math.round(progress * 100)}%` }} />}
        {playing ? <Volume2 className="relative h-3.5 w-3.5 shrink-0 text-accent" /> : <Play className="relative h-3.5 w-3.5 shrink-0 text-text-400" />}
        <span className="relative min-w-0 flex-1 truncate">{t.kinds[kind]}</span>
        {busy ? (
          <Loader2 className="relative h-3.5 w-3.5 shrink-0 animate-spin text-text-400" />
        ) : missing ? (
          <button
            type="button"
            onClick={() => void record()}
            disabled={recording}
            className="relative h-5 shrink-0 rounded-[6px] px-1.5 text-[11px] text-text-200 hover:bg-bg-300 disabled:opacity-60"
          >
            {recording ? t.recording : t.record}
          </button>
        ) : (
          <>
            {take && (
              <span className="relative shrink-0 text-[11px] tabular-nums text-text-400 group-hover:hidden">
                {SFX_LOOPS.includes(kind) ? t.loop : formatSecs(take.secs, t.seconds)}
              </span>
            )}
            <button
              type="button"
              onClick={add}
              aria-label={tp.addToTimeline}
              className="relative hidden h-5 w-5 shrink-0 items-center justify-center rounded-[4px] text-text-100 hover:bg-bg-300 group-hover:flex"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </>
        )}
      </div>
      {recordError && <p className="mx-1.5 mb-1 text-[11px] leading-snug text-red-600 dark:text-red-400">{recordError}</p>}
    </>
  );
}

/** Bar heights of a mood's drawn wave: fixed per mood, the same every time. */
function waveBars(index: number): number[] {
  let s = index * 7 + 3;
  return Array.from({ length: 22 }, () => {
    s = (s * 9301 + 49297) % 233280;
    return 6 + Math.round((s / 233280) * 20);
  });
}

function MoodTile({ mood, busy }: { mood: MusicMood; busy: boolean }) {
  const t = useTranslations().videoLibrary;
  const id = `music:${mood}`;
  const progress = usePreviewProgress(id);
  const [hovered, setHovered] = useState(false);
  const [composing, setComposing] = useState(false);
  const bars = useMemo(() => waveBars(MUSIC_MOODS.indexOf(mood)), [mood]);
  const hover = useHoverPreview(id, HOVER_MS.music, (isHovered) => {
    const url = musicPreviewUrl(mood);
    if (!url) return;
    setComposing(true);
    url.then(
      (u) => {
        setComposing(false);
        if (isHovered()) playPreview(id, u, MUSIC_PREVIEW_SECS);
      },
      () => setComposing(false),
    );
  });
  const drag: SoundDrag = { type: "music", mood };
  const lit = hovered || progress !== null;

  return (
    <div
      onMouseEnter={() => {
        setHovered(true);
        hover.onMouseEnter();
      }}
      onMouseLeave={() => {
        setHovered(false);
        hover.onMouseLeave();
      }}
      draggable
      onDragStart={(e) => {
        stopPreview();
        setSoundDragData(e.dataTransfer, drag);
      }}
      onDoubleClick={() => void dropSound(drag, getPlayhead(), errText)}
      className={cn("cursor-grab overflow-hidden rounded-[6px] border bg-bg-0 active:cursor-grabbing", lit ? "border-text-400" : "border-bg-300")}
    >
      <div className="relative flex h-[34px] items-center gap-[2px] bg-bg-200/60 px-2">
        {bars.map((h, i) => (
          <i key={i} className={cn("block w-[2px] rounded-[1px]", lit ? "bg-accent" : "bg-text-400")} style={{ height: h }} />
        ))}
        {(composing || busy) && <Loader2 className="absolute right-1 top-1 h-3 w-3 animate-spin text-text-300" />}
      </div>
      <div className="truncate px-1.5 py-1 text-[11.5px] text-text-200">{t.moods[mood]}</div>
    </div>
  );
}
