import { useRef, useState } from "react";
import { dashStyle, svgDash } from "@/lib/artifacts/design/strokeDash";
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
  Image as ImageIcon,
  LetterSpacing,
  LineHeight,
  List,
  ListOrdered,
  Strikethrough,
  Underline,
  WrapText,
} from "@/components/artifacts/design/claudeIcons";
import { cn } from "@/lib/utils";
import type { ElementInfo } from "@/lib/artifacts/design/boardBridge";
import { contrast, gradientCss, minContrast, parseGradient, readableShade, type Gradient } from "@/lib/artifacts/design/colors";
import { alignWhy, type AlignEdge } from "@/lib/artifacts/design/alignWhy";
import { BorderAtGlyph, type BorderAt } from "../editorGlyphs";
import type { Commands } from "../commands";
import type { ExportKind } from "../exportDesign";
import { Choice, ColorField, CornersField, FontField, NumInput, PartsField, Row, Section, Segmented, Slider, TextInput, Toggle, type RowCss } from "./fields";
import { PanelIcon, StrokeStyleIcon } from "../panelIcons";
import { kebab } from "@/lib/artifacts/design/cssProps";
import { SYSTEM_FONTS } from "@/lib/artifacts/design/designColors";
import { TextStyleField } from "./TextStyleField";
import { ShadowRows } from "./ShadowRows";
import { AdvancedRows, FilterRow, TransformRows } from "./AdvancedRows";
import { MAX_SHADOWS, parseShadows } from "@/lib/artifacts/design/shadows";

const px = (v: string | undefined) => (v && v !== "auto" && v !== "normal" ? parseFloat(v) : null);
const inlineOf = (inline: string, prop: string) => new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, "i").exec(inline)?.[1]?.trim() ?? "";

/** An element's properties inside an artboard: the align bar; Text; Size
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
  // A field shows the value as written when it's in another unit or a keyword (1.5rem, 50%,
  // auto, calc()), and keeps what is typed that way.
  const decl = (prop: string) => ({ css: inlineOf(el.inline, prop.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)), onCss: (v: string) => style({ [prop]: v }) });
  const widthMode = (prop: "width" | "height") => {
    const v = inlineOf(el.inline, prop);
    if (!v || v === "auto" || v === "fit-content") return "hug";
    if (v === "100%" || v === "stretch") return "fill";
    return "fixed";
  };
  const textField = el.tag === "textarea" || (el.tag === "input" && !/^(checkbox|radio|range|color|file|button|submit|reset|image|hidden)$/i.test(el.attrs.type ?? "text"));
  // A box side's four values (top, right, bottom, left) and the declarations that set them.
  const sides = (box: "padding" | "margin"): [number, number, number, number] => ["Top", "Right", "Bottom", "Left"].map((k) => px(c[`${box}${k}`]) ?? 0) as [number, number, number, number];
  const sideCss = (box: "padding" | "margin", v: number[]) => Object.fromEntries(["Top", "Right", "Bottom", "Left"].map((k, i) => [`${box}${k}`, `${v[i]}px`]));
  // A form control's own attributes: its placeholder, whether it's checked, the text it starts
  // with, a button's type.
  const inputType = (el.attrs.type ?? "text").toLowerCase();
  const checkable = el.tag === "input" && (inputType === "checkbox" || inputType === "radio");
  const setAttr = (name: string, value: string | null) => void cmd.elAction("attr", { name, value });
  // A drawing whose shapes are filled gets a Fill row; a line drawing only its stroke.
  const svgFilled = el.tag === "svg" && !!c.fill && c.fill !== "none";
  const controlRows = [
    ...((el.tag === "input" && !checkable) || el.tag === "textarea"
      ? [
          <Row key="placeholder" label={t.placeholderRow}>
            <TextInput label={t.placeholderRow} value={el.attrs.placeholder ?? ""} onCommit={(v) => setAttr("placeholder", v || null)} />
          </Row>,
        ]
      : []),
    ...(checkable
      ? [
          <Row key="checked" label={t.checkedRow}>
            <Toggle label={t.checkedRow} on={"checked" in el.attrs} onChange={(on) => setAttr("checked", on ? "checked" : null)} />
          </Row>,
        ]
      : el.tag === "input"
        ? [
            <Row key="value" label={t.prefilledText}>
              <TextInput label={t.prefilledText} value={el.attrs.value ?? ""} onCommit={(v) => setAttr("value", v || null)} />
            </Row>,
          ]
        : []),
    ...(el.tag === "textarea"
      ? [
          <Row key="text" label={t.prefilledText}>
            <TextInput label={t.prefilledText} value={el.fullText} onCommit={(v) => void cmd.elAction("text", v)} />
          </Row>,
        ]
      : []),
    ...(el.tag === "button"
      ? [
          <Row key="type" label={t.typeRow}>
            <Choice
              label={t.typeRow}
              value={(el.attrs.type ?? "submit").toLowerCase()}
              options={[
                { value: "button", label: t.buttonTypeButton },
                { value: "submit", label: t.buttonTypeSubmit },
                { value: "reset", label: t.buttonTypeReset },
              ]}
              onChange={(v) => setAttr("type", v)}
            />
          </Row>,
        ]
      : []),
  ];
  // A text value this element takes from its parent (not set on it): shown as the parent's, and
  // why, until it's edited here.
  const inheritedWhy = (prop: "color" | "fontFamily" | "fontSize") =>
    el.inherited && !inlineOf(el.inline, kebab(prop)) && c[prop] === el.inherited[prop] ? t.inheritedFrom.replace("{source}", `<${el.inherited.tag}>`) : undefined;
  // A grid written with tracks of its own (not N equal ones) is shown as written.
  const colsDecl = inlineOf(el.inline, "grid-template-columns");
  const rowsDecl = inlineOf(el.inline, "grid-template-rows");
  const equal = (v: string) => !v || /^repeat\(\s*\d+\s*,\s*(minmax\(\s*0(px)?\s*,\s*1fr\s*\)|1fr)\s*\)$/.test(v);
  const customTracks = !equal(colsDecl) || !equal(rowsDecl);
  const sizeRow = (prop: "width" | "height", label: string) => (
    <Row label={label} title={t.renderedSize.replace("{size}", `${Math.round(el.rect.w)} × ${Math.round(el.rect.h)}`)}>
      <NumInput label={label} value={px(c[prop])} min={0} unit="px" disabled={locked} {...(widthMode(prop) === "fixed" ? decl(prop) : {})} onChange={(v) => style({ [prop]: `${v}px` })} onClear={() => style({ [prop]: null })} />
      <div className="w-[72px] shrink-0">
        <Choice
          label={t.sizeMode.replace("{label}", label)}
          value={widthMode(prop)}
          // A text field has no size of its own to hug: only Fixed or Fill.
          options={[
            ...(textField ? [] : [{ value: "hug", label: t.hug }]),
            { value: "fixed", label: t.fixedSize },
            { value: "fill", label: t.fillSize },
          ]}
          onChange={(m) => style({ [prop]: m === "hug" ? null : m === "fill" ? "100%" : `${Math.round(prop === "width" ? el.rect.w : el.rect.h)}px` })}
        />
      </div>
    </Row>
  );
  // Read on the fill behind the text (the page's when the engine doesn't say); none when it can't
  // be told, as over a picture.
  const behind = el.behind === undefined ? ground : el.behind;
  const ratio = isText && behind ? contrast(c.color, behind) : 0;
  const minRatio = minContrast(fs, Number(c.fontWeight) || 400);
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
  // A text without a fill or border casts its shadow from its letters (a text-shadow); with one,
  // from its box, and a text shadow is one more choice.
  const painted = (v?: string) => !!v && v !== "none" && v !== "transparent" && v !== "rgba(0, 0, 0, 0)";
  const boxed = painted(c.backgroundColor) || painted(c.backgroundImage) || ["borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth"].some((k) => (px(c[k]) ?? 0) > 0);
  const textTarget = textLeaf && !boxed;
  // A single blur has its own row; any other filter is shown as written.
  const onlyBlur = (v?: string) => /^blur\(([\d.]+)px\)$/.exec((v ?? "").trim())?.[1];
  const blur = onlyBlur(c.filter);
  const bgBlur = onlyBlur(c.backdropFilter);
  const set = (v?: string) => !!v && v !== "none";
  const [addedFx, setAddedFx] = useState<string[]>([]);
  const showFilter = (set(c.filter) && !blur) || addedFx.includes("filter");
  const showBackdrop = (set(c.backdropFilter) && !bgBlur) || addedFx.includes("backdrop");
  // Size's long tail, behind its "+": limits and the other two offsets, shown once set or added.
  const LIMITS = [
    { id: "minWidth", label: t.minWidth, unset: (v: string) => !v || v === "auto" || v === "0px" },
    { id: "maxWidth", label: t.maxWidth, unset: (v: string) => !v || v === "none" },
    { id: "minHeight", label: t.minHeight, unset: (v: string) => !v || v === "auto" || v === "0px" },
    { id: "maxHeight", label: t.maxHeight, unset: (v: string) => !v || v === "none" },
  ] as const;
  const [addedSize, setAddedSize] = useState<string[]>([]);
  // Text rows shown only when set or added from the section's "+": Emphasis and Case.
  const [addedText, setAddedText] = useState<string[]>([]);
  const decoration = (c.textDecorationLine ?? "none").split(/\s+/).filter((x) => x === "underline" || x === "line-through");
  const showEmphasis = decoration.length > 0 || addedText.includes("emphasis");
  // A list item reads as its list.
  const listTag = el.tag === "li" ? (el.path[el.path.length - 2]?.tag ?? "") : el.tag;
  const showCase = (!!c.textTransform && c.textTransform !== "none") || addedText.includes("case");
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
  const boxBorder = c.borderTopStyle !== "none" && (px(c.borderTopWidth) ?? 0) > 0 ? c.borderTopStyle : "none";
  // A border centered on the edge or outside it is the element's outline (set off by half its
  // width, or not at all).
  const outlined = boxBorder === "none" && !!c.outlineStyle && c.outlineStyle !== "none" && (px(c.outlineWidth) ?? 0) > 0;
  const border = outlined ? c.outlineStyle : boxBorder;
  const borderWidth = outlined ? px(c.outlineWidth) : px(c.borderTopWidth);
  const borderColor = outlined ? c.outlineColor : c.borderTopColor;
  const borderAt: BorderAt = outlined ? (Math.abs(px(c.outlineOffset) ?? 0) < 0.5 ? "outside" : "center") : "inside";
  const sidesDiffer = !outlined && new Set(["borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth"].map((k) => c[k])).size > 1;
  const setBorder = (p: { style?: string; width?: number; color?: string }) =>
    outlined
      ? style({
          ...(p.style ? { outlineStyle: p.style } : {}),
          ...(p.width !== undefined ? { outlineWidth: `${p.width}px`, outlineOffset: borderAt === "center" ? `${-p.width / 2}px` : "0px" } : {}),
          ...(p.color ? { outlineColor: p.color } : {}),
        })
      : style({ ...(p.style ? { borderStyle: p.style } : {}), ...(p.width !== undefined ? { borderWidth: `${p.width}px` } : {}), ...(p.color ? { borderColor: p.color } : {}) });
  // Inside, across the edge, outside: each press the next.
  const alignBorder = () => {
    const w = borderWidth ?? 1;
    if (borderAt === "inside") style({ borderStyle: "none", borderWidth: null, borderColor: null, outlineStyle: border, outlineWidth: `${w}px`, outlineColor: borderColor, outlineOffset: `${-w / 2}px` });
    else if (borderAt === "center") style({ outlineOffset: "0px" });
    else style({ outlineStyle: null, outlineWidth: null, outlineColor: null, outlineOffset: null, borderStyle: border, borderWidth: `${w}px`, borderColor: borderColor });
  };
  const borderAtWhy = sidesDiffer ? t.alignBorderSides : undefined;
  return (
    <div>
      <div className="flex items-center justify-between border-b border-bg-300 px-2 py-1.5" data-testid="dc-align-actions">
        {alignButtons.map(([edge, Icon, label]) => {
          const why = alignWhy(el, edge as AlignEdge, t, label);
          return (
            <button key={edge} type="button" data-testid={`dc-align-${edge}`} disabled={!!why} aria-label={label} aria-description={why} data-tooltip={why ?? label} onClick={() => void cmd.align(edge as never)} className="flex h-7 w-7 items-center justify-center rounded-[6px] text-text-300 hover:bg-bg-200 hover:text-text-100 disabled:opacity-40">
              <Icon className="h-4 w-4" />
            </button>
          );
        })}
      </div>

      {isText && (
        <Section
          title={t.text}
          addLabel={t.addToSection.replace("{section}", t.text)}
          addItems={[...(showEmphasis ? [] : [{ id: "emphasis", label: t.emphasis }]), ...(showCase ? [] : [{ id: "case", label: t.textCase }])]}
          onAdd={(k) => setAddedText((a) => [...a, k])}
        >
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
          <Row label={t.font} css={cssOf("fontFamily")} title={inheritedWhy("fontFamily")}>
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
          <Row label={t.size} css={cssOf("fontSize")} title={inheritedWhy("fontSize")}>
            <NumInput label={t.fontSize} value={inheritedWhy("fontSize") ? null : fs} placeholder={String(Math.round(fs))} min={1} max={400} unit="px" {...decl("fontSize")} onChange={(v) => style({ fontSize: `${v}px` })} />
          </Row>
          <Row label={t.spacing} css={cssOf("lineHeight", "letterSpacing")}>
            <NumInput label={t.lineHeight} prefix={<LineHeight className="h-3 w-3" />} value={c.lineHeight === "normal" ? null : Math.round((parseFloat(c.lineHeight) / fs) * 100) / 100} placeholder="1.2" min={0} step={0.05} onChange={(v) => style({ lineHeight: String(v) })} onClear={() => style({ lineHeight: null })} />
            <NumInput label={t.letterSpacing} prefix={<LetterSpacing className="h-3 w-3" />} value={px(c.letterSpacing) ?? 0} step={0.1} unit="px" {...decl("letterSpacing")} onChange={(v) => style({ letterSpacing: `${v}px` })} />
          </Row>
          <Row label={t.color} css={cssOf("color")} title={inheritedWhy("color")}>
            <ColorField value={c.color} label={t.textColor} onChange={(v) => style({ color: v })} />
          </Row>
          {behind && (
            <div className="flex items-center gap-2 pl-[84px] text-[11px]">
              <span className={ratio >= minRatio ? "text-green-500" : "text-amber-500"}>{ratio >= minRatio ? t.goodContrast : t.poorContrast}</span>
              <span className="text-text-400">{t.contrastOn.replace("{ratio}", ratio.toFixed(1))}</span>
              {ratio < minRatio && (
                <button type="button" className="text-accent hover:underline" onClick={() => style({ color: readableShade(c.color, behind, minRatio) })}>
                  {t.readableShade}
                </button>
              )}
            </div>
          )}
          {showEmphasis && (
            <Row label={t.emphasis} css={cssOf("textDecorationLine")} onReset={() => { style({ textDecorationLine: null }); setAddedText((a) => a.filter((x) => x !== "emphasis")); }} resetLabel={t.resetLabel.replace("{label}", t.emphasis)}>
              <div className="flex items-center gap-0.5">
                {(
                  [
                    ["underline", Underline, t.underline],
                    ["line-through", Strikethrough, t.strikethrough],
                  ] as const
                ).map(([v, Icon, label]) => {
                  const on = decoration.includes(v);
                  return (
                    <button
                      key={v}
                      type="button"
                      aria-pressed={on}
                      aria-label={label}
                      data-tooltip={label}
                      disabled={locked}
                      onClick={() => {
                        const next = on ? decoration.filter((x) => x !== v) : [...decoration, v];
                        style({ textDecorationLine: next.length ? next.join(" ") : "none" });
                      }}
                      className={cn("flex h-7 w-7 items-center justify-center rounded-[6px] hover:bg-bg-200 disabled:opacity-40", on ? "bg-bg-200 text-text-100" : "text-text-300")}
                    >
                      <Icon className="h-4 w-4" />
                    </button>
                  );
                })}
              </div>
            </Row>
          )}
          <Row label={t.list} css={cssOf("listStyleType")}>
            <Segmented
              label={t.list}
              value={listTag === "ol" ? "numbered" : listTag === "ul" ? "bullet" : "none"}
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
          {showCase && (
            <Row label={t.textCase} css={cssOf("textTransform")} onReset={() => { style({ textTransform: null }); setAddedText((a) => a.filter((x) => x !== "case")); }} resetLabel={t.resetLabel.replace("{label}", t.textCase)}>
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
          )}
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
            <NumInput label={l.label} value={l.unset(c[l.id] ?? "") ? null : (px(c[l.id]) ?? null)} placeholder={l.id.startsWith("max") ? t.none : "0"} min={0} unit="px" disabled={locked} {...decl(l.id)} onChange={(v) => style({ [l.id]: `${v}px` })} onClear={() => style({ [l.id]: null })} />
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
            <NumInput label={t.offsetX} prefix="X" value={px(c.left) ?? 0} unit="px" disabled={locked} {...decl("left")} onChange={(v) => style({ left: `${v}px` })} />
            <NumInput label={t.offsetY} prefix="Y" value={px(c.top) ?? 0} unit="px" disabled={locked} {...decl("top")} onChange={(v) => style({ top: `${v}px` })} />
          </Row>
        )}
        {positioned && addedSize.includes("edges") && (
          <Row label={t.otherOffsets}>
            <NumInput label={t.offsetBottom} prefix="B" value={px(c.bottom) ?? null} placeholder="auto" unit="px" disabled={locked} {...decl("bottom")} onChange={(v) => style({ bottom: `${v}px` })} onClear={() => style({ bottom: null })} />
            <NumInput label={t.offsetRight} prefix="R" value={px(c.right) ?? null} placeholder="auto" unit="px" disabled={locked} {...decl("right")} onChange={(v) => style({ right: `${v}px` })} onClear={() => style({ right: null })} />
          </Row>
        )}
        {/* A grid's child: the cell it sits in and how many tracks it spans. */}
        {el.parentDisplay.includes("grid") &&
          !placed &&
          (() => {
            // Each axis as its line (when fixed) and the tracks it spans, written as one
            // grid-column / grid-row: "2 / span 3", "span 2", or nothing.
            const axis = (start?: string, end?: string) => {
              const line = /^\d+$/.test((start ?? "").trim()) ? Number(start) : null;
              const spanned = /span\s+(\d+)/.exec(`${start ?? ""} ${end ?? ""}`)?.[1];
              const endLine = /^\d+$/.test((end ?? "").trim()) ? Number(end) : null;
              return { line, span: spanned ? Number(spanned) : line && endLine && endLine > line ? endLine - line : 1 };
            };
            const col = axis(c.gridColumnStart, c.gridColumnEnd);
            const row = axis(c.gridRowStart, c.gridRowEnd);
            const write = (prop: "gridColumn" | "gridRow", a: { line: number | null; span: number }) =>
              style({ [prop]: a.line ? (a.span > 1 ? `${a.line} / span ${a.span}` : String(a.line)) : a.span > 1 ? `span ${a.span}` : null });
            return (
              <>
                {(col.line !== null || row.line !== null) && (
                  <Row label={t.cell} css={cssOf("gridColumn", "gridRow")} onReset={() => (write("gridColumn", { line: null, span: col.span }), write("gridRow", { line: null, span: row.span }))} resetLabel={t.resetLabel.replace("{label}", t.cell)}>
                    <div className="grid min-w-0 flex-1 grid-cols-2 gap-2">
                      <NumInput label={t.cellColumn} prefix={<PanelIcon name="TableColumns" className="h-3.5 w-3.5" />} value={col.line} placeholder="auto" min={1} max={99} onChange={(v) => write("gridColumn", { ...col, line: Math.round(v) })} onClear={() => write("gridColumn", { ...col, line: null })} />
                      <NumInput label={t.cellRow} prefix={<PanelIcon name="TableRows" className="h-3.5 w-3.5" />} value={row.line} placeholder="auto" min={1} max={99} onChange={(v) => write("gridRow", { ...row, line: Math.round(v) })} onClear={() => write("gridRow", { ...row, line: null })} />
                    </div>
                  </Row>
                )}
                <Row label={t.columnSpan} css={cssOf("gridColumn")}>
                  <NumInput label={t.columnSpan} prefix={<PanelIcon name="TableColumns" className="h-3.5 w-3.5" />} value={col.span} min={1} max={12} onChange={(v) => write("gridColumn", { ...col, span: Math.round(v) })} />
                </Row>
                <Row label={t.rowSpan} css={cssOf("gridRow")}>
                  <NumInput label={t.rowSpan} prefix={<PanelIcon name="TableRows" className="h-3.5 w-3.5" />} value={row.span} min={1} max={12} onChange={(v) => write("gridRow", { ...row, span: Math.round(v) })} />
                </Row>
              </>
            );
          })()}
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
          {/* Any other display (inline-block, table, contents…) keeps a row of its own, as text. */}
          {!/^(block|flex|grid|inline-flex|inline-grid)$/.test(c.display) && (
            <Row label={t.display} css={cssOf("display")} title={t.noLayoutRow}>
              <TextInput label={t.display} value={c.display} mono onCommit={(v) => style({ display: v.trim() || null })} />
            </Row>
          )}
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
          {grid && !customTracks && (
            <Row label={t.grid} title={t.gridAbout}>
              <NumInput label={t.columns} prefix={<PanelIcon name="TableColumns" className="h-3.5 w-3.5" />} value={c.gridTemplateColumns.split(" ").filter(Boolean).length} min={1} max={12} onChange={(v) => style({ gridTemplateColumns: `repeat(${Math.round(v)}, minmax(0, 1fr))` })} />
              <NumInput label={t.rows} prefix={<PanelIcon name="TableRows" className="h-3.5 w-3.5" />} value={Math.max(1, c.gridTemplateRows.split(" ").filter(Boolean).length)} min={1} max={12} onChange={(v) => style({ gridTemplateRows: `repeat(${Math.round(v)}, minmax(0, 1fr))` })} />
            </Row>
          )}
          {/* A track list of its own (160px 1fr) keeps its text: a count, or any CSS track list. */}
          {grid &&
            customTracks &&
            (
              [
                ["gridTemplateColumns", t.columns, colsDecl],
                ["gridTemplateRows", t.rows, rowsDecl],
              ] as const
            ).map(([prop, label, v]) => (
              <Row key={prop} label={label} title={t.trackListAbout} css={cssOf(prop)}>
                <TextInput
                  label={label}
                  value={v || c[prop]}
                  mono
                  onCommit={(text) => {
                    const n = /^\d+$/.test(text.trim()) ? Math.min(12, Math.max(1, Number(text.trim()))) : null;
                    style({ [prop]: n ? `repeat(${n}, minmax(0, 1fr))` : text.trim() || null });
                  }}
                />
              </Row>
            ))}
          {(flex || grid) && (
            <Row label={t.gap} css={cssOf("gap")}>
              <NumInput label={t.gap} value={px(c.gap) ?? 0} min={0} unit="px" onChange={(v) => style({ gap: `${v}px` })} />
            </Row>
          )}
          <Row label={t.padding} css={cssOf("paddingTop", "paddingRight", "paddingBottom", "paddingLeft")}>
            <PartsField kind="side" label={t.padding} values={sides("padding")} disabled={locked} onChange={(v) => style(sideCss("padding", v))} t={t} />
          </Row>
          {showMargin && (
            <Row label={t.margin} css={cssOf("marginTop", "marginRight", "marginBottom", "marginLeft")}>
              <PartsField kind="side" label={t.margin} values={sides("margin")} min={-4000} disabled={locked} onChange={(v) => style(sideCss("margin", v))} t={t} />
            </Row>
          )}
        </Section>
      )}

      {(el.tag === "ul" || el.tag === "ol") && (
        // A list: its marker, from the kinds each list takes.
        <Section title={t.list}>
          <Row label={t.styleRow} css={cssOf("listStyleType")}>
            <Choice
              label={t.styleRow}
              value={c.listStyleType}
              options={(el.tag === "ol"
                ? [
                    ["decimal", "1"],
                    ["lower-alpha", "a"],
                    ["lower-roman", "i"],
                    ["upper-alpha", "A"],
                    ["none", "–"],
                  ]
                : [
                    ["disc", "•"],
                    ["circle", "○"],
                    ["square", "▪"],
                    ["none", "–"],
                  ]
              ).map(([value, label]) => ({ value, label }))}
              onChange={(v) => style({ listStyleType: v })}
            />
          </Row>
        </Section>
      )}

      {el.tag === "hr" && (
        // A rule: its line is the top border.
        <Section title={t.dividerSection}>
          <Row label={t.thickness} css={cssOf("borderTopWidth")}>
            <NumInput label={t.thickness} value={px(c.borderTopWidth) ?? 0} min={0} unit="px" disabled={locked} onChange={(v) => style({ borderTopWidth: `${v}px` })} />
          </Row>
          <Row label={t.color} css={cssOf("borderTopColor")}>
            <ColorField value={c.borderTopColor} label={t.color} onChange={(v) => v && style({ borderTopColor: v })} />
          </Row>
          <Row label={t.styleRow} css={cssOf("borderTopStyle")}>
            <Choice
              label={t.styleRow}
              value={c.borderTopStyle}
              options={[
                { value: "solid", label: t.solid },
                { value: "dashed", label: t.dashed },
                { value: "dotted", label: t.dotted },
                { value: "double", label: t.styleDouble },
              ]}
              onChange={(v) => style({ borderTopStyle: v })}
            />
          </Row>
        </Section>
      )}

      {controlRows.length > 0 && <Section title={t.controlSection}>{controlRows}</Section>}

      {el.tag === "svg" && (
        // A drawing: its fill when it has one, the stroke's color, width and line style.
        <Section title={svgFilled ? t.fillAndStroke : t.stroke}>
          {svgFilled && (
            <Row label={t.fill}>
              <ColorField value={c.fill} label={t.fill} onChange={(v) => setAttr("fill", v ?? "none")} />
            </Row>
          )}
          <Row label={svgFilled ? t.stroke : t.color}>
            <ColorField value={c.stroke === "none" ? null : c.stroke} label={t.strokeColor} onChange={(v) => setAttr("stroke", v ?? "none")} />
          </Row>
          <Row label={t.thickness}>
            <NumInput label={t.thickness} value={parseFloat(c.strokeWidth) || 0} min={0} max={32} step={0.5} unit="px" disabled={locked} onChange={(v) => setAttr("stroke-width", String(v))} />
          </Row>
          <Row label={t.lineStyle}>
            <Segmented
              label={t.lineStyle}
              value={dashStyle(c.strokeDasharray)}
              options={(["solid", "dashed", "dotted"] as const).map((st) => ({ value: st, label: t[st], icon: <StrokeStyleIcon style={st} /> }))}
              onChange={(st) => setAttr("stroke-dasharray", svgDash(st))}
            />
          </Row>
        </Section>
      )}

      {el.tag === "video" && (
        // A video in the page: how it plays and its cover picture.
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
              {/* Starting on its own, a video plays muted. */}
              <Toggle on={attr in el.attrs} label={label} onChange={(on) => void cmd.elAction("attrs", attr === "autoplay" && on ? { autoplay: "autoplay", muted: "muted" } : { [attr]: on ? attr : null })} />
            </Row>
          ))}
          <Row label={t.sound}>
            <Toggle on={!("muted" in el.attrs) && !("autoplay" in el.attrs)} label={t.sound} disabledWhy={"autoplay" in el.attrs ? t.turnOffAutoplayForSound : undefined} onChange={(on) => void cmd.elAction("attr", { name: "muted", value: on ? null : "muted" })} />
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
          <CornersField
            values={[px(c.borderTopLeftRadius) ?? 0, px(c.borderTopRightRadius) ?? 0, px(c.borderBottomRightRadius) ?? 0, px(c.borderBottomLeftRadius) ?? 0]}
            disabled={locked}
            onChange={(v) => style({ borderRadius: v.every((x) => x === v[0]) ? `${v[0]}px` : v.map((x) => `${x}px`).join(" ") })}
            t={t}
          />
        </Row>
        <Row label={t.border}>
          <Segmented
            label={t.border}
            value={border}
            options={[
              { value: "none", label: t.noBorder, icon: <Ban className="h-3.5 w-3.5" /> },
              ...(["solid", "dashed", "dotted"] as const).map((s) => ({ value: s, label: t[s], icon: <StrokeStyleIcon style={s} /> })),
            ]}
            onChange={(v) =>
              v === "none"
                ? style(outlined ? { outlineStyle: null, outlineWidth: null, outlineColor: null, outlineOffset: null } : { borderStyle: "none", borderWidth: null })
                : border === "none"
                  ? style({ borderStyle: v, borderWidth: "1px", borderColor: "#141413" })
                  : setBorder({ style: v })
            }
          />
        </Row>
        {border !== "none" && (
          <>
            <Row label={t.color}>
              <ColorField value={borderColor} label={t.borderColor} onChange={(v) => v && setBorder({ color: v })} />
            </Row>
            <Row label={t.width}>
              <PartsField
                kind="side"
                label={t.borderWidth}
                values={outlined ? [borderWidth ?? 1, borderWidth ?? 1, borderWidth ?? 1, borderWidth ?? 1] : (["Top", "Right", "Bottom", "Left"].map((k) => px(c[`border${k}Width`]) ?? 0) as [number, number, number, number])}
                max={32}
                partsWhy={outlined ? t.sidesNeedInside : undefined}
                onChange={(v) => (outlined || v.every((x) => x === v[0]) ? setBorder({ width: v[0] }) : style(Object.fromEntries(["Top", "Right", "Bottom", "Left"].map((k, i) => [`border${k}Width`, `${v[i]}px`]))))}
                beside={
                  <button
                    type="button"
                    data-testid="dc-border-position"
                    aria-label={t.borderAlignment.replace("{option}", borderAt === "inside" ? t.inside : borderAt === "center" ? t.center : t.outside)}
                    data-tooltip={borderAtWhy ?? t.borderAlignment.replace("{option}", borderAt === "inside" ? t.inside : borderAt === "center" ? t.center : t.outside)}
                    disabled={!!borderAtWhy}
                    onClick={alignBorder}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-text-300 hover:bg-bg-200 hover:text-text-100 disabled:opacity-40"
                  >
                    <BorderAtGlyph at={borderAt} />
                  </button>
                }
                t={t}
              />
            </Row>
          </>
        )}
      </Section>

      <Section
        title={t.effects}
        addLabel={t.addToEffects}
        addItems={[
          { id: "drop", label: t.dropShadow, disabled: shadowCount(textTarget ? textShadow : boxShadow) >= MAX_SHADOWS ? t.atMostPerElement.replace("{count}", String(MAX_SHADOWS)) : undefined },
          { id: "inner", label: t.innerShadow, disabled: textTarget ? t.innerNeedsFill : shadowCount(boxShadow) >= MAX_SHADOWS ? t.atMostPerElement.replace("{count}", String(MAX_SHADOWS)) : undefined },
          ...(isText && !textTarget && !textShadow ? [{ id: "text", label: t.textShadow }] : []),
          ...(set(c.filter) || showFilter ? [] : [{ id: "blur", label: t.layerBlur }]),
          ...(set(c.backdropFilter) || showBackdrop ? [] : [{ id: "bgblur", label: t.backgroundBlur }]),
          ...(set(c.transform) ? [] : [{ id: "transform", label: t.transform }]),
          ...(set(c.filter) || showFilter ? [] : [{ id: "filter", label: t.filterRow }]),
          ...(set(c.backdropFilter) || showBackdrop ? [] : [{ id: "backdrop", label: t.backdropFilterRow }]),
        ]}
        onAdd={(k) => {
          // A new shadow goes after the ones already there (on a text, a drop shadow is a text shadow).
          if (k === "drop") style(textTarget ? { textShadow: [textShadow, "0 1px 3px #00000033"].filter(Boolean).join(", ") } : { boxShadow: [boxShadow, "0 2px 8px 0 #00000033"].filter(Boolean).join(", ") });
          if (k === "text") style({ textShadow: "0 1px 3px #00000033" });
          if (k === "inner") style({ boxShadow: [boxShadow, "inset 0 1px 2px 0 #00000033"].filter(Boolean).join(", ") });
          if (k === "blur") style({ filter: "blur(4px)" });
          if (k === "bgblur") style({ backdropFilter: "blur(4px)", WebkitBackdropFilter: "blur(4px)" });
          if (k === "transform") style({ transform: "translate(0px, 0px)" });
          if (k === "filter" || k === "backdrop") setAddedFx((a) => [...a, k]);
        }}
      >
        <ShadowRows box={boxShadow} text={textShadow} style={style} t={t} />
        {set(c.transform) && <TransformRows c={c} inline={el.inline} style={style} t={t} />}
        {showFilter && <FilterRow prop="filter" label={t.filterRow} removeLabel={t.removeFilter} c={c} style={style} />}
        {showBackdrop && <FilterRow prop="backdropFilter" label={t.backdropFilterRow} removeLabel={t.removeBackdropFilter} c={c} style={style} />}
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

/** A box's fill: a color, a gradient (linear or radial, its angle and 2–8 stops) or a
 *  picture (its address and how it fills the box). */
/** A fill: a color, a gradient (style, angle, stops) or a picture; on an element, or an artboard's page. */
export function FillRows({ c, style, label, t }: { c: Record<string, string>; style: (s: Record<string, string | null>) => void; label?: string; t: Record<string, string> }) {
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
      <Row label={label ?? t.fill} onReset={hasFill ? () => style({ backgroundColor: null, background: null, backgroundImage: null }) : undefined} resetLabel={t.removeFill}>
        <Segmented
          label={t.fillType}
          value={kind}
          options={[
            { value: "color", label: t.fillColorType, icon: <PanelIcon name="FillSolid" /> },
            { value: "gradient", label: t.gradient, icon: <PanelIcon name="GradedFill" /> },
            { value: "image", label: t.picture, icon: <ImageIcon className="h-4 w-4" /> },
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
          {/* A radial gradient keeps the row, off, with why. */}
          <Row label={t.angle} title={grad.kind === "radial" ? t.radialNoAngle : undefined}>
            <NumInput label={t.angle} prefix={<PanelIcon name="Angle" className="h-3.5 w-3.5" />} value={grad.kind === "radial" ? null : grad.angle} placeholder="180" min={-360} max={360} unit="deg" disabled={grad.kind === "radial"} onChange={(v) => setGrad({ ...grad, angle: v })} />
          </Row>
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

/** A stack's Align row: where its children sit along it (start, centre, end) and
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
