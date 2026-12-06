import { AlignEndHorizontal, AlignEndVertical, AlignHorizontalJustifyCenter, AlignStartHorizontal, AlignStartVertical, AlignVerticalJustifyCenter } from "@/components/artifacts/design/claudeIcons";
import type { Align } from "@/lib/artifacts/design/ops";
import type { Commands } from "../commands";
import { ColorField, Row, Section, Slider } from "./fields";

const ALIGN: [Align, typeof AlignStartVertical, string][] = [
  ["left", AlignStartVertical, "alignLeftEdge"],
  ["hcenter", AlignHorizontalJustifyCenter, "alignHCenters"],
  ["right", AlignEndVertical, "alignRightEdge"],
  ["top", AlignStartHorizontal, "alignTop"],
  ["vcenter", AlignVerticalJustifyCenter, "alignVCenters"],
  ["bottom", AlignEndHorizontal, "alignBottom"],
];

/** Several elements of an artboard selected together, as Claude's: they line up with each other,
 *  and what they share (their fill and opacity) is set on all of them at once. */
export function MultiProps({ count, cmd, t }: { count: number; cmd: Commands; t: Record<string, string> }) {
  return (
    <div className="px-3 py-2">
      <p className="pb-2 text-[13px] font-medium text-text-100">{t.nElements.replace("{count}", String(count))}</p>
      <div className="flex justify-between pb-2">
        {ALIGN.map(([a, Icon, key]) => (
          <button key={a} type="button" aria-label={t[key]} data-tooltip={t[key]} onClick={() => void cmd.align(a)} className="flex h-7 w-7 items-center justify-center rounded-[6px] text-text-300 hover:bg-bg-200 hover:text-text-100">
            <Icon className="h-4 w-4" />
          </button>
        ))}
      </div>
      <Section title={t.appearance}>
        <Row label={t.fill}>
          <ColorField value={null} label={t.fill} none={t.mixed} onChange={(c) => cmd.elStyle({ backgroundColor: c })} />
        </Row>
        <Row label={t.opacity}>
          <Slider value={1} label={t.opacity} onChange={(v) => cmd.elStyle({ opacity: v >= 1 ? null : String(v) })} />
        </Row>
      </Section>
    </div>
  );
}
