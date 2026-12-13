// A scene clip in the player, with its preview: playing shows the preview's pictures and the scene stands still
// under them; paused shows the scene, and the picture stays over it until the scene has drawn that same frame.

import React, { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import * as Remotion from "remotion";
import { Freeze, useCurrentFrame } from "remotion";
import type { ScenePreviews } from "./scenePreview";
import type { SceneClip } from "./schema";

const cover: React.CSSProperties = { position: "absolute", inset: 0, width: "100%", height: "100%", visibility: "hidden" };

/** Playback waits this long at most for a picture, or for the scene where the preview ends. */
const HOLD_MS = 1_500;
/** After a jump while paused the scene has this long to draw before the preview's picture stands in. */
const GRACE_MS = 120;
/** A scene that never says it is done shows as it is. */
const SETTLE_MS = 10_000;

/** Optional in the Remotion of an adopted project. */
const R = Remotion as unknown as {
  useBufferState?: () => { delayPlayback: () => { unblock: () => void } };
  Internals?: { SequenceContext?: React.Context<{ premounting?: boolean; postmounting?: boolean } | null> };
};
const useBuffer = R.useBufferState ?? (() => null);
const SequenceContext = R.Internals?.SequenceContext ?? createContext<{ premounting?: boolean; postmounting?: boolean } | null>(null);

/** The scene has nothing left to load or draw for the frame it is on. `data-nyxs-drawing` is kit3d/World.tsx's: its
 *  picture comes after React's commit. */
export function sceneSettled(root: HTMLElement): boolean {
  if ((window as { remotion_renderReady?: boolean }).remotion_renderReady === false) return false;
  if (root.querySelector("[data-nyxs-drawing]")) return false;
  for (const img of root.querySelectorAll("img")) if (!img.complete) return false;
  for (const v of root.querySelectorAll("video")) if (v.seeking || v.readyState < 2) return false;
  return true;
}

type View = { frame: number; playing: boolean; covered: boolean; offScreen: boolean; known: boolean };

export const PreviewedScene: React.FC<{
  clip: SceneClip;
  /** How long the clip stays on screen: its length and the transition it leaves with. */
  visibleFrames: number;
  previews: ScenePreviews;
  /** The scene itself; it calls `onLoaded` once its file is in. */
  scene: (onLoaded: () => void) => React.ReactNode;
}> = ({ clip, visibleFrames, previews, scene }) => {
  const frame = Math.round(useCurrentFrame());
  const sequence = useContext(SequenceContext);
  // Mounted ahead of its cut, or kept after it for a loop.
  const offScreen = !!sequence?.premounting || !!sequence?.postmounting;
  useSyncExternalStore(previews.subscribe, previews.state, previews.state);
  const { playing } = previews;
  const covered = previews.covers(clip, frame);

  // The scene runs where nothing covers it. Under the preview it stands still on its last frame, or on the next
  // one that plays live, so it is drawn by then. Until it is needed it isn't there at all.
  const live = useRef({ mounted: false, at: frame, settled: false });
  const running = !covered || (!playing && !offScreen);
  const next = running ? frame : previews.liveSoon(clip, frame, visibleFrames);
  if (next !== null) live.current = { mounted: true, at: next, settled: playing || (live.current.settled && live.current.at === next) };
  const still = next === null;
  // Playing before the scene was done with its frame: what it was still loading and building would stop playback for
  // a second. It starts again when it is needed. One that was done stays, standing still: gone, it frees little of the
  // card and takes 1.5 s to come back instead of 0.2 (fake-toll, 2026-12-13).
  if (still && !offScreen && !live.current.settled) live.current.mounted = false;

  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const loaded = useRef(false);
  const content = useMemo(
    () => (
      // No box of its own: the scene lays out as it does without it.
      <div ref={root} style={{ display: "contents" }}>
        {scene(() => {
          loaded.current = true;
        })}
      </div>
    ),
    [clip],
  );

  const buffer = useRef<ReturnType<typeof useBuffer>>(null);
  buffer.current = useBuffer();
  const view = useRef<View>({ frame, playing, covered, offScreen, known: true });
  const known = previews.has(clip.id);
  view.current = { frame, playing, covered, offScreen, known };
  // Paused it already has its own clock, with the same frame: pressing play doesn't make the whole scene render again.
  const ownClock = known && !(playing && running);

  const control = useMemo(() => {
    let drawn: number | null = null;
    let showing = false;
    let hold: { unblock: () => void; since: number } | null = null;
    let raf = 0;
    let settled: number | null = null;
    let since = 0;
    let quiet = 0;

    const show = (on: boolean) => {
      showing = on;
      if (canvas.current) canvas.current.style.visibility = on ? "visible" : "hidden";
    };
    const draw = (at: number): boolean => {
      const picture = previews.picture(clip.id, at);
      const c = canvas.current;
      if (!picture || !c) return false;
      if (drawn !== at) {
        if (c.width !== picture.displayWidth) c.width = picture.displayWidth;
        if (c.height !== picture.displayHeight) c.height = picture.displayHeight;
        c.getContext("2d", { alpha: false })?.drawImage(picture, 0, 0, c.width, c.height);
        drawn = at;
      }
      return true;
    };
    const release = () => {
      hold?.unblock();
      hold = null;
    };
    /** Stops the clock for a moment; false once it has waited enough. */
    const wait = (): boolean => {
      hold ??= { ...(buffer.current?.delayPlayback() ?? { unblock: () => undefined }), since: performance.now() };
      return performance.now() - hold.since < HOLD_MS;
    };
    const ready = () => loaded.current && !!root.current && sceneSettled(root.current);
    const again = () => {
      if (!raf) raf = requestAnimationFrame(tick);
    };
    const tick = () => {
      raf = 0;
      sync();
    };
    /** The scene has to draw again: another frame, another version of it, or playback stopped. */
    const restart = () => {
      settled = null;
      since = 0;
      quiet = 0;
      sync();
    };

    /** Puts on screen what this frame shows. Runs with each commit, each picture decoded and, while something is
     *  awaited, each paint. */
    const sync = () => {
      const v = view.current;
      if (v.offScreen) {
        // Ready for the cut.
        release();
        settled = null;
        show(v.covered && draw(v.frame));
        return;
      }
      if (!v.known) {
        // What was ready is of another version of the scene.
        release();
        show(false);
        if (v.playing) {
          settled = null;
          return;
        }
      }
      if (v.playing) {
        settled = null;
        if (v.covered) {
          if (draw(v.frame)) {
            show(true);
            release();
          } else if (wait()) again();
          else {
            release();
            previews.giveUp(clip.id);
          }
          return;
        }
        // From the preview to the scene: the last picture stays until the scene has its own.
        if (showing && !ready() && wait()) {
          again();
          return;
        }
        show(false);
        release();
        return;
      }
      release();
      if (settled === v.frame) return;
      const now = performance.now();
      if (since === 0) since = now;
      // Twice in a row: what loads at the end of one task may ask for another picture.
      quiet = ready() ? quiet + 1 : 0;
      if (quiet > 2 || now - since > SETTLE_MS) {
        show(false);
        settled = v.frame;
        live.current.settled = true;
        previews.drawn(clip.id, v.frame);
        return;
      }
      if (v.known && v.covered && (showing || now - since > GRACE_MS) && draw(v.frame)) show(true);
      again();
    };

    return {
      restart,
      commit: () => {
        since = 0;
        quiet = 0;
        sync();
      },
      picture: sync,
      stop: () => {
        if (raf) cancelAnimationFrame(raf);
        release();
      },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clip.id, previews]);

  // Read by kit3d/World.tsx: a world that stands still draws nothing, not even what it was getting ready.
  useLayoutEffect(() => {
    root.current?.toggleAttribute("data-nyxs-still", still);
  });
  const { mounted } = live.current;
  useLayoutEffect(() => {
    if (!mounted) loaded.current = false;
  }, [mounted]);
  useLayoutEffect(() => control.restart(), [control, clip]);
  useLayoutEffect(() => control.commit(), [control, frame, playing, covered, offScreen, known]);
  useEffect(() => previews.onPicture(clip.id, control.picture), [control, clip.id, previews]);
  useEffect(() => () => control.stop(), [control]);

  return (
    <>
      {live.current.mounted ? (
        <Freeze active={ownClock} frame={live.current.at}>
          {content}
        </Freeze>
      ) : null}
      <canvas ref={canvas} data-nyxs-preview="" style={cover} />
    </>
  );
};
