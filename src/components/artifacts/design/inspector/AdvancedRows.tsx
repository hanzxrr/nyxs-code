import { ADVANCED_PROPS, camel, kebab, parseInline, transform2D, transformCss, type Transform2D } from "@/lib/artifacts/design/cssProps";
import type { ElementInfo } from "@/lib/artifacts/design/boardBridge";
import type { Commands } from "../commands";
import { NumInput, Row, TextInput } from "./fields";

type Style = (s: Record<string, string | null>) => void;

// Attributes the editor or other rows own.
const HIDDEN_ATTRS = new Set(["id", "style", "data-dc-tpl", "data-locked"]);

/** The rest of the Advanced section: the properties it always lists (cursor, pointer-events,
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

/** The Transform row: move X/Y, rotate and scale X/Y of the element's 2D transform, its five
 *  fields wrapping in one row; a transform that isn't only those (a skew, 3D) is edited as text. */
export function TransformRows({ c, inline, style, t }: { c: Record<string, string>; inline: string; style: Style; t: Record<string, string> }) {
  const tr = transform2D(c.transform);
  const reset = { onReset: () => style({ transform: null }), resetLabel: t.removeTransform };
  if (!tr) {
    const written = parseInline(inline).find(([p]) => p === "transform")?.[1] ?? c.transform;
    return (
      <Row label={t.transform} {...reset}>
        <TextInput label={t.transform} value={written} mono onCommit={(v) => style({ transform: v.trim() || null })} />
      </Row>
    );
  }
  // An identity keeps a no-op translate, so the row stays once added.
  const set = (patch: Partial<Transform2D>) => style({ transform: transformCss({ ...tr, ...patch }) ?? "translate(0px, 0px)" });
  return (
    <Row label={t.transform} {...reset}>
      <div className="grid min-w-0 flex-1 grid-cols-3 gap-1.5">
        <NumInput label={t.moveX} prefix="X" value={tr.x} unit="px" onChange={(v) => set({ x: v })} />
        <NumInput label={t.moveY} prefix="Y" value={tr.y} unit="px" onChange={(v) => set({ y: v })} />
        <NumInput label={t.rotation} prefix="∠" value={tr.rotate} min={-360} max={360} unit="°" onChange={(v) => set({ rotate: v })} />
        <NumInput label={t.scaleX} prefix="⤢x" value={tr.scaleX} step={0.01} onChange={(v) => set({ scaleX: v })} />
        <NumInput label={t.scaleY} prefix="⤢y" value={tr.scaleY} step={0.01} onChange={(v) => set({ scaleY: v })} />
      </div>
    </Row>
  );
}

/** Filter or Backdrop filter as written (anything past a single blur, which has its own row). */
export function FilterRow({ prop, label, removeLabel, c, style }: { prop: "filter" | "backdropFilter"; label: string; removeLabel: string; c: Record<string, string>; style: Style }) {
  const v = c[prop] && c[prop] !== "none" ? c[prop] : "";
  const clear: Record<string, null> = prop === "backdropFilter" ? { backdropFilter: null, WebkitBackdropFilter: null } : { filter: null };
  return (
    <Row label={label} onReset={() => style(clear)} resetLabel={removeLabel} css={{ decl: [[kebab(prop), v]], set: (nv) => style({ [prop]: nv }), unset: () => style(clear) }}>
      <TextInput
        label={label}
        value={v}
        mono
        onCommit={(nv) => {
          const x = nv.trim();
          style(prop === "backdropFilter" ? { backdropFilter: x || null, WebkitBackdropFilter: x || null } : { filter: x || null });
        }}
      />
    </Row>
  );
}
