import type { ReactNode } from "react";
import { AudioLines, Blend, Captions, Folder, Move, Palette, Type } from "lucide-react";
import { useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { MediaBin } from "../MediaBin";
import { setLibraryTab, useLibraryTab, type LibraryTab } from "./libraryTab";
import { CaptionsPanel } from "./CaptionsPanel";
import { ColorPanel } from "./ColorPanel";
import { MotionPanel } from "./MotionPanel";
import { SoundsPanel } from "./SoundsPanel";
import { TextsPanel } from "./TextsPanel";
import { TransitionsPanel } from "./TransitionsPanel";

const ICON = "h-[15px] w-[15px]";

/** The editor's left column: the project's media and the ready-made libraries, one tab each. Up to
 *  seven 28-px tabs fit the default 220 px; in a narrower column they shrink. */
export function LibraryPanel({ workspace, slug }: { workspace: string; slug: string }) {
  const tv = useTranslations().videoPanel;
  const tl = useTranslations().videoLibrary;
  const tab = useLibraryTab();
  const tabs: { id: LibraryTab; label: string; icon: ReactNode; panel: () => ReactNode }[] = [
    { id: "media", label: tv.media, icon: <Folder className={ICON} />, panel: () => <MediaBin workspace={workspace} slug={slug} /> },
    { id: "sounds", label: tl.sounds, icon: <AudioLines className={ICON} />, panel: () => <SoundsPanel /> },
    { id: "motion", label: tl.motion, icon: <Move className={ICON} />, panel: () => <MotionPanel /> },
    { id: "transitions", label: tl.transitions, icon: <Blend className={ICON} />, panel: () => <TransitionsPanel /> },
    { id: "text", label: tl.texts, icon: <Type className={ICON} />, panel: () => <TextsPanel /> },
    { id: "captions", label: tl.captions, icon: <Captions className={ICON} />, panel: () => <CaptionsPanel /> },
    { id: "color", label: tl.color, icon: <Palette className={ICON} />, panel: () => <ColorPanel /> },
  ];
  const current = tabs.find((it) => it.id === tab) ?? tabs[0];
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div role="tablist" className="flex shrink-0 gap-0.5 px-1.5 pt-1.5">
        {tabs.map((it) => (
          <button
            key={it.id}
            type="button"
            role="tab"
            aria-selected={current.id === it.id}
            aria-label={it.label}
            onClick={() => setLibraryTab(it.id)}
            className={cn(
              "flex h-[26px] min-w-0 max-w-7 flex-1 items-center justify-center rounded-[6px] transition-colors",
              current.id === it.id ? "bg-bg-200 text-text-100" : "text-text-300 hover:bg-bg-200/60 hover:text-text-100",
            )}
          >
            {it.icon}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1">{current.panel()}</div>
    </div>
  );
}
