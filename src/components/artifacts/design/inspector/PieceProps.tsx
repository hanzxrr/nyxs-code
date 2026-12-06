import { Ban } from "@/components/artifacts/design/claudeIcons";
import { shapeFillOf, strokeOf, type CanvasItem, type Head, type NoteItem, type ShapeItem, type StrokeStyle } from "@/lib/artifacts/design/model";
import type { Box } from "@/lib/artifacts/design/geometry";
import { DashIcon } from "../SelectionStrip";
import { Choice, ColorField, NumInput, Row, Section, Segmented, Slider, TextInput, Toggle } from "./fields";

const SHADOW = "0 2px 8px 0 #00000033";

/** A canvas piece's properties, as Claude's table of canvas objects: a note's or text's size and
 *  weight; a shape's size, fill, opacity, corners, border and effects; a line's, arrow's or
 *  pencil stroke's stroke, thickness, style and arrowheads. */
export function PieceProps({ item, box, onPatch, t }: { item: CanvasItem; box: Box; onPatch: (p: Partial<NoteItem> | Partial<ShapeItem>) => void; t: Record<string, string> }) {
  const locked = !!item.locked;
  const position = (
    <>
      <Row label={t.position}>
        <NumInput label={t.offsetX} prefix="X" value={Math.round(box.x)} disabled={locked} onChange={(v) => onPatch({ x: v })} />
        <NumInput label={t.offsetY} prefix="Y" value={Math.round(box.y)} disabled={locked} onChange={(v) => onPatch({ y: v })} />
      </Row>
      {item.kind === "shape" && item.shape !== "line" && item.shape !== "arrow" && (
        <Row label={t.rotation}>
          <NumInput label={t.rotation} value={item.rotate ?? 0} min={-180} max={180} unit="°" disabled={locked} onChange={(v) => onPatch({ rotate: v })} />
        </Row>
      )}
    </>
  );
  if (item.kind === "note") {
    const face = `${item.bold ? "bold" : "regular"}${item.italic ? "-italic" : ""}`;
    return (
      <>
        <Section title={t.size}>
          <Row label={item.style === "note" ? t.width : t.maxWidth}>
            <NumInput label={t.width} value={Math.round(item.w)} min={item.style === "note" ? 120 : 24} max={2000} unit="px" disabled={locked} onChange={(v) => onPatch({ w: v })} />
          </Row>
          <Row label={t.height} title={item.style === "note" ? t.noteGrows : t.titleSize}>
            <NumInput label={t.height} value={Math.round(box.h)} unit="px" disabled onChange={() => {}} />
          </Row>
          {position}
        </Section>
        <Section title={t.text}>
          <Row label={t.size}>
            <NumInput label={t.fontSize} value={item.size} min={8} max={400} unit="px" onChange={(v) => onPatch({ size: Math.round(v) })} />
          </Row>
          <Row label={t.weight}>
            <Choice
              label={t.weight}
              value={face}
              options={[
                { value: "regular", label: t.regular },
                { value: "bold", label: t.boldFace },
                { value: "regular-italic", label: t.italicFace },
                { value: "bold-italic", label: t.boldItalic },
              ]}
              onChange={(v) => onPatch({ bold: v.startsWith("bold"), italic: v.endsWith("italic") })}
            />
          </Row>
        </Section>
      </>
    );
  }
  if (item.kind !== "shape") return null;
  const css = item.css ?? {};
  const setCss = (k: string, v: string | null) => {
    const next = { ...css };
    if (v === null || v === "") delete next[k];
    else next[k] = v;
    onPatch({ css: next });
  };
  const opacity = css.opacity !== undefined ? Number(css.opacity) : 1;
  const effects = (
    <Section
      title={t.effects}
      addLabel={t.addToEffects}
      addItems={[
        ...(css["box-shadow"] ? [] : [{ id: "shadow", label: t.dropShadow }, { id: "inner", label: t.innerShadow }]),
        ...(css.filter ? [] : [{ id: "blur", label: t.layerBlur }]),
        ...(css["backdrop-filter"] ? [] : [{ id: "bgblur", label: t.backgroundBlur }]),
      ]}
      onAdd={(k) => (k === "shadow" ? setCss("box-shadow", SHADOW) : k === "inner" ? setCss("box-shadow", "inset 0 1px 2px 0 #00000033") : k === "bgblur" ? setCss("backdrop-filter", "blur(4px)") : setCss("filter", "blur(4px)"))}
    >
      {css["box-shadow"] && (
        <Row label={css["box-shadow"].includes("inset") ? t.innerShadow : t.dropShadow} onReset={() => setCss("box-shadow", null)} resetLabel={css["box-shadow"].includes("inset") ? t.removeInnerShadow : t.removeDropShadow}>
          <ShadowField value={css["box-shadow"]} onChange={(v) => setCss("box-shadow", v)} t={t} />
        </Row>
      )}
      {css.filter && (
        <Row label={t.layerBlur} onReset={() => setCss("filter", null)} resetLabel={t.removeLayerBlur}>
          <NumInput label={t.layerBlur} value={parseFloat(/blur\(([\d.]+)/.exec(css.filter)?.[1] ?? "4")} min={0} max={20} step={0.5} unit="px" onChange={(v) => setCss("filter", `blur(${v}px)`)} />
        </Row>
      )}
      {css["backdrop-filter"] && (
        <Row label={t.backgroundBlur} onReset={() => setCss("backdrop-filter", null)} resetLabel={t.removeBackgroundBlur}>
          <NumInput label={t.backgroundBlur} value={parseFloat(/blur\(([\d.]+)/.exec(css["backdrop-filter"])?.[1] ?? "4")} min={0} max={20} step={0.5} unit="px" onChange={(v) => setCss("backdrop-filter", `blur(${v}px)`)} />
        </Row>
      )}
    </Section>
  );
  if (item.shape === "image" || item.shape === "video") {
    // A picture or video on the canvas: its size (it keeps its proportions), corners, alternative
    // text; a video, how it plays (Claude's Media rows).
    const ratio = item.h > 0 ? item.w / item.h : 1;
    return (
      <>
        <Section title={t.size}>
          <Row label={t.size}>
            <NumInput label={t.width} prefix="W" value={Math.round(item.w)} min={16} max={8000} disabled={locked} onChange={(v) => onPatch({ w: v, h: Math.max(16, Math.round(v / ratio)) })} />
            <NumInput label={t.height} prefix="H" value={Math.round(item.h)} min={16} max={8000} disabled={locked} onChange={(v) => onPatch({ h: v, w: Math.max(16, Math.round(v * ratio)) })} />
          </Row>
          {position}
        </Section>
        <Section title={item.shape === "video" ? t.video : t.picture}>
          {item.shape === "video" && (
            <>
              <Row label={t.autoplay}>
                <Toggle on={!!item.autoplay} label={t.autoplay} onChange={(on) => onPatch({ autoplay: on || undefined })} />
              </Row>
              <Row label={t.loop}>
                <Toggle on={!!item.loop} label={t.loop} onChange={(on) => onPatch({ loop: on || undefined })} />
              </Row>
              <Row label={t.sound}>
                <Toggle on={!!item.sound} label={t.sound} onChange={(on) => onPatch({ sound: on || undefined })} />
              </Row>
            </>
          )}
          <Row label={t.altText} title={t.altTextHint}>
            <TextInput label={t.altText} value={item.alt ?? ""} onCommit={(v) => onPatch({ alt: v.trim() })} />
          </Row>
          <Row label={t.cornerRadius}>
            <NumInput label={t.cornerRadius} value={parseFloat(css["border-radius"] ?? "0") || 0} min={0} max={999} unit="px" onChange={(v) => setCss("border-radius", v ? `${v}px` : null)} />
          </Row>
          <Row label={t.opacity}>
            <Slider value={opacity} label={t.opacity} onChange={(v) => setCss("opacity", v >= 1 ? null : String(v))} />
          </Row>
        </Section>
        {effects}
      </>
    );
  }
  if (item.shape === "line" || item.shape === "arrow" || item.shape === "pen") {
    const width = Number(css["stroke-width"] ?? (item.shape === "pen" ? 2 : 4));
    const style = (css["stroke-style"] as StrokeStyle | undefined) ?? "solid";
    const heads = item.shape !== "pen";
    const head = (end: "start" | "end") => (end === "start" ? (item.headStart ?? "none") : (item.headEnd ?? (item.shape === "arrow" ? "filled" : "none")));
    const setHead = (end: "start" | "end", h: Head) => {
      const start = end === "start" ? h : head("start");
      const fin = end === "end" ? h : head("end");
      onPatch({ headStart: start, headEnd: fin, shape: start === "none" && fin === "none" ? "line" : "arrow" });
    };
    const headOptions = [
      { value: "none" as Head, label: t.none, icon: <Ban className="h-3.5 w-3.5" /> },
      { value: "open" as Head, label: t.open, icon: <span className="text-[13px]">›</span> },
      { value: "filled" as Head, label: t.filled, icon: <span className="text-[11px]">▶</span> },
    ];
    return (
      <>
        <Section title={t.size}>
          {item.shape === "pen" && (
            <Row label={t.size}>
              <NumInput label={t.width} prefix="W" value={Math.round(item.w)} min={2} max={8000} disabled={locked} onChange={(v) => onPatch({ w: v })} />
              <NumInput label={t.height} prefix="H" value={Math.round(item.h)} min={2} max={8000} disabled={locked} onChange={(v) => onPatch({ h: v })} />
            </Row>
          )}
          {position}
        </Section>
        <Section title={t.stroke}>
          <Row label={t.color}>
            <ColorField value={css.stroke ?? strokeOf(item.color)} label={t.strokeColor} onChange={(c) => setCss("stroke", c)} />
          </Row>
          <Row label={t.thickness}>
            <NumInput label={t.thickness} value={width} min={0.5} max={300} step={0.5} unit="px" onChange={(v) => setCss("stroke-width", String(v))} />
          </Row>
          <Row label={t.lineStyle}>
            <Segmented label={t.lineStyle} value={style} options={(["solid", "dashed", "dotted"] as const).map((s) => ({ value: s, label: t[s], icon: <DashIcon style={s} /> }))} onChange={(v) => setCss("stroke-style", v === "solid" ? null : v)} />
          </Row>
          {heads && (
            <>
              <Row label={t.start}>
                <Segmented label={t.startArrowhead} value={head("start")} options={headOptions} onChange={(v) => setHead("start", v)} />
              </Row>
              <Row label={t.end}>
                <Segmented label={t.endArrowhead} value={head("end")} options={headOptions} onChange={(v) => setHead("end", v)} />
              </Row>
            </>
          )}
        </Section>
        <Section title={t.appearance}>
          <Row label={t.opacity}>
            <Slider value={opacity} label={t.opacity} onChange={(v) => setCss("opacity", v >= 1 ? null : String(v))} />
          </Row>
        </Section>
        {effects}
      </>
    );
  }
  const border = css["border-style"] && css["border-style"] !== "none" ? (css["border-style"] as StrokeStyle) : null;
  return (
    <>
      <Section title={t.size}>
        <Row label={t.size}>
          <NumInput label={t.width} prefix="W" value={Math.round(item.w)} min={2} max={8000} disabled={locked} onChange={(v) => onPatch({ w: v })} />
          <NumInput label={t.height} prefix="H" value={Math.round(item.h)} min={2} max={8000} disabled={locked} onChange={(v) => onPatch({ h: v })} />
        </Row>
        {position}
      </Section>
      <Section title={t.appearance}>
        <Row label={t.fill} onReset={css.background ? () => setCss("background", null) : undefined} resetLabel={t.resetFill}>
          <ColorField value={css.background === "transparent" ? null : (css.background ?? shapeFillOf(item.color))} label={t.fill} none={t.noFill} onChange={(c) => setCss("background", c)} onClear={() => setCss("background", "transparent")} />
        </Row>
        <Row label={t.opacity}>
          <Slider value={opacity} label={t.opacity} onChange={(v) => setCss("opacity", v >= 1 ? null : String(v))} />
        </Row>
        <Row label={t.radius} title={item.shape === "oval" ? t.ovalRound : undefined}>
          <NumInput label={t.radius} value={item.shape === "oval" ? null : parseFloat(css["border-radius"] ?? "8")} placeholder={item.shape === "oval" ? "50%" : undefined} min={0} max={4000} unit="px" disabled={item.shape === "oval"} onChange={(v) => setCss("border-radius", `${v}px`)} />
        </Row>
        <Row label={t.border}>
          <Segmented
            label={t.border}
            value={border ?? ("none" as const)}
            options={[
              { value: "none" as const, label: t.noBorder, icon: <Ban className="h-3.5 w-3.5" /> },
              ...(["solid", "dashed", "dotted"] as const).map((s) => ({ value: s, label: t[s], icon: <DashIcon style={s} /> })),
            ]}
            onChange={(v) => {
              const next = { ...css };
              if (v === "none") {
                delete next["border-style"];
                delete next["border-width"];
                delete next["border-color"];
              } else {
                next["border-style"] = v;
                next["border-width"] = next["border-width"] ?? "1px";
                next["border-color"] = next["border-color"] ?? "#141413";
              }
              onPatch({ css: next });
            }}
          />
        </Row>
        {border && (
          <>
            <Row label={t.color}>
              <ColorField value={css["border-color"] ?? "#141413"} label={t.borderColor} onChange={(c) => setCss("border-color", c)} />
            </Row>
            <Row label={t.width}>
              <NumInput label={t.borderWidth} value={parseFloat(css["border-width"] ?? "1")} min={0} max={64} unit="px" onChange={(v) => setCss("border-width", `${v}px`)} />
            </Row>
          </>
        )}
      </Section>
      {effects}
    </>
  );
}

/** A shadow's offset, blur and color, typed as "x y blur color" in one field. */
function ShadowField({ value, onChange, t }: { value: string; onChange: (v: string) => void; t: Record<string, string> }) {
  const m = /(-?[\d.]+)px\s+(-?[\d.]+)px\s+([\d.]+)px(?:\s+(-?[\d.]+)px)?\s+(.+)$/.exec(value.replace(/^inset\s+/, "").replace(/^0 /, "0px "));
  const [x, y, blur, spread, color] = m ? [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4] ?? 0), m[5]] : [0, 2, 8, 0, "#00000033"];
  const build = (p: Partial<{ x: number; y: number; blur: number; spread: number; color: string }>) => {
    const v = { x, y, blur, spread, color, ...p };
    onChange(`${v.x}px ${v.y}px ${v.blur}px ${v.spread}px ${v.color}`);
  };
  return (
    <div className="grid min-w-0 flex-1 grid-cols-3 gap-1">
      <NumInput label={t.horizontalOffset} prefix="X" value={x} min={-64} max={64} onChange={(v) => build({ x: v })} />
      <NumInput label={t.verticalOffset} prefix="Y" value={y} min={-64} max={64} onChange={(v) => build({ y: v })} />
      <NumInput label={t.blur} prefix="B" value={blur} min={0} max={64} onChange={(v) => build({ blur: v })} />
    </div>
  );
}
