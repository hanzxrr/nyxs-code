import { useState } from "react";
import { parseShadows, shadowsCss, shadowSummary, type Shadow } from "@/lib/artifacts/design/shadows";
import { cn } from "@/lib/utils";
import { CascadeMenu, type MenuAnchor } from "../../CascadeMenu";
import { ColorField, INPUT, NumInput, Row } from "./fields";

type Style = (s: Record<string, string | null>) => void;

/** An element's shadows, as Claude's Effects rows: one row per shadow (drop, inner or text), each
 *  a chip with its color and "x, y · blur" that opens its offsets, blur, spread and color. */
export function ShadowRows({ box, text, style, t }: { box: string; text: string; style: Style; t: Record<string, string> }) {
  const boxes = parseShadows(box);
  const texts = parseShadows(text);
  const setBox = (list: Shadow[]) => style({ boxShadow: shadowsCss(list) });
  const setText = (list: Shadow[]) => style({ textShadow: shadowsCss(list, true) });
  return (
    <>
      {boxes.map((s, i) => (
        <ShadowRow
          key={`b${i}`}
          shadow={s}
          label={s.inset ? t.innerShadow : t.dropShadow}
          removeLabel={s.inset ? t.removeInnerShadow : t.removeDropShadow}
          spread
          onChange={(n) => setBox(boxes.map((x, j) => (j === i ? n : x)))}
          onRemove={() => setBox(boxes.filter((_, j) => j !== i))}
          t={t}
        />
      ))}
      {texts.map((s, i) => (
        <ShadowRow
          key={`t${i}`}
          shadow={s}
          label={t.textShadow}
          removeLabel={t.removeTextShadow}
          onChange={(n) => setText(texts.map((x, j) => (j === i ? n : x)))}
          onRemove={() => setText(texts.filter((_, j) => j !== i))}
          t={t}
        />
      ))}
    </>
  );
}

function ShadowRow({ shadow, label, removeLabel, spread, onChange, onRemove, t }: { shadow: Shadow; label: string; removeLabel: string; spread?: boolean; onChange: (s: Shadow) => void; onRemove: () => void; t: Record<string, string> }) {
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  const set = (patch: Partial<Shadow>) => onChange({ ...shadow, ...patch });
  return (
    <Row label={label} onReset={onRemove} resetLabel={removeLabel}>
      <button
        type="button"
        data-menu-trigger
        aria-label={`${label}: ${shadowSummary(shadow)}`}
        aria-expanded={!!menu}
        onClick={(e) => setMenu(menu ? null : { rect: e.currentTarget.getBoundingClientRect(), align: "start" })}
        className={cn(INPUT, "flex items-center gap-1.5 text-left")}
      >
        <span className="h-3.5 w-3.5 shrink-0 rounded-[3px] ring-1 ring-black/15" style={{ background: shadow.color }} />
        <span className="truncate tabular-nums">{shadowSummary(shadow)}</span>
      </button>
      {menu && (
        <CascadeMenu anchor={menu} width={320} onClose={() => setMenu(null)} label={label}>
          <div className="flex flex-col gap-1 p-1.5">
            <Row label={t.offset}>
              <NumInput label={t.horizontalOffset} prefix="X" value={shadow.x} min={-64} max={64} unit="px" onChange={(v) => set({ x: v })} />
              <NumInput label={t.verticalOffset} prefix="Y" value={shadow.y} min={-64} max={64} unit="px" onChange={(v) => set({ y: v })} />
            </Row>
            <Row label={t.blur}>
              <NumInput label={t.blur} value={shadow.blur} min={0} max={64} unit="px" onChange={(v) => set({ blur: v })} />
            </Row>
            {spread && (
              <Row label={t.spread}>
                <NumInput label={t.spread} value={shadow.spread} min={-32} max={32} unit="px" onChange={(v) => set({ spread: v })} />
              </Row>
            )}
            <Row label={t.color}>
              <ColorField value={shadow.color} label={t.color} onChange={(c) => set({ color: c })} />
            </Row>
          </div>
        </CascadeMenu>
      )}
    </Row>
  );
}
