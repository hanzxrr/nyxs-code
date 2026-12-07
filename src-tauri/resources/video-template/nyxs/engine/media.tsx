import React, { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as Remotion from "remotion";
import { Img, OffthreadVideo, Sequence } from "remotion";
import { applyEasing, resolveAnimatable, speedAtFrame } from "./schema";
import type { Asset, AudioClip, ImageClip, SpeedCurve, VideoClip } from "./schema";
import { assetUrl, clamp01, panAudioUrl } from "./assets";
import { findEffect, useChromaCanvas } from "./effects";

const fill: React.CSSProperties = { position: "absolute", inset: 0, width: "100%", height: "100%" };

// The engine also runs inside adopted projects pinned to older Remotion 4 releases, so the
// media components and prop names are picked at runtime instead of imported by name.
type AnyMedia = React.ComponentType<Record<string, unknown>>;
const R = Remotion as unknown as Record<string, unknown>;
const HtmlVideo = (R.Html5Video ?? R.Video) as AnyMedia;
const HtmlAudio = (R.Html5Audio ?? R.Audio) as AnyMedia;

function remotionPatch(): number {
  const m = /^4\.0\.(\d+)/.exec(String(R.VERSION ?? ""));
  return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
}

// `startFrom` was renamed `trimBefore` in Remotion 4.0.319; newer versions reject the old name.
const TRIM_PROP = remotionPatch() >= 319 ? "trimBefore" : "startFrom";

function trimProps(frames: number): Record<string, number> {
  return frames > 0 ? { [TRIM_PROP]: frames } : {};
}

function isRendering(): boolean {
  const get = R.getRemotionEnvironment as (() => { isRendering: boolean }) | undefined;
  if (typeof get === "function") return get().isRendering;
  return typeof window !== "undefined" && Boolean((window as { remotion_isRendering?: boolean }).remotion_isRendering);
}

/** Keys every presented frame of a playing <video> (player side; renders use onVideoFrame). */
function useVideoFrames(ref: React.RefObject<HTMLVideoElement | null>, onFrame: ((v: HTMLVideoElement) => void) | null) {
  useEffect(() => {
    const video = ref.current;
    if (!video || !onFrame) return;
    type RVFC = (cb: () => void) => number;
    const withCallback = video as HTMLVideoElement & { requestVideoFrameCallback?: RVFC; cancelVideoFrameCallback?: (id: number) => void };
    let id = 0;
    let stopped = false;
    const draw = () => {
      if (!stopped && video.readyState >= 2) onFrame(video);
    };
    const loop = () => {
      draw();
      if (!stopped && withCallback.requestVideoFrameCallback) id = withCallback.requestVideoFrameCallback(loop);
    };
    if (withCallback.requestVideoFrameCallback) id = withCallback.requestVideoFrameCallback(loop);
    video.addEventListener("seeked", draw);
    video.addEventListener("loadeddata", draw);
    return () => {
      stopped = true;
      if (id && withCallback.cancelVideoFrameCallback) withCallback.cancelVideoFrameCallback(id);
      video.removeEventListener("seeked", draw);
      video.removeEventListener("loadeddata", draw);
    };
  }, [ref, onFrame]);
}

/** The speed at each clip frame and how many source frames have played before it. */
function curveTable(curve: SpeedCurve, frames: number): { speeds: number[]; source: number[] } {
  const n = Math.max(1, frames);
  const speeds: number[] = new Array(n);
  const source: number[] = new Array(n + 1);
  source[0] = 0;
  for (let f = 0; f < n; f++) {
    speeds[f] = speedAtFrame(curve.points, f);
    source[f + 1] = source[f] + speeds[f];
  }
  return { speeds, source };
}

/** How far the player lets the video drift from the curve before seeking, in seconds. */
const CURVE_DRIFT_SECS = 0.12;

/**
 * A clip with a speed curve in the player: one <video> element that changes its playbackRate as
 * the curve says and only seeks when it drifted from the accumulated table, so nothing remounts
 * per frame. Its audio follows at the same rate, with the browser's pitch preservation.
 */
const CurveVideo: React.FC<{
  clip: VideoClip;
  asset: Asset;
  style: React.CSSProperties;
  volume: (frame: number) => number;
  muted: boolean;
  crossOrigin?: "anonymous";
  videoRef: React.RefObject<HTMLVideoElement | null>;
}> = ({ clip, asset, style, volume, muted, crossOrigin, videoRef }) => {
  const frame = (R.useCurrentFrame as () => number)();
  const { fps } = (R.useVideoConfig as () => { fps: number })();
  const assetFps = asset.fps && asset.fps > 0 ? asset.fps : fps;
  const table = useMemo(() => curveTable(clip.speedCurve ?? { points: [] }, clip.durationInFrames), [clip.speedCurve, clip.durationInFrames]);
  const at = Math.max(0, Math.min(table.source.length - 2, Math.round(frame)));
  const speed = Math.max(0.0625, Math.min(16, table.speeds[at] ?? 1));
  const want = (clip.trimStart + table.source[at]) / assetFps;
  const lastFrame = useRef(frame);
  const pauseTimer = useRef<number | null>(null);

  // A frame later than the last one is playback; a jump is a scrub (seek, don't play).
  useLayoutEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.playbackRate = speed;
    v.volume = Math.max(0, Math.min(1, volume(frame) * (muted ? 0 : 1)));
    const advanced = Math.abs(frame - lastFrame.current) <= 2;
    lastFrame.current = frame;
    // While playing, a seek still decoding (a long GOP takes a second or more) is left to land:
    // starting another one every few frames cancelled it each time and the clip stayed black.
    if (Math.abs(v.currentTime - want) > CURVE_DRIFT_SECS && !(advanced && v.seeking)) v.currentTime = want;
    if (pauseTimer.current !== null) window.clearTimeout(pauseTimer.current);
    pauseTimer.current = null;
    if (advanced) {
      void v.play().catch(() => undefined);
      // The frame stops ticking when the player pauses: stop the sound shortly after.
      pauseTimer.current = window.setTimeout(() => {
        v.pause();
        pauseTimer.current = null;
      }, 200);
    } else {
      v.pause();
    }
  }, [frame, speed, want, muted, volume, videoRef]);

  useEffect(() => {
    const v = videoRef.current;
    if (v) v.currentTime = want; // the first frame, before anything plays
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asset.src]);

  return <video ref={videoRef} src={assetUrl(asset)} crossOrigin={crossOrigin} muted={muted} playsInline style={style} />;
};

/**
 * Footage: OffthreadVideo when rendering (frame-exact, handles long files and any codec
 * ffmpeg reads), a plain HTML5 video in the player (streams with HTTP Range, seeks fast).
 * The clip's own audio plays with the clip volume × track volume, unless the track is muted.
 */
export const VideoContent: React.FC<{ clip: VideoClip; asset: Asset; trackVolume: number; muted: boolean }> = ({
  clip,
  asset,
  trackVolume,
  muted,
}) => {
  const chroma = findEffect(clip.effects, "chroma-key");
  const { canvasRef, onFrame } = useChromaCanvas(chroma?.color ?? "#00ff00", chroma?.tolerance ?? 0.3);
  const videoRef = useRef<HTMLVideoElement>(null);
  const rendering = isRendering();
  const frame = (R.useCurrentFrame as () => number)();
  useVideoFrames(videoRef, chroma && !rendering ? onFrame : null);
  const fit = clip.fit ?? "contain";
  const volume = (f: number) => (clip.volume === undefined ? 1 : resolveAnimatable(clip.volume, f)) * trackVolume;
  if (clip.speedCurve) {
    const table = curveTable(clip.speedCurve, clip.durationInFrames);
    const at = Math.max(0, Math.min(table.source.length - 2, Math.round(frame)));
    if (rendering) {
      // Frame-exact: each rendered frame starts the source where the accumulated curve says.
      return (
        <>
          <Sequence from={frame} name="speed">
            <OffthreadVideo
              src={assetUrl(asset)}
              {...trimProps(Math.round(clip.trimStart + table.source[at]))}
              playbackRate={table.speeds[at] ?? 1}
              volume={volume(frame)}
              muted={muted}
              pauseWhenBuffering
              onVideoFrame={chroma ? onFrame : undefined}
              style={{ ...fill, objectFit: fit, opacity: chroma ? 0 : 1 }}
            />
          </Sequence>
          {chroma ? <canvas ref={canvasRef} style={{ ...fill, objectFit: fit }} /> : null}
        </>
      );
    }
    return (
      <>
        <CurveVideo
          clip={clip}
          asset={asset}
          style={{ ...fill, objectFit: fit, opacity: chroma ? 0 : 1 }}
          volume={volume}
          muted={muted}
          crossOrigin={chroma ? "anonymous" : undefined}
          videoRef={videoRef}
        />
        {chroma ? <canvas ref={canvasRef} style={{ ...fill, objectFit: fit }} /> : null}
      </>
    );
  }
  // A speed curve drives this clip's audio itself, so a pan reaches only clips without one.
  const panned = panAudioUrl(clip);
  const common = {
    src: assetUrl(asset),
    ...trimProps(clip.trimStart),
    playbackRate: clip.playbackRate ?? 1,
    volume,
    muted: muted || panned !== undefined,
    pauseWhenBuffering: true,
    // Chroma key reads pixels; the player page has an opaque origin, so media must be CORS-clean.
    crossOrigin: chroma ? "anonymous" : undefined,
    style: { ...fill, objectFit: fit, opacity: chroma ? 0 : 1 },
  };
  const video = rendering ? (
    <OffthreadVideo {...(common as React.ComponentProps<typeof OffthreadVideo>)} onVideoFrame={chroma ? onFrame : undefined} />
  ) : (
    <HtmlVideo {...common} ref={videoRef} />
  );
  if (!chroma) {
    return panned ? (
      <>
        {video}
        <HtmlAudio src={panned} {...trimProps(clip.trimStart)} playbackRate={clip.playbackRate ?? 1} volume={volume} muted={muted} pauseWhenBuffering />
      </>
    ) : (
      video
    );
  }
  return (
    <>
      {video}
      {panned ? <HtmlAudio src={panned} {...trimProps(clip.trimStart)} playbackRate={clip.playbackRate ?? 1} volume={volume} muted={muted} pauseWhenBuffering /> : null}
      <canvas ref={canvasRef} style={{ ...fill, objectFit: fit }} />
    </>
  );
};

export const ImageContent: React.FC<{ clip: ImageClip; asset: Asset; frame: number }> = ({ clip, asset, frame }) => {
  const chroma = findEffect(clip.effects, "chroma-key");
  const { canvasRef, onFrame } = useChromaCanvas(chroma?.color ?? "#00ff00", chroma?.tolerance ?? 0.3);
  const fit = clip.fit ?? "cover";
  let kb: React.CSSProperties = {};
  if (clip.kenBurns) {
    const k = clip.kenBurns;
    const p = applyEasing("ease-in-out", clamp01(frame / Math.max(1, clip.durationInFrames - 1)));
    const scale = k.fromScale + (k.toScale - k.fromScale) * p;
    const x = k.fromX + (k.toX - k.fromX) * p;
    const y = k.fromY + (k.toY - k.fromY) * p;
    kb = { transform: `translate(${x}px, ${y}px) scale(${scale})`, transformOrigin: "center" };
  }
  return (
    <div style={{ ...fill, overflow: "hidden" }}>
      <Img
        src={assetUrl(asset)}
        crossOrigin={chroma ? "anonymous" : undefined}
        onLoad={chroma ? (e: React.SyntheticEvent<HTMLImageElement>) => onFrame(e.currentTarget) : undefined}
        style={{ ...fill, objectFit: fit, opacity: chroma ? 0 : 1, ...kb }}
      />
      {chroma ? <canvas ref={canvasRef} style={{ ...fill, objectFit: fit, ...kb }} /> : null}
    </div>
  );
};

export const AudioContent: React.FC<{ clip: AudioClip; asset: Asset; trackVolume: number; muted: boolean }> = ({
  clip,
  asset,
  trackVolume,
  muted,
}) => {
  const fadeIn = clip.fadeIn ?? 0;
  const fadeOut = clip.fadeOut ?? 0;
  const volume = (f: number) => {
    let v = clip.volume === undefined ? 1 : resolveAnimatable(clip.volume, f);
    if (fadeIn > 0) v *= clamp01(f / fadeIn);
    if (fadeOut > 0) v *= clamp01((clip.durationInFrames - f) / fadeOut);
    return v * trackVolume;
  };
  return <HtmlAudio src={panAudioUrl(clip) ?? assetUrl(asset)} {...trimProps(clip.trimStart)} volume={volume} muted={muted} pauseWhenBuffering />;
};
