import { useTranslations } from "@/lib/i18n";
import { useArtifacts } from "@/lib/artifacts/artifactStore";
import { useFreshArtifact } from "@/lib/artifacts/artifactPanel";
import { useUserTheme } from "@/lib/theme";
import { ARTIFACT_HUES, ARTIFACT_LOOK, startLine } from "./artifactKinds";
import { CrayonIllustration } from "./crayonArt";

/** A new artifact's empty chat, as Claude's: the kind's crayon drawing over one line that says
 *  what to do ("Describe an idea and turn it into a design"). */
export function ArtifactStartGreeting() {
  const t = useTranslations().artifacts;
  const fresh = useFreshArtifact();
  const { artifacts } = useArtifacts();
  const { mode } = useUserTheme();
  const a = artifacts.find((x) => x.id === fresh);
  if (!a) return null;
  // In the user's own mode (ArtifactSurface), not the app's: a plugin's theme may set the other.
  const ink = ARTIFACT_HUES[a.type]?.[mode][1];
  return (
    <div className="flex h-full min-h-[320px] flex-col items-center justify-center gap-3 px-6 text-center">
      <CrayonIllustration type={a.type} className={`h-[84px] w-[127px] ${ink ? "" : ARTIFACT_LOOK[a.type].ink}`} style={ink ? { color: ink } : undefined} />
      <h1 className="max-w-[320px] text-balance text-[22px] font-medium leading-tight text-text-100">{startLine(t, a.type)}</h1>
    </div>
  );
}
