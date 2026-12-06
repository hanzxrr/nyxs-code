import { useRef, useState } from "react";
import {
  AlignCenter,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalJustifyCenter,
  AlignHorizontalSpaceBetween,
  AlignJustify,
  AlignLeft,
  AlignRight,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalJustifyCenter,
  ArrowDown,
  ArrowRight,
  Ban,
  LetterSpacing,
  LineHeight,
  List,
  ListOrdered,
  WrapText,
} from "@/components/artifacts/design/claudeIcons";
import { cn } from "@/lib/utils";
import type { ElementInfo } from "@/lib/artifacts/design/boardBridge";
import { contrast, gradientCss, parseGradient, readableShade, type Gradient } from "@/lib/artifacts/design/colors";
import { DashIcon } from "../SelectionStrip";
import type { Commands } from "../commands";
import type { ExportKind } from "../exportDesign";
import { Choice, ColorField, FontField, NumInput, Row, Section, Segmented, Slider, TextInput, Toggle, type RowCss } from "./fields";
import { kebab } from "@/lib/artifacts/design/cssProps";
import { SYSTEM_FONTS } from "@/lib/artifacts/design/designColors";
import { TextStyleField } from "./TextStyleField";
import { ShadowRows } from "./ShadowRows";
import { AdvancedRows, TransformRows } from "./AdvancedRows";
import { MAX_SHADOWS, parseShadows } from "@/lib/artifacts/design/shadows";

const px = (v: string | undefined) => (v && v !== "auto" && v !== "normal" ? parseFloat(v) : null);
const inlineOf = (inline: string, prop: string) => new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, "i").exec(inline)?.[1]?.trim() ?? "";

/** An element's properties inside an artboard, as Claude's inspector: the align bar; Text; Size
 *  (with Hug / Fixed / Fill and the position); Layout for a container (stack or grid, its gap and
 *  padding); Appearance (fill, opacity, corners, border); Effects; Link; Advanced; Export. */
export function ElementProps({ el, cmd, ground, onExport, t }: { el: ElementInfo; cmd: Commands; ground: string; onExport: (kind: ExportKind, opts?: { format: "png" | "jpeg"; scale: number }) => void | Promise<void>; t: Record<string, string> }) {
  const c = el.computed;
  const style = (s: Record<string, string | null>) => cmd.elStyle(s);
  const locked = el.locked;
  const isText = el.hasText;
  const container = !["img", "svg", "input", "textarea", "select", "hr", "video", "br", "path"].includes(el.tag) && (!isText || el.children > 0 || /flex|grid/.test(c.display));
  const positioned = /absolute|fixed|relative|sticky/.test(c.position);
  const placed = /absolute|fixed/.test(c.position);
  const flex = c.display.includes("flex");
  const grid = c.display.includes("grid");
  const column = flex && c.flexDirection.startsWith("column");
  const parentFlex = el.parentDisplay.includes("flex");
  const fs = parseFloat(c.fontSize) || 16;
  const widthMode = (prop: "width" | "height") => {
    const v = inlineOf(el.inline, prop);
    if (!v || v === "auto" || v === "fit-content") return "hug";
    if (v === "100%" || v === "stretch") return "fill";
    return "fixed";
  };
  const sizeRow = (prop: "width" | "height", label: string) => (
    <Row label={label} title={t.renderedSize.replace("{size}", `${Math.round(el.rect.w)} × ${Math.round(el.rect.h)}`)}>
      <NumInput label={label} value={px(c[prop])} min={0} unit="px" disabled={locked} onChange={(v) => style({ [prop]: `${v}px` })} onClear={() => style({ [prop]: null })} />
      <div className="w-[72px] shrink-0">
        <Choice
          label={t.sizeMode.replace("{label}", label)}
          value={widthMode(prop)}
          options={[
            { value: "hug", label: t.hug },
            { value: "fixed", label: t.fixedSize },
            { value: "fill", label: t.fillSize },
          ]}
          onChange={(m) => style({ [prop]: m === "hug" ? null : m === "fill" ? "100%" : `${Math.round(prop === "width" ? el.rect.w : el.rect.h)}px` })}
        />
      </div>
    </Row>
  );
  const ratio = isText ? contrast(c.color, ground) : 0;
  const alignButtons: [string, typeof AlignLeft, string][] = [
    ["left", AlignStartVertical, t.alignLeftEdge],
    ["hcenter", AlignHorizontalJustifyCenter, t.alignHCenters],
    ["right", AlignEndVertical, t.alignRightEdge],
    ["top", AlignStartHorizontal, t.alignTop],
    ["vcenter", AlignVerticalJustifyCenter, t.alignVCenters],
    ["bottom", AlignEndHorizontal, t.alignBottom],
  ];
  // A text's drop shadow is a text-shadow: read it too, or it never shows and can be added again.
  const boxShadow = c.boxShadow && c.boxShadow !== "none" ? c.boxShadow : "";
  const textShadow = c.textShadow && c.textShadow !== "none" ? c.textShadow : "";
  const textLeaf = isText && !container;
  const blur = /blur\(([\d.]+)px\)/.exec(c.filter ?? "")?.[1];
  const bgBlur = /blur\(([\d.]+)px\)/.exec(c.backdropFilter ?? "")?.[1];
  // Size's long tail, as Claude's "+": limits and the other two offsets, shown once set or added.
  const LIMITS = [
    { id: "minWidth", label: t.minWidth, unset: (v: string) => !v || v === "auto" || v === "0px" },
    { id: "maxWidth", label: t.maxWidth, unset: (v: string) => !v || v === "none" },
    { id: "minHeight", label: t.minHeight, unset: (v: string) => !v || v === "auto" || v === "0px" },
    { id: "maxHeight", label: t.maxHeight, unset: (v: string) => !v || v === "none" },
  ] as const;
  const [addedSize, setAddedSize] = useState<string[]>([]);
  const pictureFile = useRef<HTMLInputElement>(null);
  const [exportFormat, setExportFormat] = useState<"png" | "jpeg">("png");
  const [exportScale, setExportScale] = useState(2);
  const [exporting, setExporting] = useState(false);
  const shownLimits = LIMITS.filter((l) => addedSize.includes(l.id) || !l.unset(c[l.id] ?? ""));
  const [showMargin, setShowMargin] = useState(["marginTop", "marginRight", "marginBottom", "marginLeft"].some((k) => (px(c[k]) ?? 0) !== 0));
  // A row's declarations for its right-click menu (unset, edit as text, copy).
  const cssOf = (...props: string[]): RowCss => ({
    decl: props.map((x) => [kebab(x), c[x] ?? ""] as [string, string]),
    set: props.length === 1 ? (v) => style({ [props[0]]: v }) : undefined,
    unset: () => style(Object.fromEntries(props.map((x) => [x, null]))),
  });
  const border = c.borderTopStyle !== "none" && (px(c.borderTopWidth) ?? 0) > 0 ? c.borderTopStyle : "none";
  return (
    <div>
      <div className="flex items-center justify-between border-b border-bg-300 px-2 py-1.5" data-testid="dc-align-actions">
        {alignButtons.map(([edge, Icon, label]) => (
          <button key={edge} type="button" disabled={locked} aria-label={label} data-tooltip={label} onClick={() => void cmd.align(edge as never)} className="flex h-7 w-7 items-center justify-center rounded-[6px] text-text-300 hover:bg-bg-200 hover:text-text-100 disabled:opacity-40">
            <Icon className="h-4 w-4" />
          </button>
        ))}
      </div>

      {isText && (
        <Section title={t.text}>
          {el.fullText && el.children === 0 && (
            <Row label={t.content}>
              <TextInput label={t.content} value={el.fullText} onCommit={(v) => void cmd.elAction("text", v)} />
            </Row>
          )}
          <Row label={t.textStyleRow}>
            <TextStyleField
              c={c}
              onPick={(s) => {
                const f = s.fontFamily.split(",")[0].replace(/["']/g, "").trim();
                if (f && !SYSTEM_FONTS.has(f)) void cmd.loadFont(f);
                style({ fontFamily: s.fontFamily, fontSize: s.fontSize, lineHeight: s.lineHeight, fontWeight: s.fontWeight, fontStyle: s.fontStyle, letterSpacing: s.letterSpacing, textTransform: s.textTransform });
              }}
            />
          </Row>
          <Row label={t.font} css={cssOf("fontFamily")}>
            <FontField
              label={t.font}
              value={c.fontFamily.split(",")[0].replace(/["']/g, "").trim()}
              onPick={(f) => {
                if (!SYSTEM_FONTS.has(f)) void cmd.loadFont(f);
                style({ fontFamily: f.includes(" ") ? `"${f}", system-ui, sans-serif` : `${f}, system-ui, sans-serif` });
              }}
            />
          </Row>
          <Row label={t.weight} css={cssOf("fontWeight", "fontStyle")}>
            <Choice
              label={t.weight}
              value={`${Math.round((Number(c.fontWeight) || 400) / 100) * 100}${c.fontStyle === "italic" ? "i" : ""}`}
              options={[false, true].flatMap((it) =>
                [100, 200, 300, 400, 500, 600, 700, 800, 900].map((w) => ({
                  value: `${w}${it ? "i" : ""}`,
                  label: !it ? `${w} ${t[`weight${w}`]}` : w === 400 ? t.italicFace : `${w} ${t.weightItalic.replace("{weight}", t[`weight${w}`])}`,
                })),
              )}
              onChange={(v) => style({ fontWeight: v.replace("i", ""), fontStyle: v.endsWith("i") ? "italic" : null })}
            />
          </Row>
          <Row label={t.size} css={cssOf("fontSize")}>
            <NumInput label={t.fontSize} value={fs} min={1} max={400} unit="px" onChange={(v) => style({ fontSize: `${v}px` })} />
          </Row>
          <Row label={t.spacing} css={cssOf("lineHeight", "letterSpacing")}>
            <NumInput label={t.lineHeight} prefix={<LineHeight className="h-3 w-3" />} value={c.lineHeight === "normal" ? null : Math.round((parseFloat(c.lineHeight) / fs) * 100) / 100} placeholder="1.2" min={0} step={0.05} onChange={(v) => style({ lineHeight: String(v) })} onClear={() => style({ lineHeight: null })} />
            <NumInput label={t.letterSpacing} prefix={<LetterSpacing className="h-3 w-3" />} value={px(c.letterSpacing) ?? 0} step={0.1} unit="px" onChange={(v) => style({ letterSpacing: `${v}px` })} />
          </Row>
          <Row label={t.color} css={cssOf("color")}>
            <ColorField value={c.color} label={t.textColor} onChange={(v) => style({ color: v })} />
          </Row>
          <div className="flex items-center gap-2 pl-[84px] text-[11px]">
            <span className={ratio >= 4.5 ? "text-green-500" : "text-amber-500"}>{ratio >= 4.5 ? t.goodContrast : t.poorContrast}</span>
            <span className="text-text-400">{t.contrastOn.replace("{ratio}", ratio.toFixed(1))}</span>
            {ratio < 4.5 && (
              <button type="button" className="text-accent hover:underline" onClick={() => style({ color: readableShade(c.color, ground) })}>
                {t.readableShade}
              </button>
            )}
          </div>
          <Row label={t.list} css={cssOf("listStyleType")}>
            <Segmented
              label={t.list}
              value={el.tag === "ol" ? "numbered" : el.tag === "ul" ? "bullet" : "none"}
              options={[
                { value: "none", label: t.none, icon: <Ban className="h-3.5 w-3.5" /> },
                { value: "bullet", label: t.bulletedList, icon: <List className="h-3.5 w-3.5" /> },
                { value: "numbered", label: t.numberedList, icon: <ListOrdered className="h-3.5 w-3.5" /> },
              ]}
              onChange={(v) => void cmd.elAction("list", v)}
            />
          </Row>
          <Row label={t.align} css={cssOf("textAlign")}>
            <Segmented
              label={t.align}
              value={c.textAlign === "start" ? "left" : c.textAlign === "end" ? "right" : c.textAlign}
              options={[
                { value: "left", label: t.alignLeft, icon: <AlignLeft className="h-3.5 w-3.5" /> },
                { value: "center", label: t.alignCenter, icon: <AlignCenter className="h-3.5 w-3.5" /> },
                { value: "right", label: t.alignRight, icon: <AlignRight className="h-3.5 w-3.5" /> },
                { value: "justify", label: t.justify, icon: <AlignJustify className="h-3.5 w-3.5" /> },
              ]}
              onChange={(v) => style({ textAlign: v })}
            />
          </Row>
          <Row label={t.textCase}>
            <Choice
              label={t.textCase}
              value={c.textTransform}
              options={[
                { value: "none", label: t.none },
                { value: "uppercase", label: t.uppercase },
                { value: "lowercase", label: t.lowercase },
                { value: "capitalize", label: t.capitalize },
              ]}
              onChange={(v) => style({ textTransform: v === "none" ? null : v })}
            />
          </Row>
        </Section>
      )}

      <Section
        title={t.size}
        addLabel={t.addToSection.replace("{section}", t.size)}
        addItems={[
          ...LIMITS.filter((l) => !shownLimits.includes(l)).map((l) => ({ id: l.id, label: l.label })),
          ...(positioned && !addedSize.includes("edges") ? [{ id: "edges", label: t.otherOffsets }] : []),
        ]}
        onAdd={(k) => setAddedSize((a) => [...a, k])}
      >
        {sizeRow("width", t.width)}
        {sizeRow("height", t.height)}
        {shownLimits.map((l) => (
          <Row key={l.id} label={l.label} onReset={() => { style({ [l.id]: null }); setAddedSize((a) => a.filter((x) => x !== l.id)); }} resetLabel={t.resetLabel.replace("{label}", l.label)}>
            <NumInput label={l.label} value={l.unset(c[l.id] ?? "") ? null : (px(c[l.id]) ?? null)} placeholder={l.id.startsWith("max") ? t.none : "0"} min={0} unit="px" disabled={locked} onChange={(v) => style({ [l.id]: `${v}px` })} onClear={() => style({ [l.id]: null })} />
          </Row>
        ))}
        <Row label={t.position} css={cssOf("position")}>
          <Choice
            label={t.position}
            value={c.position}
            options={[
              { value: "static", label: t.inline },
              { value: "relative", label: t.relative },
              { value: "absolute", label: t.absolute },
              { value: "fixed", label: t.fixedPos },
              { value: "sticky", label: t.sticky },
            ]}
            onChange={(v) => style(v === "static" ? { position: null, top: null, left: null, right: null, bottom: null } : { position: v })}
          />
        </Row>
        {positioned && (
          <Row label={t.offset}>
            <NumInput label={t.offsetX} prefix="X" value={px(c.left) ?? 0} unit="px" disabled={locked} onChange={(v) => style({ left: `${v}px` })} />
            <NumInput label={t.offsetY} prefix="Y" value={px(c.top) ?? 0} unit="px" disabled={locked} onChange={(v) => style({ top: `${v}px` })} />
          </Row>
        )}
        {positioned && addedSize.includes("edges") && (
          <Row label={t.otherOffsets}>
            <NumInput label={t.offsetBottom} prefix="B" value={px(c.bottom) ?? null} placeholder="auto" unit="px" disabled={locked} onChange={(v) => style({ bottom: `${v}px` })} onClear={() => style({ bottom: null })} />
            <NumInput label={t.offsetRight} prefix="R" value={px(c.right) ?? null} placeholder="auto" unit="px" disabled={locked} onChange={(v) => style({ right: `${v}px` })} onClear={() => style({ right: null })} />
          </Row>
        )}
        {parentFlex && !placed && (
          <Row label={t.grow}>
            <NumInput label={t.grow} value={Number(c.flexGrow) || 0} min={0} onChange={(v) => style({ flexGrow: String(v) })} />
          </Row>
        )}
      </Section>

      {container && (
        <Section title={t.layout} addLabel={t.addToSection.replace("{section}", t.layout)} addItems={showMargin ? [] : [{ id: "margin", label: t.margin }]} onAdd={() => setShowMargin(true)}>
          <Row label={t.layout} css={cssOf("display")}>
            <Choice
              label={t.layout}
              value={flex ? "stack" : grid ? "grid" : "block"}
              options={[
                { value: "block", label: t.block },
                { value: "stack", label: t.stack },
                { value: "grid", label: t.grid },
              ]}
              onChange={(v) => style(v === "block" ? { display: "block" } : v === "stack" ? { display: "flex", flexDirection: "column", gap: c.gap === "normal" ? "12px" : c.gap } : { display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: c.gap === "normal" ? "12px" : c.gap })}
            />
          </Row>
          {flex && (
            <>
              <Row label={t.direction} css={cssOf("flexDirection", "flexWrap")}>
                {/reverse/.test(c.flexDirection) ? (
                  <Choice
                    label={t.direction}
                    value={c.flexDirection}
                    options={[
                      { value: "row", label: t.row },
                      { value: "column", label: t.column },
                      { value: "row-reverse", label: t.rowReverse },
                      { value: "column-reverse", label: t.columnReverse },
                    ]}
                    onChange={(v) => style({ flexDirection: v })}
                  />
                ) : (
                  <Segmented
                    label={t.direction}
                    value={column ? "column" : "row"}
                    options={[
                      { value: "row", label: t.row, icon: <ArrowRight className="h-3.5 w-3.5" /> },
                      { value: "column", label: t.column, icon: <ArrowDown className="h-3.5 w-3.5" /> },
                    ]}
                    onChange={(v) => style({ flexDirection: v })}
                  />
                )}
                <button type="button" aria-pressed={c.flexWrap === "wrap"} aria-label={c.flexWrap === "wrap" ? t.wraps : t.noWrap} data-tooltip={c.flexWrap === "wrap" ? t.wraps : t.noWrap} onClick={() => style({ flexWrap: c.flexWrap === "wrap" ? null : "wrap" })} className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px]", c.flexWrap === "wrap" ? "bg-accent/15 text-accent" : "text-text-400 hover:bg-bg-200")}>
                  <WrapText className="h-3.5 w-3.5" />
                </button>
              </Row>
              <StackAlign c={c} column={column} style={style} t={t} />
            </>
          )}
          {grid && (
            <Row label={t.grid} title={t.gridAbout}>
              <NumInput label={t.columns} prefix="▥" value={c.gridTemplateColumns.split(" ").filter(Boolean).length} min={1} max={12} onChange={(v) => style({ gridTemplateColumns: `repeat(${Math.round(v)}, minmax(0, 1fr))` })} />
              <NumInput label={t.rows} prefix="▤" value={Math.max(1, c.gridTemplateRows.split(" ").filter(Boolean).length)} min={1} max={12} onChange={(v) => style({ gridTemplateRows: `repeat(${Math.round(v)}, minmax(0, 1fr))` })} />
            </Row>
          )}
          {(flex || grid) && (
            <Row label={t.gap} css={cssOf("gap")}>
              <NumInput label={t.gap} value={px(c.gap) ?? 0} min={0} unit="px" onChange={(v) => style({ gap: `${v}px` })} />
            </Row>
          )}
          <Row label={t.padding} css={cssOf("paddingTop", "paddingRight", "paddingBottom", "paddingLeft")}>
            <NumInput label={t.paddingH} prefix="↔" value={px(c.paddingLeft) ?? 0} min={0} unit="px" onChange={(v) => style({ paddingLeft: `${v}px`, paddingRight: `${v}px` })} />
            <NumInput label={t.paddingV} prefix="↕" value={px(c.paddingTop) ?? 0} min={0} unit="px" onChange={(v) => style({ paddingTop: `${v}px`, paddingBottom: `${v}px` })} />
          </Row>
          {showMargin && (
            <Row label={t.margin} css={cssOf("marginTop", "marginRight", "marginBottom", "marginLeft")}>
              <NumInput label={t.marginH} prefix="↔" value={px(c.marginLeft) ?? 0} unit="px" onChange={(v) => style({ marginLeft: `${v}px`, marginRight: `${v}px` })} />
              <NumInput label={t.marginV} prefix="↕" value={px(c.marginTop) ?? 0} unit="px" onChange={(v) => style({ marginTop: `${v}px`, marginBottom: `${v}px` })} />
            </Row>
          )}
        </Section>
      )}

      {el.tag === "video" && (
        // A video in the page, as Claude's Media rows: how it plays and its cover picture.
        <Section title={t.video}>
          <Row label={t.video}>
            <TextInput label={t.videoSource} value={el.attrs.src ?? ""} onCommit={(v) => v.trim() && void cmd.elAction("attr", { name: "src", value: v.trim() })} />
          </Row>
          {(
            [
              ["autoplay", t.autoplay],
              ["loop", t.loop],
              ["controls", t.controls],
            ] as const
          ).map(([attr, label]) => (
            <Row key={attr} label={label}>
              <Toggle on={attr in el.attrs} label={label} onChange={(on) => void cmd.elAction("attr", { name: attr, value: on ? attr : null })} />
            </Row>
          ))}
          <Row label={t.sound}>
            <Toggle on={!("muted" in el.attrs)} label={t.sound} onChange={(on) => void cmd.elAction("attr", { name: "muted", value: on ? null : "muted" })} />
          </Row>
          <Row label={t.cover}>
            <TextInput label={t.cover} value={el.attrs.poster ?? ""} placeholder={t.videoFrame} onCommit={(v) => void cmd.elAction("attr", { name: "poster", value: v.trim() || null })} />
          </Row>
        </Section>
      )}

      {el.tag === "img" && (
        <Section title={t.picture}>
          <Row label={t.picture}>
            <TextInput label={t.pictureSource} value={el.attrs.src?.startsWith("data:") ? t.embeddedPicture : (el.attrs.src ?? "")} onCommit={(v) => v && !v.startsWith("data:") && v !== t.embeddedPicture && void cmd.elAction("attr", { name: "src", value: v.trim() })} />
            <button type="button" onClick={() => pictureFile.current?.click()} disabled={locked} className="h-7 shrink-0 rounded-[6px] border border-bg-300 px-2 text-[12px] text-text-200 hover:bg-bg-200 disabled:opacity-50">
              {t.replace}
            </button>
            <input
              ref={pictureFile}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                const r = new FileReader();
                r.onload = () => void cmd.elAction("attr", { name: "src", value: String(r.result) });
                r.readAsDataURL(f);
              }}
            />
          </Row>
          <Row label={t.fit}>
            <Segmented
              label={t.fit}
              value={(["cover", "contain", "fill", "none"].includes(c.objectFit) ? c.objectFit : "fill") as "cover" | "contain" | "fill" | "none"}
              options={[
                { value: "cover", label: t.fitCover },
                { value: "contain", label: t.fitContain },
                { value: "fill", label: t.fitFill },
                { value: "none", label: t.fitNone },
              ]}
              onChange={(v) => style({ objectFit: v === "fill" ? null : v })}
            />
          </Row>
          <Row label={t.altText} title={t.altTextHint}>
            <TextInput label={t.altText} value={el.attrs.alt ?? ""} onCommit={(v) => void cmd.elAction("attr", { name: "alt", value: v.trim() })} />
          </Row>
        </Section>
      )}

      <Section title={t.appearance}>
        <FillRows c={c} style={style} t={t} />
        <Row label={t.opacity} css={cssOf("opacity")}>
          <Slider value={Number(c.opacity)} label={t.opacity} onChange={(v) => style({ opacity: v >= 1 ? null : String(v) })} />
        </Row>
        <Row label={t.radius} css={cssOf("borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius")}>
          <NumInput label={t.radius} value={px(c.borderTopLeftRadius) ?? 0} min={0} unit="px" onChange={(v) => style({ borderRadius: `${v}px` })} />
        </Row>
        <Row label={t.border}>
          <Segmented
            label={t.border}
            value={border}
            options={[
              { value: "none", label: t.noBorder, icon: <Ban className="h-3.5 w-3.5" /> },
              ...(["solid", "dashed", "dotted"] as const).map((s) => ({ value: s, label: t[s], icon: <DashIcon style={s} /> })),
            ]}
            onChange={(v) => style(v === "none" ? { borderStyle: "none", borderWidth: null } : { borderStyle: v, borderWidth: border === "none" ? "1px" : c.borderTopWidth, borderColor: border === "none" ? "#141413" : c.borderTopColor })}
          />
        </Row>
        {border !== "none" && (
          <>
            <Row label={t.color}>
              <ColorField value={c.borderTopColor} label={t.borderColor} onChange={(v) => style({ borderColor: v })} />
            </Row>
            <Row label={t.width}>
              <NumInput label={t.borderWidth} value={px(c.borderTopWidth) ?? 1} min={0} unit="px" onChange={(v) => style({ borderWidth: `${v}px` })} />
            </Row>
          </>
        )}
      </Section>

      <Section
        title={t.effects}
        addLabel={t.addToEffects}
        addItems={[
          { id: "drop", label: t.dropShadow, disabled: shadowCount(textLeaf ? textShadow : boxShadow) >= MAX_SHADOWS ? t.atMostPerElement.replace("{count}", String(MAX_SHADOWS)) : undefined },
          { id: "inner", label: t.innerShadow, disabled: shadowCount(boxShadow) >= MAX_SHADOWS ? t.atMostPerElement.replace("{count}", String(MAX_SHADOWS)) : textLeaf && c.backgroundColor === "rgba(0, 0, 0, 0)" && border === "none" ? t.innerNeedsFill : undefined },
          ...(blur ? [] : [{ id: "blur", label: t.layerBlur }]),
          ...(bgBlur ? [] : [{ id: "bgblur", label: t.backgroundBlur }]),
        ]}
        onAdd={(k) => {
          // A new shadow goes after the ones already there, as Claude's (on a text, a drop shadow is a text shadow).
          if (k === "drop") style(textLeaf ? { textShadow: [textShadow, "0 1px 3px #00000033"].filter(Boolean).join(", ") } : { boxShadow: [boxShadow, "0 2px 8px 0 #00000033"].filter(Boolean).join(", ") });
          if (k === "inner") style({ boxShadow: [boxShadow, "inset 0 1px 2px 0 #00000033"].filter(Boolean).join(", ") });
          if (k === "blur") style({ filter: "blur(4px)" });
          if (k === "bgblur") style({ backdropFilter: "blur(4px)", WebkitBackdropFilter: "blur(4px)" });
        }}
      >
        <ShadowRows box={boxShadow} text={textShadow} style={style} t={t} />
        {c.transform && c.transform !== "none" && <TransformRows c={c} style={style} t={t} />}
        {blur && (
          <Row label={t.layerBlur} onReset={() => style({ filter: null })} resetLabel={t.removeLayerBlur}>
            <NumInput label={t.layerBlur} value={Number(blur)} min={0} max={20} step={0.5} unit="px" onChange={(v) => style({ filter: `blur(${v}px)` })} />
          </Row>
        )}
        {bgBlur && (
          <Row label={t.backgroundBlur} onReset={() => style({ backdropFilter: null, WebkitBackdropFilter: null })} resetLabel={t.removeBackgroundBlur}>
            <NumInput label={t.backgroundBlur} value={Number(bgBlur)} min={0} max={20} step={0.5} unit="px" onChange={(v) => style({ backdropFilter: `blur(${v}px)` })} />
          </Row>
        )}
      </Section>

      {(el.href || el.tag === "a" || isText) && (
        <Section title={t.link}>
          <Row label={t.destination}>
            <TextInput label={t.destination} value={el.href} placeholder="https://…" onCommit={(v) => void cmd.elAction("href", v.trim())} />
          </Row>
          {el.href && (
            <Row label={t.newTab}>
              <Toggle on={!!el.linkNewTab} label={t.openInNewTab} onChange={(on) => void cmd.elAction("linkTarget", on)} />
            </Row>
          )}
        </Section>
      )}

      <Section title={t.advanced} collapsible defaultOpen={false}>
        <Row label="Z-index" css={cssOf("zIndex")}>
          <NumInput label="Z-index" value={c.zIndex === "auto" ? null : Number(c.zIndex)} placeholder="auto" onChange={(v) => style({ zIndex: String(Math.round(v)) })} onClear={() => style({ zIndex: null })} />
        </Row>
        <Row label={t.overflow} css={cssOf("overflow")}>
          <Choice
            label={t.overflow}
            value={c.overflow}
            options={[
              { value: "visible", label: t.visible },
              { value: "hidden", label: t.hidden },
              { value: "auto", label: t.auto },
              { value: "scroll", label: t.scrollOverflow },
            ]}
            onChange={(v) => style({ overflow: v })}
          />
        </Row>
        <Row label="id">
          <TextInput label="id" value={el.elementId} onCommit={(v) => void cmd.elAction("elementId", v.trim())} mono />
        </Row>
        <AdvancedRows el={el} c={c} style={style} cmd={cmd} />
      </Section>

      <Section title={t.export} collapsible defaultOpen={false}>
        <Row label={t.format}>
          <Segmented label={t.format} value={exportFormat} options={[{ value: "png", label: "PNG" }, { value: "jpeg", label: "JPEG" }]} onChange={setExportFormat} />
        </Row>
        <Row label={t.scale}>
          <Segmented label={t.scale} value={String(exportScale) as "0.5" | "1" | "2" | "4"} options={(["0.5", "1", "2", "4"] as const).map((s) => ({ value: s, label: `${s}×` }))} onChange={(v) => setExportScale(Number(v))} />
        </Row>
        <button
          type="button"
          disabled={exporting}
          onClick={async () => {
            setExporting(true);
            try {
              await onExport("element", { format: exportFormat, scale: exportScale });
            } finally {
              setExporting(false);
            }
          }}
          className="mt-1 h-8 w-full rounded-[6px] bg-bg-200 text-[12px] text-text-100 hover:bg-bg-300 disabled:opacity-50"
        >
          {exporting ? t.exporting : (exportFormat === "jpeg" ? t.exportJpeg : t.exportPng)}
        </button>
      </Section>
    </div>
  );
}

/** A box's fill, as Claude's: a color, a gradient (linear or radial, its angle and 2–8 stops) or a
 *  picture (its address and how it fills the box). */
function FillRows({ c, style, t }: { c: Record<string, string>; style: (s: Record<string, string | null>) => void; t: Record<string, string> }) {
  const bgImage = c.backgroundImage && c.backgroundImage !== "none" ? c.backgroundImage : "";
  const grad = parseGradient(bgImage);
  const picture = /url\(/.test(bgImage) ? (/url\(["']?([^"')]+)["']?\)/.exec(bgImage)?.[1] ?? "") : "";
  const kind: "color" | "gradient" | "image" = grad ? "gradient" : picture ? "image" : "color";
  const color = c.backgroundColor === "rgba(0, 0, 0, 0)" ? null : c.backgroundColor;
  const hasFill = !!color || !!bgImage;
  const setGrad = (g: Gradient) => style({ backgroundImage: gradientCss(g) });
  const file = useRef<HTMLInputElement>(null);
  return (
    <>
      <Row label={t.fill} onReset={hasFill ? () => style({ backgroundColor: null, background: null, backgroundImage: null }) : undefined} resetLabel={t.removeFill}>
        <Segmented
          label={t.fillType}
          value={kind}
          options={[
            { value: "color", label: t.fillColorType },
            { value: "gradient", label: t.gradient },
            { value: "image", label: t.picture },
          ]}
          onChange={(v) => {
            if (v === "color") style({ backgroundImage: null });
            else if (v === "gradient") setGrad({ kind: "linear", angle: 180, stops: [{ color: color ?? "#ffffff", at: 0 }, { color: "#141413", at: 100 }] });
            else file.current?.click();
          }}
        />
        <input
          ref={file}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            const r = new FileReader();
            r.onload = () => style({ backgroundImage: `url("${String(r.result)}")`, backgroundSize: "cover", backgroundPosition: "center" });
            r.readAsDataURL(f);
          }}
        />
      </Row>
      {kind === "color" && (
        <Row label={t.color}>
          <ColorField value={color} label={t.fill} none={t.none} onChange={(v) => style({ backgroundColor: v })} onClear={() => style({ backgroundColor: "transparent" })} />
        </Row>
      )}
      {grad && (
        <>
          <Row label={t.gradientStyle}>
            <Segmented label={t.gradientStyle} value={grad.kind} options={[{ value: "linear", label: t.linear }, { value: "radial", label: t.radial }]} onChange={(v) => setGrad({ ...grad, kind: v })} />
          </Row>
          {grad.kind === "linear" && (
            <Row label={t.angle}>
              <NumInput label={t.angle} value={grad.angle} min={-360} max={360} unit="°" onChange={(v) => setGrad({ ...grad, angle: v })} />
            </Row>
          )}
          {grad.stops.map((st, i) => (
            <Row key={i} label={t.stopN.replace("{n}", String(i + 1))} onReset={grad.stops.length > 2 ? () => setGrad({ ...grad, stops: grad.stops.filter((_, j) => j !== i) }) : undefined} resetLabel={t.removeStop}>
              <ColorField value={st.color} label={t.stopN.replace("{n}", String(i + 1))} onChange={(v) => setGrad({ ...grad, stops: grad.stops.map((x, j) => (j === i ? { ...x, color: v } : x)) })} />
              <div className="w-14 shrink-0">
                <NumInput label={t.position} value={st.at} min={0} max={100} unit="%" onChange={(v) => setGrad({ ...grad, stops: grad.stops.map((x, j) => (j === i ? { ...x, at: v } : x)) })} />
              </div>
            </Row>
          ))}
          {grad.stops.length < 8 && (
            <button type="button" onClick={() => setGrad({ ...grad, stops: [...grad.stops, { color: grad.stops[grad.stops.length - 1].color, at: 100 }] })} className="ml-[84px] h-7 text-[12px] text-text-300 hover:text-text-100">
              + {t.addStop}
            </button>
          )}
        </>
      )}
      {kind === "image" && (
        <>
          <Row label={t.picture}>
            <TextInput label={t.pictureSource} value={picture.startsWith("data:") ? t.embeddedPicture : picture} onCommit={(v) => v && v !== t.embeddedPicture && style({ backgroundImage: `url("${v.trim()}")` })} />
            <button type="button" onClick={() => file.current?.click()} className="h-7 shrink-0 rounded-[6px] border border-bg-300 px-2 text-[12px] text-text-200 hover:bg-bg-200">
              {t.replace}
            </button>
          </Row>
          <Row label={t.size}>
            <Segmented label={t.size} value={c.backgroundSize === "contain" ? "contain" : "cover"} options={[{ value: "cover", label: t.fitCover }, { value: "contain", label: t.fitContain }]} onChange={(v) => style({ backgroundSize: v, backgroundRepeat: "no-repeat" })} />
          </Row>
        </>
      )}
    </>
  );
}

const JUSTIFY = [
  ["flex-start", AlignStartVertical, "start"],
  ["center", AlignHorizontalJustifyCenter, "center"],
  ["flex-end", AlignEndVertical, "end"],
] as const;
const CROSS = [
  ["flex-start", AlignStartHorizontal, "start"],
  ["center", AlignVerticalJustifyCenter, "center"],
  ["flex-end", AlignEndHorizontal, "end"],
] as const;

/** A stack's Align row, as Claude's: where its children sit along it (start, centre, end) and
 *  across it, the icons turned for a column, and Distribute to spread them (space-between), which
 *  then decides the main axis by itself. */
function StackAlign({ c, column, style, t }: { c: Record<string, string>; column: boolean; style: (s: Record<string, string | null>) => void; t: Record<string, string> }) {
  const distributed = c.justifyContent === "space-between";
  const justify = c.justifyContent === "normal" || c.justifyContent === "start" ? "flex-start" : c.justifyContent === "end" ? "flex-end" : c.justifyContent;
  const cross = c.alignItems === "start" ? "flex-start" : c.alignItems === "end" ? "flex-end" : c.alignItems;
  const btn = (on: boolean) => cn("flex h-7 w-7 items-center justify-center rounded-[5px] disabled:opacity-40", on ? "bg-bg-0 text-text-100 shadow-sm" : "text-text-400 hover:text-text-100");
  return (
    <Row label={t.align}>
      <div className="flex min-w-0 flex-1 gap-1">
        <div role="group" aria-label={t.justify} data-tooltip={distributed ? t.computedByDistribute : undefined} className="flex flex-1 justify-between rounded-[6px] bg-bg-200 p-0.5">
          {JUSTIFY.map(([v, Icon, key]) => (
            <button key={v} type="button" disabled={distributed} aria-pressed={!distributed && justify === v} aria-label={`${t.justify}: ${t[key]}`} onClick={() => style({ justifyContent: v })} className={btn(!distributed && justify === v)}>
              <Icon className={cn("h-3.5 w-3.5", column && "rotate-90")} />
            </button>
          ))}
        </div>
        <div role="group" aria-label={t.align} className="flex flex-1 justify-between rounded-[6px] bg-bg-200 p-0.5">
          {CROSS.map(([v, Icon, key]) => (
            <button key={v} type="button" aria-pressed={cross === v} aria-label={`${t.align}: ${t[key]}`} onClick={() => style({ alignItems: cross === v ? null : v })} className={btn(cross === v)}>
              <Icon className={cn("h-3.5 w-3.5", column && "-rotate-90")} />
            </button>
          ))}
        </div>
      </div>
      <button
        type="button"
        aria-pressed={distributed}
        aria-label={distributed ? t.distributedClickToPack : t.distribute}
        data-tooltip={distributed ? t.distributedClickToPack : t.distribute}
        onClick={() => style({ justifyContent: distributed ? null : "space-between" })}
        className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px]", distributed ? "bg-accent/15 text-accent" : "text-text-400 hover:bg-bg-200")}
      >
        <AlignHorizontalSpaceBetween className={cn("h-3.5 w-3.5", column && "rotate-90")} />
      </button>
    </Row>
  );
}

const shadowCount = (css: string) => parseShadows(css).length;
