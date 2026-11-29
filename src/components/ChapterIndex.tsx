import { memo, useEffect, useRef, useState, type RefObject } from "react";
import { Bookmark, Check, ChevronDown } from "lucide-react";
import type { Chapter } from "@/lib/chapters";
import { useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** Fewer chapters than this and there is nothing to jump between. */
const MIN_CHAPTERS = 2;
/** A divider this close under the top of the chat counts as the chapter being read. */
const READING_OFFSET_PX = 48;

const dividerOf = (root: HTMLElement | null, id: string) =>
  root?.querySelector<HTMLElement>(`[data-chapter-id="${CSS.escape(id)}"]`) ?? null;

/**
 * The floating index of the session's chapters (chapters.ts), over the top right of the chat: it
 * names the chapter being read and lists them all to jump to one. A chapter in a message not drawn
 * yet draws the earlier ones first (`onShowEarlier`, as reaching the top does). It jumps straight
 * there, with no scroll animation, like the Changes view and the minimap.
 */
function ChapterIndexView({
  containerRef,
  chapters,
  visibleCount,
  onShowEarlier,
}: {
  containerRef: RefObject<HTMLDivElement | null>;
  chapters: Chapter[];
  /** How many messages the transcript draws: a jump waits for it to grow. */
  visibleCount: number;
  onShowEarlier: () => void;
}) {
  const t = useTranslations().chatUi;
  const [open, setOpen] = useState(false);
  const [reading, setReading] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  // Draws earlier messages at most this many times for one jump: a divider that never shows
  // (its message failed to render) mustn't draw the whole chat.
  const triesRef = useRef(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const signature = chapters.map((c) => c.id).join("|");

  // The chapter being read: the last divider above the top of the chat, found on scroll only.
  useEffect(() => {
    const viewport = containerRef.current;
    if (!viewport || !signature) return;
    const ids = signature.split("|");
    let frame = 0;
    const update = () => {
      const top = viewport.getBoundingClientRect().top + READING_OFFSET_PX;
      let current: string | null = null;
      for (const id of ids) {
        const el = dividerOf(viewport, id);
        if (el && el.getBoundingClientRect().top <= top) current = id;
      }
      setReading(current);
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    viewport.addEventListener("scroll", schedule, { passive: true });
    update();
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener("scroll", schedule);
    };
  }, [containerRef, signature]);

  // A jump to a chapter not drawn yet goes on once the earlier messages are.
  useEffect(() => {
    if (!pending) return;
    const el = dividerOf(containerRef.current, pending);
    if (el) {
      el.scrollIntoView({ block: "start", behavior: "instant" });
      setPending(null);
    } else if (chapters.some((c) => c.id === pending) && triesRef.current++ < 25) {
      onShowEarlier();
    } else {
      setPending(null);
    }
  }, [pending, visibleCount, chapters, containerRef, onShowEarlier]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (chapters.length < MIN_CHAPTERS) return null;
  const current = chapters.find((c) => c.id === reading) ?? null;

  return (
    <div ref={rootRef} className="absolute right-4 top-2 z-20">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={t.chapters}
        className={cn(
          "flex max-w-[220px] items-center gap-1.5 rounded-[6px] border border-bg-300 bg-bg-100 px-2 py-1 text-[12px] text-text-300 shadow-sm transition-colors hover:bg-bg-200 hover:text-text-100",
          open && "bg-bg-200 text-text-100",
        )}
      >
        <Bookmark className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <span className="min-w-0 truncate">{current?.title ?? t.chapters}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-text-400" aria-hidden />
      </button>
      {open && (
        <div role="menu" aria-label={t.chapters} className="absolute right-0 top-full mt-1 max-h-80 w-60 overflow-y-auto custom-scrollbar rounded-[8px] border border-bg-300 bg-bg-100 p-1 shadow-2xl">
          {chapters.map((c, i) => (
            <button
              key={c.id}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                triesRef.current = 0;
                setPending(c.id);
              }}
              className="flex w-full items-center gap-2 rounded-[5px] px-2.5 py-1.5 text-left text-[13px] text-text-200 transition-colors hover:bg-bg-200"
            >
              <span className="w-4 shrink-0 text-right text-[12px] tabular-nums text-text-500">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate">{c.title}</span>
              {c.id === reading && <Check className="h-4 w-4 shrink-0 text-accent" aria-hidden />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Memoized: the transcript renders on every streamed tick, and the chapters only change with a
// new one (ChatTranscript keeps the same array until then).
export const ChapterIndex = memo(ChapterIndexView);
