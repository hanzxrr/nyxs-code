import { memo, useMemo, type CSSProperties } from "react";
import { ClaudeIcon } from "@/components/ui/ClaudeIcon";
import { useTranslations } from "@/lib/i18n";
import { parseComparison, type CompareValue } from "@/lib/rich/compare";
import { cn } from "@/lib/utils";
import { CodeBlock } from "../markdown";
import { CardSkeleton } from "./CardSkeleton";

function Value({ value }: { value: CompareValue }) {
  const t = useTranslations().richBlocks;
  if (value === null) return <span className="text-text-500">–</span>;
  if (typeof value === "string") return <>{value}</>;
  return (
    <span className="inline-flex h-5 items-center">
      <ClaudeIcon name={value ? "Check" : "X"} className={cn("h-4 w-4", value ? "text-success" : "text-danger")} />
      <span className="sr-only">{value ? t.yes : t.no}</span>
    </span>
  );
}

/** A ```compare block: two to four options side by side, point by point, with the one the agent
 *  recommends marked. In a narrow chat each point's name goes over its values. */
export const CompareCard = memo(function CompareCard({ source, closed }: { source: string; closed: boolean }) {
  const t = useTranslations().richBlocks;
  const data = useMemo(() => (closed ? parseComparison(source) : null), [source, closed]);
  if (!closed) return <CardSkeleton kind="compare" label={t.drawing} />;
  if (!data) return <CodeBlock lang="json" content={source} />;
  const { items, rows, pick, title } = data;
  const cell = (i: number) => cn("min-w-0 break-words px-3.5", i === pick && "@min-[34rem]:bg-accent/10");

  return (
    <div className="@container my-3 w-full overflow-hidden rounded-[8px] border border-bg-300 bg-bg-100">
      {title && <p className="border-b border-bg-300 px-3.5 py-2 text-[13px] text-text-400">{title}</p>}
      <div
        role="table"
        aria-label={title ?? items.map((it) => it.name).join(", ")}
        style={{ "--items": items.length } as CSSProperties}
        className="grid grid-cols-[repeat(var(--items),minmax(0,1fr))] text-[14px] leading-5 text-text-200 @min-[34rem]:grid-cols-[minmax(7rem,0.8fr)_repeat(var(--items),minmax(0,1fr))]"
      >
        <div role="row" className="contents">
          <span role="cell" className="hidden @min-[34rem]:block" />
          {items.map((it, i) => (
            <div key={i} role="columnheader" className={cn(cell(i), "pb-3 pt-3.5")}>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-[15px] font-medium text-text-100">{it.name}</span>
                {i === pick && <span className="rounded-[4px] bg-accent/20 px-1.5 text-[11px] leading-[18px] text-accent">{t.recommended}</span>}
              </div>
              {it.note && <div className="mt-0.5 text-[13px] text-text-400">{it.note}</div>}
            </div>
          ))}
        </div>
        {rows.map((r, k) => {
          const last = k === rows.length - 1;
          return (
            <div key={k} role="row" className="contents">
              <div
                role="rowheader"
                className="col-span-full border-t border-bg-200 px-3.5 pt-2.5 text-[13px] text-text-400 @min-[34rem]:col-span-1 @min-[34rem]:py-2.5"
              >
                {r.label}
              </div>
              {r.values.map((v, i) => (
                <div key={i} role="cell" className={cn(cell(i), "pb-2.5 pt-1 @min-[34rem]:border-t @min-[34rem]:border-bg-200 @min-[34rem]:pt-2.5", last && "pb-3.5")}>
                  <Value value={v} />
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
});
