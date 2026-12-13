import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { dashArray, fillOf, inkOf, noteMetrics, shapeFillOf, strokeOf, type NoteItem, type ShapeItem, type StrokeStyle } from "@/lib/artifacts/design/model";
import { cropStyle } from "@/lib/artifacts/design/mediaCrop";
import { assetUrl } from "@/lib/artifacts/design/assets";
import { ArtifactBadge } from "../ArtifactBadge";
import type { ArtifactType } from "@/lib/artifacts/types";
import { noteNodes, noteText, parseNote, type NoteLine } from "@/lib/artifacts/design/noteMarkup";

/** A sticky note or free text on the canvas (padding, line height and tracking
 *  follow the size); while `editing`, the user types in it. */
/** A note's text drawn from its light markdown: list lines in their lists, and bold, italic,
 *  code and link runs. */
function NoteLines({ text, list }: { text: string; list?: NoteItem["list"] }) {
  const lines = parseNote(text, list);
  const out: ReactNode[] = [];
  const runs = (l: NoteLine) =>
    l.runs.map((r, i) =>
      r.kind === "bold" ? (
        <b key={i}>{r.text}</b>
      ) : r.kind === "italic" ? (
        <i key={i}>{r.text}</i>
      ) : r.kind === "bolditalic" ? (
        <b key={i}>
          <i>{r.text}</i>
        </b>
      ) : r.kind === "code" ? (
        <code key={i} className="rounded-[3px] bg-black/5 px-[0.2em] font-mono text-[0.9em]">
          {r.text}
        </code>
      ) : r.kind === "link" ? (
        <a key={i} href={r.href} className="underline" onClick={(e) => e.preventDefault()}>
          {r.text}
        </a>
      ) : (
        r.text
      ),
    );
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l.list) {
      out.push(<div key={i}>{l.runs.length ? runs(l) : "\u00a0"}</div>);
      continue;
    }
    const kind = l.list.kind;
    const start = l.list.kind === "numbered" ? l.list.n : 1;
    const items: ReactNode[] = [];
    const from = i;
    for (; i < lines.length && lines[i].list?.kind === kind; i++) items.push(<li key={i}>{runs(lines[i])}</li>);
    i--;
    out.push(
      kind === "numbered" ? (
        <ol key={from} start={start} className="list-decimal pl-[1.3em]">
          {items}
        </ol>
      ) : (
        <ul key={from} className="list-disc pl-[1.2em]">
          {items}
        </ul>
      ),
    );
  }
  return <>{out}</>;
}

export function NoteView({ item, editing, onText, onDone }: { item: NoteItem; editing: boolean; onText: (text: string) => void; onDone: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!editing || !el) return;
    el.replaceChildren(noteNodes(item.text, item.list));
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
          data-note-editing
          suppressContentEditableWarning
          role="textbox"
          aria-multiline
          onInput={(e) => onText(noteText(e.currentTarget as HTMLDivElement))}
          onBlur={onDone}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") (e.currentTarget as HTMLDivElement).blur();
          }}
          // Lists, code and links look as they do once typed (the base styles take their bullets off).
          className="min-h-[1em] cursor-text outline-none [&_a]:underline [&_code]:rounded-[3px] [&_code]:bg-black/5 [&_code]:px-[0.2em] [&_code]:font-mono [&_code]:text-[0.9em] [&_ol]:list-decimal [&_ol]:pl-[1.3em] [&_ul]:list-disc [&_ul]:pl-[1.2em]"
        />
      ) : item.text ? (
        <NoteLines text={item.text} list={item.list} />
      ) : (
        <span className="opacity-0">.</span>
      )}
    </div>
  );
}

/** The CSS of a shape's own style overrides, for the box drawn. Its turn isn't here: the box the
 *  canvas puts it in is the one turned (CanvasPieces), as its selection ring is. */
function boxCss(item: ShapeItem): React.CSSProperties {
  const c = item.css ?? {};
  return {
    opacity: c.opacity !== undefined ? Number(c.opacity) : undefined,
    boxShadow: c["box-shadow"],
    filter: c.filter,
    backdropFilter: c["backdrop-filter"],
    transform: [item.flipX ? "scaleX(-1)" : "", item.flipY ? "scaleY(-1)" : ""].filter(Boolean).join(" ") || undefined,
  };
}

/** A rectangle, oval, line, arrow, pencil stroke or picture on the canvas. `artifactId` resolves a
 *  picture's `assets/…` file. */
export function ShapeView({ item, artifactId, t }: { item: ShapeItem; artifactId?: string; t?: Record<string, string> }) {
  const c = item.css ?? {};
  if (item.shape === "link") return <LinkCard item={item} t={t} />;
  if (item.shape === "video") {
    // A video on the canvas: its first frame, playing on its own when set to.
    // Its box clips it, so a crop shows only part of it.
    return (
      <div className="h-full w-full overflow-hidden" style={{ ...boxCss(item), background: c.background, borderRadius: c["border-radius"], border: c["border-width"] ? `${c["border-width"]} ${c["border-style"] ?? "solid"} ${c["border-color"] ?? "#000"}` : undefined }}>
        <video
          src={item.src ? assetUrl(artifactId ?? "", item.src) : undefined}
          aria-label={item.alt ?? ""}
          muted={!item.sound || !!item.autoplay}
          loop={item.loop}
          autoPlay={item.autoplay}
          poster={item.cover ? assetUrl(artifactId ?? "", item.cover) : undefined}
          data-canvas-video={item.id}
          playsInline
          preload="metadata"
          className="block h-full w-full select-none object-cover"
          style={{ objectFit: (c["object-fit"] as React.CSSProperties["objectFit"]) ?? "cover", ...cropStyle(item.crop) }}
        />
      </div>
    );
  }
  if (item.shape === "image") {
    return (
      <div className="h-full w-full overflow-hidden" style={{ ...boxCss(item), background: c.background, borderRadius: c["border-radius"], border: c["border-width"] ? `${c["border-width"]} ${c["border-style"] ?? "solid"} ${c["border-color"] ?? "#000"}` : undefined }}>
        <img
          src={item.src ? assetUrl(artifactId ?? "", item.src) : undefined}
          alt={item.alt ?? ""}
          draggable={false}
          className="block h-full w-full select-none object-cover"
          style={{ objectFit: (c["object-fit"] as React.CSSProperties["objectFit"]) ?? "cover", ...cropStyle(item.crop) }}
        />
      </div>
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
          // A border centered on the edge or outside it is drawn as an outline, set off by half its
          // width or none.
          ...(c["border-position"] === "center" || c["border-position"] === "outside"
            ? {
                outlineStyle: (c["border-style"] ?? "none") as CSSProperties["outlineStyle"],
                outlineColor: c["border-color"],
                outlineWidth: c["border-width"],
                outlineOffset: c["border-position"] === "center" ? `calc(${c["border-width"] ?? "0px"} / -2)` : 0,
              }
            : { borderStyle: c["border-style"] ?? "none", borderColor: c["border-color"], borderWidth: c["border-width"] }),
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

const LINK_KINDS: Record<string, string> = { slides: "linkKindSlides", design: "linkKindDesign", document: "linkKindDoc", data: "linkKindDashboard" };

/** A link to another artifact: a card at half its box, drawn twice as large (as on a 2× screen),
 *  with the artifact's badge, name and kind. Double-click opens it. */
function LinkCard({ item, t }: { item: ShapeItem; t?: Record<string, string> }) {
  const kind = (item.linkKind ?? "other") as ArtifactType;
  const label = t?.[LINK_KINDS[kind] ?? "linkKindArtifact"] ?? "";
  return (
    <div className="h-full w-full overflow-hidden" style={boxCss(item)}>
      <div className="flex origin-top-left items-center gap-2.5 rounded-[8px] border border-bg-300 bg-bg-100 px-3 shadow-sm" style={{ width: item.w / 2, height: item.h / 2, transform: "scale(2)" }}>
        <ArtifactBadge type={kind} size={28} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium text-text-100">{item.title || label}</p>
          <p className="truncate text-[12px] text-text-400">{label}</p>
        </div>
      </div>
    </div>
  );
}
