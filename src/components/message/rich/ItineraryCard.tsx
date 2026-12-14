import { memo, useMemo, useState } from "react";
import { useTranslations } from "@/lib/i18n";
import { parseItinerary } from "@/lib/rich/itinerary";
import { cn } from "@/lib/utils";
import { CodeBlock } from "../markdown";
import { TAB, TAB_OFF, TAB_ON } from "./buttons";
import { Drawing } from "./Drawing";

/** An ```itinerary block: a tab per day and its stops in order, with their times. */
export const ItineraryCard = memo(function ItineraryCard({ source, closed }: { source: string; closed: boolean }) {
  const t = useTranslations().richBlocks;
  const plan = useMemo(() => (closed ? parseItinerary(source) : null), [source, closed]);
  const [at, setAt] = useState(0);
  if (!closed) return <Drawing label={t.drawing} />;
  if (!plan) return <CodeBlock lang="json" content={source} />;
  const { stops } = plan.days[at];
  const timed = stops.some((s) => s.time);
  return (
    <div className="my-3 w-[36rem] max-w-full rounded-[8px] border border-bg-300 bg-bg-0">
      {plan.title && <p className="px-4 pt-3 text-[13px] text-text-400">{plan.title}</p>}
      {plan.days.length > 1 && (
        <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-bg-300 px-3 py-2 custom-scrollbar">
          {plan.days.map((d, i) => (
            <button key={i} type="button" role="tab" aria-selected={i === at} onClick={() => setAt(i)} className={cn(TAB, i === at ? TAB_ON : TAB_OFF)}>
              {d.label}
            </button>
          ))}
        </div>
      )}
      <ol className="px-4 py-3">
        {stops.map((s, i) => {
          const last = i === stops.length - 1;
          return (
            <li key={`${at}-${i}`} className="flex gap-3">
              {timed && <span className="w-14 shrink-0 text-[12px] leading-5 tabular-nums text-text-400">{s.time}</span>}
              <span aria-hidden className="flex w-2 shrink-0 flex-col items-center">
                <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-accent" />
                {!last && <span className="mt-1 w-px flex-1 bg-bg-300" />}
              </span>
              <div className={cn("min-w-0 flex-1", !last && "pb-4")}>
                <p className="text-[14px] font-medium leading-5 text-text-100">{s.name}</p>
                {s.text && <p className="mt-0.5 text-[13px] leading-[19px] text-text-300">{s.text}</p>}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
});
