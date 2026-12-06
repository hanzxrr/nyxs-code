import { useRef, useState, type ReactNode } from "react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowUpRight,
  Ban,
  Bold,
  CaseSensitive,
  Check,
  ChevronDown,
  Copy,
  Crop,
  ImageUp,
  Italic,
  Link,
  List,
  ListOrdered,
  Lock,
  MessageCircle,
  PanelRight,
  PenLine,
  Scan,
  Square,
  SquareRoundCorner,
  Trash2,
  Underline,
  X,
} from "@/components/artifacts/design/claudeIcons";
import { cn } from "@/lib/utils";
import type { ElementInfo } from "@/lib/artifacts/design/boardBridge";
import { toHex } from "@/lib/artifacts/design/colors";
import { COLOR_NAMES, FILL, INK, NOTE_FILL, NOTE_INK, SHAPE_FILL, STROKE, TEXT_SIZES, type CanvasItem, type ListKind, type NoteItem, type Paint, type ShapeItem, type StrokeStyle } from "@/lib/artifacts/design/model";
import type { View } from "@/lib/artifacts/design/viewport";
import type { Box } from "@/lib/artifacts/design/geometry";
import { CascadeMenu, MenuItem, MenuSub, type MenuAnchor } from "../CascadeMenu";
import type { Commands } from "./commands";

const BTN = "flex h-8 min-w-8 items-center justify-center gap-1 rounded-[6px] px-1.5 text-text-200 transition-colors hover:bg-bg-200 hover:text-text-100 disabled:opacity-40";
const ON = "bg-accent/15 text-accent hover:bg-accent/20 hover:text-accent";
const SEP = <span className="mx-0.5 h-[18px] w-px shrink-0 bg-bg-300" aria-hidden />;
const STRIP_H = 44;

const SIZE_KEY: Record<string, string> = { s: "sizeSmall", m: "sizeMedium", l: "sizeLarge", xl: "sizeXl", xxl: "sizeHuge" };

/** The floating bar over the selection, as Claude's: for one note, text, shape, line or pencil
 *  stroke on the canvas, or one element inside an artboard (its text, box or picture tools), with
 *  the lock and Comment at the end. Above the selection, or below it when there's no room. */
export function SelectionStrip({
  box,
  view,
  area,
  item,
  element,
  count = 1,
  editing,
  scaling,
  onScaleDone,
  cmd,
  onPatch,
  onComment,
  onProperties,
  onCrop,
  cropping,
  t,
}: {
  box: Box;
  view: View;
  area: { w: number; h: number };
  item: CanvasItem | null;
  element: ElementInfo | null;
  /** Elements selected together (Shift+click): the strip acts on them all. */
  count?: number;
  editing: boolean;
  scaling: boolean;
  onScaleDone: () => void;
  cmd: Commands;
  onPatch: (patch: Partial<NoteItem> | Partial<ShapeItem>) => void;
  onComment: () => void;
  onProperties: () => void;
  /** Crop the selected picture (Enter ends it). */
  onCrop?: () => void;
  cropping?: boolean;
  t: Record<string, string>;
}) {
  const [pop, setPop] = useState<{ id: string; anchor: MenuAnchor } | null>(null);
  const [width, setWidth] = useState(320);
  // Centred over the selection: its own width, measured once drawn.
  const measure = (el: HTMLDivElement | null) => {
    const w = el?.offsetWidth;
    if (w && Math.abs(w - width) > 1) queueMicrotask(() => setWidth(w));
  };
  const sx = box.x * view.zoom + view.x;
  const sy = box.y * view.zoom + view.y;
  const sw = box.w * view.zoom;
  const sh = box.h * view.zoom;
  const above = sy - STRIP_H - 6 >= 56;
  const top = above ? sy - STRIP_H - 6 : Math.min(area.h - STRIP_H - 70, sy + sh + 6);
  const center = sx + sw / 2;
  const toggle = (id: string) => (e: React.MouseEvent<HTMLElement>) => setPop(pop?.id === id ? null : { id, anchor: { rect: e.currentTarget.getBoundingClientRect(), align: "start" } });
  const close = () => setPop(null);
  // Picking a swatch closes its popover, as Claude's color picker (the custom color stays open).
  const popover = (id: string, w: number, body: ReactNode) =>
    pop?.id === id ? (
      <CascadeMenu anchor={pop.anchor} width={w} onClose={close}>
        <div onClick={(e) => (e.target as HTMLElement).closest("[data-swatch]") && close()}>{body}</div>
      </CascadeMenu>
    ) : null;

  if (item?.kind === "note" && item.style === "title1" && editing) return null;
  if (item?.kind === "artboard") return null;

  let body: ReactNode = null;
  const lock = (locked: boolean) => (
    <button type="button" className={cn(BTN, locked && ON)} aria-label={t.lock} aria-pressed={locked} data-tooltip={locked ? t.unlockKeys : t.lockKeys} onClick={() => void cmd.lock()}>
      <Lock className="h-4 w-4" />
    </button>
  );
  const comment = (label: string) => (
    <button type="button" className={BTN} aria-label={t.comment} data-tooltip={label} onClick={onComment}>
      <MessageCircle className="h-4 w-4" />
    </button>
  );
  const touchDelete = matchMedia("(pointer: coarse)").matches ? (
    <button type="button" className={BTN} aria-label={t.delete} onClick={() => void cmd.del()}>
      <Trash2 className="h-4 w-4" />
    </button>
  ) : null;

  if (scaling && element) {
    body = <ScaleBar onDone={onScaleDone} cmd={cmd} t={t} />;
  } else if (item?.kind === "note") {
    const sizeKey = TEXT_SIZES.find((s) => s.px === item.size)?.key;
    body = (
      <>
        <button type="button" data-menu-trigger className={cn(BTN, "border border-bg-300 px-2")} data-tooltip={t.textStyle} aria-label={t.textStyle} onClick={toggle("style")}>
          <CaseSensitive className="h-4 w-4" />
          <span className="text-[12px]">{sizeKey ? t[SIZE_KEY[sizeKey]] : `${item.size}px`}</span>
          <ChevronDown className="h-3 w-3 text-text-400" />
        </button>
        {popover("style", 240, <NoteStyle note={item} onPatch={onPatch} t={t} />)}
        <SwatchButton id="ink" label={t.ink} color={item.color === "default" ? (item.style === "note" ? NOTE_INK : "currentColor") : INK[item.color]} onOpen={toggle("ink")} />
        {popover("ink", 216, <Swatches value={item.color} defaultLabel={t.defaultInk} defaultColor={item.style === "note" ? NOTE_INK : "#141413"} palette={INK} onPick={(c) => onPatch({ color: c as Paint })} t={t} />)}
        <button type="button" className={cn(BTN, item.bold && ON)} aria-label={t.bold} aria-pressed={!!item.bold} data-tooltip={t.bold} onClick={() => onPatch({ bold: !item.bold })}>
          <Bold className="h-4 w-4" />
        </button>
        <button type="button" className={cn(BTN, item.italic && ON)} aria-label={t.italic} aria-pressed={!!item.italic} data-tooltip={t.italic} onClick={() => onPatch({ italic: !item.italic })}>
          <Italic className="h-4 w-4" />
        </button>
        {editing && (
          <>
            {SEP}
            <button type="button" data-menu-trigger className={BTN} aria-label={t.list} data-tooltip={`${t.list}: ${listLabel(item.list, t)}`} onMouseDown={(e) => e.preventDefault()} onClick={toggle("list")}>
              {item.list === "numbered" ? <ListOrdered className="h-4 w-4" /> : <List className="h-4 w-4" />}
            </button>
            {popover("list", 132, <ListPicker value={item.list ?? "none"} onPick={(l) => onPatch({ list: l })} t={t} />)}
          </>
        )}
        {item.style === "note" && (
          <>
            {SEP}
            <SwatchButton id="fill" label={t.fillColor} color={item.fill === "default" ? NOTE_FILL : FILL[item.fill]} onOpen={toggle("fill")} />
            {popover("fill", 216, <Swatches value={item.fill} defaultLabel={t.defaultYellow} defaultColor={NOTE_FILL} palette={FILL} onPick={(c) => onPatch({ fill: c as Paint })} t={t} />)}
          </>
        )}
        {!editing && (
          <>
            {SEP}
            {lock(!!item.locked)}
          </>
        )}
        {SEP}
        {comment(t.commentOnNote)}
        {touchDelete}
      </>
    );
  } else if (item?.kind === "shape" && (item.shape === "image" || item.shape === "video")) {
    // A picture on the canvas, as Claude's: its corners, lock, comment and delete.
    const radius = parseFloat(item.css?.["border-radius"] ?? "0") || 0;
    body = (
      <>
        <button type="button" data-menu-trigger className={BTN} aria-label={t.cornerRadius} data-tooltip={t.cornerRadius} onClick={toggle("pradius")}>
          <SquareRoundCorner className="h-4 w-4" />
        </button>
        {popover("pradius", 220, <NumField label={t.cornerRadius} value={radius} min={0} max={999} onChange={(v) => onPatch({ css: { ...(item.css ?? {}), "border-radius": `${v}px` } })} />)}
        {SEP}
        {lock(!!item.locked)}
        {SEP}
        {comment(item.shape === "video" ? t.commentOnVideo : t.commentOnPicture)}
        {touchDelete}
      </>
    );
  } else if (item?.kind === "shape") {
    const filled = item.shape === "rect" || item.shape === "oval";
    const style = (item.css?.["stroke-style"] as StrokeStyle | undefined) ?? "solid";
    body = filled ? (
      <>
        <SwatchButton id="fill" label={t.fillColor} color={item.css?.background === "transparent" ? "transparent" : item.color === "default" ? SHAPE_FILL : FILL[item.color]} onOpen={toggle("fill")} />
        {popover(
          "fill",
          216,
          <Swatches
            value={item.css?.background === "transparent" ? "none" : item.color}
            defaultLabel={t.defaultGray}
            defaultColor={SHAPE_FILL}
            palette={FILL}
            noFill={t.noFill}
            onPick={(c) => (c === "none" ? onPatch({ css: { ...(item.css ?? {}), background: "transparent" } }) : onPatch({ color: c, css: withoutKey(item.css, "background") }))}
            t={t}
          />,
        )}
        {SEP}
        {lock(!!item.locked)}
        {SEP}
        {comment(t.commentOnShape)}
        {touchDelete}
      </>
    ) : (
      <>
        <SwatchButton id="stroke" label={t.stroke} color={item.color === "default" ? STROKE : INK[item.color]} onOpen={toggle("stroke")} />
        {popover("stroke", 216, <Swatches value={item.color} defaultLabel={t.defaultGray} defaultColor={STROKE} palette={INK} onPick={(c) => onPatch({ color: c as Paint })} t={t} />)}
        <button type="button" data-menu-trigger className={BTN} aria-label={t.lineStyle} data-tooltip={t.lineStyle} onClick={toggle("dash")}>
          <DashIcon style={style} />
        </button>
        {popover("dash", 140, <DashPicker value={style} onPick={(s) => onPatch({ css: { ...(item.css ?? {}), "stroke-style": s } })} t={t} />)}
        {SEP}
        {lock(!!item.locked)}
        {SEP}
        {comment(t.commentOnShape)}
        {touchDelete}
      </>
    );
  } else if (element && count > 1) {
    // Several elements, as Claude's: their fill, and duplicate or delete them all.
    body = (
      <>
        <span className="px-2 text-[12px] text-text-300">{t.nElements.replace("{count}", String(count))}</span>
        {SEP}
        <SwatchButton id="mfill" label={t.fillColor} color="transparent" onOpen={toggle("mfill")} />
        <span>{popover("mfill", 236, <ColorGrid value="" none={t.noFill} onPick={(v) => cmd.elStyle({ backgroundColor: v ?? "transparent" })} t={t} />)}</span>
        {SEP}
        <button type="button" className={BTN} aria-label={t.duplicate} data-tooltip={t.duplicate} onClick={() => void cmd.duplicate()}>
          <Copy className="h-4 w-4" />
        </button>
        <button type="button" className={BTN} aria-label={t.deleteNElements.replace("{count}", String(count))} data-tooltip={t.deleteNElements.replace("{count}", String(count))} onClick={() => void cmd.del()}>
          <Trash2 className="h-4 w-4" />
        </button>
      </>
    );
  } else if (element) {
    body = <ElementTools el={element} cmd={cmd} toggle={toggle} popover={popover} onCrop={onCrop} cropping={cropping} t={t} />;
    body = (
      <>
        {body}
        {lock(element.locked)}
        {SEP}
        {comment(t.commentOnElement)}
        {touchDelete}
        <button type="button" className={BTN} aria-label={t.properties} data-tooltip={t.openProperties} onClick={onProperties}>
          <PanelRight className="h-4 w-4" />
        </button>
      </>
    );
  }
  if (!body) return null;
  return (
    <div
      ref={measure}
      data-mega-selection-strip
      role="toolbar"
      aria-label={element ? t.selectionActions : item?.kind === "note" ? t.noteActions : t.shapeActions}
      onPointerDown={(e) => e.stopPropagation()}
      className="absolute z-30 flex h-10 max-w-[500px] items-center gap-1 rounded-[8px] border border-bg-300 bg-bg-100 px-1 shadow-lg"
      style={{ top, left: Math.max(8, Math.min(area.w - 8 - width, center - width / 2)) }}
    >
      {body}
    </div>
  );
}

function withoutKey(css: Record<string, string> | undefined, key: string): Record<string, string> | undefined {
  if (!css) return css;
  const next = { ...css };
  delete next[key];
  return next;
}

const listLabel = (l: ListKind | undefined, t: Record<string, string>) => (l === "bullet" ? t.bulletedList : l === "numbered" ? t.numberedList : t.none);

function SwatchButton({ id, label, color, onOpen }: { id: string; label: string; color: string; onOpen: (e: React.MouseEvent<HTMLElement>) => void }) {
  return (
    <button type="button" data-menu-trigger data-swatch-button={id} className={BTN} aria-label={label} data-tooltip={label} onClick={onOpen}>
      <span className={cn("block h-4 w-4 rounded-[4px] ring-1 ring-black/15", color === "transparent" && "bg-[repeating-conic-gradient(#ccc_0_25%,#fff_0_50%)] bg-[length:8px_8px]")} style={color !== "transparent" ? { background: color } : undefined} />
    </button>
  );
}

/** A grid of the palette's colors, with the default first (and No fill on shapes). */
function Swatches({
  value,
  defaultLabel,
  defaultColor,
  palette,
  noFill,
  onPick,
  t,
}: {
  value: string;
  defaultLabel: string;
  defaultColor: string;
  palette: Record<string, string>;
  noFill?: string;
  onPick: (c: Paint | "none") => void;
  t: Record<string, string>;
}) {
  const cell = (key: string, color: string, label: string) => (
    <button
      key={key}
      type="button"
      data-swatch
      aria-label={label}
      aria-pressed={value === key}
      data-tooltip={label}
      onClick={() => onPick(key as Paint | "none")}
      className={cn("flex h-8 w-8 items-center justify-center rounded-[6px] hover:bg-bg-200", value === key && "bg-bg-200")}
    >
      <span className={cn("relative block h-5 w-5 rounded-[4px] ring-1 ring-black/15", key === "none" && "bg-white")} style={key !== "none" ? { background: color } : undefined}>
        {key === "none" && <span className="absolute left-1/2 top-[-2px] h-6 w-px -translate-x-1/2 rotate-45 bg-red-500" />}
        {value === key && key !== "none" && <Check className="absolute inset-0 m-auto h-3.5 w-3.5 text-black/60" />}
      </span>
    </button>
  );
  return (
    <div className="grid grid-cols-5 gap-0.5 p-0.5">
      {noFill && cell("none", "transparent", noFill)}
      {cell("default", defaultColor, defaultLabel)}
      {COLOR_NAMES.map((c) => cell(c, palette[c], t[`color_${c}`] ?? c))}
    </div>
  );
}

function NoteStyle({ note, onPatch, t }: { note: NoteItem; onPatch: (p: Partial<NoteItem>) => void; t: Record<string, string> }) {
  const [custom, setCustom] = useState(!TEXT_SIZES.some((s) => s.px === note.size));
  return (
    <div className="p-0.5">
      <div role="radiogroup" aria-label={t.noteStyle} className="mb-1.5 grid grid-cols-2 gap-0.5 rounded-[6px] bg-bg-200 p-0.5">
        {(["note", "title1"] as const).map((s) => (
          <button key={s} type="button" role="radio" aria-checked={note.style === s} onClick={() => onPatch({ style: s, ...(s === "title1" ? { size: note.size < 24 ? 24 : note.size } : {}) })} className={cn("h-7 rounded-[5px] text-[13px]", note.style === s ? "bg-bg-100 text-text-100 shadow-sm" : "text-text-300 hover:text-text-100")}>
            {s === "note" ? t.sticky : t.title}
          </button>
        ))}
      </div>
      <div className="mb-1 grid grid-cols-2 gap-0.5 rounded-[6px] bg-bg-200 p-0.5">
        {[false, true].map((c) => (
          <button key={String(c)} type="button" onClick={() => setCustom(c)} className={cn("h-6 rounded-[5px] text-[12px]", custom === c ? "bg-bg-100 text-text-100 shadow-sm" : "text-text-300")}>
            {c ? t.custom : t.theme}
          </button>
        ))}
      </div>
      {custom ? (
        <label className="flex items-center justify-between gap-2 px-2 py-1.5 text-[13px] text-text-200" data-tooltip={t.sizePx}>
          {t.size}
          <span className="flex items-center gap-1">
            <input
              type="number"
              min={8}
              max={400}
              defaultValue={note.size}
              onKeyDown={(e) => e.stopPropagation()}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (v >= 8 && v <= 400) onPatch({ size: v });
              }}
              className="h-7 w-16 rounded-[6px] border border-bg-300 bg-bg-0 px-1.5 text-right text-[13px] text-text-100 outline-none focus:border-accent"
            />
            <span className="text-text-400">px</span>
          </span>
        </label>
      ) : (
        TEXT_SIZES.map((s) => (
          <button key={s.key} type="button" onClick={() => onPatch({ size: s.px })} className={cn("flex w-full items-center justify-between rounded-[6px] px-2 py-1 text-left text-text-100 hover:bg-bg-200", note.size === s.px && "bg-bg-200")}>
            <span style={{ fontSize: Math.min(22, 12 + TEXT_SIZES.indexOf(s) * 2.5), fontWeight: note.style === "title1" ? 700 : 400 }}>{t[SIZE_KEY[s.key]]}</span>
            <span className="text-[12px] text-text-400">{s.px}px</span>
          </button>
        ))
      )}
    </div>
  );
}

function ListPicker({ value, onPick, t }: { value: ListKind; onPick: (l: ListKind) => void; t: Record<string, string> }) {
  const opts: [ListKind, ReactNode, string][] = [
    ["none", <Ban key="n" className="h-4 w-4" />, t.none],
    ["bullet", <List key="b" className="h-4 w-4" />, t.bulletedList],
    ["numbered", <ListOrdered key="o" className="h-4 w-4" />, t.numberedList],
  ];
  return (
    <div className="flex gap-0.5">
      {opts.map(([k, icon, label]) => (
        <button key={k} type="button" aria-label={label} data-tooltip={label} aria-pressed={value === k} onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(k)} className={cn(BTN, value === k && ON)}>
          {icon}
        </button>
      ))}
    </div>
  );
}

export function DashIcon({ style }: { style: StrokeStyle }) {
  return (
    <svg viewBox="0 0 16 4" className="h-1 w-4" aria-hidden>
      <line x1="1" y1="2" x2="15" y2="2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray={style === "dashed" ? "4 3" : style === "dotted" ? "0.5 3" : undefined} />
    </svg>
  );
}

function DashPicker({ value, onPick, t }: { value: StrokeStyle; onPick: (s: StrokeStyle) => void; t: Record<string, string> }) {
  return (
    <div className="flex gap-0.5">
      {(["solid", "dashed", "dotted"] as const).map((s) => (
        <button key={s} type="button" aria-label={t[s]} data-tooltip={t[s]} aria-pressed={value === s} onClick={() => onPick(s)} className={cn(BTN, "w-10", value === s && ON)}>
          <DashIcon style={s} />
        </button>
      ))}
    </div>
  );
}

/** A color for an element: the palette's inks and fills, black and white, or any color. */
function ColorGrid({ value, onPick, none, t }: { value: string; onPick: (c: string | null) => void; none?: string; t: Record<string, string> }) {
  const colors = ["#141413", "#ffffff", ...COLOR_NAMES.map((c) => INK[c]), ...COLOR_NAMES.map((c) => FILL[c])];
  return (
    <div className="p-0.5">
      <div className="grid grid-cols-6 gap-0.5">
        {none && (
          <button type="button" data-swatch aria-label={none} data-tooltip={none} onClick={() => onPick(null)} className="flex h-7 w-7 items-center justify-center rounded-[6px] hover:bg-bg-200">
            <span className="relative block h-5 w-5 rounded-[4px] bg-white ring-1 ring-black/15">
              <span className="absolute left-1/2 top-[-2px] h-6 w-px -translate-x-1/2 rotate-45 bg-red-500" />
            </span>
          </button>
        )}
        {colors.map((c) => (
          <button key={c} type="button" data-swatch aria-label={c} onClick={() => onPick(c)} className={cn("flex h-7 w-7 items-center justify-center rounded-[6px] hover:bg-bg-200", toHex(value) === c && "bg-bg-200")}>
            <span className="block h-5 w-5 rounded-[4px] ring-1 ring-black/15" style={{ background: c }} />
          </button>
        ))}
      </div>
      <label className="mt-1 flex items-center justify-between gap-2 border-t border-bg-300 px-1.5 pt-1.5 text-[12px] text-text-300">
        {t.custom}
        <input type="color" value={toHex(value)} onChange={(e) => onPick(e.target.value)} className="h-6 w-10 cursor-pointer rounded-[4px] border border-bg-300 bg-transparent" />
      </label>
    </div>
  );
}

/** The tools for an element inside an artboard: a text's (style, color, bold, italic, underline,
 *  link, list, alignment), a box's (fill, border, corners, spacing), a picture's, a drawing's. */
function ElementTools({
  el,
  cmd,
  toggle,
  popover,
  onCrop,
  cropping,
  t,
}: {
  el: ElementInfo;
  cmd: Commands;
  toggle: (id: string) => (e: React.MouseEvent<HTMLElement>) => void;
  popover: (id: string, w: number, body: ReactNode) => ReactNode;
  onCrop?: () => void;
  cropping?: boolean;
  t: Record<string, string>;
}) {
  const c = el.computed;
  const fileRef = useRef<HTMLInputElement>(null);
  const isText = el.hasText;
  const isImage = el.tag === "img";
  const isSvg = el.kind === "vector" || el.tag === "svg";
  const isLine = el.tag === "hr" || el.kind === "line";
  const bold = Number(c.fontWeight) >= 600;
  const italic = c.fontStyle === "italic";
  const underline = (c.textDecorationLine ?? "").includes("underline");
  const hasFill = c.backgroundColor && c.backgroundColor !== "rgba(0, 0, 0, 0)";
  const out: ReactNode[] = [];
  if (el.href) {
    out.push(
      <button key="olink" type="button" className={BTN} aria-label={t.link} data-tooltip={t.linkTo.replace("{address}", el.href)} onClick={toggle("link")}>
        <Link className="h-4 w-4" />
      </button>,
    );
  }
  if (isText && !isImage) {
    out.push(
      <button key="tstyle" type="button" data-menu-trigger className={cn(BTN, "border border-bg-300 px-2")} aria-label={t.textStyle} data-tooltip={t.textStyle} onClick={toggle("tstyle")}>
        <CaseSensitive className="h-4 w-4" />
        <span className="text-[12px] tabular-nums">{Math.round(parseFloat(c.fontSize))}</span>
        <ChevronDown className="h-3 w-3 text-text-400" />
      </button>,
      <span key="tstyle-pop">{popover("tstyle", 260, <TextStyleFields el={el} cmd={cmd} t={t} />)}</span>,
      <SwatchButton key="tcolor" id="tcolor" label={t.textColor} color={c.color} onOpen={toggle("tcolor")} />,
      <span key="tcolor-pop">{popover("tcolor", 236, <ColorGrid value={c.color} onPick={(v) => cmd.elStyle({ color: v })} t={t} />)}</span>,
      <button key="b" type="button" className={cn(BTN, bold && ON)} aria-pressed={bold} aria-label={t.bold} data-tooltip={`${t.bold} (Ctrl+B)`} onClick={() => cmd.elStyle({ fontWeight: bold ? "400" : "700" })}>
        <Bold className="h-4 w-4" />
      </button>,
      <button key="i" type="button" className={cn(BTN, italic && ON)} aria-pressed={italic} aria-label={t.italic} data-tooltip={`${t.italic} (Ctrl+I)`} onClick={() => cmd.elStyle({ fontStyle: italic ? null : "italic" })}>
        <Italic className="h-4 w-4" />
      </button>,
      <button key="u" type="button" className={cn(BTN, underline && ON)} aria-pressed={underline} aria-label={t.underline} data-tooltip={`${t.underline} (Ctrl+U)`} onClick={() => cmd.elStyle({ textDecorationLine: underline ? null : "underline" })}>
        <Underline className="h-4 w-4" />
      </button>,
    );
    if (!el.href)
      out.push(
        <button key="link" type="button" data-menu-trigger className={BTN} aria-label={t.link} data-tooltip={t.setLink} onClick={toggle("link")}>
          <Link className="h-4 w-4" />
        </button>,
      );
    out.push(
      <span key="sep1">{SEP}</span>,
      <button key="list" type="button" data-menu-trigger className={BTN} aria-label={t.list} data-tooltip={`${t.list}: ${el.tag === "ol" ? t.numberedList : el.tag === "ul" ? t.bulletedList : t.none}`} onClick={toggle("list")}>
        {el.tag === "ol" ? <ListOrdered className="h-4 w-4" /> : <List className="h-4 w-4" />}
      </button>,
      <span key="list-pop">{popover("list", 132, <ListPicker value={el.tag === "ol" ? "numbered" : el.tag === "ul" ? "bullet" : "none"} onPick={(l) => void cmd.elAction("list", l)} t={t} />)}</span>,
      <button key="align" type="button" data-menu-trigger className={BTN} aria-label={t.alignment} data-tooltip={`${t.alignment}: ${c.textAlign === "center" ? t.alignCenter : c.textAlign === "right" || c.textAlign === "end" ? t.alignRight : c.textAlign === "justify" ? t.justify : t.alignLeft}`} onClick={toggle("talign")}>
        {c.textAlign === "center" ? <AlignCenter className="h-4 w-4" /> : c.textAlign === "right" || c.textAlign === "end" ? <AlignRight className="h-4 w-4" /> : c.textAlign === "justify" ? <AlignJustify className="h-4 w-4" /> : <AlignLeft className="h-4 w-4" />}
      </button>,
      <span key="align-pop">
        {popover(
          "talign",
          176,
          <div className="flex gap-0.5">
            {(
              [
                ["left", AlignLeft, t.alignLeft],
                ["center", AlignCenter, t.alignCenter],
                ["right", AlignRight, t.alignRight],
                ["justify", AlignJustify, t.justify],
              ] as const
            ).map(([v, Icon, label]) => (
              <button key={v} type="button" aria-label={label} data-tooltip={label} aria-pressed={c.textAlign === v} onClick={() => cmd.elStyle({ textAlign: v })} className={cn(BTN, c.textAlign === v && ON)}>
                <Icon className="h-4 w-4" />
              </button>
            ))}
          </div>,
        )}
      </span>,
      <span key="sep2">{SEP}</span>,
    );
  }
  out.push(<span key="link-pop">{popover("link", 320, <LinkEditor href={el.href} onApply={(href) => void cmd.elAction("href", href)} onClose={close} t={t} />)}</span>);
  if (isImage) {
    const clipped = /clip-path\s*:\s*inset/i.test(el.inline);
    out.push(
      <button key="crop" type="button" className={cn(BTN, cropping && ON)} aria-pressed={!!cropping} aria-label={cropping ? t.doneCropping : t.crop} data-tooltip={cropping ? t.doneCropping : t.crop} onClick={onCrop}>
        <Crop className="h-4 w-4" />
      </button>,
      ...(clipped && !cropping
        ? [
            <button key="uncrop" type="button" className={BTN} aria-label={t.resetCrop} data-tooltip={t.resetCrop} onClick={() => cmd.elStyle({ clipPath: null }, "crop")}>
              <Ban className="h-4 w-4" />
            </button>,
          ]
        : []),
      <button key="replace" type="button" className={BTN} aria-label={t.replaceImage} data-tooltip={t.replaceImage} onClick={() => fileRef.current?.click()}>
        <ImageUp className="h-4 w-4" />
      </button>,
      <input
        key="file"
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const r = new FileReader();
          r.onload = () => void cmd.elAction("attr", { name: "src", value: String(r.result) });
          r.readAsDataURL(f);
          e.target.value = "";
        }}
      />,
    );
  }
  if (isSvg || isLine) {
    out.push(
      <SwatchButton key="sfill" id="sfill" label={t.fillColor} color={c.fill && c.fill !== "none" ? c.fill : "transparent"} onOpen={toggle("sfill")} />,
      <span key="sfill-pop">{popover("sfill", 236, <ColorGrid value={c.fill} none={t.noFill} onPick={(v) => void cmd.elAction("attr", { name: "fill", value: v ?? "none" })} t={t} />)}</span>,
      <button key="stroke" type="button" data-menu-trigger className={BTN} aria-label={t.stroke} data-tooltip={t.stroke} onClick={toggle("sstroke")}>
        <PenLine className="h-4 w-4" />
      </button>,
      <span key="sstroke-pop">
        {popover(
          "sstroke",
          236,
          <div>
            <ColorGrid value={c.stroke} none={t.noStroke} onPick={(v) => void cmd.elAction("attr", { name: "stroke", value: v ?? "none" })} t={t} />
            <div className="mt-1 flex items-center justify-between border-t border-bg-300 px-1.5 pt-1.5 text-[12px] text-text-300">
              {t.thickness}
              <input type="number" min={0} max={64} step={0.5} defaultValue={parseFloat(c.strokeWidth) || 1} onKeyDown={(e) => e.stopPropagation()} onChange={(e) => void cmd.elAction("attr", { name: "stroke-width", value: e.target.value })} className="h-6 w-14 rounded-[5px] border border-bg-300 bg-bg-0 px-1 text-right text-[12px] text-text-100" />
            </div>
          </div>,
        )}
      </span>,
      <span key="sep3">{SEP}</span>,
    );
  } else if (!isText || hasFill || parseFloat(c.borderTopWidth) > 0) {
    out.push(
      <SwatchButton key="bg" id="bg" label={t.fillColor} color={hasFill ? c.backgroundColor : "transparent"} onOpen={toggle("bg")} />,
      <span key="bg-pop">{popover("bg", 236, <ColorGrid value={c.backgroundColor} none={t.noFill} onPick={(v) => cmd.elStyle({ backgroundColor: v ?? "transparent" })} t={t} />)}</span>,
      <button key="border" type="button" data-menu-trigger className={BTN} aria-label={t.border} data-tooltip={t.border} onClick={toggle("border")}>
        <Square className="h-4 w-4" />
      </button>,
      <span key="border-pop">{popover("border", 260, <BorderFields el={el} cmd={cmd} t={t} />)}</span>,
      <span key="sep4">{SEP}</span>,
    );
  }
  if (!isSvg && !isLine) {
    out.push(
      <button key="radius" type="button" data-menu-trigger className={BTN} aria-label={t.cornerRadius} data-tooltip={t.cornerRadius} onClick={toggle("radius")}>
        <SquareRoundCorner className="h-4 w-4" />
      </button>,
      <span key="radius-pop">{popover("radius", 240, <RadiusFields el={el} cmd={cmd} t={t} />)}</span>,
    );
    if (!isImage)
      out.push(
        <button key="spacing" type="button" data-menu-trigger className={BTN} aria-label={t.spacing} data-tooltip={t.spacing} onClick={toggle("spacing")}>
          <Scan className="h-4 w-4" />
        </button>,
        <span key="spacing-pop">{popover("spacing", 260, <SpacingFields el={el} cmd={cmd} t={t} />)}</span>,
      );
    out.push(<span key="sep5">{SEP}</span>);
  }
  return <>{out}</>;
}

function NumField({ label, value, min, max, step = 1, unit = "px", onChange }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void }) {
  return (
    <label className="flex items-center justify-between gap-2 px-2 py-1 text-[13px] text-text-200">
      <span className="truncate">{label}</span>
      <span className="flex items-center gap-1">
        <input
          type="number"
          min={min}
          max={max}
          step={step}
          defaultValue={Math.round(value * 100) / 100}
          onKeyDown={(e) => e.stopPropagation()}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (e.target.value !== "" && v >= min && v <= max) onChange(v);
          }}
          className="h-7 w-16 rounded-[6px] border border-bg-300 bg-bg-0 px-1.5 text-right text-[13px] text-text-100 outline-none focus:border-accent"
        />
        {unit && <span className="w-4 text-[12px] text-text-400">{unit}</span>}
      </span>
    </label>
  );
}

const FONTS = ["Inter", "system-ui", "Georgia", "Times New Roman", "Arial", "Helvetica", "Verdana", "Courier New", "JetBrains Mono", "Playfair Display", "Roboto", "Montserrat"];
const WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900];

function TextStyleFields({ el, cmd, t }: { el: ElementInfo; cmd: Commands; t: Record<string, string> }) {
  const c = el.computed;
  const family = c.fontFamily.split(",")[0].replace(/["']/g, "").trim();
  const fs = parseFloat(c.fontSize) || 16;
  const lh = c.lineHeight === "normal" ? 1.2 : parseFloat(c.lineHeight) / fs;
  return (
    <div className="py-0.5">
      <MenuSub id="font" label={t.font} value={family} width={220}>
        <div className="max-h-72 overflow-y-auto custom-scrollbar" data-design-scroll>
          {[family, ...FONTS.filter((f) => f !== family)].map((f) => (
            <MenuItem key={f} label={<span style={{ fontFamily: f }}>{f}</span>} checked={f === family} keepOpen onSelect={() => cmd.elStyle({ fontFamily: f })} />
          ))}
        </div>
      </MenuSub>
      <MenuSub id="weight" label={t.weight} value={`${Number(c.fontWeight) || 400}`} width={200}>
        {WEIGHTS.map((w) => (
          <MenuItem key={w} label={<span style={{ fontWeight: w }}>{`${w} ${t[`weight${w}`]}`}</span>} checked={w === (Number(c.fontWeight) || 400)} keepOpen onSelect={() => cmd.elStyle({ fontWeight: String(w) })} />
        ))}
      </MenuSub>
      <NumField label={t.fontSize} value={fs} min={1} max={999} onChange={(v) => cmd.elStyle({ fontSize: `${v}px` })} />
      <NumField label={t.lineHeight} value={lh} min={0.5} max={4} step={0.05} unit="×" onChange={(v) => cmd.elStyle({ lineHeight: String(v) })} />
      <NumField label={t.letterSpacing} value={parseFloat(c.letterSpacing) || 0} min={-10} max={40} step={0.5} onChange={(v) => cmd.elStyle({ letterSpacing: `${v}px` })} />
    </div>
  );
}

function BorderFields({ el, cmd, t }: { el: ElementInfo; cmd: Commands; t: Record<string, string> }) {
  const c = el.computed;
  const style = c.borderTopStyle === "none" ? "none" : c.borderTopStyle;
  const widths = SIDES.map((s) => parseFloat(c[`border${s}Width`]) || 0);
  const [each, setEach] = useState(new Set(widths).size > 1);
  return (
    <div className="py-0.5">
      <div className="flex gap-0.5 px-1 pb-1">
        {(["none", "solid", "dashed", "dotted"] as const).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={style === s}
            aria-label={s === "none" ? t.none : t[s]}
            data-tooltip={s === "none" ? t.noBorder : t[s]}
            onClick={() => cmd.elStyle(s === "none" ? { borderStyle: "none" } : { borderStyle: s, borderWidth: parseFloat(c.borderTopWidth) > 0 ? c.borderTopWidth : "1px", borderColor: style === "none" ? "#141413" : c.borderTopColor })}
            className={cn(BTN, "flex-1", style === s && ON)}
          >
            {s === "none" ? <Ban className="h-4 w-4" /> : <DashIcon style={s} />}
          </button>
        ))}
      </div>
      <div className={cn(style === "none" && "pointer-events-none opacity-40")} data-tooltip={style === "none" ? t.pickBorderStyle : undefined}>
        <ColorGrid value={c.borderTopColor} onPick={(v) => v && cmd.elStyle({ borderColor: v })} t={t} />
        {each ? (
          SIDES.map((s, i) => <NumField key={s} label={t[`side${s}`]} value={widths[i]} min={0} max={32} onChange={(v) => cmd.elStyle({ [`border${s}Width`]: `${v}px`, [`border${s}Style`]: v > 0 ? style : "none" })} />)
        ) : (
          <NumField label={t.borderWeight} value={widths[0]} min={1} max={32} onChange={(v) => cmd.elStyle({ borderWidth: `${v}px` })} />
        )}
        <EachToggle on={each} label={t.individualBorders} hint={each ? t.oneValueAll : t.setEachSide} onToggle={() => setEach(!each)} />
      </div>
    </div>
  );
}

function RadiusFields({ el, cmd, t }: { el: ElementInfo; cmd: Commands; t: Record<string, string> }) {
  const c = el.computed;
  const corners = [c.borderTopLeftRadius, c.borderTopRightRadius, c.borderBottomLeftRadius, c.borderBottomRightRadius].map((v) => parseFloat(v) || 0);
  const [each, setEach] = useState(new Set(corners).size > 1);
  return (
    <div className="py-0.5">
      {!each ? (
        <NumField label={t.radius} value={corners[0]} min={0} max={400} onChange={(v) => cmd.elStyle({ borderRadius: `${v}px` })} />
      ) : (
        (["borderTopLeftRadius", "borderTopRightRadius", "borderBottomLeftRadius", "borderBottomRightRadius"] as const).map((k, i) => (
          <NumField key={k} label={[t.topLeft, t.topRight, t.bottomLeft, t.bottomRight][i]} value={corners[i]} min={0} max={400} onChange={(v) => cmd.elStyle({ [k]: `${v}px` })} />
        ))
      )}
      <EachToggle on={each} label={t.individualCorners} hint={each ? t.oneRadiusAll : t.setEachCorner} onToggle={() => setEach(!each)} />
    </div>
  );
}

const SIDES = ["Top", "Right", "Bottom", "Left"] as const;

/** Padding and margin, as Claude's: across and down, or each side on its own. */
function SpacingFields({ el, cmd, t }: { el: ElementInfo; cmd: Commands; t: Record<string, string> }) {
  const c = el.computed;
  const p = (k: string) => parseFloat(c[k]) || 0;
  const uneven = (what: "padding" | "margin") => p(`${what}Top`) !== p(`${what}Bottom`) || p(`${what}Left`) !== p(`${what}Right`);
  const [each, setEach] = useState(uneven("padding") || uneven("margin"));
  const group = (what: "padding" | "margin", min: number) =>
    each ? (
      SIDES.map((side) => <NumField key={side} label={t[`side${side}`]} value={p(`${what}${side}`)} min={min} max={400} onChange={(v) => cmd.elStyle({ [`${what}${side}`]: `${v}px` })} />)
    ) : (
      <>
        <NumField label={t.horizontal} value={p(`${what}Left`)} min={min} max={400} onChange={(v) => cmd.elStyle({ [`${what}Left`]: `${v}px`, [`${what}Right`]: `${v}px` })} />
        <NumField label={t.vertical} value={p(`${what}Top`)} min={min} max={400} onChange={(v) => cmd.elStyle({ [`${what}Top`]: `${v}px`, [`${what}Bottom`]: `${v}px` })} />
      </>
    );
  return (
    <div className="py-0.5">
      <p className="px-2 pt-1 text-[12px] text-text-400">{t.padding}</p>
      {group("padding", 0)}
      <p className="px-2 pt-1 text-[12px] text-text-400">{t.margin}</p>
      {group("margin", -400)}
      <EachToggle on={each} label={t.individualSides} hint={each ? t.oneValueAll : t.setEachSide} onToggle={() => setEach(!each)} />
    </div>
  );
}

/** "Set each corner/side" under a popover's fields. */
function EachToggle({ on, label, hint, onToggle }: { on: boolean; label: string; hint: string; onToggle: () => void }) {
  return (
    <button type="button" aria-pressed={on} data-tooltip={hint} onClick={onToggle} className="mx-2 mt-1 flex items-center gap-2 text-[12px] text-text-300 hover:text-text-100">
      <span className={cn("flex h-3.5 w-3.5 items-center justify-center rounded-[3px] border", on ? "border-accent bg-accent text-white" : "border-text-500")}>{on && <Check className="h-3 w-3" />}</span>
      {label}
    </button>
  );
}

/** The link field, as Claude's: Enter applies, Escape cancels; open it, or take the link off. */
function LinkEditor({ href, onApply, onClose, t }: { href: string; onApply: (href: string) => void; onClose: () => void; t: Record<string, string> }) {
  const [value, setValue] = useState(href);
  const [bad, setBad] = useState(false);
  const valid = (v: string) => /^(https?:\/\/|#|\/|\.\/|mailto:|tel:)/i.test(v.trim());
  return (
    <div className="p-1">
      <div className="flex items-center gap-1">
        <Link className="h-4 w-4 shrink-0 text-text-400" />
        <input
          autoFocus
          value={value}
          placeholder="https://…"
          aria-label={t.linkUrl}
          onChange={(e) => {
            setValue(e.target.value);
            setBad(false);
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            // The field keeps its keys from the canvas, so Esc and Enter close here, as Claude's.
            if (e.key === "Escape") onClose();
            if (e.key === "Enter") {
              if (!valid(value)) return setBad(true);
              onApply(value.trim());
              onClose();
            }
          }}
          className="h-7 min-w-0 flex-1 rounded-[6px] border border-bg-300 bg-bg-0 px-2 text-[13px] text-text-100 outline-none focus:border-accent"
        />
        <button type="button" className={BTN} aria-label={t.openLink} data-tooltip={t.openLink} disabled={!valid(value) && !href} onClick={() => window.open(valid(value) ? value.trim() : href, "_blank", "noopener")}>
          <ArrowUpRight className="h-4 w-4" />
        </button>
        <button
          type="button"
          className={BTN}
          aria-label={t.removeLink}
          data-tooltip={t.removeLink}
          disabled={!href}
          onClick={() => {
            onApply("");
            onClose();
          }}
        >
          <Trash2 className="h-4 w-4" />
        </button>
        <button type="button" className={BTN} aria-label={t.cancelEsc} data-tooltip={t.cancelEsc} onClick={onClose}>
          <X className="h-4 w-4" />
        </button>
      </div>
      {bad && <p className="px-1 pt-1 text-[12px] text-red-400">{t.linkInvalid}</p>}
    </div>
  );
}

/** Scale… (K): a percentage, 1.5x or a width in px; Enter keeps it, Escape cancels. */
function ScaleBar({ onDone, cmd, t }: { onDone: () => void; cmd: Commands; t: Record<string, string> }) {
  const [value, setValue] = useState("100%");
  const apply = () => {
    const v = value.trim().toLowerCase();
    let f: number;
    if (v.endsWith("%")) f = Number(v.slice(0, -1)) / 100;
    else if (v.endsWith("x")) f = Number(v.slice(0, -1));
    else if (v.endsWith("px")) {
      const w = cmd.selectionBox()?.w ?? 0;
      f = w ? Number(v.slice(0, -2)) / w : 1;
    } else f = Number(v) / 100;
    if (Number.isFinite(f) && f > 0 && f !== 1) void cmd.elAction("scale", f);
    onDone();
  };
  return (
    <div className="flex items-center gap-1 px-1">
      <span className="text-[12px] text-text-300">{t.scale}</span>
      <input
        autoFocus
        value={value}
        data-tooltip={t.scaleHint}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") apply();
          if (e.key === "Escape") onDone();
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            const n = parseFloat(value) || 100;
            setValue(`${Math.max(1, n + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1))}%`);
          }
        }}
        className="h-7 w-20 rounded-[6px] border border-bg-300 bg-bg-0 px-2 text-[13px] text-text-100 outline-none focus:border-accent"
      />
      <button type="button" className={BTN} aria-label={t.doneEnter} data-tooltip={t.doneEnter} onClick={apply}>
        <Check className="h-4 w-4" />
      </button>
      <button type="button" className={BTN} aria-label={t.cancelEsc} data-tooltip={t.cancelEsc} onClick={onDone}>
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
