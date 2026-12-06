import { useEffect, useState } from "react";
import { ChevronDown, Ellipsis } from "lucide-react";
import { accountKey } from "@/lib/accountScope";
import { useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { ensureArtifactsLoaded, useArtifacts } from "@/lib/artifacts/artifactStore";
import { OPEN_ARTIFACT_EVENT, START_ARTIFACT_TYPE_EVENT } from "@/lib/artifacts/artifactPanel";
import { useTilePrefs } from "@/lib/artifacts/tilePrefs";
import { usePanelVisual } from "@/lib/visualPanel";
import type { Artifact, ArtifactKind } from "@/lib/artifacts/types";
import { ARTIFACT_LOOK, typeName } from "./artifactKinds";
import { ArtifactMenu } from "./ArtifactMenu";
import type { MenuAnchor } from "./CascadeMenu";
import { useArtifactActions } from "./useArtifactActions";

const FOLD_KEY = "nyxs.artifacts.pinsFolded";

/** The sidebar's "Pinned" of the Artifacts page, as Claude's: the artifacts and the kinds of
 *  artifact the user pinned there. An artifact opens beside its chat; a kind starts a new one. */
export function ArtifactPinsList() {
  const t = useTranslations().artifacts;
  const { artifacts } = useArtifacts();
  const { pinned: pinnedKinds } = useTilePrefs();
  const panel = usePanelVisual();
  const actions = useArtifactActions();
  const [folded, setFolded] = useState(() => localStorage.getItem(accountKey(FOLD_KEY)) === "1");
  const [menu, setMenu] = useState<{ artifact: Artifact; anchor: MenuAnchor } | null>(null);

  useEffect(() => {
    void ensureArtifactsLoaded();
  }, []);

  const pinned = artifacts.filter((a) => a.pinned).sort((a, b) => a.name.localeCompare(b.name));
  if (!pinned.length && !pinnedKinds.length) return null;

  const fold = () => {
    setFolded(!folded);
    localStorage.setItem(accountKey(FOLD_KEY), folded ? "0" : "1");
  };
  const row = "w-full flex items-center gap-2.5 px-2 py-1 rounded-[5px] text-sm leading-5 transition-colors";
  const startKind = (kind: ArtifactKind) => window.dispatchEvent(new CustomEvent<ArtifactKind>(START_ARTIFACT_TYPE_EVENT, { detail: kind }));
  const open = (a: Artifact) => window.dispatchEvent(new CustomEvent<string>(OPEN_ARTIFACT_EVENT, { detail: a.id }));

  return (
    <div className="pb-4">
      <button type="button" onClick={fold} aria-expanded={!folded} className="flex items-center gap-1 px-2 pb-1 text-[13px] text-text-400 hover:text-text-200">
        {t.sidebarPinned}
        <ChevronDown className={cn("h-3 w-3 transition-transform", folded && "-rotate-90")} />
      </button>
      {!folded && (
        <>
          {pinnedKinds.map((kind) => {
            const look = ARTIFACT_LOOK[kind];
            const Icon = look.icon;
            return (
              <button key={kind} type="button" onClick={() => startKind(kind)} className={cn(row, "text-text-300 hover:bg-bg-200")}>
                <Icon className={cn("h-4 w-4 shrink-0", look.ink)} strokeWidth={1.75} />
                <span className="min-w-0 flex-1 truncate text-left">{typeName(t, kind)}</span>
              </button>
            );
          })}
          {pinned.map((a) => {
            const look = ARTIFACT_LOOK[a.type];
            const Icon = look.icon;
            const active = panel?.artifactId === a.id;
            const menuOpen = menu?.artifact.id === a.id;
            return (
              <div
                key={a.id}
                className="group/artifact relative"
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMenu({ artifact: a, anchor: { point: { x: e.clientX, y: e.clientY } } });
                }}
              >
                <button type="button" onClick={() => open(a)} className={cn(row, "pr-8", active || menuOpen ? "bg-bg-200 text-text-100" : "text-text-300 hover:bg-bg-200")}>
                  <Icon className={cn("h-4 w-4 shrink-0", look.ink)} strokeWidth={1.75} />
                  <span className="min-w-0 flex-1 truncate text-left">{a.name}</span>
                </button>
                <button
                  type="button"
                  aria-label={t.moreOptions.replace("{name}", a.name)}
                  aria-expanded={menuOpen}
                  data-menu-trigger
                  onClick={(e) => setMenu(menuOpen ? null : { artifact: a, anchor: { rect: e.currentTarget.getBoundingClientRect(), align: "start" } })}
                  className={cn(
                    "absolute right-1 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-[5px] text-text-400 transition-opacity hover:bg-bg-300 hover:text-text-100",
                    menuOpen ? "opacity-100 bg-bg-300 text-text-100" : "opacity-0 group-hover/artifact:opacity-100 focus-visible:opacity-100",
                  )}
                >
                  <Ellipsis className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </>
      )}
      {menu && <ArtifactMenu artifact={artifacts.find((a) => a.id === menu.artifact.id) ?? menu.artifact} anchor={menu.anchor} actions={actions} onClose={() => setMenu(null)} />}
      {actions.element}
    </div>
  );
}
