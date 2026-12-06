import { useState } from "react";
import { Download, Image, FilterLines, Lock, Maximize2, Pencil, Play, Square, TriangleAlert } from "@/components/artifacts/design/claudeIcons";
import { cn } from "@/lib/utils";
import type { ArtboardItem } from "@/lib/artifacts/design/model";
import type { View } from "@/lib/artifacts/design/viewport";
import { CascadeMenu, MenuItem, type MenuAnchor } from "../CascadeMenu";
import { ExportMenu } from "./ExportMenu";
import type { ExportKind } from "./exportDesign";

const CHIP = "pointer-events-auto flex h-6 items-center gap-1 rounded-[5px] px-1.5 text-[12px] text-text-300 hover:bg-bg-200 hover:text-text-100";

/** The band above an artboard on the canvas, as Claude's: its title (click selects, drag moves,
 *  double click renames) and, on hover or when selected, its chips: Tweaks, Open full window,
 *  Export and, on a prototype, Play. It keeps its size at any zoom. */
export function ArtboardHeader({
  board,
  view,
  selected,
  playing,
  isCover,
  selectedCount,
  onSelect,
  onDragStart,
  onRename,
  onMenu,
  onExpand,
  onPlay,
  onStop,
  onTweaks,
  onExport,
  errors = 0,
  onErrors,
  t,
}: {
  board: ArtboardItem;
  view: View;
  selected: boolean;
  playing: boolean;
  isCover: boolean;
  selectedCount: number;
  onSelect: (shift: boolean) => void;
  onDragStart: (e: React.PointerEvent) => void;
  onRename: () => void;
  onMenu: (x: number, y: number) => void;
  onExpand: () => void;
  onPlay: (how: "canvas" | "full") => void;
  onStop: () => void;
  onTweaks: () => void;
  onExport: (kind: ExportKind) => void;
  /** Script errors on its page not dismissed: a notice that opens the errors panel. */
  errors?: number;
  onErrors?: () => void;
  t: Record<string, string>;
}) {
  const [menu, setMenu] = useState<{ which: "export" | "play"; anchor: MenuAnchor } | null>(null);
  const x = board.x * view.zoom + view.x;
  const y = board.y * view.zoom + view.y;
  const w = board.w * view.zoom;
  const open = (which: "export" | "play") => (e: React.MouseEvent<HTMLElement>) =>
    setMenu(menu?.which === which ? null : { which, anchor: { rect: e.currentTarget.getBoundingClientRect(), align: "end" } });
  const chips = selected || playing || !!menu;
  return (
    <div
      className="group/board absolute flex h-7 items-center gap-1"
      style={{ left: x, top: y - 30, width: Math.max(w, 60) }}
      // The whole row's right click is the artboard's menu (its buttons included), never the
      // browser's, and the canvas below doesn't pan with it.
      onPointerDown={(e) => {
        if (e.button === 2) e.stopPropagation();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onMenu(e.clientX, e.clientY);
      }}
    >
      <button
        type="button"
        onPointerDown={(e) => {
          // The right button is the title's menu: the canvas below mustn't start a pan with it
          // (its release would close the menu just opened).
          if (e.button === 2) e.stopPropagation();
          if (e.button !== 0) return;
          e.stopPropagation();
          onSelect(e.shiftKey);
          onDragStart(e);
        }}
        onDoubleClick={onRename}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onMenu(e.clientX, e.clientY);
        }}
        aria-label={t.artboardLabel.replace("{title}", board.title)}
        className={cn("pointer-events-auto flex min-w-0 items-center gap-1 truncate text-left text-[12px]", selected ? "text-[#2a78d6]" : "text-text-300 hover:text-text-100", board.locked ? "cursor-default" : "cursor-grab")}
      >
        {board.locked && <Lock className="h-3 w-3 shrink-0" />}
        {isCover && <Image className="h-3 w-3 shrink-0" aria-label={t.thumbnail} />}
        <span className="truncate">{board.title}</span>
      </button>
      {errors > 0 && (
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onErrors}
          aria-label={t.errorsOnArtboard.replace("{title}", board.title)}
          className="pointer-events-auto flex h-5 shrink-0 items-center gap-0.5 rounded-[4px] px-1 text-[11px] tabular-nums text-[#b26b00] hover:bg-bg-200 dark:text-[#e6a23c]"
        >
          <TriangleAlert className="h-3 w-3" />
          {errors}
        </button>
      )}
      <div onPointerDown={(e) => e.stopPropagation()} className={cn("ml-auto flex shrink-0 items-center gap-0.5", chips ? "opacity-100" : "opacity-0 group-hover/board:opacity-100")}>
        {playing ? (
          <>
            <button type="button" className={CHIP} onClick={onStop} aria-label={t.editTitle.replace("{title}", board.title)}>
              <Pencil className="h-3.5 w-3.5" />
              {t.edit}
            </button>
            <button type="button" className={CHIP} onClick={onStop} aria-label={t.stopTitle.replace("{title}", board.title)}>
              <Square className="h-3.5 w-3.5" />
              {t.stop}
            </button>
          </>
        ) : (
          <>
            <button type="button" className={CHIP} onClick={onTweaks} aria-label={t.showTweaks} data-tooltip={t.showTweaks}>
              <FilterLines className="h-3.5 w-3.5" />
            </button>
            <button type="button" className={CHIP} onClick={onExpand} aria-label={t.openFullWindowTitle.replace("{title}", board.title)} data-tooltip={t.openFullWindow}>
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
            <button type="button" data-menu-trigger className={CHIP} onClick={open("export")} aria-label={t.exportArtboard} data-tooltip={t.exportArtboard}>
              <Download className="h-3.5 w-3.5" />
            </button>
            {board.interactive && (
              <button type="button" data-menu-trigger className={CHIP} onClick={open("play")} aria-label={t.playPrototype.replace("{title}", board.title)}>
                <Play className="h-3.5 w-3.5" />
                {t.play}
              </button>
            )}
          </>
        )}
      </div>
      {menu?.which === "export" && <ExportMenu anchor={menu.anchor} board={board} selectedCount={selectedCount} onExport={onExport} onClose={() => setMenu(null)} t={t} />}
      {menu?.which === "play" && (
        <CascadeMenu anchor={menu.anchor} width={260} onClose={() => setMenu(null)}>
          <MenuItem label={t.playOnCanvas} onSelect={() => onPlay("canvas")} />
          <MenuItem label={t.playFullScreen} onSelect={() => onPlay("full")} />
        </CascadeMenu>
      )}
    </div>
  );
}
