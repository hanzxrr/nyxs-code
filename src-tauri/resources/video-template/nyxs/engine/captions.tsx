import React, { useMemo } from "react";
import * as Remotion from "remotion";
import { useVideoConfig } from "remotion";
import { createTikTokStyleCaptions } from "@remotion/captions";
import type { Caption as RemotionCaption, TikTokPage } from "@remotion/captions";
import type { CaptionsClip } from "./schema";
import { textStyleCss } from "./text";
import { captionNeedsWords, captionWords, type CaptionLookInput } from "./captionLook";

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

/** Ease-out cubic, 0→1. */
const easeOut = (k: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, k)), 3);

/** How a page comes on screen, measured from its first millisecond. */
function pageEnter(animation: CaptionsClip["animation"], ageMs: number): React.CSSProperties {
  switch (animation) {
    case "pop": {
      const k = easeOut(ageMs / 160);
      return { opacity: Math.min(1, ageMs / 80), transform: `scale(${0.72 + 0.28 * k})` };
    }
    case "bounce": {
      const k = Math.min(1, ageMs / 260);
      const s = k < 0.55 ? 0.55 + 0.6 * easeOut(k / 0.55) : 1.15 - 0.15 * easeOut((k - 0.55) / 0.45);
      return { opacity: Math.min(1, ageMs / 70), transform: `scale(${s})` };
    }
    case "fade":
      return { opacity: Math.min(1, ageMs / 220) };
    default:
      return {};
  }
}

const CaptionsText: React.FC<CaptionsProps> = ({ clip, frame, fps }) => {
  const pages = useMemo(() => toPages(clip), [clip]);
  const ms = (frame / fps) * 1000;
  const page = pages.find((p) => ms >= p.startMs && ms < p.startMs + p.durationMs);
  const shown = (text: string) => (clip.uppercase ? text.toUpperCase() : text);
  const base = textStyleCss(clip.style);
  // A style with a box (black bar, podcast) hugs the words instead of covering the whole width.
  const width = clip.style.background ? "max-content" : "100%";
  const box: React.CSSProperties = { ...base, width, ...(clip.style.background ? { margin: "0 auto" } : null) };

  // Keep the box in place between pages so the clip stays selectable on the canvas.
  if (!page) return <div style={{ ...base, width: "100%", visibility: "hidden" }}>&nbsp;</div>;

  const enter = pageEnter(clip.animation, ms - page.startMs);
  if (clip.tilt) enter.transform = `${enter.transform ?? ""} rotate(${clip.tilt}deg)`.trim();
  const look: CaptionLookInput = {
    mode: clip.mode,
    highlightColor: clip.highlightColor,
    active: clip.active,
    dim: clip.dim,
    reveal: clip.reveal,
    gradient: clip.style.gradient,
  };

  // Letters appear with the word's own time, as if typed.
  if (clip.animation === "typewriter") {
    return (
      <div style={{ ...box, ...enter }}>
        {page.tokens.map((token, i) => {
          const text = shown(i === 0 ? token.text.trimStart() : token.text);
          const f = token.toMs > token.fromMs ? Math.max(0, Math.min(1, (ms - token.fromMs) / (token.toMs - token.fromMs))) : ms >= token.fromMs ? 1 : 0;
          const chars = Array.from(text);
          const n = Math.floor(chars.length * f);
          return (
            <span key={i} style={{ whiteSpace: "pre" }}>
              {chars.slice(0, n).join("")}
              <span style={{ visibility: "hidden" }}>{chars.slice(n).join("")}</span>
            </span>
          );
        })}
      </div>
    );
  }

  if (!captionNeedsWords(look)) {
    return <div style={{ ...box, ...enter }}>{shown(page.text.trim())}</div>;
  }

  const words = captionWords(
    look,
    page.tokens.map((token) => ({ text: shown(token.text), fromMs: token.fromMs, toMs: token.toMs })),
    ms,
  );
  return (
    <div style={{ ...box, ...enter }}>
      {words.map((word, i) => (
        <React.Fragment key={i}>
          {word.space ? " " : null}
          <span style={word.css as React.CSSProperties}>
            {word.fill === undefined ? (
              word.text
            ) : (
              // Karaoke: a clipped copy on top (rather than background-clip: text) keeps strokes whole.
              <span style={{ position: "relative", display: "inline-block" }}>
                {word.text}
                {word.fill > 0 ? (
                  <span
                    aria-hidden
                    style={{ position: "absolute", left: 0, top: 0, color: word.fillColor, clipPath: `inset(-20% ${Math.round((1 - word.fill) * 1000) / 10}% -20% 0)` }}
                  >
                    {word.text}
                  </span>
                ) : null}
              </span>
            )}
          </span>
        </React.Fragment>
      ))}
    </div>
  );
};
