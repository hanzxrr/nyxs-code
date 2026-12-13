import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { getLanguage, useTranslations } from "@/lib/i18n";
import { useArtifacts } from "@/lib/artifacts/artifactStore";
import { VISUAL_PROMPT_EVENT } from "@/lib/visualBridge";
import { ask, type AreaInfo, type Rect } from "@/lib/artifacts/design/boardBridge";
import {
  boardPage,
  closeDesign,
  createBoardPage,
  editDesign,
  designSnapshot,
  onBoardReload,
  openDesign,
  ownsMainVersion,
  replaceDesign,
  retryOpenDesign,
  retrySave,
  noteLaunch,
  onFlushBoards,
  useDesign,
} from "@/lib/artifacts/design/designStore";
import { focusRegion, nextRegion, regionsIn } from "@/lib/artifacts/design/regions";
import { contains, pointInTurned, turnedBounds, type Box } from "@/lib/artifacts/design/geometry";
import { pointsBox } from "@/lib/artifacts/design/pieceSpace";
import {
  BLANK_BOARD_HTML,
  boundsOf,
  boxOf,
  MAIN_BOARD_ID,
  type ArtboardItem,
  type Paint,
  type DesignComment,
  type CanvasItem,
  type ShapeKind,
  type StrokeStyle,
  type Tool,
} from "@/lib/artifacts/design/model";
import {
  commentPoint,
  groupOf,
  mapItems,
  movePage,
  movePageTo,
  newArtboard,
  pageOf,
  piecesLimitText,
  piecesRoom,
} from "@/lib/artifacts/design/ops";
import { clampZoom, percentOf, stepZoom, toCanvas, zoomAt, type View } from "@/lib/artifacts/design/viewport";
import { ErrorNotice, type BoardErrors } from "./ErrorNotice";
import { errorsPrompt } from "@/lib/artifacts/design/designAgent";
import { openArtifactLink } from "@/lib/artifacts/artifactLinks";
import { artifactLink } from "@/lib/artifacts/artifactStore";
import { designClip, pasteSource } from "@/lib/artifacts/design/clipboard";
import { NO_CROP, zoomCrop as zoomMedia } from "@/lib/artifacts/design/mediaCrop";
import { keys } from "@/lib/artifacts/design/keys";
import { isPicture } from "@/lib/artifacts/design/assets";
import { boardFrames, frameFor, refreshInstances } from "@/lib/artifacts/design/frames";
import { boardKey, componentBoards, INSTANCE_TAG } from "@/lib/artifacts/design/components";
import { createCommands, NOTHING, type Selection } from "./commands";
import { CommentComposer, CommentPins, type CommentDraft } from "./DesignComments";
import { DesignContextMenu, type MenuTarget } from "./DesignMenus";
import { DESIGN_EXPORT_EVENT, type DesignExportRequest } from "@/lib/artifacts/design/exportEvent";
import { drawnByCode, sourceSigs } from "@/lib/artifacts/design/drawnByCode";
import { DesignInspector, type InspectorTab } from "./DesignInspector";
import { DesignToolbar } from "./DesignToolbar";
import { DesignLoading, DesignTopBar, type DesignViewMode } from "./DesignTopBar";
import { CreationCard, FollowNyxs } from "./NyxsWork";
import { headingTo } from "@/lib/artifacts/design/followNyxs";
import { exportBoards, readingOrder, type ExportKind } from "./exportDesign";
import { createPiece, createStroke } from "./canvas/createPieces";
import { beginComment, moveCommentOnCanvas, postDraft, commentAsk, commentsAsk } from "./canvas/commentActions";
import { goToComponent, switchComponent, addInstance, detachSelected } from "./canvas/componentActions";
import { canvasPointerDown } from "./canvas/pointerDown";
import { canvasPointerMove } from "./canvas/pointerMove";
import { canvasPointerUp, dropMovedCopies, shapeEnd } from "./canvas/pointerUp";
import { canvasKey, menuFromKeyboard, undoGesture } from "./canvas/keyboard";
import { copySelectionPng, exportChosen, exportNow } from "./canvas/exportActions";
import { addNewPage, askRemovePage, showPage, followLink, playBoard } from "./canvas/pageActions";
import { pasteSystemClipboard, placeFilesOnCanvas, pasteAsNote, dropElementOut } from "./canvas/insert";
import { beginElementResize, beginRotate } from "./canvas/resize";
import { listenToBoards } from "./canvas/boardEvents";
import { CanvasPieces } from "./canvas/CanvasPieces";
import { CommentTargets } from "./canvas/CommentTargets";
import { BoardBars } from "./canvas/BoardBars";
import { SelectionMarks } from "./canvas/SelectionMarks";
import { GestureMarks } from "./canvas/GestureMarks";
import { EmptyCanvas } from "./canvas/EmptyCanvas";
import { SelectionBar } from "./canvas/SelectionBar";
import { CommentArea } from "./canvas/CommentArea";
import { CanvasNotices } from "./canvas/CanvasNotices";
import { PageDialogs, PasteAndExportDialogs } from "./canvas/EditorDialogs";
import { CarriedElement } from "./canvas/CarriedElement";
import { FullscreenBoard } from "./canvas/FullscreenBoard";
import type { Handle, Gesture, Ghost, ElementDrop, KeyLike, Inset } from "./canvas/types";
import { PROPS_KEY, GUIDES_KEY, readFlag, writeFlag, MAX_BOARD_FILES, fitBetweenBars, PENCIL_CURSOR, COMMENT_CURSOR } from "./canvas/settings";
import { SingleView } from "./canvas/SingleView";
import { undoStep, redoStep, goToStepPage } from "./canvas/undoActions";
import { useCanvasView } from "./canvas/useCanvasView";
import { useGlide } from "./canvas/useGlide";
import { useCanvasWheel } from "./canvas/useCanvasWheel";
import { useVectorPath } from "./canvas/useVectorPath";
import { useCropping } from "./canvas/useCropping";
import { useHeldKeys } from "./canvas/useHeldKeys";
import { useCoverThumb } from "./canvas/useCoverThumb";
import { useCanvasMenu } from "./canvas/useCanvasMenu";
import { useFollowNyxs } from "./canvas/useFollowNyxs";
import { useDesignLink } from "./canvas/useDesignLink";

/** The Design editor for an artifact of the design kind: pages of artboards (the
 *  artifact's own page and blank ones) and loose pieces (notes, text, shapes, lines, pencil) on an
 *  endless canvas, with its tools, selection, menus, inspector, comments and exports. */
export function DesignEditor({ artifactId }: { artifactId: string }) {
  const t = useTranslations().design;
  const { doc, canUndo, canRedo, loadError, save } = useDesign();
  const { artifacts } = useArtifacts();
  const artifact = artifacts.find((a) => a.id === artifactId);
  const rootRef = useRef<HTMLDivElement>(null);
  const vpRef = useRef<HTMLDivElement>(null);

  const [pageId, setPageId] = useState("page-1");
  const [tool, setToolState] = useState<Tool>("select");
  // The tool as last set, for what changes with it (setTool is the only way to change it).
  const toolRef = useRef<Tool>("select");
  const [shape, setShape] = useState<ShapeKind>("rect");
  // The pencil: a stroke's Stroke color, once changed, becomes the pencil's for the next ones.
  const [pencil, setPencil] = useState<{ width: number; style: StrokeStyle; color: Paint }>({ width: 2, style: "solid", color: "default" });
  const [sel, setSelState] = useState<Selection>(NOTHING);
  const [view, setView] = useState<View>({ x: 60, y: 80, zoom: 0.5 });
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [mode, setMode] = useState<DesignViewMode>("canvas");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [fit, setFit] = useState<"fill" | "fit">("fit");
  // What a screen reader is told that isn't shown (the artboard stepped to in a single view).
  const [spoken, setSpoken] = useState("");
  const [screen, setScreen] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string[]>([]);
  const [fullscreen, setFullscreen] = useState<string | null>(null);
  const [inspector, setInspector] = useState(() => readFlag(PROPS_KEY, true));
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("properties");
  const [guides, setGuides] = useState(() => readFlag(GUIDES_KEY, true));
  const [chat, setChat] = useState(false);
  const [space, setSpace] = useState(false);
  const [ghost, setGhost] = useState<Ghost>({});
  const [hover, setHover] = useState<{ board: string; rect: Rect } | null>(null);
  // One question to an artboard at a time for what's under the pointer in comment mode.
  const commentHoverBusy = useRef(false);
  const [hoverItem, setHoverItem] = useState<string | null>(null);
  const [editingNote, setEditingNote] = useState<string | null>(null);
  const [editingText, setEditingText] = useState(false);
  const [renaming, setRenaming] = useState<{ kind: "page" | "board"; id: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  // An element carried out of its artboard: where its box is on screen, its size there and its
  // own (for the scaled copy drawn inside), and whether it's copied.
  const [outDrag, setOutDrag] = useState<{ board: string; x: number; y: number; w: number; h: number; nw: number; nh: number; ghost?: string; px: number; py: number; copy: boolean } | null>(null);
  const [menu, setMenu] = useState<{ target: MenuTarget; x: number; y: number } | null>(null);
  const [draft, setDraft] = useState<CommentDraft | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  // Artboards pasted from another design run code: ask before taking it.
  const [pasteAsk, setPasteAsk] = useState<{ count: number; resolve: (how: "code" | "plain" | null) => void } | null>(null);
  // A notice with something to do about it, kept until it's done or dismissed.
  const [notice, setNotice] = useState<{ text: string; action: string; run: () => void } | null>(null);
  const [nonces, setNonces] = useState<Record<string, number>>({});
  const [measured, setMeasured] = useState<Record<string, { w: number; h: number }>>({});
  const [scaling, setScaling] = useState(false);
  // Vector mode: a pencil stroke's points, the one being edited.
  // The path whose points are edited, the point on, and the handle of that point on (if any).
  // Where a press on the stroke being edited would add a point.
  const [strokeHover, setStrokeHover] = useState<{ x: number; y: number } | null>(null);
  const [vector, setVector] = useState<{ id: string; point: number; handle?: "in" | "out" } | null>(null);
  // Cropping a picture inside an artboard: its edges cut in by `inset` (top, right, bottom, left).
  // Each artboard's script errors (its engine reports them), and the notices dismissed (by the
  // errors they showed).
  const [pageErrors, setPageErrors] = useState<Record<string, string[]>>({});
  const [dismissedErrors, setDismissedErrors] = useState<Record<string, string>>({});
  const [errorsOpen, setErrorsOpen] = useState(false);
  const [focusComment, setFocusComment] = useState<string | null>(null);
  // Choosing another element closes Tweaks and Theme for its properties.
  const elKey = sel.el ? `${sel.el.board}:${sel.el.info.id}` : "";
  const [lastElKey, setLastElKey] = useState(elKey);
  if (elKey !== lastElKey) {
    setLastElKey(elKey);
    if (sel.el && (inspectorTab === "tweaks" || inspectorTab === "theme")) setInspectorTab("properties");
  }
  const stepElsewhere = (dir: "undo" | "redo") => goToStepPage(dir, { pageId, setPageId, setSel, flash, t });
  const undo = () => undoStep({ stepElsewhere, flash, t, setSpoken });
  const redo = () => redoStep({ stepElsewhere, flash, t, setSpoken });
  // The note whose typing already has an undo step (a new note's is the step that made it).
  const noteStepRef = useRef<string | null>(null);
  const editNote = (id: string) => {
    noteStepRef.current = null;
    setEditingNote(id);
  };
  const [crop, setCrop] = useState<{ board: string; id: string; rect: Rect; inset: Inset } | null>(null);
  const gestureRef = useRef<Gesture | null>(null);
  const elementDragRef = useRef<string | null>(null);
  const [busy, setBusy] = useState<Gesture["kind"] | null>(null);
  const [viewKey, setViewKey] = useState("");

  useEffect(() => {
    void openDesign(artifactId);
    return () => closeDesign();
  }, [artifactId]);

  const page = doc ? (pageOf(doc, pageId) ?? doc.pages[0]) : undefined;
  const items = useMemo(() => page?.items ?? [], [page]);
  const boards = useMemo(() => items.filter((i): i is ArtboardItem => i.kind === "artboard"), [items]);
  const allBoards = useMemo(() => doc?.pages.flatMap((p) => p.items.filter((i): i is ArtboardItem => i.kind === "artboard").map((b) => ({ board: b, page: p }))) ?? [], [doc]);
  // A screen opens filling the window when it says so (expand: "fill"), else at its size.
  const shownSingle = mode === "prototype" ? screen : expanded;
  const [fitFor, setFitFor] = useState<string | null>(null);
  // A single artboard's zoom over its fitted size (Fit only), back to 1 with each artboard.
  const [singleZoom, setSingleZoom] = useState(1);
  if (shownSingle && shownSingle !== fitFor) {
    setFitFor(shownSingle);
    setFit(allBoards.find((x) => x.board.id === shownSingle)?.board.expand === "fill" ? "fill" : "fit");
    setSingleZoom(1);
  }
  const effectivePage = page?.id ?? pageId;
  // A design opens where it was left (its page, or one artboard on its own), and notes where it
  // is from then on; the note is written with the design's next save.
  const [launchedFor, setLaunchedFor] = useState<string | null>(null);
  if (doc && launchedFor !== artifactId) {
    setLaunchedFor(artifactId);
    const l = doc.launch;
    if (l?.view === "canvas" && l.page && doc.pages.some((p) => p.id === l.page)) setPageId(l.page);
    const holder = l?.view === "focused" ? doc.pages.find((p) => p.items.some((i) => i.id === l.board)) : undefined;
    if (holder && l?.view === "focused") {
      setPageId(holder.id);
      setExpanded(l.board);
    }
  }
  const pageCount = doc?.pages.length ?? 0;
  useEffect(() => {
    if (launchedFor !== artifactId) return;
    noteLaunch(expanded ? { view: "focused", board: expanded } : pageCount > 1 ? { view: "canvas", page: effectivePage } : { view: "canvas" });
  }, [artifactId, launchedFor, expanded, effectivePage, pageCount]);
  // The screens: per page, its framed artboards in reading order; only the prototypes when any page
  // has some.
  const prototypeScreens = (() => {
    const framed = allBoards.filter((x) => !x.board.frameless);
    const marked = framed.filter((x) => x.board.interactive);
    const list = marked.length ? marked : framed;
    return (doc?.pages ?? []).flatMap((pg) => readingOrder(list.filter((x) => x.page.id === pg.id), (x) => x.board));
  })();
  const screenBoard = mode === "prototype" ? (prototypeScreens.find((x) => x.board.id === screen) ?? prototypeScreens.find((x) => x.page.id === effectivePage) ?? prototypeScreens[0]) : undefined;
  // Instances redraw when a component is made, renamed or unmade.
  const componentKey = allBoards
    .filter((x) => x.board.component)
    .map((x) => `${x.board.id}:${x.board.title}`)
    .join("|");
  const firstComponents = useRef(true);
  useEffect(() => {
    if (firstComponents.current) {
      firstComponents.current = false;
      return;
    }
    void refreshInstances();
  }, [componentKey]);

  // Each toast is its own: the same words shown again stay their full time (the earlier one's
  // timer doesn't take them away). `hold` keeps it until the next one (work under way).
  const flash = useCallback((text: string, hold = false) => {
    const id = ++toastSeq;
    setToast(text);
    if (!hold) window.setTimeout(() => toastSeq === id && setToast(null), 2200);
  }, []);

  const setSel = useCallback((s: Selection) => {
    setSelState(s);
    if (!s.el) for (const f of boardFrames.values()) f.contentWindow?.postMessage({ source: "nyxs-design", id: 0, cmd: "select", target: null }, "*");
  }, []);

  const setTool = useCallback((next: Tool) => {
    // Screen readers hear comment mode come and go.
    const was = toolRef.current;
    toolRef.current = next;
    if ((was === "comment") !== (next === "comment")) setSpoken(next === "comment" ? t.commentModeOn : t.commentModeOff);
    setToolState(next);
    setChat(false);
    if (next !== "select") setHover(null);
    // Comment mode shows every comment beside the canvas.
    if (next === "comment") {
      setInspector(true);
      setInspectorTab("comments");
    }
  }, [t]);

  // The box of a piece as drawn: notes are as tall as their text, free text as wide too.
  const live = useCallback(
    (i: CanvasItem): Box => {
      const m = measured[i.id];
      if (i.kind === "note" && m) return { x: i.x, y: i.y, w: i.style === "title1" ? m.w : i.w, h: m.h };
      return boxOf(i);
    },
    [measured],
  );

  const toCanvasPt = useCallback(
    (clientX: number, clientY: number) => {
      const r = vpRef.current?.getBoundingClientRect();
      return toCanvas(view, clientX - (r?.left ?? 0), clientY - (r?.top ?? 0));
    },
    [view],
  );
  const toScreen = (x: number, y: number) => ({ x: x * view.zoom + view.x, y: y * view.zoom + view.y });

  const env = {
    artifactId,
    doc: () => doc,
    pageId: () => effectivePage,
    sel: () => sel,
    setSel,
    toast: flash,
    t: t as unknown as Record<string, string>,
    viewCenter: () => toCanvas(view, size.w / 2, size.h / 2),
    textOpen: () => editingText || !!editingNote,
    askPasteCode: (count: number) => new Promise<"code" | "plain" | null>((resolve) => setPasteAsk({ count, resolve })),
  };
  const cmd = createCommands(env);
  // Room for more loose pieces on the canvas (up to 200), or why not.
  /** Makes a new artboard's page file, or says why it couldn't: a canvas holds up to 512
   *  files, and a failed write leaves the design as it was. */
  const addBoardFile = async (id: string): Promise<boolean> => {
    const held = doc?.pages.reduce((n, p) => n + p.items.filter((i) => i.kind === "artboard").length, 0) ?? 0;
    if (held + 1 > MAX_BOARD_FILES) {
      flash(t.artboardFileLimit.replace("{limit}", String(MAX_BOARD_FILES)));
      return false;
    }
    try {
      await createBoardPage(id, BLANK_BOARD_HTML);
      return true;
    } catch {
      flash(t.artboardAddFailed);
      return false;
    }
  };

  const roomFor = (n: number) => {
    const full = doc && n > 0 ? piecesRoom(doc, n) : null;
    if (full) flash(piecesLimitText(full, t as unknown as Record<string, string>));
    return !full;
  };

  const { vpEl, setVp, fitAll } = useCanvasView({ vpRef, setSize, size, items, setView, doc, page, artifactId, viewKey, setViewKey, view });

  // The artifact's own page changed outside the editor (Nyxs wrote it): load it again, and show
  // it on the canvas when it had no artboard yet.
  const seenVersion = useRef(0);
  useEffect(() => {
    const v = artifact?.version ?? 0;
    if (!doc || !v || v === seenVersion.current) return;
    const first = seenVersion.current === 0;
    seenVersion.current = v;
    if (first || ownsMainVersion(v)) return;
    setNonces((n) => ({ ...n, [MAIN_BOARD_ID]: (n[MAIN_BOARD_ID] ?? 0) + 1 }));
    const hasMain = doc.pages.some((p) => p.items.some((i) => i.kind === "artboard" && i.source === "main"));
    if (!hasMain) {
      const target = page?.id ?? doc.pages[0].id;
      replaceDesign((d) => mapItems(d, target, (list) => [...list, { ...newArtboard(d, target), id: MAIN_BOARD_ID, source: "main", title: artifact?.name ?? "Design", w: 1440, h: 1024, print: "flow", interactive: true, handmade: false } as ArtboardItem]));
    }
  }, [artifact?.version, artifact?.name, doc, page]);

  // The engines' events: selection, hover, menus, the page's size, its edits, keys and the wheel.
  const latestRef = useRef({ items, view, sel, tool, page, fullscreen: null as string | null, editingText: false, sayTextCloses: () => {}, placeFiles: (async () => {}) as (files: File[], where: { board?: string; at?: { x: number; y: number } }) => Promise<void>, navigate: (() => {}) as (href: string) => void, pasteText: (() => {}) as (text: string) => void, pasteClip: () => {}, pasteSystem: (async () => {}) as () => Promise<void>, cropWheel: (() => {}) as (dy: number) => void, startCrop: () => {}, openComponent: (() => {}) as (name: string) => void, onKey: (() => {}) as (k: KeyLike) => void, wheel: (() => {}) as (dx: number, dy: number, ctrl: boolean, x: number, y: number) => void, touched: () => {}, dropElement: (() => {}) as (d: ElementDrop) => void, exportProject: () => {}, enterBoardVector: (() => {}) as (board: string, id: string) => void, endBoardVector: (() => {}) as (picked: string | null) => void });
  // An element being dragged in an artboard: past the frame's edge the pointer is this page's,
  // so the editor draws it there and, on release, asks the engine for it ("dropOut").
  const dragOutRef = useRef<{ frameKey: string; board: string; w: number; h: number; ox: number; oy: number; copy: boolean; ghost?: string } | null>(null);
  // A picture or video of the canvas being cropped: dragged and zoomed inside its box, each
  // crop one undo step.
  const [pieceCrop, setPieceCrop] = useState<string | null>(null);
  const cropStepRef = useRef(false);
  const cropDragRef = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const scaleOf = (key: string) => {
      const f = boardFrames.get(key);
      return f && f.offsetWidth ? f.getBoundingClientRect().width / f.offsetWidth : 1;
    };
    const move = (e: MouseEvent) => {
      const d = dragOutRef.current;
      if (!d || !(e.buttons & 1)) return;
      const s = scaleOf(d.frameKey);
      setOutDrag({ board: d.board, x: e.clientX - d.ox * s, y: e.clientY - d.oy * s, w: d.w * s, h: d.h * s, nw: d.w, nh: d.h, ghost: d.ghost, px: e.clientX, py: e.clientY, copy: d.copy || e.altKey });
    };
    const up = (e: MouseEvent) => {
      const d = dragOutRef.current;
      if (!d) return;
      dragOutRef.current = null;
      setOutDrag(null);
      void ask<{ id: string; w: number; h: number; ox: number; oy: number; copy: boolean; html: string; styled?: string; label: string }>(boardFrames.get(d.frameKey), "dropOut", { alt: e.altKey }).then((p) => {
        if (p) latestRef.current.dropElement({ board: d.board, sx: e.clientX, sy: e.clientY, ox: p.ox, oy: p.oy, w: p.w, h: p.h, copy: p.copy, html: p.html, styled: p.styled, label: p.label, elId: p.id });
      });
    };
    window.addEventListener("mousemove", move, true);
    window.addEventListener("mouseup", up, true);
    return () => {
      window.removeEventListener("mousemove", move, true);
      window.removeEventListener("mouseup", up, true);
    };
  }, []);

  const { glideRaf, glideView } = useGlide({ latestRef, setView });
  useLayoutEffect(() => {
    latestRef.current.items = items;
    latestRef.current.view = view;
    latestRef.current.sel = sel;
    latestRef.current.tool = tool;
    latestRef.current.page = page;
    latestRef.current.fullscreen = fullscreen;
    latestRef.current.editingText = editingText;
    latestRef.current.sayTextCloses = () => flash(t.boardChangedTextCloses);
  });
  useEffect(
    () =>
      onBoardReload((board) => {
        const key = board === MAIN_BOARD_ID ? MAIN_BOARD_ID : board;
        const apply = () => {
          setNonces((n) => ({ ...n, [key]: (n[key] ?? 0) + 1 }));
          setSel(NOTHING);
          // An undo or the agent changed a component: its instances follow.
          const doc = designSnapshot().doc;
          if (doc && componentBoards(doc).some((c) => boardKey(c) === key)) void refreshInstances();
        };
        // A text being typed in that artboard gets ten seconds to be finished before it reloads.
        const L = latestRef.current;
        if (L.editingText && L.sel.el && boardKey(L.items.find((i): i is ArtboardItem => i.kind === "artboard" && i.id === L.sel.el?.board) ?? { id: L.sel.el.board, source: "board" } as ArtboardItem) === key) {
          L.sayTextCloses();
          setTimeout(apply, 10_000);
          return;
        }
        apply();
      }),
    [setSel],
  );
  const saveTimers = useRef(new Map<string, { timer: ReturnType<typeof setTimeout>; job: () => Promise<void> }>());
  // An operation on several artboards saves them all at once, to undo them as one step.
  useEffect(
    () =>
      onFlushBoards(async () => {
        const pending = [...saveTimers.current.values()];
        saveTimers.current.clear();
        pending.forEach((p) => clearTimeout(p.timer));
        await Promise.all(pending.map((p) => p.job()));
      }),
    [],
  );
  useEffect(() => listenToBoards({
    latestRef, saveTimers, dragOutRef, setOutDrag, setSelState, setMenu, setHover, setHoverItem, setEditingText, rootRef, elementDragRef, gestureRef,
    setBusy, setSpace, setPageErrors,
  }), []);

  // Tell every artboard's engine whether it picks (Select), plays, or lets a tool draw over it.
  const frameTool = (b: ArtboardItem): "select" | "play" | "none" => {
    if (playing.includes(b.id)) return "play";
    if (tool !== "select" || space) return "none";
    return "select";
  };

  useCanvasWheel({ vpRef, setView, latestRef, vpEl });

  // Steps and presets zoom around the middle of the band between the bars, not the canvas's.
  const zoomTo = (z: number) => setView((v) => zoomAt(v, clampZoom(z), size.w / 2, 52 + Math.max(100, size.h - 112) / 2));
  const zoomStep = (dir: 1 | -1) => zoomTo(stepZoom(view.zoom, dir));
  const fitSelection = () => {
    const b = cmd.selectionBox();
    if (b) glideView(fitBetweenBars(b, size));
  };

  const selectedItems = cmd.selectedItems();
  const oneObject = selectedItems.length === 1 && selectedItems[0].kind !== "artboard" ? selectedItems[0] : null;

  // Targets the snapping lines come from: the other artboards and pieces on the page.
  const snapTargets = (skip: Set<string>) => items.filter((i) => !skip.has(i.id)).map(live);

  const boardAt = (x: number, y: number) => [...boards].reverse().find((b) => contains(b, { x, y, w: 0, h: 0 }));

  const itemAt = (x: number, y: number) =>
    [...items].reverse().find((i) => {
      if (i.kind === "artboard") return false;
      const b = live(i);
      const pad = 6 / view.zoom;
      const p = pointInTurned(x, y, b, i.rotate ?? 0);
      return p.x >= b.x - pad && p.x <= b.x + b.w + pad && p.y >= b.y - pad && p.y <= b.y + b.h + pad;
    });

  // Pieces made with a tool: on the canvas, or inside the artboard drawn on.
  // The selected element was drawn by the page's scripts (not in its saved page): read-only.
  const [codeDrawn, setCodeDrawn] = useState(false);
  const selEl = sel.el;
  useEffect(() => {
    if (!selEl) return;
    let alive = true;
    const b = items.find((i): i is ArtboardItem => i.kind === "artboard" && i.id === selEl.board);
    void boardPage(b ? boardKey(b) : selEl.board)
      .catch(() => "")
      .then((html) => {
        // An instance's insides are its component's, not a script's.
        if (alive) setCodeDrawn(!!html && !selEl.info.path.some((p) => p.tag === INSTANCE_TAG) && drawnByCode(selEl.info, sourceSigs(html)));
      });
    return () => {
      alive = false;
    };
  }, [selEl, items]);
  const heldTyping = useRef<string | null>(null);
  const insertIntoBoard = async (b: ArtboardItem, html: string, x: number, y: number, text = false) => {
    if (b.locked) return flash(t.lockedUnlockFirst);
    // A text is typed into at once: its frame takes the keyboard first (a page in another origin
    // can't take it by itself).
    if (text) frameFor(b.id)?.focus();
    // What's typed before the text is ready to take it is held, then typed into it.
    if (text) heldTyping.current = "";
    await ask(frameFor(b.id), "insert", { html, x: x - b.x, y: y - b.y, text });
    const held = heldTyping.current;
    heldTyping.current = null;
    if (held) await ask(frameFor(b.id), "typeText", { text: held });
  };

  const place = (g: Extract<Gesture, { kind: "create" }>, x1: number, y1: number, shift: boolean) => createPiece(g, x1, y1, shift, { page, doc, view, tool, setSel, setTool, addBoardFile, flash, t, insertIntoBoard, roomFor, noteStepRef, setEditingNote, shape, artifactId });

  const finishPen = (g: Extract<Gesture, { kind: "pen" }>) => createStroke(g, { page, view, flash, t, pencil, roomFor });

  const startComment = (x0: number, y0: number, x1: number, y1: number, clientX: number, clientY: number) => beginComment(x0, y0, x1, y1, clientX, clientY, { draft, flash, t, view, boardAt, page, boards, itemAt, setDraft });

  const moveCommentTo = (c: DesignComment, x: number, y: number) => moveCommentOnCanvas(c, x, y, { flash, t, boardAt, page, itemAt });

  // The fingers on the canvas, for a pinch.
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const startGesture = (g: Gesture) => {
    gestureRef.current = g;
    setBusy(g.kind);
  };

  const { boardPath, boardPathItem, vectorItem, vectorAnchors, writeVector, enterVector, pressPoint, pressStroke, pressHandle } = useVectorPath({ vector, items, page, boards, flash, t, setVector, latestRef, vpRef, startGesture, toCanvasPt, view, setStrokeHover, setSpoken });

  const { startCrop, finishCrop, mediaPiece, startPieceCrop, setPieceCropTo, finishPieceCrop } = useCropping({ sel, crop, setCrop, setSpoken, t, flash, latestRef, items, pieceCrop, cropStepRef, setSel, setPieceCrop, page, cropDragRef });
  const openComponent = (name: string) => goToComponent(name, { allBoards, flash, t, effectivePage, setPageId, setSel, glideView, size });
  useLayoutEffect(() => {
    latestRef.current.openComponent = openComponent;
  });
  const toggleComponent = (id: string) => switchComponent(id, { boards, page, flash, t });
  const insertComponent = (name: string, board: string) => addInstance(name, board, { playing, flash, t, sel, cmd });
  const detachInstance = () => detachSelected({ sel, doc, flash, t, cmd });

  const pressCrop = (e: React.PointerEvent, handle: Handle) => {
    e.stopPropagation();
    if (!crop) return;
    vpRef.current?.setPointerCapture(e.pointerId);
    startGesture({ kind: "crop", handle, sx: e.clientX, sy: e.clientY, inset: crop.inset });
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => canvasPointerDown(e, {
    glideRaf, fingers, gestureRef, vpRef, startGesture, view, setGhost, toCanvasPt, tool, itemAt, vector, pressStroke, setVector, rootRef, setMenu,
    editingNote, setEditingNote, space, setDraft, boardAt, playing, flash, t, snapTargets, items, sel, setSel,
  });

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => canvasPointerMove(e, {
    fingers, gestureRef, vectorAnchors, vectorItem, toCanvasPt, view, setStrokeHover, tool, space, setHoverItem, itemAt, setGhost, ghost,
    commentHoverBusy, boardAt, setHover, vpRef, setView, items, live, setSelState, boards, snapTargets, effectivePage, shape, crop, setCrop,
    writeVector,
  });

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => canvasPointerUp(e, { fingers, gestureRef, setBusy, setGhost, toCanvasPt, pendingMenu, setSel, place, ghostEnd, finishPen, page, dropCopies, startComment, boards });

  const dropCopies = (g: Extract<Gesture, { kind: "move" }>) => dropMovedCopies(g, { page, items, roomFor, flash, t });

  const ghostEnd = (g: Extract<Gesture, { kind: "create" }>, p: { x: number; y: number }, shift: boolean) => shapeEnd(g, p, shift, { tool, shape });

  const openMenuAt = (clientX: number, clientY: number) => {
    const p = toCanvasPt(clientX, clientY);
    const hit = itemAt(p.x, p.y);
    if (hit) {
      const ids = groupOf(items, hit.id);
      if (!ids.every((i) => sel.items.includes(i))) setSel({ items: ids, el: null });
      setMenu({ target: { kind: "items" }, x: clientX, y: clientY });
      return;
    }
    setMenu({ target: { kind: "canvas", at: p }, x: clientX, y: clientY });
  };

  const chooseShape = (s: ShapeKind) => {
    setShape(s);
    setTool("shape");
  };

  const toggleInspector = () =>
    setInspector((o) => {
      writeFlag(PROPS_KEY, !o);
      return !o;
    });
  const toggleGuides = () =>
    setGuides((o) => {
      writeFlag(GUIDES_KEY, !o);
      return !o;
    });

  const copyAsPng = () => copySelectionPng({ sel, boards, flash, t, artifactId });

  // The artifact's menu exports the design from outside the canvas: PNGs or a PDF of the
  // artboards picked (every page's, in order), or the whole project.
  const [exportPick, setExportPick] = useState<"png" | "pdf" | null>(null);
  const pickable = (doc?.pages ?? []).flatMap((pg) => readingOrder(pg.items.filter((i): i is ArtboardItem => i.kind === "artboard" && !i.frameless)));
  const exportPicked = (format: "png" | "pdf", list: ArtboardItem[], scale: 1 | 2) => exportChosen(format, list, scale, { setExportPick, pickable, artifactId, doc, artifact, t, flash });
  useEffect(() => {
    const onExport = (e: Event) => {
      const req = (e as CustomEvent<DesignExportRequest>).detail;
      if (req?.artifactId !== artifactId) return;
      if (req.format === "project") void latestRef.current.exportProject();
      else setExportPick(req.format);
    };
    window.addEventListener(DESIGN_EXPORT_EVENT, onExport);
    return () => window.removeEventListener(DESIGN_EXPORT_EVENT, onExport);
  }, [artifactId]);
  const runExport = (kind: ExportKind, all: ArtboardItem[]) => exportNow(kind, all, { flash, t, page, setNotice, artifactId, doc, artifact });
  useLayoutEffect(() => {
    latestRef.current.exportProject = () => void runExport("project", pickable);
  });

  const exitFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    setFullscreen(null);
  };
  const keyMenu = () => menuFromKeyboard({ vpRef, sel, boards, toScreen, setMenu, items, size, view });

  const cancelGesture = () => undoGesture({ gestureRef, setBusy, setGhost, setView, setSel, setCrop });

  const cycleRegion = (step: 1 | -1) => {
    const root = rootRef.current;
    if (!root) return;
    const next = nextRegion(regionsIn(root), document.activeElement, step);
    if (next) focusRegion(next);
  };
  const onKey = (k: KeyLike) => canvasKey(k, {
    heldTyping, fullscreen, exitFullscreen, cycleRegion, cancelGesture, mediaPiece, pieceCrop, finishPieceCrop, setPieceCropTo, elementDragRef,
    keyMenu, space, setSpace, editingText, sel, editingNote, crop, finishCrop, setCrop, flash, t, vector, vectorAnchors, vectorItem, setVector, writeVector,
    setSpoken, redo, undo, toggleInspector, expanded, mode, fit, setSingleZoom, zoomStep, fitAll, fitSelection, toggleGuides, setExpanded, setMode,
    boards, prototypeScreens, screenBoard, effectivePage, setPageId, setScreen, playing, setPlaying, draft, setDraft, scaling, setScaling, tool,
    setTool, setSel, items, cmd, copyAsPng, latestRef, oneObject, editNote, enterVector, chooseShape,
  });
  useLayoutEffect(() => {
    latestRef.current.onKey = onKey;
  });

  useHeldKeys({ gestureRef, setGhost, space, setSpace });

  useCoverThumb({ busy, sel, menu, tool, editingNote, editingText, doc, nonces, artifact, allBoards, effectivePage, vpRef, artifactId, view });

  // With nothing focused (a menu just closed), the keys are the canvas's.
  // Only while the user was last working in it (a click elsewhere in the app ends that).
  useEffect(() => {
    let inside = false;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      inside = !!target && (!!rootRef.current?.contains(target) || !!target.closest("[data-mod-menu]"));
    };
    const onDocKey = (e: KeyboardEvent) => {
      if (!inside || document.activeElement !== document.body || e.defaultPrevented) return;
      if (!rootRef.current?.isConnected) return;
      latestRef.current.onKey({ key: e.key, ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey, alt: e.altKey, code: e.code, repeat: e.repeat, prevent: () => e.preventDefault(), native: true });
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onDocKey);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onDocKey);
    };
  }, []);

  const { pendingMenu } = useCanvasMenu({ openMenuAt, rootRef, gestureRef, vpRef });

  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement) setFullscreen(null);
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  const fullRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (fullscreen && fullRef.current && !document.fullscreenElement) void fullRef.current.requestFullscreen?.().catch(() => {});
  }, [fullscreen]);

  const play = (id: string, how: "canvas" | "full" | "window") => playBoard(id, how, { allBoards, effectivePage, setPageId, setFullscreen, setSpoken, t, flash, setPlaying, setScreen, setMode, setExpanded });

  const newPage = () => addNewPage({ doc, flash, t, addBoardFile, setPageId, setSel });
  const removePage = (id: string) => askRemovePage(id, { doc, flash, t, setConfirmDelete, setPageId });
  const switchPage = (id: string) => showPage(id, { effectivePage, setPageId, setSel, setPlaying, setDraft, doc, flash, t });

  const sendChat = (text: string) => {
    const what = sel.el ? ` (selected: <${sel.el.info.tag}> "${sel.el.info.text}" in artboard "${boards.find((b) => b.id === sel.el?.board)?.title ?? ""}")` : "";
    window.dispatchEvent(new CustomEvent<string>(VISUAL_PROMPT_EVENT, { detail: `${text}${what}` }));
    setChat(false);
  };

  const commentPrompt = (c: { text: string; label: string; elements: AreaInfo["elements"]; id?: string }) => commentAsk(c, { artifactId, artifact, page });

  // Artboards whose page has script errors: dismissing one hides it until
  // its errors change.
  const errorBoards: BoardErrors[] = allBoards
    .filter((x) => (pageErrors[x.board.id]?.length ?? 0) > 0 && dismissedErrors[x.board.id] !== pageErrors[x.board.id].join("\n"))
    .map((x) => ({ id: x.board.id, title: x.board.title, errors: pageErrors[x.board.id] }));
  // The artboard whose tweaks the inspector is showing: its header chip hides them.
  const tweaksOpenOn = inspector && inspectorTab === "tweaks" && sel.items.length === 1 && !sel.el ? sel.items[0] : null;

  const { nyxsWork, following, setUnseen, unseenBoxes, stopFollowing, showUnseen } = useFollowNyxs({ artifactId, boards, allBoards, effectivePage, setPageId, glideView, size, view, setSpoken, t, latestRef, vpEl });
  const showBoard = (id: string) => {
    const hit = allBoards.find((x) => x.board.id === id);
    if (!hit) return;
    if (hit.page.id !== effectivePage) setPageId(hit.page.id);
    setSel({ items: [id], el: null });
    glideView(fitBetweenBars(boxOf(hit.board), size));
  };
  // Every artboard of this page with errors, selected and in view together.
  const showAllErrors = (ids: string[]) => {
    const list = boards.filter((b) => ids.includes(b.id));
    const box = boundsOf(list);
    if (!box) return;
    setSel({ items: list.map((b) => b.id), el: null });
    glideView(fitBetweenBars(box, size));
  };
  useDesignLink({
    doc, size, artifactId, effectivePage, setPageId, setInspector, setInspectorTab, setFocusComment, latestRef, glideView, allBoards, showBoard,
    switchPage,
  });
  const fixErrors = () => {
    window.dispatchEvent(new CustomEvent<string>(VISUAL_PROMPT_EVENT, { detail: errorsPrompt(artifactId, artifact?.name ?? "", errorBoards, getLanguage()) }));
    flash(t.errorsSentToNyxs);
  };

  const pasteFromSystem = () => pasteSystemClipboard({ placeFiles, pasteText, flash, t });

  const placeFiles = (files: File[], where: { board?: string; at?: { x: number; y: number } }) => placeFilesOnCanvas(files, where, { page, flash, t, boards, playing, artifactId, insertIntoBoard, size, view, roomFor, setSel });
  const pasteText = (text: string) => pasteAsNote(text, { page, sel, cmd, size, view, roomFor, setSel });
  const navigate = (href: string) => followLink(href, { allBoards, flash, t, effectivePage, setPageId, mode, setScreen, expanded, setExpanded, setPlaying, showBoard });
  const dropElement = (d: ElementDrop) => dropElementOut(d, { vpRef, doc, view, boards, playing, flash, t, items, effectivePage, setSel });
  useLayoutEffect(() => {
    latestRef.current.placeFiles = placeFiles;
    latestRef.current.pasteText = pasteText;
    latestRef.current.pasteClip = () => void cmd.paste();
    latestRef.current.pasteSystem = pasteFromSystem;
    latestRef.current.cropWheel = (dy) => {
      const it = mediaPiece(pieceCrop);
      if (it) setPieceCropTo(zoomMedia(it.crop ?? NO_CROP, Math.pow(1.0015, -dy)));
    };
    latestRef.current.navigate = navigate;
    latestRef.current.dropElement = (d) => void dropElement(d);
  });
  // Ctrl+V: the design's copy while the system clipboard still holds what it put there; else
  // (copied outside since, or Ctrl+Shift+V) the pictures or text on the clipboard.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const root = rootRef.current;
      const target = e.target as HTMLElement | null;
      if (!root?.isConnected || !target || (target !== document.body && !root.contains(target))) return;
      if (target.closest("input, textarea, [contenteditable='true'], [contenteditable='']")) return;
      if (latestRef.current.fullscreen) return;
      const files = [...(e.clipboardData?.files ?? [])];
      const text = e.clipboardData?.getData("text/plain") ?? "";
      e.preventDefault();
      const pictures = files.some(isPicture);
      if (pasteSource({ text, hasImage: pictures }) === "clip") return void latestRef.current.pasteClip();
      if (pictures) return void latestRef.current.placeFiles(files, {});
      if (text.trim()) return latestRef.current.pasteText(text);
      if (!designClip()) flash(t.nothingToPaste.replace("{shortcut}", keys("shift+cmd+v")));
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [flash, t]);

  // A thread as Nyxs reads it: the comment, the replies so far and the one just written.
  const threadText = (c: DesignComment, reply?: string) => {
    const said = c.replies.map((r) => `${r.author === "agent" ? "Nyxs" : "User"}: ${r.text}`);
    if (reply) said.push(`User: ${reply}`);
    return said.length ? `${c.text}\n\nReplies:\n${said.join("\n")}` : c.text;
  };
  const commentsPrompt = (list: DesignComment[]) => commentsAsk(list, { threadText, artifactId, artifact });

  const postComment = (text: string, toNyxs: boolean) => postDraft(text, toNyxs, { draft, doc, page, flash, t, commentPrompt, setDraft });

  if (loadError) {
    return (
      <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
        <p className="text-[14px] text-text-100">{t.canvasLoadFailed}</p>
        <p className="max-w-sm text-[13px] text-text-400">{t.canvasLoadFailedHint}</p>
        <button type="button" onClick={() => void retryOpenDesign(artifactId)} className="mt-1 h-8 rounded-[6px] border border-bg-300 px-3 text-[13px] text-text-100 hover:bg-bg-200">
          {t.reload}
        </button>
      </div>
    );
  }
  if (!doc || !page) {
    return <DesignLoading />;
  }

  const singleBoard = expanded ? boards.find((b) => b.id === expanded) : screenBoard?.board;
  const singleLive = mode === "prototype" && !inspector;

  const cursor: CSSProperties["cursor"] = space || tool === "hand" ? (busy === "pan" ? "grabbing" : "grab") : tool === "text" ? "text" : tool === "pencil" ? PENCIL_CURSOR : tool === "comment" ? COMMENT_CURSOR : tool === "select" ? "default" : tool === "note" ? "default" : "crosshair";
  const capture = tool !== "select" || space;

  // The selection box on screen (a piece's, a group's, or an element's in its artboard).
  const selBoxes = selectedItems.map((i) => ({ item: i, box: live(i) }));
  const selUnion = selBoxes.length ? boundsOf(selBoxes.map((s) => ({ ...s.item, ...s.box }) as CanvasItem)) : null;
  const elBoard = sel.el ? boards.find((b) => b.id === sel.el?.board) : undefined;
  const elBox = sel.el && elBoard ? { x: elBoard.x + sel.el.info.rect.x, y: elBoard.y + sel.el.info.rect.y, w: sel.el.info.rect.w, h: sel.el.info.rect.h } : null;
  // What the selection's bar keeps clear of: the piece as it's drawn, or the points and handles of
  // the path being edited.
  const stripBox = vectorItem && vectorAnchors ? pointsBox(vectorAnchors, vectorItem) : (elBox ?? (oneObject ? turnedBounds(live(oneObject), oneObject.rotate) : null));

  const startResize = (e: React.PointerEvent, handle: Handle) => {
    e.stopPropagation();
    if (!selUnion) return;
    vpRef.current?.setPointerCapture(e.pointerId);
    startGesture({ kind: "resize", ids: sel.items, handle, box: selUnion, orig: selectedItems.map((i) => structuredClone(i)), started: false });
  };
  const startElResize = (e: React.PointerEvent, handle: Handle) => beginElementResize(e, handle, { sel, vpRef, startGesture });
  const startRotate = (e: React.PointerEvent) => beginRotate(e, { oneObject, live, toCanvasPt, vpRef, startGesture });
  const startLineEnd = (e: React.PointerEvent, end: "start" | "end") => {
    e.stopPropagation();
    if (!oneObject) return;
    vpRef.current?.setPointerCapture(e.pointerId);
    startGesture({ kind: "lineEnd", id: oneObject.id, end, started: false });
  };

  const renderSingle = singleBoard && (expanded || mode === "prototype");

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      data-design-editor
      data-design-region="3"
      data-design-region-self
      onKeyDown={(e) => {
        // F6 moves between the editor's regions from anywhere in it, a field included.
        if (e.key === "F6" && !e.altKey) {
          e.preventDefault();
          if (!e.repeat) cycleRegion(e.shiftKey ? -1 : 1);
          return;
        }
        if ((e.target as HTMLElement).closest("input, textarea, select, [contenteditable=true]")) return;
        onKey({ key: e.key, ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey, alt: e.altKey, code: e.code, repeat: e.repeat, prevent: () => e.preventDefault(), native: true });
      }}
      onKeyUp={(e) => {
        if (e.key === " ") setSpace(false);
      }}
      className="relative flex min-h-0 flex-1 outline-none"
    >
      <div className="relative min-w-0 flex-1 overflow-hidden bg-[#f5f4ef] dark:bg-[#1f1e1d]">
        {renderSingle ? (
          <SingleView board={singleBoard} artifactId={artifactId} nonce={nonces[singleBoard.source === "main" ? MAIN_BOARD_ID : singleBoard.id] ?? 0} fit={fit} zoom={singleZoom} live={singleLive || playing.includes(singleBoard.id)} />
        ) : (
          <div
            ref={setVp}
            className="absolute inset-0 touch-none select-none"
            style={{ cursor }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onPointerLeave={() => {
              setHoverItem(null);
              if (ghost.note) setGhost({});
            }}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes("Files")) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
            }}
            onDrop={(e) => {
              const files = [...e.dataTransfer.files];
              if (!files.length) return;
              e.preventDefault();
              const p = toCanvasPt(e.clientX, e.clientY);
              const b = boardAt(p.x, p.y);
              void placeFiles(files, b ? { board: b.id } : { at: p });
            }}
            onDoubleClick={(e) => {
              if (tool !== "select" || !e.currentTarget.contains(e.target as Node)) return;
              const p = toCanvasPt(e.clientX, e.clientY);
              const hit = itemAt(p.x, p.y);
              if (hit?.kind === "note" && !hit.locked) editNote(hit.id);
              if (hit?.kind === "shape" && hit.shape === "pen") enterVector(hit.id);
              if (hit?.kind === "shape" && hit.shape === "link" && hit.href) openArtifactLink(hit.href);
              if (hit?.kind === "shape" && (hit.shape === "image" || hit.shape === "video")) startPieceCrop(hit.id);
            }}
          >
            <CanvasPieces
              view={view} items={items} tool={tool} artifactId={artifactId} nonces={nonces} frameTool={frameTool} capture={capture} outDrag={outDrag}
              boardPathItem={boardPathItem} boardPath={boardPath} guides={guides} playing={playing} measured={measured} setMeasured={setMeasured}
              editingNote={editingNote} noteStepRef={noteStepRef} page={page} setEditingNote={setEditingNote} rootRef={rootRef} doc={doc} flash={flash} t={t}
              mediaPiece={mediaPiece} pieceCrop={pieceCrop} cropDragRef={cropDragRef} setPieceCropTo={setPieceCropTo} finishPieceCrop={finishPieceCrop} ghost={ghost}
              shape={shape} pencil={pencil}
            />

            {/* Comment mode from the keyboard: the canvas and each artboard are buttons
                Tab goes through; Enter or Space comments on it. The mouse passes through them. */}
            {tool === "comment" && !draft && (
              <div
                className="pointer-events-none absolute inset-0 z-30"
                onBlur={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSpoken(t.commentModePaused);
                }}
              >
                <CommentTargets doc={doc} t={t} page={page} size={size} view={view} rootRef={rootRef} setDraft={setDraft} boards={boards} toScreen={toScreen} />
              </div>
            )}

            {/* Screen layer: titles, rings and handles stay the same size at any zoom. */}
            <div className="pointer-events-none absolute inset-0">
              <BoardBars
                boards={boards} view={view} sel={sel} playing={playing} doc={doc} rootRef={rootRef} setSel={setSel} vpRef={vpRef} startGesture={startGesture}
                setRenaming={setRenaming} renaming={renaming} page={page} setMenu={setMenu} setExpanded={setExpanded} play={play} setPlaying={setPlaying}
                tweaksOpenOn={tweaksOpenOn} setInspectorTab={setInspectorTab} setInspector={setInspector} runExport={runExport} errorBoards={errorBoards}
                setErrorsOpen={setErrorsOpen} t={t} toScreen={toScreen}
              />

              <SelectionMarks
                hover={hover} tool={tool} busy={busy} boards={boards} sel={sel} toScreen={toScreen} view={view} hoverItem={hoverItem} items={items} live={live}
                selBoxes={selBoxes} crop={crop} pressCrop={pressCrop} vectorItem={vectorItem} vectorAnchors={vectorAnchors} strokeHover={strokeHover} vector={vector}
                pressPoint={pressPoint} pressHandle={pressHandle} t={t} selUnion={selUnion} oneObject={oneObject} selectedItems={selectedItems} startResize={startResize}
                startRotate={startRotate} startLineEnd={startLineEnd} elBox={elBox} boardPathItem={boardPathItem} startElResize={startElResize}
              />

              <GestureMarks ghost={ghost} toScreen={toScreen} view={view} />

              <CommentPins
                comments={doc.comments.filter((c) => c.pageId === page.id)}
                doc={doc}
                view={view}
                onMove={(c, x, y) => void moveCommentTo(c, x, y)}
                size={size}
                onJump={(c) => {
                  setInspector(true);
                  setInspectorTab("comments");
                  setFocusComment(c.id);
                  const at = commentPoint(doc, c);
                  const z = latestRef.current.view.zoom;
                  glideView({ zoom: z, x: size.w / 2 - at.x * z, y: size.h / 2 - at.y * z });
                }}
                selected={inspector && inspectorTab === "comments" ? focusComment : null}
                t={t}
                onOpen={(c) => {
                  // The panel may be closed: open it on this thread.
                  setInspector(true);
                  setInspectorTab("comments");
                  setFocusComment(c.id);
                }}
              />
            </div>

            {!boards.length && !items.length && nyxsWork.working && <CreationCard since={nyxsWork.since} t={t} />}
            <EmptyCanvas
              boards={boards} items={items} nyxsWork={nyxsWork} t={t} doc={doc} page={page} addBoardFile={addBoardFile} setSel={setSel} setView={setView} size={size}
            />
            <FollowNyxs
              following={following}
              unseen={unseenBoxes.length}
              heading={unseenBoxes.length ? headingTo(unseenBoxes, view, size) : "e"}
              onStop={() => stopFollowing(true)}
              onShow={showUnseen}
              onHide={() => setUnseen([])}
              t={t}
            />
          </div>
        )}

        <span className="sr-only" aria-live="polite">
          {t.zoomAnnounce.replace("{percent}", String(percentOf(view.zoom)))}
        </span>
        <span className="sr-only" aria-live="polite">
          {spoken}
        </span>
        <DesignTopBar
          pages={doc.pages}
          pageId={page.id}
          onPage={switchPage}
          onNewPage={() => void newPage()}
          onRenamePage={(id) => setRenaming({ kind: "page", id })}
          onDeletePage={removePage}
          onMovePage={(id, dir) => {
            editDesign((d) => movePage(d, id, dir));
            flash(dir < 0 ? t.pageMovedUp : t.pageMovedDown);
          }}
          onMovePageTo={(id, to) => {
            const from = doc?.pages.findIndex((x) => x.id === id) ?? -1;
            editDesign((d) => movePageTo(d, id, to));
            flash(to < from ? t.pageMovedUp : t.pageMovedDown);
          }}
          onCopyPageLink={(id) => void cmd.copyLink({ page: id })}
          mode={mode}
          onMode={(m) => {
            if (m === "prototype" && !allBoards.length) return flash(t.addArtboardForPrototype);
            setExpanded(null);
            setMode(m);
            if (m === "prototype") setScreen(sel.items.find((id) => boards.some((b) => b.id === id)) ?? screen);
          }}
          expanded={expanded ? (boards.find((b) => b.id === expanded) ?? null) : null}
          onBack={() => setExpanded(null)}
          screens={prototypeScreens}
          screenId={screenBoard?.board.id ?? null}
          onScreen={(id) => {
            const s = prototypeScreens.find((x) => x.board.id === id);
            if (s && s.page.id !== effectivePage) setPageId(s.page.id);
            setScreen(id);
          }}
          boards={allBoards}
          onPlay={(id) => play(id, "window")}
          onFullscreen={() => singleBoard && setFullscreen(singleBoard.id)}
          inspectorOpen={inspector}
          onInspector={toggleInspector}
          zoom={view.zoom}
          zoomPercent={percentOf(view.zoom)}
          onZoom={zoomTo}
          onZoomStep={zoomStep}
          onFit={fitAll}
          onFitSelection={sel.items.length || sel.el ? fitSelection : null}
          guides={guides}
          onGuides={toggleGuides}
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={() => void undo()}
          onRedo={() => void redo()}
          singleFit={fit}
          onSingleFit={setFit}
          onExport={(kind) => singleBoard && void runExport(kind, kind === "allPdf" || kind === "allPng" ? boards : [singleBoard])}
          save={save}
          onRetrySave={() => void retrySave()}
          extras={
            <ErrorNotice
              boards={errorBoards}
              open={errorsOpen && errorBoards.length > 0}
              onOpen={setErrorsOpen}
              onShow={showBoard}
              onShowAll={() => showAllErrors(errorBoards.map((b) => b.id))}
              onDismiss={(id) => setDismissedErrors((d) => ({ ...d, [id]: (pageErrors[id] ?? []).join("\n") }))}
              onFix={fixErrors}
              t={t}
            />
          }
        />

        {!renderSingle && (
          <DesignToolbar
            tool={tool}
            onTool={setTool}
            shape={shape}
            onShape={chooseShape}
            pencilWidth={pencil.width}
            onPencilWidth={(w) => setPencil((p) => ({ ...p, width: w }))}
            pencilStyle={pencil.style}
            onPencilStyle={(s) => setPencil((p) => ({ ...p, style: s }))}
            chatOpen={chat}
            onChat={() => setChat((o) => !o)}
            onChatSend={sendChat}
            commentCount={doc.comments.filter((c) => !c.resolved).length}
          />
        )}

        {/* The selection's bar: with Select, or a pencil stroke chosen while drawing. */}
        <SelectionBar
          renderSingle={renderSingle} stripBox={stripBox} tool={tool} oneObject={oneObject} busy={busy} view={view} size={size} sel={sel} codeDrawn={codeDrawn}
          editingNote={editingNote} scaling={scaling} setScaling={setScaling} flash={flash} cmd={cmd} artifactId={artifactId} setPencil={setPencil} page={page}
          setTool={setTool} startComment={startComment} mediaPiece={mediaPiece} startPieceCrop={startPieceCrop} startCrop={startCrop} crop={crop} pieceCrop={pieceCrop}
          t={t} setInspector={setInspector} setInspectorTab={setInspectorTab}
        />

        <CommentArea draft={draft} toScreen={toScreen} view={view} t={t} rootRef={rootRef} setDraft={setDraft} />
        {draft && (
          <CommentComposer
            draft={draft}
            view={view}
            onCancel={() => setDraft(null)}
            onPost={postComment}
            t={t}
          />
        )}

        <CanvasNotices toast={toast} notice={notice} setNotice={setNotice} t={t} />
      </div>

      {inspector && (
        <DesignInspector
          artifactId={artifactId}
          codeDrawn={!!sel.el && codeDrawn}
          onMenu={(target, x, y) => setMenu({ target, x, y })}
          tab={inspectorTab}
          onTab={setInspectorTab}
          onClose={toggleInspector}
          doc={doc}
          page={page}
          sel={sel}
          setSel={setSel}
          cmd={cmd}
          boards={boards}
          onSelectComment={(c) => {
            if (c.pageId !== page.id) setPageId(c.pageId);
            const at = commentPoint(doc, c);
            const z = latestRef.current.view.zoom;
            glideView({ zoom: z, x: size.w / 2 - at.x * z, y: size.h / 2 - at.y * z });
          }}
          focusComment={focusComment}
          onToast={flash}
          onCopyCommentLink={(c) =>
            void navigator.clipboard?.writeText(`${artifactLink(artifactId)}#comment-${c.id}`).then(
              () => flash(t.linkCopied),
              () => flash(t.linkCopyFailed),
            )
          }
          onAddComment={() => setTool("comment")}
          onSendComment={(c, reply) => {
            window.dispatchEvent(new CustomEvent<string>(VISUAL_PROMPT_EVENT, { detail: commentPrompt({ text: threadText(c, reply), label: c.label, elements: [], id: c.id }) }));
            editDesign((d) => ({ ...d, comments: d.comments.map((x) => (x.id === c.id ? { ...x, sent: true } : x)) }));
            flash(t.commentSent);
          }}
          onSendAllComments={(list) => {
            window.dispatchEvent(new CustomEvent<string>(VISUAL_PROMPT_EVENT, { detail: commentsPrompt(list) }));
            const ids = new Set(list.map((c) => c.id));
            editDesign((d) => ({ ...d, comments: d.comments.map((x) => (ids.has(x.id) ? { ...x, sent: true } : x)) }));
            flash(t.sentThreads.replace("{count}", String(list.length)));
          }}
          onRenameBoard={(id) => setRenaming({ kind: "board", id })}
          onOpenComponent={openComponent}
          boardOpen={!!renderSingle}
          t={t}
        />
      )}

      {menu && (
        <DesignContextMenu
          target={menu.target}
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          cmd={cmd}
          doc={doc}
          page={page}
          sel={sel}
          onFit={fitAll}
          onRename={(id) => setRenaming({ kind: "board", id })}
          onCover={(id) => {
            if (doc.cover === id) return flash(t.alreadyThumbnail);
            editDesign((d) => ({ ...d, cover: id }));
            flash(t.nowThumbnail.replace("{title}", boards.find((b) => b.id === id)?.title ?? ""));
          }}
          onPlay={play}
          onStop={(id) => setPlaying((p) => p.filter((x) => x !== id))}
          playing={playing}
          onCopyAs={(kind) => {
            if (kind === "copyPng") return void copyAsPng();
            const b = sel.el ? boards.find((x) => x.id === sel.el?.board) : boards.find((x) => sel.items.includes(x.id));
            if (b) void exportBoards({ kind, boards: [b], artifactId, element: sel.el?.info.rect, elementId: sel.el?.info.id, t }).then((r) => r && flash(r));
          }}
          onScale={() => setScaling(true)}
          onToggleComponent={toggleComponent}
          onInsertComponent={(name, board) => void insertComponent(name, board)}
          onDetach={() => void detachInstance()}
          t={t}
        />
      )}

      <PageDialogs
        renaming={renaming} t={t} doc={doc} setRenaming={setRenaming} confirmDelete={confirmDelete} setConfirmDelete={setConfirmDelete} flash={flash}
        setPageId={setPageId}
      />

      {ghost.tag && (
        <div className="pointer-events-none fixed z-[251] rounded-[6px] border border-[#2a78d6] bg-bg-100/90 px-1.5 py-0.5 text-[12px] text-text-100 shadow-md" style={{ left: ghost.tag.x + 8, top: ghost.tag.y + 8 }}>
          {ghost.tag.copy ? t.ghostCopy : t.ghostMove}
        </div>
      )}
      <PasteAndExportDialogs
        pasteAsk={pasteAsk} t={t} setPasteAsk={setPasteAsk} exportPick={exportPick} pickable={pickable} exportPicked={exportPicked} setExportPick={setExportPick}
      />
      <CarriedElement outDrag={outDrag} t={t} />

      <FullscreenBoard fullscreen={fullscreen} allBoards={allBoards} fullRef={fullRef} artifactId={artifactId} nonces={nonces} />
    </div>
  );
}

/** The editor's latest toast: an earlier one's timer leaves a newer one alone. */
let toastSeq = 0;
