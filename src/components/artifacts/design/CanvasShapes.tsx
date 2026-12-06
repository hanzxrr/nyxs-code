import { useEffect, useRef } from "react";
import { dashArray, fillOf, inkOf, noteMetrics, shapeFillOf, strokeOf, type NoteItem, type ShapeItem, type StrokeStyle } from "@/lib/artifacts/design/model";
import { assetUrl } from "@/lib/artifacts/design/assets";

/** A sticky note or free text on the canvas, drawn as Claude's (padding, line height and tracking
 *  follow the size); while `editing`, the user types in it. */
export function NoteView({ item, editing, onText, onDone }: { item: NoteItem; editing: boolean; onText: (text: string) => void; onDone: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!editing || !el) return;
    el.innerText = item.text;
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    // Only when editing starts: the text typed after that is the element's own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);
  const sticky = item.style === "note";
  const m = noteMetrics(item.size, item.style);
  const lines = item.text.split("\n");
  const List = item.list === "numbered" ? "ol" : "ul";
  return (
    <div
      className={sticky ? "h-full w-full overflow-hidden rounded-[2px] shadow-md ring-1 ring-black/10" : "h-full w-full"}
      style={{
        background: sticky ? fillOf(item.fill) : "transparent",
        color: inkOf(item.style, item.color),
        fontSize: item.size,
        lineHeight: m.lh,
        letterSpacing: m.tracking,
        fontWeight: item.bold ? 700 : 400,
        fontStyle: item.italic ? "italic" : "normal",
        padding: `${m.py}px ${m.px}px`,
        whiteSpace: "pre-wrap",
        overflowWrap: "anywhere",
        fontFamily: "Inter, system-ui, sans-serif",
      }}
    >
      {editing ? (
        <div
          ref={ref}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline
          onInput={(e) => onText((e.currentTarget as HTMLDivElement).innerText.replace(/\n$/, ""))}
          onBlur={onDone}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") (e.currentTarget as HTMLDivElement).blur();
          }}
          className="min-h-[1em] cursor-text outline-none"
        />
      ) : item.list && item.list !== "none" ? (
        <List className={item.list === "numbered" ? "list-decimal pl-[1.3em]" : "list-disc pl-[1.2em]"}>
          {lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </List>
      ) : (
        item.text || <span className="opacity-0">.</span>
      )}
    </div>
  );
}

/** The CSS of a shape's own style overrides (Claude's `css`), for the box drawn. */
function boxCss(item: ShapeItem): React.CSSProperties {
  const c = item.css ?? {};
  return {
    opacity: c.opacity !== undefined ? Number(c.opacity) : undefined,
    boxShadow: c["box-shadow"],
    filter: c.filter,
    backdropFilter: c["backdrop-filter"],
    transform: [item.flipX ? "scaleX(-1)" : "", item.flipY ? "scaleY(-1)" : "", item.rotate ? `rotate(${item.rotate}deg)` : ""].filter(Boolean).join(" ") || undefined,
  };
}

/** A rectangle, oval, line, arrow, pencil stroke or picture on the canvas. `artifactId` resolves a
 *  picture's `assets/…` file. */
export function ShapeView({ item, artifactId }: { item: ShapeItem; artifactId?: string }) {
  const c = item.css ?? {};
  if (item.shape === "video") {
    // A video on the canvas: its first frame, playing on its own when set to.
    return (
      <video
        src={item.src ? assetUrl(artifactId ?? "", item.src) : undefined}
        aria-label={item.alt ?? ""}
        muted={!item.sound}
        loop={item.loop}
        autoPlay={item.autoplay}
        playsInline
        preload="metadata"
        className="block h-full w-full select-none object-cover"
        style={{ ...boxCss(item), borderRadius: c["border-radius"], border: c["border-width"] ? `${c["border-width"]} ${c["border-style"] ?? "solid"} ${c["border-color"] ?? "#000"}` : undefined }}
      />
    );
  }
  if (item.shape === "image") {
    return (
      <img
        src={item.src ? assetUrl(artifactId ?? "", item.src) : undefined}
        alt={item.alt ?? ""}
        draggable={false}
        className="block h-full w-full select-none object-cover"
        style={{ ...boxCss(item), borderRadius: c["border-radius"], border: c["border-width"] ? `${c["border-width"]} ${c["border-style"] ?? "solid"} ${c["border-color"] ?? "#000"}` : undefined }}
      />
    );
  }
  if (item.shape === "rect" || item.shape === "oval") {
    return (
      <div
        className="h-full w-full"
        style={{
          ...boxCss(item),
          background: c.background ?? shapeFillOf(item.color),
          borderRadius: item.shape === "oval" ? "50%" : c["border-radius"] ?? "8px",
          borderStyle: c["border-style"] ?? "none",
          borderColor: c["border-color"],
          borderWidth: c["border-width"],
          boxSizing: "border-box",
        }}
      />
    );
  }
  const stroke = c.stroke ?? strokeOf(item.color);
  const width = Number(c["stroke-width"] ?? (item.shape === "pen" ? 2 : 4));
  const style = (c["stroke-style"] as StrokeStyle | undefined) ?? "solid";
  const dash = dashArray(style, width);
  if (item.shape === "pen") {
    return (
      <svg width={Math.max(1, item.w)} height={Math.max(1, item.h)} className="block overflow-visible" style={boxCss(item)} aria-hidden>
        <path d={item.d} fill="none" stroke={stroke} strokeWidth={width} strokeDasharray={dash} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  // A line or arrow: drawn from (0,0) in its own box, its end at (x2, y2).
  const x2 = item.x2 ?? 0;
  const y2 = item.y2 ?? 0;
  const ox = Math.min(0, x2);
  const oy = Math.min(0, y2);
  const markId = `head-${item.id}`;
  const start = item.headStart ?? "none";
  const end = item.headEnd ?? (item.shape === "arrow" ? "filled" : "none");
  const marker = (id: string, kind: "filled" | "open") => (
    <marker id={id} viewBox="0 0 4 4" refX={kind === "filled" ? 2 : 3} refY="2" markerWidth="5" markerHeight="5" orient="auto-start-reverse" markerUnits="strokeWidth">
      {kind === "filled" ? <path d="M0 0 L4 2 L0 4 Z" fill={stroke} /> : <path d="M0.5 0.5 L3.5 2 L0.5 3.5" fill="none" stroke={stroke} strokeWidth="0.8" strokeLinecap="round" strokeLinejoin="round" />}
    </marker>
  );
  return (
    <svg width={Math.abs(x2) || 1} height={Math.abs(y2) || 1} className="absolute block overflow-visible" style={{ ...boxCss(item), left: ox, top: oy }} aria-hidden>
      <defs>
        {start !== "none" && marker(`${markId}-s`, start)}
        {end !== "none" && marker(`${markId}-e`, end)}
      </defs>
      <line
        x1={-ox}
        y1={-oy}
        x2={x2 - ox}
        y2={y2 - oy}
        stroke={stroke}
        strokeWidth={width}
        strokeDasharray={dash}
        strokeLinecap="round"
        markerStart={start !== "none" ? `url(#${markId}-s)` : undefined}
        markerEnd={end !== "none" ? `url(#${markId}-e)` : undefined}
      />
    </svg>
  );
}
