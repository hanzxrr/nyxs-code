import { memo } from "react";
import { useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { useArtifacts } from "@/lib/artifacts/artifactStore";
import { showArtifactInPanel } from "@/lib/artifacts/artifactPanel";
import { usePanelVisual } from "@/lib/visualPanel";
import type { Artifact } from "@/lib/artifacts/types";
import { kindName } from "./artifactKinds";
import { ArtifactBadge } from "./ArtifactBadge";

/**
 * The artifact a stretch of work made or changed, as a card under it, as Claude shows one in its
 * conversation ("Hub de artefactos · Claude Design · Solo tú"): its kind's icon, its name, and a
 * click opens it beside the chat. Found by id (a change) or by its name among this chat's
 * artifacts (a new one, whose id the call didn't have yet).
 */
function ArtifactChatCardView({ chatId, refs }: { chatId?: string; refs: string }) {
  const t = useTranslations().artifacts;
  const { artifacts } = useArtifacts();
  const panel = usePanelVisual();
  const shown: Artifact[] = [];
  for (const ref of refs.split("\n")) {
    const [kind, value] = [ref.slice(0, ref.indexOf(":")), ref.slice(ref.indexOf(":") + 1)];
    const a =
      kind === "id"
        ? artifacts.find((x) => x.id === value)
        : artifacts.filter((x) => x.name === value && (!chatId || !x.sessionId || x.sessionId === chatId)).sort((x, y) => y.createdAt - x.createdAt)[0];
    if (a && !shown.some((s) => s.id === a.id)) shown.push(a);
  }
  if (!shown.length) return null;
  return (
    <div className="my-2 flex flex-col gap-1.5">
      {shown.map((a) => {
        const open = panel?.artifactId === a.id;
        return (
          <button
            key={a.id}
            type="button"
            onClick={() => showArtifactInPanel(a.id)}
            className={cn("flex w-[36rem] max-w-full items-center gap-3 rounded-[8px] border border-bg-300 bg-bg-0 px-3 py-2.5 text-left transition-colors hover:bg-bg-200", open && "bg-bg-200")}
          >
            <ArtifactBadge type={a.type} size={32} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] text-text-100">{a.name}</span>
              <span className="block truncate text-[12px] text-text-400">{t.chatCardSub.replace("{type}", kindName(t, a.type))}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

export const ArtifactChatCard = memo(ArtifactChatCardView);
