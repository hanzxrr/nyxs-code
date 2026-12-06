import { AlignEndHorizontal, AlignEndVertical, AlignHorizontalJustifyCenter, AlignStartHorizontal, AlignStartVertical, AlignVerticalJustifyCenter } from "@/components/artifacts/design/claudeIcons";
import type { ElementInfo } from "@/lib/artifacts/design/boardBridge";
import type { Align } from "@/lib/artifacts/design/ops";
import type { Commands } from "../commands";
import { ColorField, NumInput, Row, Section, Slider } from "./fields";

const ALIGN: [Align, typeof AlignStartVertical, string][] = [
  ["left", AlignStartVertical, "alignLeftEdge"],
  ["hcenter", AlignHorizontalJustifyCenter, "alignHCenters"],
  ["right", AlignEndVertical, "alignRightEdge"],
  ["top", AlignStartHorizontal, "alignTop"],
  ["vcenter", AlignVerticalJustifyCenter, "alignVCenters"],
  ["bottom", AlignEndHorizontal, "alignBottom"],
];

/** The value every element shares, or null when they differ ("Mixed"). */
function shared<T>(els: ElementInfo[], read: (el: ElementInfo) => T): T | null {
  const first = read(els[0]);
  return els.every((el) => read(el) === first) ? first : null;
}

const px = (v: string | undefined) => {
  const n = parseFloat(v ?? "");
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
};

/** Several elements of an artboard selected together: they line up with each other, and the
 *  rows they all have show the value they share, or "Mixed", and set it on all of them. */
export function MultiProps({ els, cmd, t }: { els: ElementInfo[]; cmd: Commands; t: Record<string, string> }) {
  const allText = els.every((el) => el.hasText && el.tag !== "img");
  const num = (read: (el: ElementInfo) => number) => {
    const v = shared(els, read);
    return v === null || Number.isNaN(v) ? null : v;
  };
  const w = num((el) => Math.round(el.rect.w));
  const h = num((el) => Math.round(el.rect.h));
  const fill = shared(els, (el) => el.computed.backgroundColor ?? "");
  const opacity = shared(els, (el) => el.computed.opacity ?? "1");
  const radius = num((el) => px(el.computed.borderTopLeftRadius));
  const size = num((el) => px(el.computed.fontSize));
  const color = shared(els, (el) => el.computed.color ?? "");
  return (
    <div className="px-3 py-2" aria-live="polite">
      <p className="pb-2 text-[13px] font-medium text-text-100">{(allText ? t.nTexts : t.nElements).replace("{count}", String(els.length))}</p>
      <div className="flex justify-between pb-2">
        {ALIGN.map(([a, Icon, key]) => (
          <button key={a} type="button" aria-label={t[key]} data-tooltip={t[key]} onClick={() => void cmd.align(a)} className="flex h-7 w-7 items-center justify-center rounded-[6px] text-text-300 hover:bg-bg-200 hover:text-text-100">
            <Icon className="h-4 w-4" />
          </button>
        ))}
      </div>
      <Section title={t.size}>
        <Row label={t.width}>
          <NumInput label={t.width} value={w} placeholder={t.mixed} min={0} max={8000} unit="px" onChange={(v) => cmd.elStyle({ width: `${Math.round(v)}px` })} />
        </Row>
        <Row label={t.height}>
          <NumInput label={t.height} value={h} placeholder={t.mixed} min={0} max={8000} unit="px" onChange={(v) => cmd.elStyle({ height: `${Math.round(v)}px` })} />
        </Row>
      </Section>
      {allText && (
        <Section title={t.text}>
          <Row label={t.fontSize}>
            <NumInput label={t.fontSize} value={size} placeholder={t.mixed} min={1} max={999} unit="px" onChange={(v) => cmd.elStyle({ fontSize: `${v}px` })} />
          </Row>
          <Row label={t.color}>
            <ColorField value={color} label={t.color} none={t.mixed} onChange={(c) => cmd.elStyle({ color: c })} />
          </Row>
        </Section>
      )}
      <Section title={t.appearance}>
        <Row label={t.fill}>
          <ColorField value={fill === "rgba(0, 0, 0, 0)" ? "transparent" : fill} label={t.fill} none={t.mixed} onChange={(c) => cmd.elStyle({ backgroundColor: c })} />
        </Row>
        <Row label={t.opacity}>
          <Slider value={opacity === null ? 1 : Number(opacity)} label={opacity === null ? `${t.opacity} (${t.mixed})` : t.opacity} onChange={(v) => cmd.elStyle({ opacity: v >= 1 ? null : String(v) })} />
        </Row>
        <Row label={t.radius}>
          <NumInput label={t.radius} value={radius} placeholder={t.mixed} min={0} max={4000} unit="px" onChange={(v) => cmd.elStyle({ borderRadius: `${v}px` })} />
        </Row>
      </Section>
    </div>
  );
}
