import { useEffect, useState, type CSSProperties } from "react";
import { cn } from "@/lib/utils";
import { tipAt, type Heading } from "@/lib/artifacts/design/followNyxs";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, MousePointer2, X } from "./claudeIcons";

// Nyxs at work on the canvas: a card on an empty page while it makes the first
// artboards, "Following Nyxs" while the view goes to each one it changes, and a chip for those it
// made out of view.

const VIOLET = "#7c5cf0";
const BLUE = "#2a78d6";
const TIPS = ["tipDoubleClickText", "tipCommentRevise", "tipDragPicture", "tipAutosave", "tipDragTitle", "tipSelectComment"] as const;
const ARROW = { n: ArrowUp, e: ArrowRight, s: ArrowDown, w: ArrowLeft };
const WHERE = { n: "whereAbove", e: "whereRight", s: "whereBelow", w: "whereLeft" } as const;

// A skeleton of the artboard to come, with a violet sheen going across it.
const SHEEN: CSSProperties = {
  backgroundImage: `linear-gradient(90deg, transparent 33.333%, ${VIOLET}2e 50%, transparent 66.667%), linear-gradient(${VIOLET}14, ${VIOLET}14)`,
  backgroundSize: "300% 100%, auto",
  backgroundRepeat: "no-repeat",
  animation: "textShimmer 2.4s steps(72) infinite",
};
// As wide as fits the screen, with the 4:3 box and the bar above it.
const WIDTH = "min(1600px, calc(100cqw - 96px), calc(125cqh - 120px))";

/** An empty page while Nyxs works on it: the skeleton, its cursor and a tip every 5 s. */
export function CreationCard({ since, t }: { since: number; t: Record<string, string> }) {
  const [now, setNow] = useState(() => Date.now());
  const tip = tipAt(now - since, TIPS.length);
  useEffect(() => {
    const ms = now - since;
    const wait = ms < 3000 ? 3000 - ms : 5000 - ((ms - 3000) % 5000);
    const id = setTimeout(() => setNow(Date.now()), wait + 20);
    return () => clearTimeout(id);
  }, [now, since]);
  const words = tip < 0 ? t.nyxsWorkingDots : t[TIPS[tip]];
  return (
    <div className="pointer-events-none absolute inset-0 z-[5] flex items-center justify-center [container-type:size]" data-testid="creation-card">
      <div className="relative flex flex-col gap-3" aria-hidden="true">
        <div className="aspect-[20/1] rounded-[8px] motion-reduce:[animation:none]" style={{ ...SHEEN, width: WIDTH }} />
        <div className="aspect-[4/3] rounded-[8px] motion-reduce:[animation:none]" style={{ ...SHEEN, width: WIDTH }} />
        <div className="absolute inset-x-0 bottom-0 flex aspect-[4/3] items-center justify-center pb-12">
          <div className="flex items-start">
            <MousePointer2 className="h-5 w-5 shrink-0 -rotate-6" fill="currentColor" style={{ color: VIOLET }} />
            <span key={tip} className="mt-4 rounded-[6px] px-2 py-1 text-[13px] font-medium text-white animate-[fadeIn_120ms_ease-out]" style={{ background: VIOLET }}>
              {words}
            </span>
          </div>
        </div>
      </div>
      <span className="sr-only" role="status">
        {t.nyxsWorkingDots}
      </span>
    </div>
  );
}

/** "Following Nyxs · ×" on top, and "↗ N new · ×" toward the artboards it made out of view. */
export function FollowNyxs({
  following,
  unseen,
  heading,
  onStop,
  onShow,
  onHide,
  t,
}: {
  following: boolean;
  unseen: number;
  heading: Heading;
  onStop: () => void;
  onShow: () => void;
  onHide: () => void;
  t: Record<string, string>;
}) {
  if (!following && unseen === 0) return null;
  const Arrow = ARROW[heading];
  const where = t[WHERE[heading]];
  const goTo = (unseen === 1 ? t.goToNewOne : t.goToNew).replace("{count}", String(unseen)).replace("{where}", where);
  const chip = unseen > 0 && (
    <div
      role="group"
      aria-label={t.newWhileNyxsWorks}
      data-heading={heading}
      // Its own clicks: the canvas under it mustn't start a selection with them.
      onPointerDown={(e) => e.stopPropagation()}
      className={cn(
        "pointer-events-auto flex w-max items-center gap-0.5 rounded-[8px] p-[3px] text-[13px] text-white shadow-lg animate-[fadeIn_160ms_ease-out]",
        heading === "e" && "absolute right-4 top-1/2 -translate-y-1/2",
        heading === "w" && "absolute left-4 top-1/2 -translate-y-1/2",
        heading === "s" && "absolute inset-x-0 bottom-[76px] mx-auto",
      )}
      style={{ background: BLUE }}
    >
      <button type="button" onClick={onShow} aria-label={goTo} data-tooltip={goTo} className="flex h-7 items-center gap-1.5 rounded-[6px] px-2 hover:bg-white/15 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white">
        <Arrow className="h-3.5 w-3.5" />
        {unseen === 1 ? t.nNewOne : t.nNew.replace("{count}", String(unseen))}
      </button>
      <button type="button" onClick={onHide} aria-label={t.hideNotice} data-tooltip={t.hideNoticeTip} className="flex h-7 w-7 items-center justify-center rounded-[6px] hover:bg-white/15 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white">
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
  return (
    <div className={cn("pointer-events-none absolute inset-0 z-[29]", following && "shadow-[inset_0_0_0_3px_var(--color-accent)]")} data-testid="follow-nyxs">
      <div className="absolute inset-x-0 top-[60px] flex flex-col items-center gap-2">
        {following && (
          <div role="status" aria-label={t.followingNyxs} onPointerDown={(e) => e.stopPropagation()} className="pointer-events-auto flex max-w-[calc(100%-24px)] items-center gap-2 rounded-[8px] border border-bg-300 bg-bg-100 py-[5px] pl-3 pr-[5px] text-[13px] text-text-100 shadow-lg animate-[fadeIn_160ms_ease-out]">
            <i className="h-2.5 w-2.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
            <span className="truncate">{t.followingNyxs}</span>
            <button type="button" onClick={onStop} aria-label={t.stopFollowing} data-tooltip={t.stopFollowingTip} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-text-300 hover:bg-bg-200 hover:text-text-100">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
        {heading === "n" && chip}
      </div>
      {heading !== "n" && chip}
    </div>
  );
}
