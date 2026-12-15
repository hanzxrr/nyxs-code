import { useRef, useState, type ReactNode } from "react";
import { ChevronLeft, Download, Ellipsis, LayoutGrid, Maximize, Play, SlidersHorizontal, Square, TriangleAlert, Undo2 } from "@/components/artifacts/design/claudeIcons";
import { Check, ChevronDown } from "@/components/artifacts/design/claudeIconsBasic";
import { useTranslations } from "@/lib/i18n";
import { keys } from "@/lib/artifacts/design/keys";
import { cn } from "@/lib/utils";
import { MAX_ZOOM, MIN_ZOOM, percent, ZOOM_STEPS } from "@/lib/artifacts/design/viewport";
import type { ArtboardItem, Page } from "@/lib/artifacts/design/model";
import { CascadeMenu, MenuHeading, MenuItem, MenuSeparator, type MenuAnchor } from "../CascadeMenu";
import { ExportMenu } from "./ExportMenu";
import type { ExportKind } from "./exportDesign";

const BAR = "pointer-events-auto flex items-center gap-0.5 rounded-[8px] border border-bg-300 bg-bg-100 p-1 shadow-sm";
const iconButton = (on = false) => cn("flex h-7 w-7 items-center justify-center rounded-[6px] transition-colors", on ? "bg-accent/15 text-accent" : "text-text-200 hover:bg-bg-200 hover:text-text-100");

export type DesignViewMode = "canvas" | "prototype";

/** The canvas while its design loads: the bar's controls, not usable yet, over a stand-in artboard. */
export function DesignLoading() {
  const t = useTranslations().design as unknown as Record<string, string>;
  const later = t.availableOnceLoaded;
  // aria-disabled (not disabled) so the pointer still finds the button and shows why.
  return (
    <div role="status" aria-label={t.loading} className="relative flex min-h-0 flex-1 overflow-hidden">
      <div className="pointer-events-none absolute right-3 top-3 z-30 flex">
        <div className={BAR}>
          <button type="button" aria-disabled="true" aria-label={t.play} data-tooltip={later} className="flex h-7 w-7 cursor-default items-center justify-center rounded-[6px] text-text-200 opacity-40">
            <Play className="h-4 w-4" />
          </button>
          <button type="button" aria-disabled="true" aria-label={t.properties} data-tooltip={later} className="flex h-7 w-7 cursor-default items-center justify-center rounded-[6px] text-text-200 opacity-40">
            <SlidersHorizontal className="h-4 w-4" />
          </button>
          <button type="button" aria-disabled="true" aria-label={t.zoom} data-tooltip={later} className="ml-1 flex h-7 cursor-default items-center gap-1 rounded-[6px] px-2 text-[13px] tabular-nums text-text-100 opacity-40">
            100%
            <ChevronDown className="h-3 w-3 text-text-400" />
          </button>
        </div>
      </div>
      <div className="flex h-full w-full items-start justify-center px-8 pt-16" aria-hidden>
        <div className="flex w-full max-w-[45rem] flex-col gap-1.5">
          <span className="h-3.5 w-[9ch] animate-pulse rounded-[4px] bg-bg-200" />
          <div className="aspect-[11/7] w-full animate-pulse rounded-[6px] bg-bg-200" />
        </div>
      </div>
    </div>
  );
}

type Screen = { board: ArtboardItem; page: Page };

export interface TopBarProps {
  pages: Page[];
  pageId: string;
  onPage: (id: string) => void;
  onNewPage: () => void;
  onRenamePage: (id: string) => void;
  onDeletePage: (id: string) => void;
  onMovePage: (id: string, dir: -1 | 1) => void;
  /** A page dragged to a place in the pages menu. */
  onMovePageTo: (id: string, to: number) => void;
  onCopyPageLink: (id: string) => void;
  mode: DesignViewMode;
  onMode: (m: DesignViewMode) => void;
  expanded: ArtboardItem | null;
  onBack: () => void;
  screens: Screen[];
  screenId: string | null;
  onScreen: (id: string) => void;
  boards: Screen[];
  onPlay: (id: string) => void;
  onFullscreen: () => void;
  inspectorOpen: boolean;
  onInspector: () => void;
  zoom: number;
  zoomPercent: number;
  onZoom: (z: number) => void;
  onZoomStep: (dir: 1 | -1) => void;
  onFit: () => void;
  onFitSelection: (() => void) | null;
  guides: boolean;
  onGuides: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  singleFit: "fill" | "fit";
  onSingleFit: (f: "fill" | "fit") => void;
  onExport: (kind: ExportKind) => void;
  /** Shown before the right bar (the errors chip). */
  extras?: ReactNode;
  /** The save status: saving, saved, or a failed save to try again. */
  save: "saved" | "saving" | "error";
  onRetrySave: () => void;
}

type Which = "page" | "zoom" | "play" | "export" | "undo";

/** The canvas's top bars: on the left the pages (with each page's menu) and the
 *  view (Canvas / Prototype); on the right Play, the properties panel and the zoom. One artboard
 *  open in its own window shows Back to canvas, its name, Export and Fill / Fit instead. */
export function DesignTopBar(p: TopBarProps) {
  const t = useTranslations().design as unknown as Record<string, string>;
  const [menu, setMenu] = useState<{ which: Which; anchor: MenuAnchor } | null>(null);
  const [pageActions, setPageActions] = useState<{ id: string; anchor: MenuAnchor } | null>(null);
  const [drag, setDrag] = useState<{ id: string; over: string | null; after: boolean } | null>(null);
  const pressRef = useRef<{ id: string; y: number; moved: boolean } | null>(null);
  const draggedRef = useRef(false);
  const open = (which: Which, align: "start" | "end") => (e: React.MouseEvent<HTMLElement>) =>
    setMenu(menu?.which === which ? null : { which, anchor: { rect: e.currentTarget.getBoundingClientRect(), align } });
  const page = p.pages.find((x) => x.id === p.pageId);
  const close = () => setMenu(null);
  const prototypes = p.boards.filter((b) => b.board.interactive);
  const statics = p.boards.filter((b) => !b.board.interactive && b.page.id === p.pageId);
  const screen = p.screens.find((s) => s.board.id === p.screenId);
  const fitToggle = (
    <div role="radiogroup" aria-label={t.artboardSize} className="flex items-center rounded-[6px] bg-bg-200/60 p-0.5">
      {(["fill", "fit"] as const).map((f) => (
        <button key={f} type="button" role="radio" aria-checked={p.singleFit === f} data-tooltip={f === "fill" ? t.fillWindow : t.fitOwnSize} onClick={() => p.onSingleFit(f)} className={cn("h-6 rounded-[5px] px-2.5 text-[13px]", p.singleFit === f ? "bg-bg-100 text-text-100 shadow-sm" : "text-text-300 hover:text-text-100")}>
          {f === "fill" ? t.fill : t.fit}
        </button>
      ))}
    </div>
  );

  if (p.expanded) {
    return (
      <>
        <div className="pointer-events-none absolute inset-x-3 top-3 z-30 flex items-center justify-between gap-2">
          <div className={BAR}>
            <button type="button" aria-label={t.backToCanvas} data-tooltip={t.backToCanvas} data-tooltip-kbd="Esc" onClick={p.onBack} className={iconButton()}>
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="max-w-[40vw] truncate px-1.5 text-[13px] text-text-100">{p.expanded.title}</span>
            <button type="button" data-menu-trigger aria-label={t.exportArtboard} data-tooltip={t.exportArtboard} onClick={open("export", "start")} className={iconButton(menu?.which === "export")}>
              <Download className="h-4 w-4" />
            </button>
          </div>
          <div className={BAR}>
            <button type="button" data-menu-trigger aria-label={t.undoOrRedo} onClick={open("undo", "end")} className={cn(iconButton(menu?.which === "undo"), "w-auto gap-0.5 px-1.5")}>
              <Undo2 className="h-4 w-4" />
              <ChevronDown className="h-3 w-3 text-text-400" />
            </button>
            <span className="mx-1 h-5 w-px bg-bg-300" aria-hidden />
            {fitToggle}
          </div>
        </div>
        {menu?.which === "export" && <ExportMenu anchor={menu.anchor} board={p.expanded} selectedCount={1} onExport={p.onExport} onClose={close} t={t} />}
        {menu?.which === "undo" && (
          <CascadeMenu anchor={menu.anchor} width={220} onClose={close} label={t.undoOrRedo}>
            <MenuItem label={t.undo} hint={keys("cmd+z")} disabled={!p.canUndo} reason={t.nothingToUndo} onSelect={p.onUndo} />
            <MenuItem label={t.redo} hint={keys("shift+cmd+z")} disabled={!p.canRedo} reason={t.nothingToRedo} onSelect={p.onRedo} />
          </CascadeMenu>
        )}
      </>
    );
  }

  const proto = p.mode === "prototype";
  return (
    <>
      <div data-design-region="1" className="pointer-events-none absolute left-3 top-3 z-30 flex">
        <div className={BAR}>
          <button
            type="button"
            data-menu-trigger
            data-testid="dc-pages"
            aria-expanded={menu?.which === "page"}
            aria-label={proto ? t.screensLabel.replace("{screen}", screen?.board.title ?? "") : (p.pages.length === 1 ? t.pagesLabelOne : t.pagesLabel).replace("{page}", page?.name ?? "").replace("{count}", String(p.pages.length))}
            data-tooltip={proto ? t.chooseScreen : t.pagesTip}
            onClick={open("page", "start")}
            className={cn("flex h-7 items-center gap-1.5 rounded-[6px] px-2 text-[13px] text-text-100 hover:bg-bg-200", proto ? "max-w-[9rem]" : "max-w-[20rem]", menu?.which === "page" && "bg-bg-200")}
          >
            {!proto && p.pages.length > 1 && <span className="rounded-[4px] bg-bg-200 px-1 text-[11px] tabular-nums text-text-300">{p.pages.length}</span>}
            <span className="truncate">{proto ? screen?.board.title : page?.name}</span>
            <ChevronDown className="h-3 w-3 shrink-0 text-text-400" />
          </button>
          <div role="radiogroup" aria-label={t.view} className="ml-1 flex items-center gap-0.5 rounded-[6px] bg-bg-200/60 p-0.5">
            <button type="button" role="radio" aria-label={t.canvasView} data-tooltip={t.canvasView} aria-checked={!proto} onClick={() => p.onMode("canvas")} className={cn("flex h-6 w-6 items-center justify-center rounded-[5px]", !proto ? "bg-bg-100 text-text-100 shadow-sm" : "text-text-300 hover:text-text-100")}>
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
            <button type="button" role="radio" aria-label={t.prototypeView} data-tooltip={p.boards.length ? t.prototypeView : t.addArtboardForPrototype} aria-checked={proto} aria-disabled={!p.boards.length || undefined} disabled={!p.boards.length} onClick={() => p.onMode("prototype")} className={cn("flex h-6 w-6 items-center justify-center rounded-[5px]", proto ? "bg-bg-100 text-text-100 shadow-sm" : "text-text-300 hover:text-text-100")}>
              <Square className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      <div data-design-region="2" className="pointer-events-none absolute right-3 top-3 z-30 flex items-start gap-2">
        {p.extras}
        <div className={BAR}>
          {p.save === "error" ? (
            <button type="button" onClick={p.onRetrySave} className="mr-1 flex h-7 items-center gap-1.5 rounded-[6px] px-2 text-[12px] text-red-500 hover:bg-bg-200">
              <TriangleAlert className="h-3.5 w-3.5" />
              {t.notSaved}
              <span className="text-text-200 underline-offset-2 hover:underline">{t.retry}</span>
            </button>
          ) : (
            <span role="status" aria-label={p.save === "saving" ? t.saving : t.savedAutomatically} data-tooltip={p.save === "saving" ? t.saving : t.everyChangeSaves} className="mr-0.5 flex h-7 w-6 items-center justify-center text-text-400">
              {p.save === "saving" ? <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-text-400" /> : <Check className="h-3.5 w-3.5" />}
            </span>
          )}
          {proto && (
            <>
              <button type="button" aria-label={t.fullScreen} data-tooltip={t.fullScreen} onClick={p.onFullscreen} className={iconButton()}>
                <Maximize className="h-4 w-4" />
              </button>
              {fitToggle}
              <span className="mx-1 h-5 w-px bg-bg-300" aria-hidden />
            </>
          )}
          <button type="button" aria-label={t.play} data-tooltip={p.boards.length ? t.playArtboard : t.noArtboardsToPlay} data-menu-trigger aria-expanded={menu?.which === "play"} disabled={!p.boards.length} onClick={open("play", "end")} className={cn(iconButton(menu?.which === "play"), !p.boards.length && "opacity-40")}>
            <Play className="h-4 w-4" />
          </button>
          <button type="button" aria-label={t.properties} data-tooltip={p.inspectorOpen ? t.hideProperties : t.showProperties} data-tooltip-kbd={keys("cmd+\\")} aria-pressed={p.inspectorOpen} onClick={p.onInspector} className={iconButton(p.inspectorOpen)}>
            <SlidersHorizontal className="h-4 w-4" />
          </button>
          <button type="button" data-menu-trigger data-testid="dc-zoom" aria-expanded={menu?.which === "zoom"} aria-label={t.zoom} data-tooltip={t.zoomTip} onClick={open("zoom", "end")} className={cn("ml-1 flex h-7 items-center gap-1 rounded-[6px] px-2 text-[13px] tabular-nums text-text-100 hover:bg-bg-200", menu?.which === "zoom" && "bg-bg-200")}>
            {p.zoomPercent}%
            <ChevronDown className="h-3 w-3 text-text-400" />
          </button>
        </div>
      </div>

      {menu?.which === "page" && (
        <CascadeMenu anchor={menu.anchor} width={240} onClose={close} label={proto ? t.screens : t.pages}>
          {proto
            ? p.pages.map((pg) => {
                const list = p.screens.filter((s) => s.page.id === pg.id);
                if (!list.length) return null;
                return (
                  <div key={pg.id}>
                    {p.pages.length > 1 && <MenuHeading>{pg.name}</MenuHeading>}
                    {list.map((s) => (
                      <MenuItem key={s.board.id} label={s.board.title} checked={s.board.id === p.screenId} current={s.board.id === p.screenId} onSelect={() => p.onScreen(s.board.id)} />
                    ))}
                  </div>
                );
              })
            : p.pages.map((pg) => (
                <div
                  key={pg.id}
                  data-page-row={pg.id}
                  // Dragged with the pointer, not HTML5 drag: a native drag blurs the window in
                  // WebView2, and the menu closes on blur.
                  onPointerDown={(e) => {
                    if (e.button !== 0 || p.pages.length < 2) return;
                    pressRef.current = { id: pg.id, y: e.clientY, moved: false };
                    e.currentTarget.setPointerCapture(e.pointerId);
                  }}
                  onPointerMove={(e) => {
                    const press = pressRef.current;
                    if (!press) return;
                    if (!press.moved && Math.abs(e.clientY - press.y) < 4) return;
                    press.moved = true;
                    const rows = [...document.querySelectorAll<HTMLElement>("[data-page-row]")];
                    const row = rows.find((r) => {
                      const b = r.getBoundingClientRect();
                      return e.clientY >= b.top && e.clientY < b.bottom;
                    }) ?? (e.clientY < (rows[0]?.getBoundingClientRect().top ?? 0) ? rows[0] : rows[rows.length - 1]);
                    if (!row) return;
                    const b = row.getBoundingClientRect();
                    const next = { id: press.id, over: row.dataset.pageRow ?? null, after: e.clientY > b.top + b.height / 2 };
                    if (drag?.id !== next.id || drag.over !== next.over || drag.after !== next.after) setDrag(next);
                  }}
                  onPointerUp={() => {
                    const press = pressRef.current;
                    pressRef.current = null;
                    if (!press?.moved || !drag?.over) return setDrag(null);
                    // The click that ends a drag doesn't switch to the page.
                    draggedRef.current = true;
                    const from = p.pages.findIndex((x) => x.id === drag.id);
                    let to = p.pages.findIndex((x) => x.id === drag.over) + (drag.after ? 1 : 0);
                    if (from < to) to--;
                    setDrag(null);
                    if (to !== from) p.onMovePageTo(drag.id, to);
                  }}
                  onPointerCancel={() => {
                    pressRef.current = null;
                    setDrag(null);
                  }}
                  onClickCapture={(e) => {
                    if (!draggedRef.current) return;
                    draggedRef.current = false;
                    e.stopPropagation();
                  }}
                  className={cn("group/page relative touch-none", p.pages.length > 1 && "cursor-grab", drag?.id === pg.id && "opacity-50")}
                >
                  {drag?.over === pg.id && drag.id !== pg.id && <span aria-hidden className={cn("pointer-events-none absolute inset-x-1 z-10 h-0.5 rounded-full bg-accent", drag.after ? "-bottom-px" : "-top-px")} />}
                  <MenuItem
                    label={
                      <span className={cn("block", pg.id === p.pageId ? "pr-8" : "pr-6")}>
                        {pg.name}
                        <span className="sr-only">{t.pageArtboardsSr.replace("{count}", String(pg.items.filter((i) => i.kind === "artboard").length))}</span>
                      </span>
                    }
                    checked={pg.id === p.pageId}
                    onSelect={() => p.onPage(pg.id)}
                  />
                  <button
                    type="button"
                    aria-label={t.pageActions.replace("{name}", pg.name)}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      close();
                      setPageActions({ id: pg.id, anchor: { rect, align: "start" } });
                    }}
                    className={cn("absolute top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-[5px] text-text-300 hover:bg-bg-300 hover:text-text-100", pg.id === p.pageId ? "right-8" : "right-1")}
                  >
                    <Ellipsis className="h-4 w-4" />
                  </button>
                </div>
              ))}
          {!proto && (
            <>
              <MenuSeparator />
              <MenuItem label={t.newPage} onSelect={p.onNewPage} />
            </>
          )}
        </CascadeMenu>
      )}
      {pageActions && (() => {
        const i = p.pages.findIndex((x) => x.id === pageActions.id);
        return (
          <CascadeMenu anchor={pageActions.anchor} width={220} onClose={() => setPageActions(null)} label={t.pageActions.replace("{name}", p.pages[i]?.name ?? "")}>
            <MenuItem label={t.copyPageLink} hint={keys("alt+cmd+l")} onSelect={() => p.onCopyPageLink(pageActions.id)} />
            <MenuItem label={t.rename} onSelect={() => p.onRenamePage(pageActions.id)} />
            <MenuItem label={t.moveUp} disabled={i <= 0} reason={p.pages.length < 2 ? t.onlyPage : t.alreadyFirstPage} onSelect={() => p.onMovePage(pageActions.id, -1)} />
            <MenuItem label={t.moveDown} disabled={i >= p.pages.length - 1} reason={p.pages.length < 2 ? t.onlyPage : t.alreadyLastPage} onSelect={() => p.onMovePage(pageActions.id, 1)} />
            <MenuItem label={t.delete} danger disabled={p.pages.length < 2} reason={t.needOnePage} onSelect={() => p.onDeletePage(pageActions.id)} />
          </CascadeMenu>
        );
      })()}
      {menu?.which === "play" && (
        <CascadeMenu anchor={menu.anchor} width={240} onClose={close} label={t.play}>
          {prototypes.length > 0 && <MenuHeading>{t.prototypes}</MenuHeading>}
          {prototypes.map((b) => (
            <MenuItem key={b.board.id} label={b.board.title} onSelect={() => p.onPlay(b.board.id)} />
          ))}
          {statics.length > 0 && (
            <>
              {prototypes.length > 0 && <MenuSeparator />}
              <MenuHeading>{t.staticArtboards}</MenuHeading>
              {statics.map((b) => (
                <MenuItem key={b.board.id} label={b.board.title} onSelect={() => p.onPlay(b.board.id)} />
              ))}
            </>
          )}
          {!p.boards.length && <p className="px-2 py-1.5 text-[12px] text-text-400">{t.noArtboardsToPlay}</p>}
        </CascadeMenu>
      )}
      {menu?.which === "zoom" && (
        <CascadeMenu anchor={menu.anchor} width={280} onClose={close} label={t.zoom}>
          <MenuItem label={t.zoomIn} hint={keys("cmd+=").replace("=", "+")} disabled={p.zoom >= MAX_ZOOM} onSelect={() => p.onZoomStep(1)} />
          <MenuItem label={t.zoomOut} hint={keys("cmd+-")} disabled={p.zoom <= MIN_ZOOM} onSelect={() => p.onZoomStep(-1)} />
          <MenuItem label={t.fit} hint={keys("shift+1")} onSelect={p.onFit} />
          <MenuItem label={t.zoomToSelection} hint={keys("shift+2")} disabled={!p.onFitSelection} reason={t.selectToZoom} onSelect={() => p.onFitSelection?.()} />
          <MenuSeparator />
          {!ZOOM_STEPS.some((z) => Math.abs(p.zoom - z) < 0.005) && <MenuHeading>{t.zoomNow.replace("{zoom}", percent(p.zoom))}</MenuHeading>}
          {ZOOM_STEPS.map((z) => (
            <MenuItem key={z} label={percent(z)} checked={Math.abs(p.zoom - z) < 0.005} onSelect={() => p.onZoom(z)} />
          ))}
          <MenuSeparator />
          <MenuItem label={t.designGuides} hint={keys("shift+g")} check="box" checked={p.guides} onSelect={p.onGuides} />
        </CascadeMenu>
      )}
    </>
  );
}
