import { useState } from "react";
import { ArrowUpRight, Circle, CornerDownLeft, Hand, Hash, MessageCircle, MousePointer2, Pencil, Slash, Square, StickyNote, Type } from "@/components/artifacts/design/claudeIcons";
import { useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { PENCIL_WIDTHS, type ShapeKind, type StrokeStyle, type Tool } from "@/lib/artifacts/design/model";

const BAR = "pointer-events-auto flex items-center gap-0.5 rounded-[8px] border border-bg-300 bg-bg-100 p-1 shadow-lg";
const toolButton = (on: boolean) =>
  cn("flex h-8 w-8 items-center justify-center rounded-[6px] transition-colors", on ? "bg-accent/15 text-accent" : "text-text-200 hover:bg-bg-200 hover:text-text-100");
const SEP = <span className="mx-1 h-5 w-px bg-bg-300" aria-hidden />;

const SHAPE_ICON: Record<ShapeKind, typeof Square> = { rect: Square, oval: Circle, arrow: ArrowUpRight, line: Slash };

/** The canvas's tool bar at the bottom, as Claude's: Select, Hand | Text, Artboard, Note, Pencil,
 *  Shapes | Comment, Chat; the pencil and the shapes bring their own bar above it. */
export function DesignToolbar({
  tool,
  onTool,
  shape,
  onShape,
  pencilWidth,
  onPencilWidth,
  pencilStyle,
  onPencilStyle,
  chatOpen,
  onChat,
  onChatSend,
  commentCount,
}: {
  tool: Tool;
  onTool: (t: Tool) => void;
  shape: ShapeKind;
  onShape: (s: ShapeKind) => void;
  pencilWidth: number;
  onPencilWidth: (w: number) => void;
  pencilStyle: StrokeStyle;
  onPencilStyle: (s: StrokeStyle) => void;
  chatOpen: boolean;
  onChat: () => void;
  onChatSend: (text: string) => void;
  commentCount: number;
}) {
  const t = useTranslations().design as unknown as Record<string, string>;
  const [draft, setDraft] = useState("");
  const ShapeIcon = SHAPE_ICON[shape];
  const button = (id: Tool, label: string, kbd: string, Icon: typeof Square, fill = false) => (
    <button
      type="button"
      aria-label={label}
      aria-pressed={tool === id}
      data-tooltip={label}
      data-tooltip-kbd={kbd}
      onClick={() => onTool(id)}
      className={toolButton(tool === id)}
    >
      <Icon className="h-4 w-4" strokeWidth={1.75} fill={fill && tool === id ? "currentColor" : "none"} />
    </button>
  );
  const send = () => {
    const text = draft.trim();
    if (!text) return;
    onChatSend(text);
    setDraft("");
  };
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3 z-30 flex flex-col items-center gap-2">
      {tool === "pencil" && (
        <div className={BAR} role="toolbar" aria-label={t.drawingOptions}>
          {PENCIL_WIDTHS.map((w) => (
            <button key={w} type="button" aria-label={t.strokeWidth.replace("{n}", String(w))} data-tooltip={t.strokeWidth.replace("{n}", String(w))} aria-pressed={pencilWidth === w} onClick={() => onPencilWidth(w)} className={toolButton(pencilWidth === w)}>
              <span className="block w-4 rounded-full bg-current" style={{ height: Math.max(1, Math.min(6, w)) }} />
            </button>
          ))}
          {SEP}
          {(["solid", "dashed", "dotted"] as const).map((s) => (
            <button key={s} type="button" aria-label={s === "solid" ? t.solid : s === "dashed" ? t.dashed : t.dotted} aria-pressed={pencilStyle === s} onClick={() => onPencilStyle(s)} className={toolButton(pencilStyle === s)}>
              <svg viewBox="0 0 16 4" className="h-1 w-4" aria-hidden>
                <line x1="1" y1="2" x2="15" y2="2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray={s === "dashed" ? "4 3" : s === "dotted" ? "0.5 3" : undefined} />
              </svg>
            </button>
          ))}
        </div>
      )}
      {tool === "shape" && (
        <div className={BAR} role="toolbar" aria-label={t.shapes}>
          {(["rect", "oval", "arrow", "line"] as const).map((s) => {
            const Icon = SHAPE_ICON[s];
            const label = s === "rect" ? t.rectangle : s === "oval" ? t.oval : s === "arrow" ? t.arrow : t.line;
            return (
              <button key={s} type="button" aria-label={label} data-tooltip={label} data-tooltip-kbd={s === "rect" ? "R" : s === "oval" ? "O" : s === "arrow" ? "Shift+L" : "L"} aria-pressed={shape === s} onClick={() => onShape(s)} className={toolButton(shape === s)}>
                <Icon className="h-4 w-4" strokeWidth={1.75} />
              </button>
            );
          })}
        </div>
      )}
      {chatOpen && (
        <div className="pointer-events-auto flex w-[min(560px,calc(100%-24px))] items-center gap-2 rounded-[8px] border border-bg-300 bg-bg-100 px-3 py-2 shadow-lg">
          <input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") send();
              if (e.key === "Escape") onChat();
            }}
            placeholder={t.describeChange}
            aria-label={t.describeChange}
            className="min-w-0 flex-1 bg-transparent text-[14px] text-text-100 outline-none placeholder:text-text-400"
          />
          <button type="button" aria-label={t.send} disabled={!draft.trim()} onClick={send} className="flex h-7 w-7 items-center justify-center rounded-[6px] text-text-300 enabled:hover:bg-bg-200 disabled:opacity-40">
            <CornerDownLeft className="h-4 w-4" />
          </button>
        </div>
      )}
      <div className={BAR} role="toolbar" aria-label={t.tools}>
        {button("select", t.select, "V", MousePointer2, true)}
        {button("hand", t.hand, "H", Hand)}
        {SEP}
        {button("text", t.text, "T", Type)}
        {button("artboard", t.artboard, "A", Hash)}
        {button("note", t.note, "N", StickyNote)}
        {button("pencil", t.pencil, "P", Pencil)}
        <button
          type="button"
          aria-label={t.shapes}
          aria-pressed={tool === "shape"}
          data-tooltip={t.shapesTip}
          data-tooltip-kbd={shape === "rect" ? "R" : shape === "oval" ? "O" : shape === "arrow" ? "Shift+L" : "L"}
          onClick={() => onTool(tool === "shape" ? "select" : "shape")}
          className={toolButton(tool === "shape")}
        >
          <ShapeIcon className="h-4 w-4" strokeWidth={1.75} />
        </button>
        {SEP}
        <button
          type="button"
          aria-label={commentCount ? t.commentOpen.replace("{count}", String(commentCount)) : t.comment}
          aria-pressed={tool === "comment"}
          data-tooltip={t.comment}
          data-tooltip-kbd="C"
          onClick={() => onTool("comment")}
          className={toolButton(tool === "comment")}
        >
          <MessageCircle className="h-4 w-4" strokeWidth={1.75} fill={tool === "comment" ? "currentColor" : "none"} />
        </button>
        <button type="button" aria-pressed={chatOpen} onClick={onChat} className={cn("ml-1 h-8 rounded-[6px] px-6 text-[13px] transition-colors", chatOpen ? "bg-accent/15 text-accent" : "text-text-100 hover:bg-bg-200")}>
          {t.chat}
        </button>
      </div>
    </div>
  );
}
