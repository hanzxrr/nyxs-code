import { useCallback, useEffect, useRef, useState } from "react";
import { isPlayerMessage, postToPlayer } from "@/lib/video/playerProtocol";
import { useGivenPreviews } from "@/lib/video/scenePreviewFeed";
import type { Timeline } from "@/lib/video/timelineSchema";
import { createLoadSender, type LoadSender } from "./playerSync";

interface Options {
  /** The main player's page: the "before" side is the same player in a second iframe. */
  url: string | null;
  /** The document without the compared clip's effects, or null while there's nothing to show. */
  timeline: Timeline | null;
  compositionId: string | null;
  frame: number;
  playing: boolean;
  rate: number;
  zoom: "fit" | number;
  active: boolean;
}

export interface ComparePlayer {
  /** Pass it to the iframe's `ref`. */
  ref: (node: HTMLIFrameElement | null) => void;
  /** The page said "ready": before that, messages to it would be lost. */
  ready: boolean;
}

/** A second, muted player kept on the main one's frame and playback state. */
export function useComparePlayer(o: Options): ComparePlayer {
  const ref = useRef<HTMLIFrameElement | null>(null);
  const [ready, setReady] = useState(false);
  // A page that replaces another starts from zero: wait for its own "ready".
  const attach = useCallback((node: HTMLIFrameElement | null) => {
    ref.current = node;
    if (node) setReady(false);
  }, []);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== ref.current?.contentWindow || !isPlayerMessage(event.data)) return;
      if (event.data.type === "ready") setReady(true);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // The document, coalesced as on the main player: the curtain follows an agent's burst of edits
  // without reloading the second page for each one.
  const loadsRef = useRef<LoadSender | null>(null);
  useEffect(() => {
    const loads = createLoadSender((msg) => postToPlayer(ref.current, msg));
    loadsRef.current = loads;
    return () => {
      loads.cancel();
      if (loadsRef.current === loads) loadsRef.current = null;
    };
  }, []);

  // Everything the page needs once it says "ready"; a new variant of the document reloads it.
  useEffect(() => {
    if (!ready || !o.timeline || !o.compositionId) return;
    loadsRef.current?.send(o.timeline, o.compositionId, { now: true });
    postToPlayer(ref.current, { type: "setMuted", muted: true });
    postToPlayer(ref.current, { type: "setVolume", volume: 0 });
    postToPlayer(ref.current, { type: "setOverlay", safeAreas: false, grid: false, selectedClipId: null });
    postToPlayer(ref.current, { type: "setPlaybackRate", rate: o.rate });
    postToPlayer(ref.current, { type: "setZoom", zoom: o.zoom });
    postToPlayer(ref.current, { type: "seek", frame: o.frame });
    postToPlayer(ref.current, { type: o.playing ? "play" : "pause" });
    // Frame, playing, rate and zoom keep arriving through their own effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, o.timeline, o.compositionId, o.url]);

  // Only the effects differ, and the player puts those on top: drawn live, its scenes would stop both players.
  const previews = useGivenPreviews();
  useEffect(() => {
    if (ready) postToPlayer(ref.current, { type: "setScenePreviews", previews });
  }, [ready, previews]);

  useEffect(() => {
    if (ready) postToPlayer(ref.current, { type: "seek", frame: o.frame });
  }, [ready, o.frame]);

  useEffect(() => {
    if (ready) postToPlayer(ref.current, { type: o.playing ? "play" : "pause" });
  }, [ready, o.playing]);

  useEffect(() => {
    if (ready) postToPlayer(ref.current, { type: "setPlaybackRate", rate: o.rate });
  }, [ready, o.rate]);

  useEffect(() => {
    if (ready) postToPlayer(ref.current, { type: "setZoom", zoom: o.zoom });
  }, [ready, o.zoom]);

  return { ref: attach, ready };
}
