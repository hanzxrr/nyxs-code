import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "@/lib/i18n";
import { logFrontendWarning } from "@/lib/logs";
import { noteShaderBuild } from "@/lib/perfWatch";
import { isPlayerMessage, postToPlayer, type FromPlayerMessage, type ToPlayerMessage } from "@/lib/video/playerProtocol";
import { setPlayerFullscreen } from "@/lib/video/playerView";
import { panUrlsFor, subscribePanSources, usePanSources } from "@/lib/video/panSources";
import { getPlayhead, getTimelineState, isGestureActive, setPlayhead, subscribePlayhead, timelineActions, useTimelineStore } from "@/lib/video/timelineStore";
import { logSlowShaders, logVideoEvent, registerLivePlayer, type SceneIssue } from "@/lib/video/videoControl";
import { acquirePlayer, releasePlayer, resetPlayer } from "./playerClient";
import { createLoadSender, type LoadSender } from "./playerSync";
import { usePlayingSignal } from "./usePlayingSignal";
import { useScenePreviews } from "./useScenePreviews";

/** How long the player may take to say "ready" before the panel shows what went wrong. */
const READY_TIMEOUT_MS = 20_000;
/** Out of sight and unused for this long, the player's page is let go: a 3D project's holds gigabytes of memory, its
 *  own and the graphics card's. Coming back, or the agent asking for it, loads it again where it was. */
export const SLEEP_AFTER_MS = 5 * 60_000;

export type PlayerZoom = "fit" | number;

export const PLAYBACK_RATES = [0.25, 0.5, 1, 1.5, 2, 4];
const SHUTTLE = [1, 2, 4];

export interface PlayerState {
  url: string | null;
  startError: string | null;
  ready: boolean;
  playing: boolean;
  loop: boolean;
  /** Negative while shuttling backwards (J). */
  rate: number;
  volume: number;
  muted: boolean;
  zoom: PlayerZoom;
  safeAreas: boolean;
  grid: boolean;
  sceneError: { message: string; stack?: string } | null;
  /** Scenes that fail on their own and failed builds: the rest of the video keeps playing. */
  sceneIssues: SceneIssue[];
  /** The iframe's page finished loading (its load event). */
  loaded: boolean;
  /** The last message the player sent, for the "didn't start" diagnosis. */
  lastMessage: string | null;
  /** No "ready" within READY_TIMEOUT_MS. */
  timedOut: boolean;
  /** Its page was let go after a while out of sight (SLEEP_AFTER_MS). */
  asleep: boolean;
  /** Its page can play the scenes' smooth previews. */
  smoothPreviews: boolean;
}

const INITIAL: PlayerState = {
  url: null,
  startError: null,
  ready: false,
  playing: false,
  loop: false,
  rate: 1,
  volume: 1,
  muted: false,
  zoom: "fit",
  safeAreas: false,
  grid: false,
  sceneError: null,
  sceneIssues: [],
  loaded: false,
  lastMessage: null,
  timedOut: false,
  asleep: false,
  smoothPreviews: false,
};

/** The project's player iframe: starts its server, keeps it in sync with the store (document,
 *  composition, playhead, selection) and turns its messages into store changes. */
export function usePlayer(workspace: string, slug: string, serverEpoch = 0, visible = true) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [state, setState] = useState<PlayerState>(INITIAL);
  const sceneUnavailable = useTranslations().videoPanel.sceneUnavailable;
  const [attempt, setAttempt] = useState(0);
  const stateRef = useRef(state);
  useEffect(() => { stateRef.current = state; }, [state]);
  const patch = useCallback((p: Partial<PlayerState>) => setState((s) => ({ ...s, ...p })), []);

  usePlayingSignal(state.ready && state.playing);

  const timeline = useTimelineStore((s) => s.timeline);
  const compositionId = useTimelineStore((s) => s.compositionId);
  const selectedClipId = useTimelineStore((s) => (s.selection.clipIds.length === 1 ? s.selection.clipIds[0] : null));

  /** The scene clips that have drawn the frame they are paused on, by clip id. */
  const drawnRef = useRef(new Map<string, number>());
  const send = useCallback((msg: ToPlayerMessage) => {
    // The scenes draw again with another document.
    if (msg.type === "load") drawnRef.current.clear();
    postToPlayer(iframeRef.current, msg);
  }, []);

  const previews = useScenePreviews(workspace, slug, { timeline, compositionId, active: state.ready && state.smoothPreviews && visible, playing: state.playing, send });

  // The document goes to the player coalesced: a burst of edits (the agent's tools, an undo of one)
  // reloads the composition once, with the last state, and a drag reloads it once per frame.
  const loadsRef = useRef<LoadSender | null>(null);
  useEffect(() => {
    const loads = createLoadSender(send, { draggin: isGestureActive });
    loadsRef.current = loads;
    return () => {
      loads.cancel();
      if (loadsRef.current === loads) loadsRef.current = null;
    };
  }, [send]);
  const sendLoad = useCallback<LoadSender["send"]>((tl, comp, opts) => loadsRef.current?.send(tl, comp, opts), []);

  // Panned audio: the clips asking for it get a WAV, and each one ready reaches the page at once.
  usePanSources(workspace, slug);
  useEffect(() => {
    const off = subscribePanSources(() => send({ type: "setPanSources", map: panUrlsFor(workspace, slug) ?? {} }));
    return off;
  }, [workspace, slug, send]);

  // The view stays mounted while hidden: it must not keep playing out of sight.
  const visibleRef = useRef(visible);
  useEffect(() => {
    visibleRef.current = visible;
    if (!visible) send({ type: "pause" });
  }, [visible, send]);

  const sleepTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Out of sight, counts its time to sleep from now. */
  const countToSleep = useCallback(() => {
    clearTimeout(sleepTimer.current);
    if (visibleRef.current) return;
    sleepTimer.current = setTimeout(() => {
      setState((s) => ({ ...s, asleep: true, ready: false, playing: false, loaded: false, lastMessage: null, timedOut: false }));
    }, SLEEP_AFTER_MS);
  }, []);
  /** The agent asked for the player: it wakes if it sleeps. */
  const stayAwake = useCallback(() => {
    setState((s) => (s.asleep ? { ...s, asleep: false } : s));
    countToSleep();
  }, [countToSleep]);
  // Back on screen it wakes. A document that changes out of sight is the agent at work: what its scenes say is
  // still wanted, so that wakes it too.
  const [seen, setSeen] = useState({ visible, timeline });
  if (seen.visible !== visible || seen.timeline !== timeline) {
    setSeen({ visible, timeline });
    if (state.asleep) setState((s) => ({ ...s, asleep: false }));
  }
  useEffect(() => {
    countToSleep();
    return () => clearTimeout(sleepTimer.current);
  }, [visible, timeline, countToSleep]);

  /** Play or pause. Before "ready" the player can't take it, so it is remembered (and the button
   *  shows it) until the ready handler sends it. */
  const wantPlaying = useCallback((playing: boolean) => {
    if (stateRef.current.ready) send({ type: playing ? "play" : "pause" });
    else patch({ playing });
  }, [patch, send]);

  // The project's player server, shared and stopped a moment after the last user (see
  // playerClient.ts for the start/stop race this avoids).
  useEffect(() => {
    let alive = true;
    acquirePlayer(workspace, slug)
      // A different URL is a new server: its page has to load and say "ready" again.
      .then((info) => {
        if (!alive) return;
        setState((s) => (s.url === info.url ? s : { ...s, url: info.url, ready: false, loaded: false, lastMessage: null, timedOut: false }));
      })
      .catch((e) => {
        if (!alive) return;
        const startError = e instanceof Error ? e.message : String(e);
        patch({ startError });
        logVideoEvent(workspace, slug, { level: "error", source: "player", message: `The player didn't start: ${startError}` });
      });
    return () => {
      alive = false;
      releasePlayer(workspace, slug);
    };
  }, [workspace, slug, attempt, serverEpoch, patch]);

  // Never spin forever: no "ready" in time shows what is known instead.
  useEffect(() => {
    if (state.ready || state.startError || state.timedOut || state.asleep) return;
    const id = setTimeout(() => patch({ timedOut: true }), READY_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, [state.ready, state.startError, state.timedOut, state.asleep, attempt, patch]);

  /** Everything the player needs after it (re)loads. */
  const pushAll = useCallback(() => {
    const s = getTimelineState();
    const st = stateRef.current;
    send({ type: "setUi", sceneUnavailable });
    previews.resend();
    send({ type: "setPanSources", map: panUrlsFor(workspace, slug) ?? {} });
    if (s.timeline && s.compositionId) sendLoad(s.timeline, s.compositionId, { now: true });
    send({ type: "setLoop", loop: st.loop });
    send({ type: "setLoopRange", in: s.inPoint, out: s.outPoint });
    send({ type: "setPlaybackRate", rate: st.rate });
    send({ type: "setVolume", volume: st.volume });
    send({ type: "setMuted", muted: st.muted });
    send({ type: "setZoom", zoom: st.zoom });
    send({ type: "setOverlay", safeAreas: st.safeAreas, grid: st.grid, selectedClipId: s.selection.clipIds.length === 1 ? s.selection.clipIds[0] : null });
    send({ type: "seek", frame: getPlayhead() });
  }, [sceneUnavailable, previews, send, sendLoad, workspace, slug]);

  // Repeating follows the In/Out span: marking or clearing it changes what the loop repeats.
  const inPoint = useTimelineStore((s) => s.inPoint);
  const outPoint = useTimelineStore((s) => s.outPoint);
  useEffect(() => {
    send({ type: "setLoopRange", in: inPoint, out: outPoint });
  }, [inPoint, outPoint, send]);

  // The source is checked against the iframe that exists WHEN the message arrives. Capturing
  // the iframe when the effect ran lost every message: the iframe mounts only once the timeline
  // is ready (often after the server's URL arrived), and React may mount a new one later, each
  // with its own window. That left the player on "Starting…" forever.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const win = iframeRef.current?.contentWindow;
      if (!win || event.source !== win || !isPlayerMessage(event.data)) return;
      handle(event.data);
    };
    const handle = (msg: FromPlayerMessage) => {
      if (msg.type !== "frame" && stateRef.current.lastMessage !== msg.type) patch({ lastMessage: msg.type });
      switch (msg.type) {
        case "ready":
          // A new page: whatever the last one reported is gone (it says so again if it persists).
          patch({ ready: true, smoothPreviews: !!msg.smoothPreviews, sceneError: null, sceneIssues: [], timedOut: false });
          pushAll();
          // Play pressed during the wait; pushAll restored everything else.
          if (stateRef.current.playing && visibleRef.current) send({ type: "play" });
          break;
        case "sceneDrawn":
          drawnRef.current.set(msg.clipId, msg.frame);
          break;
        case "frame":
          if (msg.playing) drawnRef.current.clear();
          if (stateRef.current.ready && stateRef.current.playing !== msg.playing) patch({ playing: msg.playing });
          setPlayhead(msg.frame, "player");
          break;
        case "ended":
          patch({ playing: false });
          break;
        case "error":
          patch({ sceneError: { message: msg.message, stack: msg.stack } });
          logVideoEvent(workspace, slug, { level: "error", source: /^Build failed/.test(msg.message) ? "build" : "scene", message: msg.stack ?? msg.message });
          break;
        case "sceneError": {
          const issue: SceneIssue = { id: `scene:${msg.clipId}`, kind: "scene", clipId: msg.clipId, file: msg.file, exportName: msg.exportName, message: msg.message, stack: msg.stack };
          setState((s) => ({ ...s, sceneIssues: [...s.sceneIssues.filter((i) => i.id !== issue.id), issue] }));
          logVideoEvent(workspace, slug, { level: "error", source: "scene", message: `scenes/${msg.file}#${msg.exportName} (clip ${msg.clipId}): ${msg.stack ?? msg.message}` });
          logFrontendWarning(`[video] scene ${msg.file}#${msg.exportName} failed in clip ${msg.clipId}: ${msg.message}`);
          break;
        }
        case "sceneOk": {
          const id = `scene:${msg.clipId}`;
          setState((s) => (s.sceneIssues.some((i) => i.id === id) ? { ...s, sceneIssues: s.sceneIssues.filter((i) => i.id !== id) } : s));
          break;
        }
        case "sceneStutter":
          previews.stutter(msg.clipId);
          break;
        case "buildProblem": {
          const issue: SceneIssue = { id: "build", kind: "build", file: msg.files[0], message: msg.message };
          setState((s) => ({ ...s, sceneIssues: [...s.sceneIssues.filter((i) => i.id !== "build"), issue] }));
          logVideoEvent(workspace, slug, { level: "error", source: "build", message: msg.message });
          logFrontendWarning(`[video] scene build failed${msg.files.length ? ` (${msg.files.join(", ")})` : ""}: ${msg.message.split("\n")[0]}`);
          break;
        }
        case "shaders":
          noteShaderBuild(msg.at, (ms) => logSlowShaders(workspace, slug, ms));
          break;
        case "clipClicked":
          timelineActions.select([msg.clipId]);
          break;
        case "transformDrag":
          // One drag on the canvas is one undo step.
          timelineActions.updateClip(msg.clipId, { transform: msg.transform }, `canvas:${msg.clipId}`);
          break;
        case "bundleRebuilt":
          // The new build is in; what the old one couldn't compile says so again if it still does.
          patch({ sceneError: null, sceneIssues: [] });
          previews.rebuilt();
          pushAll();
          break;
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [patch, previews, pushAll, send, workspace, slug]);

  // The document and composition: the player redraws once per burst, always with the last one.
  useEffect(() => {
    if (state.ready && timeline && compositionId) sendLoad(timeline, compositionId);
  }, [state.ready, timeline, compositionId, sendLoad]);

  // A playhead moved by the user (timeline, keys, inspector) is a seek; the player's own frames
  // are not sent back.
  useEffect(() => {
    if (!state.ready) return;
    return subscribePlayhead((frame, source) => {
      if (source === "user") send({ type: "seek", frame });
    });
  }, [state.ready, send]);

  useEffect(() => {
    if (state.ready) send({ type: "setOverlay", safeAreas: state.safeAreas, grid: state.grid, selectedClipId });
  }, [state.ready, state.safeAreas, state.grid, selectedClipId, send]);

  const durationOf = () => {
    const s = getTimelineState();
    return s.timeline?.compositions.find((c) => c.id === s.compositionId)?.durationInFrames ?? 1;
  };

  const seek = useCallback((frame: number) => {
    setPlayhead(Math.max(0, Math.min(durationOf() - 1, Math.round(frame))));
  }, []);

  const setRate = useCallback((rate: number) => {
    patch({ rate });
    send({ type: "setPlaybackRate", rate });
  }, [patch, send]);

  // Stable while the hook lives (everything it touches is a ref or a stable callback), so the panel
  // and the live player registration don't see it change on every frame or patch.
  const actions = useMemo(() => ({
    toggle: () => {
      // Space always plays forward at the chosen speed, even after shuttling backwards.
      if (!stateRef.current.playing && stateRef.current.rate < 0) setRate(1);
      if (stateRef.current.ready) send({ type: "toggle" });
      else patch({ playing: !stateRef.current.playing });
    },
    play: () => wantPlaying(true),
    pause: () => wantPlaying(false),
    step: (frames: number) => {
      wantPlaying(false);
      seek(getPlayhead() + frames);
    },
    toStart: () => seek(0),
    toEnd: () => seek(durationOf() - 1),
    seek,
    /** L / J: play forwards / backwards, faster on each press (1×, 2×, 4×). K stops. */
    shuttle: (dir: 1 | -1) => {
      const st = stateRef.current;
      const same = st.playing && Math.sign(st.rate) === dir;
      const idx = same ? Math.min(SHUTTLE.length - 1, SHUTTLE.indexOf(Math.abs(st.rate)) + 1) : 0;
      setRate(dir * SHUTTLE[Math.max(0, idx)]);
      wantPlaying(true);
    },
    stopShuttle: () => {
      wantPlaying(false);
      if (stateRef.current.rate < 0 || Math.abs(stateRef.current.rate) > 1) setRate(1);
    },
    setRate,
    setLoop: (loop: boolean) => {
      patch({ loop });
      send({ type: "setLoop", loop });
    },
    setVolume: (volume: number) => {
      patch({ volume, muted: volume === 0 });
      send({ type: "setVolume", volume });
      send({ type: "setMuted", muted: volume === 0 });
    },
    setMuted: (muted: boolean) => {
      patch({ muted });
      send({ type: "setMuted", muted });
    },
    setZoom: (zoom: PlayerZoom) => {
      patch({ zoom });
      send({ type: "setZoom", zoom });
    },
    setSafeAreas: (safeAreas: boolean) => patch({ safeAreas }),
    setGrid: (grid: boolean) => patch({ grid }),
    setFullscreen: (on: boolean) => setPlayerFullscreen(on),
    dismissError: () => patch({ sceneError: null }),
    retry: () => {
      setState((s) => ({ ...s, url: null, startError: null, ready: false, playing: false, loaded: false, lastMessage: null, timedOut: false }));
      void resetPlayer(workspace, slug).then(() => setAttempt((a) => a + 1));
    },
    frameLoaded: () => patch({ loaded: true }),
  }), [patch, wantPlaying, seek, setRate, send, workspace, slug]);

  // The agent's video tools drive this same player.
  const actionsRef = useRef(actions);
  useEffect(() => { actionsRef.current = actions; });
  useEffect(
    () =>
      registerLivePlayer({
        workspace,
        slug,
        iframe: () => iframeRef.current,
        state: () => {
          stayAwake();
          return stateRef.current;
        },
        actions: () => {
          stayAwake();
          return actionsRef.current;
        },
        realScenes: (run) => {
          loadsRef.current?.flush();
          return previews.without(run);
        },
        scenesDrawn: async (clipIds, frame, ms) => {
          const until = Date.now() + ms;
          while (!clipIds.every((id) => drawnRef.current.get(id) === frame)) {
            if (Date.now() > until) return false;
            await new Promise((r) => setTimeout(r, 50));
          }
          return true;
        },
        cleanOverlay: async (run) => {
          send({ type: "setOverlay", safeAreas: false, grid: false, selectedClipId: null });
          // A frame for the player to redraw without them.
          await new Promise((r) => setTimeout(r, 80));
          try {
            return await run();
          } finally {
            const st = stateRef.current;
            const { clipIds } = getTimelineState().selection;
            send({ type: "setOverlay", safeAreas: st.safeAreas, grid: st.grid, selectedClipId: clipIds.length === 1 ? clipIds[0] : null });
          }
        },
      }),
    [workspace, slug, previews, send, stayAwake],
  );

  return { iframeRef, state, actions };
}

export type PlayerActions = ReturnType<typeof usePlayer>["actions"];
