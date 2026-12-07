import React, { useMemo } from "react";
import { AbsoluteFill } from "remotion";
import type { Asset, Timeline } from "./schema";
import { useTimelineFonts } from "./fonts";
import { setPanSources, type PanSources } from "./assets";
import { TrackLayer } from "./Clip";

/** Attribute on the composition root; the player measures it to map canvas coordinates. */
export const ROOT_ATTR = "data-nyxs-root";

export type TimelineCompositionProps = {
  compositionId: string;
  timeline: Timeline;
  /** The panned WAVs the app made, by asset id and pan; without them clips play un-panned. */
  panSources?: PanSources;
  /** The player's In/Out loop: media clips inside it stay mounted for the whole span, so jumping
   *  back to In doesn't start a fresh, black <video>. Never set when rendering. */
  keepMounted?: { in: number; out: number } | null;
};

/** Renders one composition of a timeline.json. Used by Root.tsx (render/studio) and the Nyxs player. */
export const TimelineComposition: React.FC<TimelineCompositionProps> = ({ compositionId, timeline, panSources, keepMounted }) => {
  setPanSources(panSources);
  const composition = timeline.compositions.find((c) => c.id === compositionId);
  if (!composition) {
    const ids = timeline.compositions.map((c) => `"${c.id}"`).join(", ");
    throw new Error(`Composition "${compositionId}" is not in timeline.json (it has ${ids || "none"}).`);
  }
  useTimelineFonts(timeline, composition);
  const assets = useMemo(() => new Map<string, Asset>(timeline.assets.map((a) => [a.id, a])), [timeline.assets]);

  return (
    <AbsoluteFill {...{ [ROOT_ATTR]: "" }} style={{ background: composition.background, overflow: "hidden" }}>
      {composition.tracks.map((track) =>
        track.hidden ? null : (
          <AbsoluteFill key={track.id}>
            <TrackLayer track={track} composition={composition} assets={assets} keepMounted={keepMounted ?? null} />
          </AbsoluteFill>
        ),
      )}
    </AbsoluteFill>
  );
};
