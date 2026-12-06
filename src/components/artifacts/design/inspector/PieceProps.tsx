import { Ban } from "@/components/artifacts/design/claudeIcons";
import { StrokeStyleIcon } from "../panelIcons";
import { shapeFillOf, strokeOf, type CanvasItem, type Head, type NoteItem, type ShapeItem, type StrokeStyle } from "@/lib/artifacts/design/model";
import { scalePath, type Box } from "@/lib/artifacts/design/geometry";
import { assetUrl, saveAsset } from "@/lib/artifacts/design/assets";
import { BorderAtGlyph, type BorderAt } from "../editorGlyphs";
import { Choice, ColorField, NumInput, Row, Section, Segmented, Slider, TextInput, Toggle } from "./fields";

const SHADOW = "0 2px 8px 0 #00000033";

/** A canvas piece's properties: a note's or text's size and
 *  weight; a shape's size, fill, opacity, corners, border and effects; a line's, arrow's or
 *  pencil stroke's stroke, thickness, style and arrowheads. */
export function PieceProps({ item, box, onPatch, artifactId, t }: { item: CanvasItem; box: Box; onPatch: (p: Partial<NoteItem> | Partial<ShapeItem>) => void; artifactId?: string; t: Record<string, string> }) {
  const locked = !!item.locked;
  const position = (
    <>
      <Row label={t.position}>
        <NumInput label={t.offsetX} prefix="X" value={Math.round(box.x)} disabled={locked} onChange={(v) => onPatch({ x: v })} />
        <NumInput label={t.offsetY} prefix="Y" value={Math.round(box.y)} disabled={locked} onChange={(v) => onPatch({ y: v })} />
      </Row>
      {item.kind === "shape" && item.shape !== "line" && item.shape !== "arrow" && item.shape !== "link" && (
        <Row label={t.rotation}>
          <NumInput label={t.rotation} value={item.rotate ?? 0} min={-180} max={180} unit="°" disabled={locked} onChange={(v) => onPatch({ rotate: v })} />
        </Row>
      )}
    </>
  );
  // A link card keeps its size and takes no color: only where it sits.
  if (item.kind === "shape" && item.shape === "link")
    return (
      <Section title={t.size}>
        <Row label={t.size} title={t.linkCardSize}>
          <NumInput label={t.width} prefix="W" value={Math.round(item.w)} disabled onChange={() => {}} />
          <NumInput label={t.height} prefix="H" value={Math.round(item.h)} disabled onChange={() => {}} />
        </Row>
        {position}
      </Section>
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
          {/* The tallest a note or title grows; empty, as tall as its text. */}
          <Row label={t.maxHeight}>
            <NumInput label={t.maxHeight} value={item.maxH ?? null} placeholder={t.none} min={24} max={8000} unit="px" disabled={locked} onChange={(v) => onPatch({ maxH: Math.round(v) })} onClear={() => onPatch({ maxH: undefined })} />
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
    // text; a video, how it plays.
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
              {/* A video that starts on its own does so muted. */}
              <Row label={t.sound}>
                <Toggle on={!!item.sound && !item.autoplay} label={t.sound} disabledWhy={item.autoplay ? t.turnOffAutoplayForSound : undefined} onChange={(on) => onPatch({ sound: on || undefined })} />
              </Row>
            </>
          )}
          {/* Its file: an uploaded one; replacing it drops the crop. */}
          <Row label={item.shape === "video" ? t.video : t.picture} title={t.canvasPictureSource}>
            <span className="relative flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-[6px] border border-bg-300 bg-bg-200">
              {item.shape === "image" && item.src && artifactId && <img src={assetUrl(artifactId, item.src)} alt="" draggable={false} className="absolute inset-0 h-full w-full object-cover" />}
            </span>
            <label className="flex h-7 cursor-pointer items-center rounded-[6px] border border-bg-300 px-2 text-[12px] text-text-200 hover:bg-bg-200">
              {t.replace}
              <input
                type="file"
                accept={item.shape === "video" ? "video/mp4,video/quicktime,video/webm" : "image/*"}
                className="hidden"
                disabled={locked || !artifactId}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f && artifactId) void saveAsset(artifactId, f).then((src) => onPatch({ src, crop: undefined }));
                }}
              />
            </label>
          </Row>
          <Row label={t.fit} title={item.crop ? t.fitCroppedCover : undefined}>
            <Segmented
              label={t.fit}
              value={(["cover", "contain", "fill", "none"].includes(css["object-fit"] ?? "") ? css["object-fit"] : "cover") as "cover" | "contain" | "fill" | "none"}
              options={[
                { value: "cover", label: t.fitCover },
                { value: "contain", label: t.fitContain },
                { value: "fill", label: t.fitFill },
                { value: "none", label: t.fitNone },
              ]}
              // A crop only holds while the picture covers its box.
              onChange={(v) => onPatch({ css: { ...Object.fromEntries(Object.entries(css).filter(([k]) => k !== "object-fit")), ...(v === "cover" ? {} : { "object-fit": v }) }, ...(v === "cover" ? {} : { crop: undefined }) })}
            />
          </Row>
          <Row label={t.altText} title={t.altTextHint}>
            <TextInput label={t.altText} value={item.alt ?? ""} onCommit={(v) => onPatch({ alt: v.trim() })} />
          </Row>
        </Section>
        <Section title={t.appearance}>
          <Row label={t.fill} onReset={css.background ? () => setCss("background", null) : undefined} resetLabel={t.resetFill}>
            <ColorField value={css.background && css.background !== "transparent" ? css.background : null} label={t.fill} none={t.noFill} onChange={(c) => setCss("background", c)} onClear={() => setCss("background", null)} />
          </Row>
          <Row label={t.opacity}>
            <Slider value={opacity} label={t.opacity} onChange={(v) => setCss("opacity", v >= 1 ? null : String(v))} />
          </Row>
          <Row label={t.cornerRadius}>
            <NumInput label={t.cornerRadius} value={parseFloat(css["border-radius"] ?? "0") || 0} min={0} max={999} unit="px" onChange={(v) => setCss("border-radius", v ? `${v}px` : null)} />
          </Row>
          <Row label={t.border}>
            <Segmented
              label={t.border}
              value={css["border-style"] && css["border-style"] !== "none" ? (css["border-style"] as StrokeStyle) : ("none" as const)}
              options={[
                { value: "none" as const, label: t.noBorder, icon: <Ban className="h-3.5 w-3.5" /> },
                ...(["solid", "dashed", "dotted"] as const).map((st) => ({ value: st, label: t[st], icon: <StrokeStyleIcon style={st} /> })),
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
          {css["border-style"] && css["border-style"] !== "none" && (
            <Row label={t.color}>
              <ColorField value={css["border-color"] ?? "#141413"} label={t.borderColor} onChange={(c) => setCss("border-color", c)} />
              <div className="w-16 shrink-0">
                <NumInput label={t.borderWidth} value={parseFloat(css["border-width"] ?? "1")} min={0} max={32} unit="px" onChange={(v) => setCss("border-width", `${v}px`)} />
              </div>
            </Row>
          )}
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
      { value: "none" as Head, label: t.none },
      { value: "open" as Head, label: t.open },
      { value: "filled" as Head, label: t.filled },
    ];
    return (
      <>
        <Section title={t.size}>
          {item.shape === "pen" && (
            <Row label={t.size}>
              {/* The stroke stretches with its box. */}
              <NumInput label={t.width} prefix="W" value={Math.round(item.w)} min={2} max={8000} disabled={locked} onChange={(v) => onPatch({ w: v, ...(item.d ? { d: scalePath(item.d, v / Math.max(1, item.w), 1) } : {}) })} />
              <NumInput label={t.height} prefix="H" value={Math.round(item.h)} min={2} max={8000} disabled={locked} onChange={(v) => onPatch({ h: v, ...(item.d ? { d: scalePath(item.d, 1, v / Math.max(1, item.h)) } : {}) })} />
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
            <Segmented label={t.lineStyle} value={style} options={(["solid", "dashed", "dotted"] as const).map((s) => ({ value: s, label: t[s], icon: <StrokeStyleIcon style={s} /> }))} onChange={(v) => setCss("stroke-style", v === "solid" ? null : v)} />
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
              ...(["solid", "dashed", "dotted"] as const).map((s) => ({ value: s, label: t[s], icon: <StrokeStyleIcon style={s} /> })),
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
              {/* Where the border sits on the edge: inside, across it, or outside; each press the next. */}
              {(() => {
                const at = (css["border-position"] as BorderAt | undefined) ?? "inside";
                const label = t.borderAlignment.replace("{option}", at === "inside" ? t.inside : at === "center" ? t.center : t.outside);
                const next: Record<BorderAt, BorderAt> = { inside: "center", center: "outside", outside: "inside" };
                return (
                  <button
                    type="button"
                    aria-label={label}
                    data-tooltip={label}
                    disabled={locked}
                    onClick={() => setCss("border-position", next[at] === "inside" ? null : next[at])}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-text-300 hover:bg-bg-200 hover:text-text-100 disabled:opacity-40"
                  >
                    <BorderAtGlyph at={at} />
                  </button>
                );
              })()}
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
