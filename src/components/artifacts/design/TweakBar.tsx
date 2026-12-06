import { useEffect, useState } from "react";
import { ChevronDown } from "@/components/artifacts/design/claudeIcons";
import { ask, onPageEvent } from "@/lib/artifacts/design/boardBridge";
import { parseColor } from "@/lib/artifacts/design/colors";
import { boardOfWindow, frameFor } from "@/lib/artifacts/design/frames";
import type { ArtboardItem } from "@/lib/artifacts/design/model";
import { tweakLabel } from "@/lib/artifacts/design/tweaks";

type Var = { name: string; value: string };

/** How many tweaks show as chips before "+n". */
const CHIPS = 3;

/** Claude's tweaks bar under an artboard on the canvas: its first tweaks as chips (name and value
 *  or swatch) and how many more, each opening the Tweaks tab on it. Only for artboards with tweaks. */
export function TweakBar({
  board,
  left,
  top,
  onOpen,
  t,
}: {
  board: ArtboardItem;
  left: number;
  top: number;
  onOpen: () => void;
  t: Record<string, string>;
}) {
  const [vars, setVars] = useState<Var[]>([]);
  const id = board.id;
  useEffect(() => {
    let alive = true;
    const load = () =>
      void ask<Var[]>(frameFor(id), "vars").then((v) => {
        if (alive && v) setVars(v);
      });
    load();
    const off = onPageEvent((win, e) => {
      if (
        boardOfWindow(win)?.replace(/@.*$/, "") === id &&
        (e.type === "ready" || e.type === "changed")
      )
        load();
    });
    return () => {
      alive = false;
      off();
    };
  }, [id]);
  if (!vars.length) return null;
  const more = vars.length - CHIPS;
  return (
    <div
      className="pointer-events-auto absolute flex h-9 items-center gap-1"
      style={{ left, top }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {vars.slice(0, CHIPS).map((v) => {
        const color = parseColor(v.value);
        return (
          <button
            key={v.name}
            type="button"
            onClick={onOpen}
            className="flex h-7 max-w-[180px] items-center gap-1.5 rounded-[6px] border border-bg-300 bg-bg-100 px-2 text-[12px] text-text-200 shadow-sm hover:bg-bg-200"
          >
            <span className="truncate">{tweakLabel(v.name)}</span>
            {color ? (
              <span
                className="h-3 w-3 shrink-0 rounded-[3px] ring-1 ring-black/15"
                style={{ background: v.value }}
              />
            ) : (
              <span className="truncate text-text-400">{v.value}</span>
            )}
            <ChevronDown className="h-3 w-3 shrink-0 text-text-400" />
          </button>
        );
      })}
      {more > 0 && (
        <button
          type="button"
          onClick={onOpen}
          aria-label={t.showAllTweaks}
          className="h-7 rounded-[6px] px-1.5 text-[12px] text-text-300 hover:bg-bg-200 hover:text-text-100"
        >
          +{more}
        </button>
      )}
      <button
        type="button"
        onClick={onOpen}
        className="h-7 whitespace-nowrap rounded-[6px] px-1.5 text-[12px] text-text-400 hover:bg-bg-200 hover:text-text-100"
      >
        {vars.length === 1
          ? t.oneTweak
          : t.nTweaks.replace("{n}", String(vars.length))}
      </button>
    </div>
  );
}
