import type { ArtifactType } from "@/lib/artifacts/types";
import { cn } from "@/lib/utils";
import { ARTIFACT_HUES, ARTIFACT_LOOK } from "./artifactKinds";

/** The kind's icon on its colored square (list rows, the chat card, the sidebar). `mode` paints
 *  it for that mode whatever the app's (inside an artifact's own surface). */
export function ArtifactBadge({ type, size = 28, className, mode }: { type: ArtifactType; size?: number; className?: string; mode?: "light" | "dark" }) {
  const look = ARTIFACT_LOOK[type];
  const Icon = look.icon;
  const hue = mode ? ARTIFACT_HUES[type]?.[mode] : undefined;
  return (
    <span
      className={cn("inline-flex shrink-0 items-center justify-center rounded-[6px]", !hue && [look.tile, look.ink], className)}
      style={{ width: size, height: size, ...(hue ? { backgroundColor: hue[0], color: hue[1] } : {}) }}
      aria-hidden
    >
      <Icon className="h-[55%] w-[55%]" strokeWidth={1.75} />
    </span>
  );
}
