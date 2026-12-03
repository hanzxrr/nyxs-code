import React, { useMemo } from "react";
import * as Remotion from "remotion";
import { useVideoConfig } from "remotion";
import { createTikTokStyleCaptions } from "@remotion/captions";
import type { Caption as RemotionCaption, TikTokPage } from "@remotion/captions";
import type { CaptionsClip } from "./schema";
import { textStyleCss } from "./text";

const DEFAULT_HIGHLIGHT = "#FFD60A";

/** Ends a page every `maxWords` words, and at the end of a sentence so two never share one. */
function breakPages(captions: RemotionCaption[], maxWords: number) {
  let words = 0;
  for (const c of captions) {
    words += c.text.trim().split(/\s+/).length;
    if (words >= maxWords || /[.!?…]["'”’)]*$/.test(c.text.trim())) {
      c.pageBreakAfter = true;
      words = 0;
    }
  }
}

/**
 * Word-level captions (one word per caption, as transcription returns them) are joined into
 * pages. TikTok-style tokens expect a leading space before every word but the first.
 */
function toPages(clip: CaptionsClip): TikTokPage[] {
  const captions: RemotionCaption[] = [...clip.captions]
    .sort((a, b) => a.startMs - b.startMs)
    .map((c, i) => ({
      text: i === 0 || /^\s/.test(c.text) ? c.text : ` ${c.text}`,
      startMs: c.startMs,
      endMs: c.endMs,
      timestampMs: c.timestampMs ?? null,
      confidence: c.confidence ?? null,
    }));
  if (clip.maxWords) breakPages(captions, clip.maxWords);
  // With a word count the breaks decide, so time never does.
  const combine = clip.maxWords ? Infinity : clip.mode === "line" ? 2400 : 1200;
  return createTikTokStyleCaptions({ captions, combineTokensWithinMilliseconds: combine }).pages;
}

/** In an adopted project Remotion may be too old to have `getRemotionEnvironment`. */
function isRendering(): boolean {
  const get = (Remotion as unknown as Record<string, unknown>).getRemotionEnvironment as (() => { isRendering: boolean }) | undefined;
  if (typeof get === "function") return get().isRendering;
  return typeof window !== "undefined" && Boolean((window as { remotion_isRendering?: boolean }).remotion_isRendering);
}

/**
 * Each page of a render draws one frame in every few (4 pages: 0, 4, 8…). A prime cycle never gives a
 * page the same colour twice running; odd and even would, with 4 pages.
 */
const REPAINT_CYCLE = 251;

/**
 * Chrome repaints only what changed, and over a 3D canvas it sometimes left the outline and shadow of a
 * two-line caption below the next one. This box covers the picture in the captions' own layer and changes
 * colour, so that the whole layer is painted again. Too faint to change a single pixel.
 */
const Repaint: React.FC<{ frame: number }> = ({ frame }) => {
  const { width, height } = useVideoConfig();
  return (
    <div
      aria-hidden
      style={{ position: "absolute", left: -width, right: -width, top: -height, bottom: -height, pointerEvents: "none", background: `rgba(0,0,${frame % REPAINT_CYCLE},0.001)` }}
    />
  );
};

interface CaptionsProps {
  clip: CaptionsClip;
  frame: number;
  fps: number;
}

export const CaptionsContent: React.FC<CaptionsProps> = (props) => (
  <>
    {/* A flip draws its clip in 3D, where a layer this big comes out softer in a small picture. */}
    {isRendering() && props.clip.transitionIn?.kind !== "flip" ? <Repaint frame={props.frame} /> : null}
    <CaptionsText {...props} />
  </>
);

const CaptionsText: React.FC<CaptionsProps> = ({ clip, frame, fps }) => {
  const pages = useMemo(() => toPages(clip), [clip]);
  const ms = (frame / fps) * 1000;
  const page = pages.find((p) => ms >= p.startMs && ms < p.startMs + p.durationMs);
  const highlight = clip.highlightColor ?? DEFAULT_HIGHLIGHT;
  const base = textStyleCss(clip.style);

  // Keep the box in place between pages so the clip stays selectable on the canvas.
  if (!page) return <div style={{ ...base, width: "100%", visibility: "hidden" }}>&nbsp;</div>;

  if (clip.mode === "line") {
    return <div style={{ ...base, width: "100%" }}>{page.text.trim()}</div>;
  }

  return (
    <div style={{ ...base, width: "100%" }}>
      {page.tokens.map((token, i) => {
        const text = i === 0 ? token.text.trimStart() : token.text;
        const active = ms >= token.fromMs && ms < token.toMs;
        if (clip.mode === "word-highlight") {
          return (
            <span key={i} style={{ color: active ? highlight : undefined, whiteSpace: "pre" }}>
              {text}
            </span>
          );
        }
        // Karaoke: words already sung are filled, the current one fills left to right. A clipped
        // copy on top (instead of background-clip: text) keeps text strokes intact.
        const p = ms >= token.toMs ? 1 : ms <= token.fromMs ? 0 : (ms - token.fromMs) / Math.max(1, token.toMs - token.fromMs);
        const rest = Math.round((1 - p) * 1000) / 10;
        return (
          <span key={i} style={{ position: "relative", whiteSpace: "pre" }}>
            {text}
            {p > 0 ? (
              <span
                aria-hidden
                style={{ position: "absolute", left: 0, top: 0, color: highlight, clipPath: `inset(-20% ${rest}% -20% 0)` }}
              >
                {text}
              </span>
            ) : null}
          </span>
        );
      })}
    </div>
  );
};
