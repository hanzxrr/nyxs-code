import React, { useState, useRef, useEffect } from "react";
import { ChevronRight } from "@/components/artifacts/design/claudeIconsBasic";
import { SettingSelect } from "@/components/settings/SettingSelect";
import { claudeCodeCompactWindow, COMPACT_WINDOWS } from "@/lib/claudeCodeCompactWindow";
import type { ContextBreakdown, ContextCategory, PlanUsage, PlanLimit } from "@/lib/claudeCode";
import { categoryId, compactWindowOptions, compactWindowUpdate, contextRows, contextSections, formatTokens, pickedCompactWindow, type ContextRow, type SliceColor } from "@/lib/contextPanel";
import { getLanguage, useTranslations, type Translations } from "@/lib/i18n";
import { planLimitLabel, resetLabel } from "@/lib/planLimits";
import { formatUsd } from "@/lib/pricing";
import { useSettings } from "@/lib/useSettings";
import type { SessionUsage } from "./types";

// Label and tooltip for the slices, found by their stable id (the CLI's names are only
// display text). Unknown ids keep their own label.
const CONTEXT_SLICES: Record<string, { label: keyof Translations["chatInput"]; tip?: keyof Translations["chatInput"] }> = {
    "system-prompt": { label: "ctxSystemPrompt", tip: "ctxTipSystemPrompt" },
    "system-tools": { label: "ctxSystemTools", tip: "ctxTipSystemTools" },
    "mcp-tools": { label: "ctxMcpTools", tip: "ctxTipMcpTools" },
    "mcp-instructions": { label: "ctxMcpInstructions", tip: "ctxTipMcpInstructions" },
    "custom-agents": { label: "ctxAgents", tip: "ctxTipAgents" },
    "memory-files": { label: "ctxMemory", tip: "ctxTipMemory" },
    skills: { label: "ctxSkills", tip: "ctxTipSkills" },
    messages: { label: "ctxMessages", tip: "ctxTipMessages" },
    "autocompact-buffer": { label: "ctxBuffer", tip: "ctxTipBuffer" },
    "system-tools-deferred": { label: "ctxSystemToolsDeferred", tip: "ctxTipDeferred" },
    "mcp-tools-deferred": { label: "ctxMcpToolsDeferred", tip: "ctxTipDeferred" },
};

/** Slices whose name in the list above opens what they're made of, below. */
const REVEALS = new Set(["memory-files", "custom-agents", "skills"]);

const sliceStyle = (color: SliceColor): React.CSSProperties => ({ background: `var(--chart-${color})` });

const percent = (fraction: number, digits: number): string =>
    new Intl.NumberFormat(getLanguage(), { style: "percent", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(
        Math.max(0, Math.min(1, fraction)),
    );

/** Keeps the end of a path or tool name visible, where the meaningful part is. */
function shortenMiddle(text: string, max: number): string {
    if (text.length <= max) return text;
    const keep = Math.max(6, Math.floor((max - 1) / 2));
    return `${text.slice(0, keep)}…${text.slice(-(max - keep - 1))}`;
}

/** Asks the context meter to open, e.g. from the plan limit warning's "View usage". */
export const OPEN_CONTEXT_METER_EVENT = "nyxs:open-context-meter";

const PlanLimitRow: React.FC<{ limit: PlanLimit }> = ({ limit }) => {
    const t = useTranslations().chatInput;
    const label = planLimitLabel(limit, t);
    const reset = limit.resetsAt ? resetLabel(limit.kind, limit.resetsAt, t) : "";
    const color = limit.utilization >= 100 ? "bg-red-500" : limit.utilization >= 80 ? "bg-amber-500" : "bg-accent";
    return (
        <div className="px-4 py-1">
            <div className="flex items-baseline gap-2">
                <span className="shrink-0 text-[13px] text-text-300">{label}</span>
                <span className="min-w-0 flex-1 truncate text-right text-[12px] text-text-400">{reset}</span>
                <span className="shrink-0 text-[13px] tabular-nums text-text-100">{percent(limit.utilization / 100, 0)}</span>
            </div>
            <div className="mt-1 h-1 w-full rounded-full bg-[var(--chart-free)] overflow-hidden">
                <div className={`h-full rounded-full ${color}`} style={{ width: `${limit.utilization}%` }} />
            </div>
        </div>
    );
};

/** The context size the chat compacts at. Claude Code takes a new one when it starts, so a chat
 *  with a process of its own changes with its next message. */
const CompactWindowRow: React.FC<{ details: ContextBreakdown; used: number }> = ({ details, used }) => {
    const t = useTranslations().chatInput;
    const { settings, update } = useSettings();
    const picked = pickedCompactWindow(details, claudeCodeCompactWindow(settings));
    if (picked === null) return null;
    return (
        <div className="px-4 pt-1">
            <div className="flex min-h-6 items-center justify-between gap-3">
                <span className="min-w-0 text-[13px] leading-[17px] text-text-100">{t.ctxCompactAt}</span>
                <SettingSelect
                    compact
                    ariaLabel={t.ctxCompactAt}
                    value={String(picked)}
                    options={compactWindowOptions({ windows: COMPACT_WINDOWS, current: picked, used, autoWindow: details.autoWindow, t })}
                    onChange={(id) => {
                        if (id !== String(picked)) void update(compactWindowUpdate(id) as Parameters<typeof update>[0], "user");
                    }}
                />
            </div>
            <p className="mt-0.5 text-[13px] leading-[17px] text-text-300" aria-live="polite">
                {details.windowChanged ? t.ctxCompactNext : t.ctxCompactHint}
            </p>
        </div>
    );
};

/** How full the chat's context is, as a small bar; a click opens what fills it, the size it
 *  compacts at and the plan limits. */
export const ContextMeter: React.FC<{
    used: number;
    total: number;
    loadDetails?: () => Promise<ContextBreakdown | null>;
    loadPlanUsage?: () => Promise<PlanUsage | null>;
    cachedPlanUsage?: () => PlanUsage | null;
    sessionUsage?: SessionUsage | null;
}> = ({ used, total, loadDetails, loadPlanUsage, cachedPlanUsage, sessionUsage }) => {
    const t = useTranslations().chatInput;
    const [open, setOpen] = useState(false);
    const [openSections, setOpenSections] = useState<ReadonlySet<string>>(new Set());
    const [details, setDetails] = useState<ContextBreakdown | null>(null);
    const [plan, setPlan] = useState<{ loading: boolean; value: PlanUsage | null }>({ loading: false, value: null });
    const ref = useRef<HTMLDivElement>(null);
    const panelRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        const handle = (e: MouseEvent) => {
            const target = e.target as Element;
            // The size menu is drawn over the whole window, outside this panel.
            if (ref.current?.contains(target) || target.closest?.("[data-mod-menu][role='menu']")) return;
            setOpen(false);
        };
        document.addEventListener("mousedown", handle);
        return () => document.removeEventListener("mousedown", handle);
    }, [open]);

    // Read again when the chat or the size it compacts at changes; what was there stays meanwhile.
    useEffect(() => {
        if (!open || !loadDetails) return;
        let alive = true;
        loadDetails().then(
            (value) => { if (alive) setDetails(value); },
            () => { if (alive) setDetails(null); },
        );
        return () => { alive = false; };
    }, [open, loadDetails]);

    const toggle = () => {
        if (open) { setOpen(false); return; }
        setOpen(true);
        setDetails(null);
        if (loadPlanUsage) {
            setPlan({ loading: true, value: cachedPlanUsage?.() ?? null });
            loadPlanUsage().then(
                (value) => setPlan({ loading: false, value }),
                () => setPlan((p) => ({ ...p, loading: false })),
            );
        }
    };

    const toggleRef = useRef(toggle);
    useEffect(() => { toggleRef.current = toggle; });
    const openRef = useRef(open);
    useEffect(() => { openRef.current = open; }, [open]);
    useEffect(() => {
        const onOpen = () => { if (!openRef.current) toggleRef.current(); };
        window.addEventListener(OPEN_CONTEXT_METER_EVENT, onOpen);
        return () => window.removeEventListener(OPEN_CONTEXT_METER_EVENT, onOpen);
    }, []);

    // Claude Code's own measurement wins when it is there: it knows the real window size.
    const usedTokens = details?.totalTokens || used;
    const windowTokens = details?.maxTokens || total;
    const fraction = total > 0 ? Math.min(1, used / total) : 0;
    const fill = fraction >= 0.9 ? "bg-red-400" : fraction >= 0.7 ? "bg-yellow-400" : "bg-accent";
    const share = (tokens: number) => (windowTokens > 0 ? tokens / windowTokens : 0);
    const rows = details ? contextRows(details) : { used: [], buffer: [], deferred: [] };
    const sections = details ? contextSections(details) : [];
    const barRows = [...rows.used, ...rows.buffer];
    const freeTokens = Math.max(0, windowTokens - barRows.reduce((n, r) => n + r.category.tokens, 0));
    const note = details?.estimated
        ? t.ctxNoteEstimated
        : sections.some((c) => c.childrenEstimated)
            ? t.ctxNoteChildrenEstimated
            : null;

    const toggleSection = (id: string) =>
        setOpenSections((prev) => {
            const next = new Set(prev);
            if (!next.delete(id)) next.add(id);
            return next;
        });

    const reveal = (id: string) => {
        setOpenSections((prev) => new Set(prev).add(id));
        requestAnimationFrame(() => panelRef.current?.querySelector(`[data-ctx-section="${id}"]`)?.scrollIntoView({ block: "nearest" }));
    };

    const labelOf = (category: ContextCategory): string => {
        const meta = CONTEXT_SLICES[categoryId(category)];
        return meta ? t[meta.label] : category.name;
    };

    const categoryRow = ({ category, color }: ContextRow) => {
        const id = categoryId(category);
        const tip = CONTEXT_SLICES[id]?.tip;
        const reveals = REVEALS.has(id) && sections.includes(category);
        const deferred = category.kind === "deferred";
        return (
            <div key={id} className="flex min-h-6 items-center gap-3 px-4 text-[13px] tracking-[-0.01em]">
                <span className="flex w-3 shrink-0 justify-center" aria-hidden="true">
                    <span className="size-2.5 rounded-[2px]" style={sliceStyle(color)} />
                </span>
                <span className="flex min-w-0 flex-1">
                    {reveals ? (
                        <button
                            type="button"
                            onClick={() => reveal(id)}
                            data-tooltip={tip && t[tip]}
                            className="truncate text-left text-text-300 underline decoration-dotted underline-offset-2 hover:decoration-solid"
                        >
                            {labelOf(category)}
                        </button>
                    ) : (
                        <span className="truncate text-text-300" data-tooltip={tip && t[tip]}>{labelOf(category)}</span>
                    )}
                </span>
                <span className="-ml-1 shrink-0 tabular-nums text-text-300">{formatTokens(category.tokens)}</span>
                <span className={`min-w-11 shrink-0 whitespace-nowrap text-right tabular-nums ${deferred ? "text-text-300" : "text-text-100"}`}>
                    {deferred ? "—" : percent(share(category.tokens), 1)}
                </span>
            </div>
        );
    };

    const section = (category: ContextCategory) => {
        const id = categoryId(category);
        const children = category.children ?? [];
        const isOpen = openSections.has(id);
        return (
            <div key={id} data-ctx-section={id}>
                <button
                    type="button"
                    onClick={() => toggleSection(id)}
                    aria-expanded={isOpen}
                    className="flex min-h-6 w-full items-center gap-3 px-4 text-left text-[13px] transition-colors hover:bg-text-100/5"
                >
                    <span className="flex w-3 shrink-0 justify-center text-text-300">
                        <ChevronRight className={`size-3 transition-transform ${isOpen ? "rotate-90" : ""}`} />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-text-300">{labelOf(category)}</span>
                    <span className="min-w-11 shrink-0 text-right tabular-nums text-text-300">{children.length}</span>
                </button>
                {isOpen && (
                    <div className="max-h-60 overflow-y-auto overscroll-contain custom-scrollbar">
                        {children.map((child, i) => (
                            <div key={`${child.id ?? child.name}-${i}`} className="flex min-h-5 items-center gap-3 px-4 text-[13px]">
                                <span className="w-3 shrink-0" />
                                <span className="min-w-0 flex-1 truncate text-text-300">{shortenMiddle(child.name, 40)}</span>
                                <span className="shrink-0 tabular-nums text-text-300">{formatTokens(child.tokens)}</span>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        );
    };

    const usageRow = (label: string, value: string) => (
        <div className="flex min-h-6 items-center gap-3 px-4 text-[13px]">
            <span className="min-w-0 flex-1 truncate text-text-300">{label}</span>
            <span className="shrink-0 tabular-nums text-text-100">{value}</span>
        </div>
    );

    return (
        <div className="relative flex items-center" ref={ref}>
            <button
                type="button"
                onClick={toggle}
                aria-label={t.contextWindow}
                aria-expanded={open}
                className={`group inline-flex h-6 w-8 items-center justify-center rounded-[6px] transition-colors ${open ? "bg-text-100/10" : "hover:bg-text-100/10"}`}
            >
                <span className="block h-2.5 w-6 rounded-full bg-text-100/10 p-0.5">
                    <span className={`block h-1.5 min-w-1.5 rounded-full transition-[width] duration-500 ${fill}`} style={{ width: `${Math.round(fraction * 100)}%` }} data-context-fill />
                </span>
                {!open && (
                    <span className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-1 hidden -translate-x-1/2 whitespace-nowrap px-2 py-[3px] text-[13px] leading-4 shadow-xl app-tooltip group-hover:block group-focus-visible:block">
                        {t.ctxTitle} {formatTokens(used)} / {formatTokens(total)} ({Math.round(fraction * 100)}%)
                    </span>
                )}
            </button>
            {open && (
                <div
                    ref={panelRef}
                    data-mod-menu
                    data-composer-menu
                    role="dialog"
                    aria-label={t.ctxTitle}
                    className="absolute bottom-full right-0 mb-2 w-[22.5rem] max-h-[min(46rem,calc(100vh-8rem))] overflow-y-auto custom-scrollbar rounded-[8px] border border-bg-300 bg-bg-100 py-2 shadow-2xl z-50"
                >
                    <p className="px-4 text-[14px] leading-5 text-text-100">{t.ctxTitle}</p>
                    <div className="px-4 pt-3">
                        <div className="flex items-baseline justify-between gap-3">
                            <span className="text-[14px] leading-5 tabular-nums text-text-100">{t.ctxUsed.replace("{pct}", percent(share(usedTokens), 0))}</span>
                            <span className="text-[13px] tabular-nums text-text-300">{formatTokens(usedTokens)} / {formatTokens(windowTokens)}</span>
                        </div>
                        <div className="mt-1 flex h-1 w-full gap-px overflow-hidden rounded-full bg-[var(--chart-free)]">
                            {barRows.length > 0 ? (
                                barRows.map(({ category, color }) => (
                                    <div key={categoryId(category)} className="h-full min-w-[3px] shrink-0 rounded-[2px]" style={{ width: `${share(category.tokens) * 100}%`, ...sliceStyle(color) }} />
                                ))
                            ) : (
                                <div className="h-full rounded-full bg-accent" style={{ width: `${share(usedTokens) * 100}%` }} />
                            )}
                        </div>
                    </div>
                    {details && <CompactWindowRow details={details} used={usedTokens} />}
                    {barRows.length > 0 && (
                        <div className="flex flex-col gap-1.5 pt-1.5">
                            <div>
                                {rows.used.map(categoryRow)}
                                <div className="mt-6">
                                    {rows.buffer.map(categoryRow)}
                                    <div className="flex min-h-6 items-center gap-3 px-4 text-[13px] tracking-[-0.01em]">
                                        <span className="flex w-3 shrink-0 justify-center" aria-hidden="true">
                                            <span className="size-2.5 rounded-[2px]" style={sliceStyle("free")} />
                                        </span>
                                        <span className="min-w-0 flex-1 truncate text-text-300">{t.ctxFree}</span>
                                        <span className="shrink-0 tabular-nums text-text-300">{formatTokens(freeTokens)}</span>
                                        <span className="min-w-11 shrink-0 whitespace-nowrap text-right tabular-nums text-text-100">{percent(share(freeTokens), 1)}</span>
                                    </div>
                                </div>
                            </div>
                            {rows.deferred.length > 0 && <div>{rows.deferred.map(categoryRow)}</div>}
                            {sections.length > 0 && <div>{sections.map(section)}</div>}
                            {note && <p className="px-4 text-[12px] leading-4 text-text-400">{note}</p>}
                        </div>
                    )}
                    {sessionUsage && sessionUsage.inputTokens > 0 && (
                        <div className="mt-2 border-t border-bg-300 pt-2">
                            <p className="px-4 pb-0.5 text-[13px] text-text-100">{t.sessionUsage}</p>
                            {usageRow(t.sessionCost, sessionUsage.costUsd > 0 ? formatUsd(sessionUsage.costUsd) : "—")}
                            {usageRow(
                                t.cacheHitRate,
                                `${percent(sessionUsage.readTokens / sessionUsage.inputTokens, 0)} · ${formatTokens(sessionUsage.readTokens)} / ${formatTokens(sessionUsage.inputTokens)}`,
                            )}
                        </div>
                    )}
                    <div className="mt-2 border-t border-bg-300 pt-2">
                        <p className="px-4 pb-0.5 text-[13px] text-text-100">{t.planUsageLimits}</p>
                        {!loadPlanUsage ? (
                            <p className="px-4 py-1 text-[13px] text-text-400">{t.planUsageNotReported}</p>
                        ) : plan.value && plan.value.limits.length > 0 ? (
                            plan.value.limits.map((l) => <PlanLimitRow key={`${l.kind}-${l.model ?? ""}`} limit={l} />)
                        ) : (
                            <p className="px-4 py-1 text-[13px] text-text-400">{plan.loading ? t.usageLoading : t.planUsageUnavailable}</p>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};
