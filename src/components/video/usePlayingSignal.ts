import { useEffect } from "react";
import { playerPlaying } from "@/lib/video/videoApi";

/** The signal stops counting after 10 s without news (`PRIORITY.staleMs` in nyxs/lib/playerPriority.mjs). */
export const SAY_EVERY_MS = 4_000;

/** One after another: a pause sent while a "still playing" is being written must not land before it. */
let said: Promise<void> = Promise.resolve();
function say(since: number | null) {
  // The player works the same without it; what draws behind just doesn't wait.
  said = said.then(() => playerPlaying(since)).catch(() => {});
}

/** Tells the whole computer that the player is running, so what draws in the background (the agent's reviews,
 *  the scene previews) waits: they share the graphics card and made it stutter. */
export function usePlayingSignal(playing: boolean): void {
  useEffect(() => {
    if (!playing) return;
    const since = Date.now();
    say(since);
    const id = setInterval(() => say(since), SAY_EVERY_MS);
    return () => {
      clearInterval(id);
      say(null);
    };
  }, [playing]);
}
