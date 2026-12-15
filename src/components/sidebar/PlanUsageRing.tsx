import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { onClaudePlanUsage, type PlanLimit, type PlanUsage } from "@/lib/claudeCode";
import { getLanguage, useTranslations } from "@/lib/i18n";
import { planLimitLabel, resetLabel } from "@/lib/planLimits";
import { cn } from "@/lib/utils";

/** Asks the sidebar's plan usage to open, e.g. from the plan limit warning's "View usage". */
export const OPEN_PLAN_USAGE_EVENT = "nyxs:open-plan-usage";

const percent = (value: number): string =>
  new Intl.NumberFormat(getLanguage(), { style: "percent", maximumFractionDigits: 0 }).format(Math.max(0, Math.min(100, value)) / 100);

const tone = (used: number) => (used >= 100 ? "danger" : used >= 80 ? "warn" : "ok");

function LimitRow({ limit }: { limit: PlanLimit }) {
  const t = useTranslations().chatInput;
  const reset = limit.resetsAt ? resetLabel(limit.kind, limit.resetsAt, t) : "";
  const fill = { danger: "bg-red-500", warn: "bg-amber-500", ok: "bg-accent" }[tone(limit.utilization)];
  return (
    <div className="px-4 py-1">
      <div className="flex items-baseline gap-2">
        <span className="shrink-0 text-[13px] text-text-300">{planLimitLabel(limit, t)}</span>
        <span className="min-w-0 flex-1 truncate text-right text-[12px] text-text-400">{reset}</span>
        <span className="shrink-0 text-[13px] tabular-nums text-text-100">{percent(limit.utilization)}</span>
      </div>
      <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-[var(--chart-free)]">
        <div className={`h-full rounded-full ${fill}`} style={{ width: `${limit.utilization}%` }} />
      </div>
    </div>
  );
}

/**
 * The plan's usage next to the account in the sidebar: a ring filled as far as the most used
 * limit, which opens every limit with when it resets. Shown only while the model in use belongs
 * to a plan that reports its limits (Claude Code, Codex, Grok, Antigravity).
 */
export function PlanUsageRing({
  load,
  cached,
  onPlan,
}: {
  load: (force?: boolean) => Promise<PlanUsage | null>;
  cached: () => PlanUsage | null;
  /** The plan's name once known, for the account row ("Max", "Pro"). */
  onPlan?: (name: string | null) => void;
}) {
  const t = useTranslations().chatInput;
  const [usage, setUsage] = useState<PlanUsage | null>(cached);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // A new source (another CLI's model) starts from its own last reading, from the render that
  // brings it rather than an effect after it.
  const [source, setSource] = useState(() => cached);
  if (source !== cached) {
    setSource(() => cached);
    setUsage(cached());
  }
  useEffect(() => {
    let alive = true;
    void load().then((value) => { if (alive && value) setUsage(value); }, () => {});
    return () => { alive = false; };
  }, [load, cached]);

  // Claude Code reports its limits during turns; the source's cache has them then.
  useEffect(() => onClaudePlanUsage(() => setUsage(cached())), [cached]);

  useEffect(() => onPlan?.(usage?.subscription ?? null), [usage?.subscription, onPlan]);

  const show = () => {
    setOpen(true);
    setLoading(true);
    load().then(
      (value) => { if (value) setUsage(value); },
      () => {},
    ).finally(() => setLoading(false));
  };

  const showRef = useRef(show);
  useEffect(() => { showRef.current = show; });
  useEffect(() => {
    const onOpen = () => showRef.current();
    window.addEventListener(OPEN_PLAN_USAGE_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_PLAN_USAGE_EVENT, onOpen);
  }, []);

  // Opens leftwards from the ring, as far as the sidebar's edge: in a narrow sidebar that cut its
  // start off, so then it starts at the edge (where the account menu does) and goes right instead.
  const popRef = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(0);
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const ring = ref.current?.getBoundingClientRect();
      const pop = popRef.current;
      if (!ring || !pop) return;
      const edge = (ref.current?.closest("aside")?.getBoundingClientRect().left ?? 0) + 8;
      setShift(Math.max(0, edge - (ring.right - pop.offsetWidth)));
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const limits = usage?.limits ?? [];
  const top = limits.reduce((max, l) => Math.max(max, l.utilization), 0);
  const stroke = { danger: "stroke-red-500", warn: "stroke-amber-500", ok: "stroke-accent" }[tone(top)];
  // r = 6 in a 16 box: the arc's length is its circumference.
  const circumference = 2 * Math.PI * 6;

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        onClick={() => (open ? setOpen(false) : show())}
        aria-label={t.planUsageLimits}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-tooltip={open || limits.length === 0 ? undefined : `${t.planUsageLimits} · ${percent(top)}`}
        className={cn("flex size-7 items-center justify-center rounded-[5px] transition-colors", open ? "bg-bg-200" : "hover:bg-bg-200")}
      >
        <svg viewBox="0 0 16 16" className="size-4 -rotate-90" aria-hidden>
          <circle cx="8" cy="8" r="6" fill="none" strokeWidth="2" className="stroke-text-100/15" />
          {top > 0 && (
            <circle
              cx="8"
              cy="8"
              r="6"
              fill="none"
              strokeWidth="2"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={circumference * (1 - Math.min(100, top) / 100)}
              className={cn("transition-[stroke-dashoffset] duration-500", stroke)}
            />
          )}
        </svg>
      </button>
      {open && (
        <div
          ref={popRef}
          data-mod-menu
          role="dialog"
          aria-label={t.planUsageLimits}
          style={{ right: -shift }}
          className="absolute bottom-full z-[70] mb-2 w-72 rounded-[8px] border border-bg-300 bg-bg-100 py-2 shadow-2xl"
        >
          <p className="px-4 pb-0.5 text-[13px] text-text-100">{t.planUsageLimits}</p>
          {limits.length > 0 ? (
            limits.map((l) => <LimitRow key={`${l.kind}-${l.model ?? ""}`} limit={l} />)
          ) : (
            <p className="px-4 py-1 text-[13px] text-text-400">{loading ? t.usageLoading : t.planUsageUnavailable}</p>
          )}
        </div>
      )}
    </div>
  );
}
