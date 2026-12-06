import type { CSSProperties, ReactNode } from "react";
import { useUserTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

/**
 * Where an artifact shows (its new chat, the side panel): in the user's own theme and on a solid
 * ground, never in a plugin's theme. The palette is set again here, over the one a plugin puts on
 * the app, and the ground covers the panel's frosted glass; the backdrop is hidden by App.tsx.
 */
export function ArtifactSurface({ className, children }: { className?: string; children: ReactNode }) {
  const { mode, vars } = useUserTheme();
  return (
    <div data-artifact-surface className={cn("bg-bg-0 text-text-100", mode === "dark" && "dark", className)} style={{ ...vars, colorScheme: mode } as CSSProperties}>
      {children}
    </div>
  );
}
