import type { MenuTarget } from "./DesignMenus";
import { useEffect, useRef, useState } from "react";
import { scrubMerges } from "@/lib/artifacts/design/scrub";
import { X } from "@/components/artifacts/design/claudeIcons";
import { cn } from "@/lib/utils";
import { ask, type ColorUse } from "@/lib/artifacts/design/boardBridge";
import { DesignColors, DesignFonts, DesignTypeStyles, mergeTypeStyles, type TypeStyle } from "@/lib/artifacts/design/designColors";
import { editDesign } from "@/lib/artifacts/design/designStore";
import type { ArtboardItem, CanvasItem, DesignComment, DesignDoc, Page } from "@/lib/artifacts/design/model";
import { boxOf } from "@/lib/artifacts/design/model";
import { mapItems, patchItems } from "@/lib/artifacts/design/ops";
import { rememberRectRadius } from "@/lib/artifacts/design/rectRadius";
import { frameFor } from "@/lib/artifacts/design/frames";
import type { Commands, Selection } from "./commands";
import { CommentsPanel } from "./DesignComments";
import { exportBoards } from "./exportDesign";
import { ArtboardProps, GuidesSection, MultiBoardProps } from "./inspector/ArtboardProps";
import { CodeTab } from "./inspector/CodeTab";
import { ElementProps } from "./inspector/ElementProps";
import { InstanceProps } from "./inspector/InstanceProps";
import { INSTANCE_TAG } from "@/lib/artifacts/design/components";
import { EmptyHint } from "./inspector/fields";
import { MultiProps } from "./inspector/MultiProps";
import { LayersTab } from "./inspector/LayersTab";
import { PieceProps } from "./inspector/PieceProps";
import { ThemeTab, TweaksTab } from "./inspector/TweaksTab";

export type InspectorTab = "properties" | "layers" | "code" | "tweaks" | "theme" | "comments";

const WIDTH_KEY = "mc-side/width";

function readWidth(): number {
  try {
    const v = Number(localStorage.getItem(WIDTH_KEY));
    return v >= 285 && v <= 560 ? v : 336;
  } catch {
    return 336;
  }
}

/** The properties panel on the right: Properties, Layers, Code, Tweaks and Theme
 *  (text tabs), and the comments when they're open; 336 px wide, 285–560 by its edge. */
export function DesignInspector({
  codeDrawn,
  tab,
  onTab,
  onClose,
  artifactId,
  doc,
  page,
  sel,
  setSel,
  cmd,
  boards,
  onSelectComment,
  onSendComment,
  onSendAllComments,
  onToast,
  onCopyCommentLink,
  onAddComment,
  focusComment,
  onRenameBoard,
  onMenu,
  onOpenComponent,
  boardOpen,
  t,
}: {
  tab: InspectorTab;
  onTab: (t: InspectorTab) => void;
  onClose: () => void;
  /** The design's artifact: an element's export loads its artboard's page from it. */
  artifactId: string;
  doc: DesignDoc;
  page: Page;
  sel: Selection;
  /** The selected element is drawn by the page's scripts: shown read-only. */
  codeDrawn?: boolean;
  setSel: (s: Selection) => void;
  cmd: Commands;
  boards: ArtboardItem[];
  onSelectComment: (c: DesignComment) => void;
  onSendComment: (c: DesignComment, reply?: string) => void;
  onSendAllComments: (list: DesignComment[]) => void;
  onToast: (text: string) => void;
  onCopyCommentLink: (c: DesignComment) => void;
  onAddComment: () => void;
  /** The thread opened from its pin on the canvas. */
  focusComment?: string | null;
  onRenameBoard: (id: string) => void;
  onMenu: (target: MenuTarget, x: number, y: number) => void;
  onOpenComponent: (name: string) => void;
  /** One artboard is open on its own (its elements are what can be picked). */
  boardOpen?: boolean;
  t: Record<string, string>;
}) {
  const [width, setWidth] = useState(readWidth);
  // Under 600 px the panel takes the whole width; a finger gets at least 376 px.
  const [narrow, setNarrow] = useState(() => window.innerWidth < 600);
  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < 600);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const minWidth = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches ? 376 : 285;
  const drag = useRef<{ x: number; w: number } | null>(null);
  const items = cmd.selectedItems();
  const board = items.length === 1 && items[0].kind === "artboard" ? items[0] : null;
  const piece = items.length === 1 && items[0].kind !== "artboard" ? items[0] : null;
  // The colors the pages use (for the color fields), asked again when another element is chosen.
  const [designColors, setDesignColors] = useState<string[]>([]);
  const [designFonts, setDesignFonts] = useState<string[]>([]);
  const [typeStyles, setTypeStyles] = useState<TypeStyle[]>([]);
  const boardIds = boards.map((b) => b.id).join(",");
  const elId = sel.el?.info.id ?? "";
  useEffect(() => {
    if (!elId) return;
    let alive = true;
    void Promise.all(boardIds.split(",").filter(Boolean).map((id) => ask<ColorUse[]>(frameFor(id), "colors"))).then((lists) => {
      if (!alive) return;
      const uses = new Map<string, number>();
      for (const list of lists) for (const c of list ?? []) uses.set(c.value, (uses.get(c.value) ?? 0) + c.uses);
      setDesignColors([...uses.entries()].sort((x, y) => y[1] - x[1]).map(([v]) => v));
    });
    void Promise.all(boardIds.split(",").filter(Boolean).map((id) => ask<string[]>(frameFor(id), "fonts"))).then((lists) => {
      if (alive) setDesignFonts([...new Set(lists.flatMap((l) => l ?? []))]);
    });
    void Promise.all(boardIds.split(",").filter(Boolean).map((id) => ask<TypeStyle[]>(frameFor(id), "typeStyles"))).then((lists) => {
      if (alive) setTypeStyles(mergeTypeStyles(lists));
    });
    return () => {
      alive = false;
    };
  }, [elId, boardIds]);
  const tweakBoard = sel.el ? (boards.find((b) => b.id === sel.el?.board) ?? null) : (board ?? (boards.length === 1 ? boards[0] : null));
  const [ground, setGround] = useState("#ffffff");
  const elBoard = sel.el?.board;
  useEffect(() => {
    if (!elBoard) return;
    let alive = true;
    void ask<{ background: string }>(frameFor(elBoard), "bodyInfo").then((r) => {
      if (alive && r) setGround(r.background === "rgba(0, 0, 0, 0)" ? "#ffffff" : r.background);
    });
    return () => {
      alive = false;
    };
  }, [elBoard]);

  const patch = (id: string, p: Partial<CanvasItem>) => {
    rememberRectRadius(artifactId, items.find((i) => i.id === id), p);
    // A drag of a number field (a guide's size, a shape's width) is one undo step.
    editDesign((d) => patchItems(d, page.id, [id], (i) => ({ ...i, ...p }) as CanvasItem), { merge: scrubMerges() });
  };
  const tabs: [InspectorTab, string][] = [
    ["properties", t.properties],
    ["layers", t.layers],
    ["code", t.code],
    ["tweaks", t.tweaks],
    ["theme", t.theme],
  ];

  let body: React.ReactNode;
  if (tab === "comments") body = <CommentsPanel doc={doc} pageId={page.id} focusId={focusComment} onSelect={onSelectComment} onSend={onSendComment} onSendAll={onSendAllComments} onToast={onToast} onCopyLink={onCopyCommentLink} onAddComment={onAddComment} t={t} />;
  else if (tab === "layers")
    body = (
      <LayersTab
        page={page}
        sel={sel}
        setSel={setSel}
        cmd={cmd}
        cover={doc.cover}
        onMenu={onMenu}
        onRenameBoard={onRenameBoard}
        onReorder={(id, before) =>
          editDesign((d) =>
            mapItems(d, page.id, (list) => {
              const moving = list.find((i) => i.id === id);
              if (!moving) return list;
              const rest = list.filter((i) => i.id !== id);
              // The list shows the top first: dropping on a row puts it just above that row.
              const at = before ? rest.findIndex((i) => i.id === before) + 1 : rest.length;
              return [...rest.slice(0, at), moving, ...rest.slice(at)];
            }),
          )
        }
        t={t}
      />
    );
  else if (tab === "code") body = sel.el ? <CodeTab key={sel.el.info.id} el={sel.el.info} cmd={cmd} t={t} /> : <EmptyHint hint={t.codeEmpty} />;
  else if (tab === "tweaks") body = <TweaksTab key={tweakBoard?.id ?? "none"} board={tweakBoard} t={t} />;
  else if (tab === "theme") body = <ThemeTab boards={boards} selected={sel.items} onToast={onToast} t={t} />;
  else if (sel.el && codeDrawn)
    body = <EmptyHint title={t.drawnByCode.replace("{tag}", `<${sel.el.info.tag}>`)} hint={t.copyItsMarkup.replace("{shortcut}", "Ctrl+C")} />;
  else if (sel.el?.more?.length) body = <MultiProps els={[sel.el.info, ...sel.el.more]} cmd={cmd} t={t} />;
  else if (sel.el?.info.tag === INSTANCE_TAG) body = <InstanceProps key={sel.el.info.id} el={sel.el.info} doc={doc} cmd={cmd} onOpen={onOpenComponent} t={t} />;
  else if (sel.el)
    body = (
      <ElementProps
        key={sel.el.info.id}
        el={sel.el.info}
        cmd={cmd}
        ground={ground}
        onExport={async (kind, opts) => {
          const b = boards.find((x) => x.id === sel.el?.board);
          if (!b) return;
          const r = await exportBoards({ kind, boards: [b], artifactId, element: sel.el?.info.rect, format: opts?.format, scale: opts?.scale, t });
          if (r) onToast(r);
        }}
        t={t}
      />
    );
  else if (board) body = <ArtboardProps key={board.id} board={board} onPatch={(p) => patch(board.id, p)} t={t} />;
  else if (piece) body = <PieceProps item={piece} box={boxOf(piece)} onPatch={(p) => patch(piece.id, p as Partial<CanvasItem>)} artifactId={artifactId} t={t} />;
  else if (items.length > 1 && items.every((i) => i.kind === "artboard" && !i.frameless)) {
    // Several artboards: their layout guides, edited together when they're the same.
    const many = items as ArtboardItem[];
    const differ = many.some((b) => JSON.stringify(b.guides ?? []) !== JSON.stringify(many[0].guides ?? []));
    body = (
      <>
        <MultiBoardProps boards={many} onPatch={(p) => editDesign((d) => patchItems(d, page.id, many.map((b) => b.id), (i) => ({ ...i, ...p }) as CanvasItem), { merge: scrubMerges() })} t={t} />
        <GuidesSection
          guides={differ ? [] : (many[0].guides ?? [])}
          width={many[0].w}
          height={many[0].h}
          differ={differ}
          onChange={(guides) => editDesign((d) => patchItems(d, page.id, many.map((b) => b.id), (i) => ({ ...i, guides }) as CanvasItem), { merge: scrubMerges() })}
          t={t}
        />
      </>
    );
  } else if (items.length > 1) body = <EmptyHint title={t.nSelected.replace("{n}", String(items.length))} hint={t.multiHint} />;
  else body = <EmptyHint title={t.nothingSelected} hint={boardOpen ? t.boardOpenEmpty : t.nothingSelectedHint} />;

  return (
    <aside data-side-panel data-design-region="6" aria-label={t.propertiesPanel} className={cn("flex min-h-0 shrink-0 flex-col border-l border-bg-300 bg-bg-100", narrow ? "fixed inset-0 z-[60] w-full" : "relative")} style={narrow ? undefined : { width }}>
      <div
        role="separator"
        aria-label={t.resizePanel}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, w: width };
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          setWidth(Math.max(minWidth, Math.min(560, window.innerWidth - 120, drag.current.w + drag.current.x - e.clientX)));
        }}
        onPointerUp={() => {
          drag.current = null;
          try {
            localStorage.setItem(WIDTH_KEY, String(width));
          } catch {
            /* storage off */
          }
        }}
        className="absolute inset-y-0 -left-1 z-10 w-2 cursor-ew-resize"
      />
      <div className="flex h-10 shrink-0 items-center gap-0.5 border-b border-bg-300 px-1.5" data-testid="dc-selection-header">
        {tab === "comments" ? (
          <p className="flex-1 px-1.5 text-[13px] font-medium text-text-100">{t.comments}</p>
        ) : (
          <div role="tablist" aria-label={t.panelView} className="flex min-w-0 flex-1 items-center overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {tabs.map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => onTab(id)} className={cn("h-7 shrink-0 rounded-[6px] px-1.5 text-[12px]", tab === id ? "bg-bg-200 text-text-100" : "text-text-300 hover:text-text-100")}>
                {label}
              </button>
            ))}
          </div>
        )}
        <button type="button" aria-label={tab === "comments" ? t.closeComments : t.closeProperties} onClick={tab === "comments" ? () => onTab("properties") : onClose} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-text-300 hover:bg-bg-200 hover:text-text-100">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="min-h-0 flex-1 select-none overflow-y-auto custom-scrollbar" data-design-scroll data-testid="dc-anchored-content">
        <DesignColors.Provider value={designColors}>
            <DesignFonts.Provider value={designFonts}>
              <DesignTypeStyles.Provider value={typeStyles}>{body}</DesignTypeStyles.Provider>
            </DesignFonts.Provider>
          </DesignColors.Provider>
      </div>
    </aside>
  );
}

