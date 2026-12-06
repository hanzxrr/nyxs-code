import { useFreshArtifact } from "@/lib/artifacts/artifactPanel";
import { usePanelVisual } from "@/lib/visualPanel";

/** Whether the new chat on screen is the one of an artifact just made from a tile (its empty
 *  chat shows ArtifactStartGreeting instead of the usual one). */
export function useArtifactStart(): boolean {
  const fresh = useFreshArtifact();
  const panel = usePanelVisual();
  return !!fresh && panel?.artifactId === fresh;
}

/** An artifact is open beside the chat: the app wears no plugin theme then, as on the full pages
 *  (Plugins, Artifacts…), so the artifact and everything around it keep the app's own look. */
export function useArtifactOnScreen(): boolean {
  return !!usePanelVisual()?.artifactId;
}
