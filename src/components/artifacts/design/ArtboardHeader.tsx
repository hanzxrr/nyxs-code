import { useRef, useState } from "react";
import { Download, Image, FilterLines, Lock, Maximize2, Pencil, Play, Square, TriangleAlert } from "@/components/artifacts/design/claudeIcons";
import { cn } from "@/lib/utils";
import type { ArtboardItem } from "@/lib/artifacts/design/model";
import type { View } from "@/lib/artifacts/design/viewport";
import { CascadeMenu, MenuItem, type MenuAnchor } from "../CascadeMenu";
import { ExportMenu } from "./ExportMenu";
import type { ExportKind } from "./exportDesign";

const CHIP = "pointer-events-auto flex h-6 shrink-0 items-center gap-1 rounded-[5px] px-1.5 text-[12px] text-text-300 hover:bg-bg-200 hover:text-text-100";

// A narrow header: the band is as wide as the artboard (a `hdr` container) and its chips
// step out one by one below these widths, the leftmost last, so the title always shows. A chip
// with the focus or its menu open stays. Literal strings, so Tailwind finds them.
const BY_POSITION = [
  "@max-[5.625rem]/hdr:not-[:focus-visible,[aria-expanded=true],:has(:focus-visible,[aria-expanded=true])]:sr-only",
  "@max-[7.25rem]/hdr:not-[:focus-visible,[aria-expanded=true],:has(:focus-visible,[aria-expanded=true])]:sr-only",
  "@max-[8.875rem]/hdr:not-[:focus-visible,[aria-expanded=true],:has(:focus-visible,[aria-expanded=true])]:sr-only",
  "@max-[10.5rem]/hdr:not-[:focus-visible,[aria-expanded=true],:has(:focus-visible,[aria-expanded=true])]:sr-only",
];
// With Play, which needs more room: the notice, Tweaks and Export go first, Play's word, then Play.
const PLAY_ERRORS = "@max-[12.125rem]/hdr:not-[:focus-visible,[aria-expanded=true],:has(:focus-visible,[aria-expanded=true])]:sr-only";
const PLAY_TWEAKS = "@max-[10.5rem]/hdr:not-[:focus-visible,[aria-expanded=true],:has(:focus-visible,[aria-expanded=true])]:sr-only";
const PLAY_EXPORT = "@max-[8.75rem]/hdr:not-[:focus-visible,[aria-expanded=true],:has(:focus-visible,[aria-expanded=true])]:sr-only";
const PLAY_CHIP = "@max-[3.75rem]/hdr:not-[:focus-visible,[aria-expanded=true],:has(:focus-visible,[aria-expanded=true])]:sr-only";
const PLAY_WORD = "@max-[5.25rem]/hdr:hidden";

/** The band above an artboard on the canvas: its title (click selects, drag moves,
 *  double click renames) and, on hover or when selected, its chips: Tweaks, Open full window and
 *  Export, or on a prototype Tweaks, Export and Play (whose menu plays it full screen). It keeps
 *  its size at any zoom. */
export function ArtboardHeader({
  board,
  view,
  selected,
  playing,
  isCover,
  selectedCount,
  pageBoards,
  onSelect,
  onDragStart,
  onRename,
  renaming = false,
  onRenameDone,
  onMenu,
  onExpand,
  onPlay,
  onStop,
  onTweaks,
  tweaksOpen = false,
  onExport,
  errors = 0,
  firstError,
  onErrors,
  t,
}: {
  board: ArtboardItem;
  view: View;
  selected: boolean;
  playing: boolean;
  isCover: boolean;
  selectedCount: number;
  /** The page's framed artboards, for the export menu's counts. */
  pageBoards?: number;
  onSelect: (shift: boolean) => void;
  onDragStart: (e: React.PointerEvent) => void;
  onRename: () => void;
  /** Its title is being renamed in place: Enter or leaving keeps it, Esc doesn't. */
  renaming?: boolean;
  onRenameDone?: (name: string | null) => void;
  onMenu: (x: number, y: number) => void;
  onExpand: () => void;
  onPlay: (how: "canvas" | "full") => void;
  onStop: () => void;
  onTweaks: () => void;
  /** Its tweaks are showing in the inspector: the chip hides them. */
  tweaksOpen?: boolean;
  onExport: (kind: ExportKind) => void;
  /** Script errors on its page not dismissed: a notice that opens the errors panel. */
  errors?: number;
  /** The first of them, the notice's tooltip. */
  firstError?: string;
  onErrors?: () => void;
  t: Record<string, string>;
}) {
  const [menu, setMenu] = useState<{
    which: "export" | "play";
    anchor: MenuAnchor;
  } | null>(null);
  const x = board.x * view.zoom + view.x;
  const y = board.y * view.zoom + view.y;
  const w = board.w * view.zoom;
  const open = (which: "export" | "play") => (e: React.MouseEvent<HTMLElement>) =>
    setMenu(
      menu?.which === which
        ? null
        : {
            which,
            anchor: {
              rect: e.currentTarget.getBoundingClientRect(),
              align: "end",
            },
          },
    );
  // Hidden chips take no room (the title keeps it); hover or the keyboard brings them back.
  const lastPress = useRef(0);
  const shown = selected || playing || !!menu ? "" : "hidden group-hover/board:flex group-focus-within/board:flex";
  const play = board.interactive && !playing;
  const tweaksAt = errors > 0 ? 1 : 0;
  const exportAt = tweaksAt + 2;
  return (
    <div
      className="group/board @container/hdr absolute flex h-7 items-center gap-1"
      style={{ left: x, top: y - 30, width: w }}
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
      {renaming ? (
        <input
          autoFocus
          defaultValue={board.title}
          aria-label={t.artboardName}
          maxLength={120}
          onFocus={(e) => e.currentTarget.select()}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") onRenameDone?.(null);
          }}
          onBlur={(e) => onRenameDone?.(e.currentTarget.value)}
          className="pointer-events-auto h-6 min-w-0 flex-1 rounded-[4px] border border-[#2a78d6] bg-bg-0 px-1 text-[12px] text-text-100 outline-none"
        />
      ) : (
        <button
          type="button"
          onPointerDown={(e) => {
            // The right button is the title's menu: the canvas below mustn't start a pan with it
            // (its release would close the menu just opened).
            if (e.button === 2) e.stopPropagation();
            if (e.button !== 0) return;
            e.stopPropagation();
            // The drag captures the pointer on the canvas, so the second press is the double click.
            const now = e.timeStamp;
            if (!e.shiftKey && now - lastPress.current < 400) {
              lastPress.current = 0;
              // After the press's own focus change, or it would blur the field just opened.
              setTimeout(onRename);
              return;
            }
            lastPress.current = now;
            onSelect(e.shiftKey);
            onDragStart(e);
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onMenu(e.clientX, e.clientY);
          }}
          aria-label={t.artboardLabel.replace("{title}", board.title)}
          className={cn(
            "pointer-events-auto flex min-w-0 items-center gap-1 truncate text-left text-[12px]",
            selected ? "text-[#2a78d6]" : "text-text-300 hover:text-text-100",
            board.locked ? "cursor-default" : "cursor-grab",
          )}
        >
          {board.locked && <Lock className="h-3 w-3 shrink-0" />}
          {isCover && <Image className="h-3 w-3 shrink-0" aria-label={t.thumbnail} />}
          <span className="truncate">{board.title}</span>
        </button>
      )}
      <div onPointerDown={(e) => e.stopPropagation()} className="ml-auto flex shrink-0 items-center gap-0.5">
        {errors > 0 && (
          <button
            type="button"
            onClick={onErrors}
            aria-label={t.showErrorNotice.replace("{title}", board.title)}
            data-tooltip={firstError}
            className={cn(CHIP, "text-red-500 hover:text-red-500 dark:text-red-400", play ? PLAY_ERRORS : BY_POSITION[0])}
          >
            <TriangleAlert className="h-3.5 w-3.5" />
          </button>
        )}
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
            <button
              type="button"
              className={cn(CHIP, shown, tweaksOpen && "bg-bg-200 text-text-100", play ? PLAY_TWEAKS : BY_POSITION[tweaksAt])}
              onClick={onTweaks}
              aria-pressed={tweaksOpen}
              aria-label={t.tweaksForArtboard.replace("{title}", board.title)}
              data-tooltip={tweaksOpen ? t.hideTweaks : t.showTweaks}
            >
              <FilterLines className="h-3.5 w-3.5" />
            </button>
            {!play && (
              <button
                type="button"
                className={cn(CHIP, shown, BY_POSITION[tweaksAt + 1])}
                onClick={onExpand}
                aria-label={t.openFullWindowTitle.replace("{title}", board.title)}
                data-tooltip={t.openFullWindow}
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              data-menu-trigger
              aria-expanded={menu?.which === "export"}
              className={cn(CHIP, shown, play ? PLAY_EXPORT : BY_POSITION[exportAt])}
              onClick={open("export")}
              aria-label={t.exportArtboard}
              data-tooltip={t.exportArtboard}
            >
              <Download className="h-3.5 w-3.5" />
            </button>
            {play && (
              <button
                type="button"
                data-menu-trigger
                aria-expanded={menu?.which === "play"}
                className={cn(CHIP, shown, PLAY_CHIP)}
                onClick={open("play")}
                aria-label={t.playPrototype.replace("{title}", board.title)}
              >
                <Play className="h-3.5 w-3.5" />
                <span className={PLAY_WORD}>{t.play}</span>
              </button>
            )}
          </>
        )}
      </div>
      {menu?.which === "export" && <ExportMenu anchor={menu.anchor} board={board} selectedCount={selectedCount} pageBoards={pageBoards} onExport={onExport} onClose={() => setMenu(null)} t={t} />}
      {menu?.which === "play" && (
        <CascadeMenu anchor={menu.anchor} width={260} onClose={() => setMenu(null)}>
          <MenuItem label={t.playOnCanvas} onSelect={() => onPlay("canvas")} />
          <MenuItem label={t.playFullScreen} onSelect={() => onPlay("full")} />
        </CascadeMenu>
      )}
    </div>
  );
}
