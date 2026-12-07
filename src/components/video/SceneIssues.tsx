import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, ChevronDown, ChevronUp, Copy, FileCode2, Film, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranslations } from "@/lib/i18n";
import { askNyxsAboutVideo, selectionOf, type VideoSelection } from "@/lib/video/editorSelection";
import { getPlayhead, timelineActions, useTimelineStore } from "@/lib/video/timelineStore";
import type { SceneIssue } from "@/lib/video/videoControl";
import { AskNyxsBox } from "./timeline/AskNyxsBox";
import { formatTimecode } from "./timecode";

/**
 * Scenes that couldn't run and builds that didn't go through, as one quiet note in the transport:
 * the video keeps playing with the last good version, so this is a status, not an error screen.
 * It opens the details, and from there the agent can be asked to fix it.
 */
export function SceneIssues({ issues }: { issues: SceneIssue[] }) {
  const t = useTranslations().videoPanel;
  const timeline = useTimelineStore((s) => s.timeline);
  const comp = useTimelineStore((s) => s.timeline?.compositions.find((c) => c.id === s.compositionId) ?? null);
  const slug = useTimelineStore((s) => s.project?.slug ?? "");
  const inPoint = useTimelineStore((s) => s.inPoint);
  const outPoint = useTimelineStore((s) => s.outPoint);
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [copied, setCopied] = useState<string | null>(null);
  const [ask, setAsk] = useState<{ x: number; y: number; selection: VideoSelection; initialText: string } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const copyTimer = useRef<number | null>(null);

  useEffect(() => () => { if (copyTimer.current) window.clearTimeout(copyTimer.current); }, []);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !ask) setOpen(false);
    };
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", key);
    };
  }, [ask, open]);

  if (!issues.length) return null;

  const builds = issues.filter((i) => i.kind === "build").length;
  const count = issues.length;
  const withCount = (one: string, many: string) => (count === 1 ? one : many.replace("{count}", String(count)));
  const chip = builds === count
    ? withCount(t.sceneIssueBuildChip, t.sceneIssueBuildChipMany)
    : withCount(t.sceneIssueChip, t.sceneIssueChipMany);
  const title = builds === count ? t.sceneIssueBuildTitle : count === 1 ? t.sceneIssueTitle : t.sceneIssueTitleMany;

  const toggleStack = (id: string) => {
    setExpanded((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const copy = (issue: SceneIssue) => {
    const where = issue.kind === "scene" ? `scenes/${issue.file ?? issue.clipId}#${issue.exportName ?? "?"}` : issue.file ?? t.sceneIssueProject;
    const text = `${where}\n${issue.message}${issue.stack ? `\n\n${issue.stack}` : ""}`;
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(issue.id);
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(null), 1500);
    }, () => undefined);
  };

  const askFix = (issue: SceneIssue, el: HTMLElement) => {
    if (!timeline || !comp || !slug) return;
    const selection = selectionOf(timeline, comp, {
      slug,
      clipIds: issue.clipId ? [issue.clipId] : [],
      playhead: getPlayhead(),
      inPoint,
      outPoint,
    });
    const rect = el.getBoundingClientRect();
    setAsk({
      x: Math.max(8, rect.left),
      y: Math.max(8, rect.top - 240),
      selection,
      initialText: t.sceneIssueAskText
        .replace("{file}", issue.file ?? issue.exportName ?? issue.clipId ?? "")
        .replace("{error}", issue.message.split("\n")[0]),
    });
    setOpen(false);
  };

  return (
    <div ref={boxRef} className="relative flex shrink-0 items-center">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={chip}
        className="flex h-[22px] items-center gap-1 rounded-[6px] border border-warning/35 bg-warning/10 px-1.5 text-[11px] font-medium text-warning hover:bg-warning/15"
      >
        <AlertTriangle className="h-3 w-3" aria-hidden />
        <span className="whitespace-nowrap">{chip}</span>
        {open ? <ChevronDown className="h-3 w-3 opacity-70" aria-hidden /> : <ChevronUp className="h-3 w-3 opacity-70" aria-hidden />}
      </button>

      {open && (
        <div role="dialog" aria-label={title} className="absolute bottom-full left-0 z-30 mb-1.5 w-[380px] rounded-[8px] border border-bg-300 bg-bg-100 p-2.5 shadow-2xl">
          <div className="flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warning" aria-hidden />
            <span className="truncate text-[12.5px] font-medium text-text-100">{title}</span>
            <span className="ml-auto" />
            <button type="button" onClick={() => setOpen(false)} aria-label={t.dismiss} className="flex h-6 w-6 items-center justify-center rounded-[6px] text-text-400 hover:bg-bg-200 hover:text-text-100">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-1 max-h-[300px] space-y-3 overflow-auto custom-scrollbar">
            {issues.map((issue) => {
              const scene = issue.kind === "scene";
              const clip = scene && comp ? comp.tracks.flatMap((track) => track.clips).find((c) => c.id === issue.clipId) : undefined;
              const label = scene ? clip?.name ?? issue.exportName ?? issue.file ?? issue.clipId ?? "" : issue.file ?? t.sceneIssueProject;
              const when = clip && comp ? `${formatTimecode(clip.from, comp.fps)} – ${formatTimecode(clip.from + clip.durationInFrames, comp.fps)}` : null;
              const isOpen = expanded.has(issue.id);
              return (
                <div key={issue.id}>
                  {scene ? (
                    <button
                      type="button"
                      disabled={!issue.clipId}
                      onClick={() => issue.clipId && timelineActions.select([issue.clipId])}
                      className="flex min-w-0 max-w-full items-center gap-1.5 rounded-[6px] px-1 py-0.5 text-left text-[12px] text-text-200 hover:bg-bg-200 disabled:pointer-events-none"
                    >
                      <Film className="h-3 w-3 shrink-0 text-text-400" aria-hidden />
                      <span className="truncate">{label}</span>
                      {when && <span className="shrink-0 text-[11.5px] text-text-400">· {when}</span>}
                    </button>
                  ) : (
                    <p className="flex min-w-0 items-center gap-1.5 px-1 text-[12px] text-text-200">
                      <FileCode2 className="h-3 w-3 shrink-0 text-text-400" aria-hidden />
                      <span className="truncate">{label}</span>
                    </p>
                  )}

                  <p className="mt-1.5 max-h-16 overflow-auto whitespace-pre-wrap break-words rounded-[6px] border border-bg-300 bg-bg-0 p-2 font-mono text-[11.5px] leading-snug text-text-200 custom-scrollbar">{issue.message}</p>

                  {issue.stack && (
                    <button type="button" onClick={() => toggleStack(issue.id)} className="mt-1.5 flex items-center gap-1 rounded-[6px] px-1 py-0.5 text-[11.5px] text-text-400 hover:text-text-100">
                      {isOpen ? <ChevronUp className="h-3 w-3" aria-hidden /> : <ChevronDown className="h-3 w-3" aria-hidden />}
                      {isOpen ? t.sceneIssueHideStack : t.sceneIssueShowStack}
                    </button>
                  )}
                  {issue.stack && isOpen && (
                    <pre className="mt-1 max-h-[88px] overflow-auto whitespace-pre-wrap rounded-[6px] bg-bg-0 p-2 font-mono text-[10.5px] leading-snug text-text-400 custom-scrollbar">{issue.stack}</pre>
                  )}

                  <div className="mt-1.5 flex items-center gap-1.5">
                    <Button variant="ghost" className="h-7 gap-1 px-2 text-[11.5px]" onClick={() => copy(issue)}>
                      {copied === issue.id ? <Check className="h-3 w-3" aria-hidden /> : <Copy className="h-3 w-3" aria-hidden />}
                      {copied === issue.id ? t.sceneIssueCopied : t.sceneIssueCopy}
                    </Button>
                    <Button variant="primary" className="ml-auto h-7 gap-1 px-2.5 text-[11.5px]" onClick={(e) => askFix(issue, e.currentTarget)}>
                      <Sparkles className="h-3 w-3" aria-hidden />
                      {t.sceneIssueAsk}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {ask && (
        <AskNyxsBox
          x={ask.x}
          y={ask.y}
          selection={ask.selection}
          initialText={ask.initialText}
          onSend={(text) => askNyxsAboutVideo({ text, selection: ask.selection })}
          onClose={() => setAsk(null)}
        />
      )}
    </div>
  );
}
