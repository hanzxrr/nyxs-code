import { ADVANCED_PROPS, camel, decomposeTransform, kebab, parseInline, transformCss, type Transform2D } from "@/lib/artifacts/design/cssProps";
import type { ElementInfo } from "@/lib/artifacts/design/boardBridge";
import type { Commands } from "../commands";
import { NumInput, Row, TextInput } from "./fields";

type Style = (s: Record<string, string | null>) => void;

// Attributes the editor or other rows own.
const HIDDEN_ATTRS = new Set(["id", "style", "data-dc-tpl", "data-locked"]);

/** The rest of Claude's Advanced section: the properties it always lists (cursor, pointer-events,
 *  object-fit…) unless another row shows them, any other property written on the element, and its
 *  attributes as "@name". Each is edited as text; emptying it removes it. */
export function AdvancedRows({ el, c, style, cmd }: { el: ElementInfo; c: Record<string, string>; style: Style; cmd: Commands }) {
  const positioned = c.position !== "static";
  const grid = /grid/.test(c.display);
  const always = ADVANCED_PROPS.filter((p) => !(positioned && ["top", "right", "bottom", "left"].includes(p)) && !(grid && p.startsWith("gridTemplate")));
  const known = new Set<string>([...Object.keys(c), ...ADVANCED_PROPS]);
  const written = parseInline(el.inline).filter(([p]) => !p.startsWith("--") && !known.has(camel(p)));
  const attrs = Object.entries(el.attrs).filter(([k]) => !HIDDEN_ATTRS.has(k));
  return (
    <>
      {always.map((p) => (
        <Row key={p} label={kebab(p)} css={{ decl: [[kebab(p), c[p] ?? ""]], set: (v) => style({ [p]: v }), unset: () => style({ [p]: null }) }}>
          <TextInput label={kebab(p)} value={c[p] ?? ""} mono onCommit={(v) => style({ [p]: v.trim() || null })} />
        </Row>
      ))}
      {written.map(([p, v]) => (
        <Row key={p} label={p} css={{ decl: [[p, v]], set: (nv) => style({ [camel(p)]: nv }), unset: () => style({ [camel(p)]: null }), removable: true }}>
          <TextInput label={p} value={v} mono onCommit={(nv) => style({ [camel(p)]: nv.trim() || null })} />
        </Row>
      ))}
      {attrs.map(([k, v]) => (
        <Row key={`@${k}`} label={`@${k}`}>
          <TextInput label={`@${k}`} value={v} mono onCommit={(nv) => void cmd.elAction("attr", { name: k, value: nv })} />
        </Row>
      ))}
    </>
  );
}

/** Claude's Transform row: move X/Y, rotate and scale X/Y of the element's 2D transform. */
export function TransformRows({ c, style, t }: { c: Record<string, string>; style: Style; t: Record<string, string> }) {
  const tr = decomposeTransform(c.transform);
  const set = (patch: Partial<Transform2D>) => style({ transform: transformCss({ ...tr, ...patch }) });
  return (
    <>
      <Row label={t.transform} onReset={() => style({ transform: null })} resetLabel={t.removeTransform}>
        <NumInput label={t.moveX} prefix="X" value={tr.x} unit="px" onChange={(v) => set({ x: v })} />
        <NumInput label={t.moveY} prefix="Y" value={tr.y} unit="px" onChange={(v) => set({ y: v })} />
      </Row>
      <Row label="">
        <NumInput label={t.rotation} prefix="∠" value={tr.rotate} min={-360} max={360} unit="°" onChange={(v) => set({ rotate: v })} />
        <NumInput label={t.scaleX} prefix="⤢x" value={tr.scaleX} step={0.01} onChange={(v) => set({ scaleX: v })} />
        <NumInput label={t.scaleY} prefix="⤢y" value={tr.scaleY} step={0.01} onChange={(v) => set({ scaleY: v })} />
      </Row>
    </>
  );
}
