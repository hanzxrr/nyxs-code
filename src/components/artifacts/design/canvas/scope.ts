import type { PlacedBox } from "@/lib/artifacts/design/pieceSpace";
import type { AreaInfo, Rect } from "@/lib/artifacts/design/boardBridge";
import type { Box } from "@/lib/artifacts/design/geometry";
import type { ArtboardItem, Paint, DesignComment, CanvasItem, NoteItem, ShapeItem, MediaCrop, ShapeKind, StrokeStyle, Tool, Page, DesignDoc } from "@/lib/artifacts/design/model";
import type { View } from "@/lib/artifacts/design/viewport";
import type { BoardErrors } from "../ErrorNotice";
import type { Selection, Commands } from "../commands";
import type { Anchor } from "@/lib/artifacts/design/vector";
import type { CommentDraft } from "../DesignComments";
import type { MenuTarget } from "../DesignMenus";
import type { InspectorTab } from "../DesignInspector";
import type { DesignViewMode } from "../DesignTopBar";
import type { ExportKind } from "../exportDesign";
import type { Dispatch, SetStateAction, RefObject } from "react";
import type { useArtifacts } from "@/lib/artifacts/artifactStore";
import type { useTranslations } from "@/lib/i18n";
import type { NyxsWork } from "@/lib/artifacts/design/nyxsWork";
import type { ElementDrop, Gesture, Ghost, Handle, Inset, KeyLike } from "./types";

/** The design's texts in the user's language. */
export type DesignTexts = ReturnType<typeof useTranslations>["design"];

interface Point {
  x: number;
  y: number;
}

interface BoardOnPage {
  board: ArtboardItem;
  page: Page;
}

/** In CSS pixels of the canvas or the screen. */
interface Size {
  w: number;
  h: number;
}

interface PencilStroke {
  width: number;
  style: StrokeStyle;
  color: Paint;
}

interface Renaming {
  kind: "page" | "board";
  id: string;
}

/** An element carried out of its artboard: where its box is on screen, its size there and its own
 *  (for the scaled copy drawn inside), and whether it's copied. */
export interface CarriedOut {
  board: string;
  x: number;
  y: number;
  w: number;
  h: number;
  nw: number;
  nh: number;
  ghost?: string;
  px: number;
  py: number;
  copy: boolean;
}

/** An element being dragged in an artboard, for when the pointer leaves its frame. */
export interface DraggedElement {
  frameKey: string;
  board: string;
  w: number;
  h: number;
  ox: number;
  oy: number;
  copy: boolean;
  ghost?: string;
}

interface PasteAsk {
  count: number;
  resolve: (how: "code" | "plain" | null) => void;
}

interface Notice {
  text: string;
  action: string;
  run: () => void;
}

/** The path whose points are edited, the point on, and the handle of that point on (if any). */
export interface VectorPoint {
  id: string;
  point: number;
  handle?: "in" | "out";
}

/** A picture inside an artboard being cropped: its edges cut in by `inset`. */
export interface ElementCrop {
  board: string;
  id: string;
  rect: Rect;
  inset: Inset;
}

/** A drawing's path inside an artboard, its points in the page's px from its origin on the canvas. */
export interface BoardPath {
  board: string;
  id: string;
  x: number;
  y: number;
  d: string;
}

interface Hovered {
  board: string;
  rect: Rect;
}

/** The editor as it is now, for listeners subscribed once and for what calls back from an artboard. */
export interface LatestEditor {
  items: CanvasItem[];
  view: View;
  sel: Selection;
  tool: Tool;
  page: Page | undefined;
  fullscreen: string | null;
  editingText: boolean;
  sayTextCloses: () => void;
  placeFiles: (files: File[], where: { board?: string; at?: Point }) => Promise<void>;
  navigate: (href: string) => void;
  pasteText: (text: string) => void;
  pasteClip: () => void;
  pasteSystem: () => Promise<void>;
  cropWheel: (dy: number) => void;
  startCrop: () => void;
  openComponent: (name: string) => void;
  onKey: (k: KeyLike) => void;
  wheel: (dx: number, dy: number, ctrl: boolean, x: number, y: number) => void;
  touched: () => void;
  dropElement: (d: ElementDrop) => void;
  exportProject: () => void;
  enterBoardVector: (board: string, id: string) => void;
  endBoardVector: (picked: string | null) => void;
}

/** What the Design editor lends its handlers and its layers: each one picks the few it uses. */
export interface DesignScope {
  artifactId: string;
  t: DesignTexts;
  doc: DesignDoc | null;
  artifact: ReturnType<typeof useArtifacts>["artifacts"][number] | undefined;
  rootRef: RefObject<HTMLDivElement | null>;
  vpRef: RefObject<HTMLDivElement | null>;
  setPageId: Dispatch<SetStateAction<string>>;
  tool: Tool;
  shape: ShapeKind;
  pencil: PencilStroke;
  setPencil: Dispatch<SetStateAction<PencilStroke>>;
  sel: Selection;
  setSelState: Dispatch<SetStateAction<Selection>>;
  view: View;
  setView: Dispatch<SetStateAction<View>>;
  size: Size;
  mode: DesignViewMode;
  setMode: Dispatch<SetStateAction<DesignViewMode>>;
  expanded: string | null;
  setExpanded: Dispatch<SetStateAction<string | null>>;
  fit: "fill" | "fit";
  setSpoken: Dispatch<SetStateAction<string>>;
  setScreen: Dispatch<SetStateAction<string | null>>;
  playing: string[];
  setPlaying: Dispatch<SetStateAction<string[]>>;
  fullscreen: string | null;
  setFullscreen: Dispatch<SetStateAction<string | null>>;
  setInspector: Dispatch<SetStateAction<boolean>>;
  setInspectorTab: Dispatch<SetStateAction<InspectorTab>>;
  guides: boolean;
  space: boolean;
  setSpace: Dispatch<SetStateAction<boolean>>;
  ghost: Ghost;
  setGhost: Dispatch<SetStateAction<Ghost>>;
  hover: Hovered | null;
  setHover: Dispatch<SetStateAction<Hovered | null>>;
  commentHoverBusy: RefObject<boolean>;
  hoverItem: string | null;
  setHoverItem: Dispatch<SetStateAction<string | null>>;
  editingNote: string | null;
  setEditingNote: Dispatch<SetStateAction<string | null>>;
  editingText: boolean;
  setEditingText: Dispatch<SetStateAction<boolean>>;
  renaming: Renaming | null;
  setRenaming: Dispatch<SetStateAction<Renaming | null>>;
  confirmDelete: string | null;
  setConfirmDelete: Dispatch<SetStateAction<string | null>>;
  outDrag: CarriedOut | null;
  setOutDrag: Dispatch<SetStateAction<CarriedOut | null>>;
  setMenu: Dispatch<SetStateAction<{ target: MenuTarget; x: number; y: number } | null>>;
  draft: CommentDraft | null;
  setDraft: Dispatch<SetStateAction<CommentDraft | null>>;
  toast: string | null;
  pasteAsk: PasteAsk | null;
  setPasteAsk: Dispatch<SetStateAction<PasteAsk | null>>;
  notice: Notice | null;
  setNotice: Dispatch<SetStateAction<Notice | null>>;
  nonces: Record<string, number>;
  measured: Record<string, Size>;
  setMeasured: Dispatch<SetStateAction<Record<string, Size>>>;
  scaling: boolean;
  setScaling: Dispatch<SetStateAction<boolean>>;
  strokeHover: Point | null;
  setStrokeHover: Dispatch<SetStateAction<Point | null>>;
  vector: VectorPoint | null;
  setVector: Dispatch<SetStateAction<VectorPoint | null>>;
  setPageErrors: Dispatch<SetStateAction<Record<string, string[]>>>;
  setErrorsOpen: Dispatch<SetStateAction<boolean>>;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  noteStepRef: RefObject<string | null>;
  editNote: (id: string) => void;
  crop: ElementCrop | null;
  setCrop: Dispatch<SetStateAction<ElementCrop | null>>;
  gestureRef: RefObject<Gesture | null>;
  elementDragRef: RefObject<string | null>;
  busy: Gesture["kind"] | null;
  setBusy: Dispatch<SetStateAction<Gesture["kind"] | null>>;
  page: Page | undefined;
  items: CanvasItem[];
  boards: ArtboardItem[];
  allBoards: BoardOnPage[];
  setSingleZoom: Dispatch<SetStateAction<number>>;
  effectivePage: string;
  prototypeScreens: BoardOnPage[];
  screenBoard: BoardOnPage | undefined;
  flash: (text: string, hold?: boolean) => void;
  setSel: (s: Selection) => void;
  setTool: (next: Tool) => void;
  live: (i: CanvasItem) => Box;
  toCanvasPt: (clientX: number, clientY: number) => Point;
  toScreen: (x: number, y: number) => Point;
  cmd: Commands;
  addBoardFile: (id: string) => Promise<boolean>;
  roomFor: (n: number) => boolean;
  fitAll: () => void;
  latestRef: RefObject<LatestEditor>;
  dragOutRef: RefObject<DraggedElement | null>;
  pieceCrop: string | null;
  cropDragRef: RefObject<Point | null>;
  glideRaf: RefObject<number>;
  glideView: (target: View) => void;
  saveTimers: RefObject<Map<string, { timer: ReturnType<typeof setTimeout>; job: () => Promise<void> }>>;
  frameTool: (b: ArtboardItem) => "select" | "play" | "none";
  zoomStep: (dir: 1 | -1) => void;
  fitSelection: () => void;
  selectedItems: CanvasItem[];
  oneObject: NoteItem | ShapeItem | null;
  snapTargets: (skip: Set<string>) => Box[];
  boardAt: (x: number, y: number) => ArtboardItem | undefined;
  itemAt: (x: number, y: number) => CanvasItem | undefined;
  codeDrawn: boolean;
  heldTyping: RefObject<string | null>;
  insertIntoBoard: (b: ArtboardItem, html: string, x: number, y: number, text?: boolean) => Promise<void>;
  place: (g: Extract<Gesture, { kind: "create" }>, x1: number, y1: number, shift: boolean) => Promise<void>;
  finishPen: (g: Extract<Gesture, { kind: "pen" }>) => Promise<void>;
  startComment: (x0: number, y0: number, x1: number, y1: number, clientX: number, clientY: number) => Promise<void>;
  fingers: RefObject<Map<number, Point>>;
  startGesture: (g: Gesture) => void;
  boardPath: BoardPath | null;
  setBoardPath: Dispatch<SetStateAction<BoardPath | null>>;
  boardPathItem: ShapeItem | undefined;
  vectorItem: ShapeItem | undefined;
  vectorAnchors: Anchor[] | null;
  writeVector: (anchors: Anchor[], merge: boolean, origin?: PlacedBox) => void;
  enterVector: (id: string) => void;
  pressPoint: (e: React.PointerEvent, n: number) => void;
  pressStroke: (e: React.PointerEvent) => boolean;
  pressHandle: (e: React.PointerEvent, which: "in" | "out") => void;
  startCrop: () => void;
  finishCrop: () => void;
  mediaPiece: (id: string | null) => ShapeItem | undefined;
  startPieceCrop: (id: string) => void;
  setPieceCropTo: (next: MediaCrop) => void;
  finishPieceCrop: () => void;
  pressCrop: (e: React.PointerEvent, handle: Handle) => void;
  dropCopies: (g: Extract<Gesture, { kind: "move" }>) => void;
  ghostEnd: (g: Extract<Gesture, { kind: "create" }>, p: Point, shift: boolean) => Point;
  chooseShape: (s: ShapeKind) => void;
  toggleInspector: () => void;
  toggleGuides: () => void;
  copyAsPng: () => Promise<void>;
  exportPick: "pdf" | "png" | null;
  setExportPick: Dispatch<SetStateAction<"pdf" | "png" | null>>;
  pickable: ArtboardItem[];
  exportPicked: (format: "png" | "pdf", list: ArtboardItem[], scale: 1 | 2) => Promise<void>;
  runExport: (kind: ExportKind, all: ArtboardItem[]) => Promise<void>;
  exitFullscreen: () => void;
  keyMenu: () => void;
  cancelGesture: () => boolean;
  cycleRegion: (step: 1 | -1) => void;
  pendingMenu: RefObject<Point | null>;
  fullRef: RefObject<HTMLDivElement | null>;
  play: (id: string, how: "canvas" | "full" | "window") => void;
  commentPrompt: (c: { text: string; label: string; elements: AreaInfo["elements"]; id?: string }) => string;
  errorBoards: BoardErrors[];
  tweaksOpenOn: string | null;
  nyxsWork: NyxsWork;
  showBoard: (id: string) => void;
  placeFiles: (files: File[], where: { board?: string; at?: Point }) => Promise<void>;
  pasteText: (text: string) => void;
  threadText: (c: DesignComment, reply?: string) => string;
  capture: boolean;
  selBoxes: { item: CanvasItem; box: Box }[];
  selUnion: Box | null;
  elBox: Box | null;
  stripBox: Box | null;
  startResize: (e: React.PointerEvent, handle: Handle) => void;
  startElResize: (e: React.PointerEvent, handle: Handle) => void;
  startRotate: (e: React.PointerEvent) => void;
  startLineEnd: (e: React.PointerEvent, end: "start" | "end") => void;
  renderSingle: string | boolean | undefined;
  stepElsewhere: (dir: "undo" | "redo") => boolean;
  pageId: string;
  setSize: Dispatch<SetStateAction<{ w: number; h: number }>>;
  viewKey: string;
  setViewKey: Dispatch<SetStateAction<string>>;
  vpEl: HTMLDivElement | null;
  cropStepRef: RefObject<boolean>;
  setPieceCrop: Dispatch<SetStateAction<string | null>>;
  menu: { target: MenuTarget; x: number; y: number } | null;
  openMenuAt: (clientX: number, clientY: number) => void;
  setFocusComment: Dispatch<SetStateAction<string | null>>;
  switchPage: (id: string) => void;
}
