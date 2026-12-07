import { useState, type ReactNode } from "react";
import { AudioLines, Blend, Folder, Move } from "lucide-react";
import { useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { MediaBin } from "../MediaBin";
import { MotionPanel } from "./MotionPanel";
import { SoundsPanel } from "./SoundsPanel";
import { TransitionsPanel } from "./TransitionsPanel";

type Tab = "media" | "sounds" | "motion" | "transitions";

/** The editor's left column: the project's media and the ready-made libraries, one tab each. */
export function LibraryPanel({ workspace, slug }: { workspace: string; slug: string }) {
  const tv = useTranslations().videoPanel;
  const tl = useTranslations().videoLibrary;
  const [tab, setTab] = useState<Tab>("media");
  const tabs: { id: Tab; label: string; icon: ReactNode }[] = [
    { id: "media", label: tv.media, icon: <Folder className="h-[15px] w-[15px]" /> },
    { id: "sounds", label: tl.sounds, icon: <AudioLines className="h-[15px] w-[15px]" /> },
    { id: "motion", label: tl.motion, icon: <Move className="h-[15px] w-[15px]" /> },
    { id: "transitions", label: tl.transitions, icon: <Blend className="h-[15px] w-[15px]" /> },
  ];
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div role="tablist" className="flex shrink-0 gap-0.5 px-1.5 pt-1.5">
        {tabs.map((it) => (
          <button
            key={it.id}
            type="button"
            role="tab"
            aria-selected={tab === it.id}
            aria-label={it.label}
            onClick={() => setTab(it.id)}
            className={cn(
              "flex h-[26px] w-7 items-center justify-center rounded-[6px] transition-colors",
              tab === it.id ? "bg-bg-200 text-text-100" : "text-text-300 hover:bg-bg-200/60 hover:text-text-100",
            )}
          >
            {it.icon}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1">
        {tab === "media" ? <MediaBin workspace={workspace} slug={slug} /> : tab === "sounds" ? <SoundsPanel /> : tab === "motion" ? <MotionPanel /> : <TransitionsPanel />}
      </div>
    </div>
  );
}
