import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Captions, Eraser, Loader2, Scissors, Wand2 } from "lucide-react";
import { getLanguage, useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { CaptionsError, generateCaptions } from "@/lib/video/captions";
import type { Clip, Composition } from "@/lib/video/timelineSchema";
import { checkExternalChange, flushSave, getPlayhead, setPlayhead, subscribePlayhead, timelineActions, useTimelineStore } from "@/lib/video/timelineStore";
import {
  cutTranscriptWords,
  fillerWordRanges,
  formatTranscriptTime,
  transcriptOf,
  transcriptParagraphs,
  wordRangesToFrames,
  type TranscriptWord,
  type WordRange,
} from "@/lib/video/transcript";
import { setTranscriptSelectionFrames } from "@/lib/video/transcriptSelection";
import { Button } from "@/components/ui/button";

type Media = Extract<Clip, { type: "video" | "audio" }>;

const subscribePlayheadPlain = (cb: () => void) => subscribePlayhead(() => cb());

/** A selection of words by index, tied to the word list it was made on: a cut renumbers the
 *  words, so a selection from before it is dropped instead of naming other ones. */
type WordSel = { anchor: number; focus: number; at: TranscriptWord[] };

/** The word under the playhead, or -1. */
function wordAt(words: TranscriptWord[], ms: number): number {
  let lo = 0;
  let hi = words.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (words[mid].endMs <= ms) lo = mid + 1;
    else if (words[mid].startMs > ms) hi = mid - 1;
    else return mid;
  }
  return -1;
}

/** The clip "Transcribe" works on: the selected video or audio clip, else the first one. */
function mediaToTranscribe(comp: Composition, selected: string[]): Media | null {
  const media = comp.tracks.flatMap((t) => t.clips).filter((c): c is Media => c.type === "video" || c.type === "audio");
  return media.find((c) => selected.includes(c.id)) ?? media.find((c) => c.type === "video") ?? media[0] ?? null;
}

/** The Transcript tab: the composition's captions as a text. Selecting words and pressing Delete
 *  cuts them out of every unlocked track (the same cut as the agent's `cut_by_transcript`). */
export function TranscriptPanel({ workspace, slug, comp }: { workspace: string; slug: string; comp: Composition }) {
  const tr = useTranslations();
  const t = tr.videoPanel;
  const selectedClips = useTimelineStore((s) => s.selection.clipIds);
  const transcript = useMemo(() => transcriptOf(comp), [comp]);
  const words = useMemo(() => transcript?.words ?? [], [transcript]);
  const paragraphs = useMemo(() => transcriptParagraphs(words), [words]);
  const [sel, setSel] = useState<WordSel | null>(null);
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const drag = useRef<{ moved: boolean } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const cur = sel && sel.at === words ? sel : null;
  const range: WordRange | null = cur && words.length ? [Math.min(cur.anchor, cur.focus), Math.max(cur.anchor, cur.focus)] : null;
  const frames = range ? wordRangesToFrames(words, [range], comp.fps) : [];

  // The store ignores the same ranges again, so this is cheap on every render.
  useEffect(() => setTranscriptSelectionFrames(frames));
  useEffect(() => () => setTranscriptSelectionFrames([]), []);

  // The word under the playhead, re-rendering only when it changes.
  const fps = comp.fps;
  const current = useSyncExternalStore(subscribePlayheadPlain, () => wordAt(words, (getPlayhead() * 1000) / fps));

  // While playing, keep the spoken word in sight.
  useEffect(
    () =>
      subscribePlayhead((frame, source) => {
        if (source !== "player" || drag.current) return;
        const i = wordAt(words, (frame * 1000) / fps);
        if (i >= 0) listRef.current?.querySelector(`[data-word="${i}"]`)?.scrollIntoView({ block: "nearest" });
      }),
    [words, fps],
  );

  useEffect(() => {
    const up = () => {
      const d = drag.current;
      drag.current = null;
      if (d && !d.moved) setSel(null);
    };
    window.addEventListener("mouseup", up);
    return () => window.removeEventListener("mouseup", up);
  }, []);

  const secs = (n: number) => (n / comp.fps).toLocaleString(getLanguage(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  const cut = (ranges: WordRange[]) => {
    if (!transcript || ranges.length === 0) return null;
    let result: ReturnType<typeof cutTranscriptWords> | null = null;
    timelineActions.apply((tl, compId) => {
      const now = tl.compositions.find((c) => c.id === compId);
      const nowTranscript = now ? transcriptOf(now, transcript.trackId) : null;
      if (!nowTranscript) return tl;
      result = cutTranscriptWords(tl, compId, nowTranscript, ranges);
      return result.timeline;
    });
    return result as ReturnType<typeof cutTranscriptWords> | null;
  };

  const cutSelection = () => {
    if (!range) return;
    const r = cut([range]);
    setSel(null);
    setNote(null);
    if (r?.frames[0]) setPlayhead(r.frames[0][0]);
  };

  const removeFillers = () => {
    const ranges = fillerWordRanges(words);
    if (ranges.length === 0) return setNote({ text: t.transcriptNoFillers });
    const r = cut(ranges);
    setSel(null);
    if (r) setNote({ text: t.transcriptFillersDone.replace("{n}", String(r.words)).replace("{secs}", secs(r.removedFrames)) });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.key === "Delete" || e.key === "Backspace") && range) cutSelection();
    else if (e.key === "Escape" && cur) setSel(null);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const media = mediaToTranscribe(comp, selectedClips);
  const transcribe = async () => {
    if (!media) return;
    const tAgent = tr.videoAgent;
    setBusy(true);
    setNote(null);
    try {
      // generateCaptions reads and writes timeline.json itself: save pending edits first.
      await flushSave();
      await generateCaptions({ workspace, slug, compositionId: comp.id, clipId: media.id });
      await checkExternalChange();
    } catch (e) {
      const reason = e instanceof CaptionsError ? e.reason : "failed";
      const text = e instanceof Error ? e.message : String(e);
      setNote({
        error: true,
        text:
          reason === "not-signed-in" ? tAgent.captionsNotSignedIn
          : reason === "empty" ? tAgent.captionsNoSpeech
          : reason === "no-audio" ? tAgent.captionsNoAudio
          : tAgent.captionsFailed.replace("{error}", text),
      });
    } finally {
      setBusy(false);
    }
  };

  const noteLine = note && (
    <p className={cn("text-[11.5px] leading-snug", note.error ? "text-red-600 dark:text-red-400" : "text-text-300")}>{note.text}</p>
  );

  if (words.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2.5 border-t border-bg-300/70 px-5 pb-10 pt-9 text-center">
        <Captions className="h-5 w-5 text-text-400" />
        <p className="text-[12.5px] leading-normal text-text-200">{media ? t.transcriptEmpty : t.transcriptNoMedia}</p>
        {media && (
          <Button variant="primary" className="h-7 max-w-full text-[12px]" disabled={busy} onClick={() => void transcribe()}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
            <span className="truncate">{t.transcriptTranscribe.replace("{name}", media.name ?? media.id)}</span>
          </Button>
        )}
        {noteLine}
      </div>
    );
  }

  const count = range ? range[1] - range[0] + 1 : 0;
  const cutFrames = frames.reduce((n, [s, e]) => n + e - s, 0);
  const lastMs = words[words.length - 1].endMs;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-1.5 px-3 pb-2 text-[11.5px] text-text-400">
        <span className="truncate">{t.transcriptMeta.replace("{n}", String(words.length)).replace("{time}", formatTranscriptTime(lastMs))}</span>
        <Button variant="secondary" className="ml-auto h-6 shrink-0 px-2 text-[11.5px]" onClick={removeFillers}>
          <Eraser className="h-[13px] w-[13px]" />
          {t.transcriptFillers}
        </Button>
      </div>
      <div
        ref={listRef}
        tabIndex={0}
        role="textbox"
        aria-readonly
        aria-multiline
        aria-label={t.inspectorTabTranscript}
        onKeyDown={onKeyDown}
        className="min-h-0 flex-1 select-none overflow-y-auto border-t border-bg-300/70 px-3 pt-0.5 outline-none custom-scrollbar"
      >
        {noteLine && <div className="mt-2.5">{noteLine}</div>}
        {paragraphs.map(([a, b]) => (
          <div key={a}>
            <div className="mb-0.5 mt-2.5 text-[10.5px] tabular-nums text-text-400">{formatTranscriptTime(words[a].startMs)}</div>
            <p className="mb-2.5 text-[13px] leading-[1.7] text-text-200">
              {words.slice(a, b + 1).map((w) => {
                const selected = !!range && w.index >= range[0] && w.index <= range[1];
                return (
                  <span key={w.index}>
                    <span
                      data-word={w.index}
                      onMouseDown={(e) => {
                        if (e.button !== 0) return;
                        e.preventDefault();
                        listRef.current?.focus();
                        if (e.shiftKey && cur) {
                          setSel({ anchor: cur.anchor, focus: w.index, at: words });
                          return;
                        }
                        if (e.detail === 2) {
                          setSel({ anchor: w.index, focus: w.index, at: words });
                          return;
                        }
                        drag.current = { moved: false };
                        setSel({ anchor: w.index, focus: w.index, at: words });
                        setPlayhead(Math.ceil((w.startMs * comp.fps) / 1000));
                      }}
                      onMouseEnter={() => {
                        if (!drag.current) return;
                        drag.current.moved = true;
                        setSel((s) => (s ? { ...s, focus: w.index } : s));
                      }}
                      className={cn(
                        "cursor-text rounded-[3px] py-px",
                        selected && "bg-accent/30 text-text-100",
                        w.index === current && "text-text-100 shadow-[inset_0_-2px_0_var(--accent)]",
                      )}
                    >
                      {w.text}
                    </span>
                    {w.index < b && " "}
                  </span>
                );
              })}
            </p>
          </div>
        ))}
      </div>
      {range && (
        <div className="m-2 flex items-center gap-2 rounded-[8px] border border-bg-300 bg-bg-100 py-1.5 pl-2.5 pr-1.5">
          <div className="min-w-0">
            <div className="truncate text-[12px] font-medium text-text-100">{(count === 1 ? t.transcriptSelectionOne : t.transcriptSelection).replace("{n}", String(count)).replace("{secs}", secs(cutFrames))}</div>
            <div className="truncate text-[11px] text-text-400">{t.transcriptSelectionHint}</div>
          </div>
          <Button variant="primary" className="ml-auto h-7 shrink-0 text-[12px]" onClick={cutSelection}>
            <Scissors className="h-3.5 w-3.5" />
            {t.transcriptCut}
            <kbd className="rounded-[4px] border border-bg-0/35 px-1 font-sans text-[10.5px] text-bg-0">{t.transcriptDeleteKey}</kbd>
          </Button>
        </div>
      )}
    </div>
  );
}
