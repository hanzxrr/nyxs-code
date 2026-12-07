import { useEffect, useState } from "react";
import { accountKey } from "@/lib/accountScope";
import { useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { subscribeInspectorFocus } from "@/lib/video/inspectorFocus";
import { useTimelineStore } from "@/lib/video/timelineStore";
import { Inspector } from "./Inspector";
import { TranscriptPanel } from "./TranscriptPanel";

type Tab = "properties" | "transcript";

/** The tab last shown, saved per account like the editor's layout, so reopening finds it again. */
const TAB_KEY = "nyxs.video.inspectorTab";

function loadTab(): Tab {
  try {
    return localStorage.getItem(accountKey(TAB_KEY)) === "transcript" ? "transcript" : "properties";
  } catch {
    return "properties";
  }
}

function saveTab(tab: Tab) {
  try { localStorage.setItem(accountKey(TAB_KEY), tab); } catch { /* storage unavailable */ }
}

/** The editor's right column: the inspector, and the transcript to edit the video as text. */
export function InspectorColumn({ workspace, slug }: { workspace: string; slug: string }) {
  const t = useTranslations().videoPanel;
  const [tab, setTabState] = useState<Tab>(loadTab);
  const setTab = (next: Tab) => {
    setTabState(next);
    saveTab(next);
  };
  // A jump from the clip menu or the agent lands on the Properties tab, where the rows are.
  useEffect(
    () =>
      subscribeInspectorFocus(() => {
        setTabState("properties");
        saveTab("properties");
      }),
    [],
  );
  const comp = useTimelineStore((s) => s.timeline?.compositions.find((c) => c.id === s.compositionId) ?? null);
  const tabs: [Tab, string][] = [
    ["properties", t.inspectorTabProperties],
    ["transcript", t.inspectorTabTranscript],
  ];
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div role="tablist" aria-label={t.inspector} className="flex h-9 shrink-0 items-center gap-0.5 px-2">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={cn(
              "flex h-6 items-center rounded-[6px] px-2 text-[12px] font-medium transition-colors",
              tab === id ? "bg-bg-200 text-text-100" : "text-text-400 hover:text-text-200",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1">
        {tab === "properties" ? <Inspector workspace={workspace} slug={slug} /> : comp && <TranscriptPanel workspace={workspace} slug={slug} comp={comp} />}
      </div>
    </div>
  );
}
