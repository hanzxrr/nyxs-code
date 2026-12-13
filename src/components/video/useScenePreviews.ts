import { useEffect, useMemo } from "react";
import { logFrontendWarning } from "@/lib/logs";
import type { ToPlayerMessage } from "@/lib/video/playerProtocol";
import { onScenePreview, requestScenePreview, stopScenePreviews } from "@/lib/video/scenePreview";
import { ScenePreviewFeed, setScenePreviewFeed } from "@/lib/video/scenePreviewFeed";
import { flushSave, getPlayhead, subscribePlayhead } from "@/lib/video/timelineStore";
import type { Timeline } from "@/lib/video/timelineSchema";

interface Options {
  timeline: Timeline | null;
  compositionId: string | null;
  /** On screen, with its page up. */
  active: boolean;
  playing: boolean;
  send: (msg: ToPlayerMessage) => void;
}

const samePath = (a: string, b: string) => a.replace(/\\/g, "/").toLowerCase() === b.replace(/\\/g, "/").toLowerCase();

/** The open project's smooth scene previews: asked for, and handed to the player as they come. */
export function useScenePreviews(workspace: string, slug: string, { timeline, compositionId, active, playing, send }: Options): ScenePreviewFeed {
  const feed = useMemo(
    () =>
      new ScenePreviewFeed({
        request: (request) => requestScenePreview(workspace, slug, request),
        save: flushSave,
        playhead: getPlayhead,
        send: (previews) => send({ type: "setScenePreviews", previews }),
        warn: logFrontendWarning,
      }),
    [workspace, slug, send],
  );

  useEffect(() => {
    setScenePreviewFeed(feed);
    const listening = onScenePreview((s) => {
      if (s.slug === slug && samePath(s.workspace, workspace)) feed.heard(s);
    }).catch((e: unknown) => {
      // Without news each request still answers what is ready.
      logFrontendWarning(`[video] no news of the smooth previews: ${e instanceof Error ? e.message : String(e)}`);
      return () => {};
    });
    const off = subscribePlayhead((_frame, source) => {
      if (source === "user") feed.moved();
    });
    return () => {
      off();
      setScenePreviewFeed(null);
      feed.dispose();
      void listening.then((unlisten) => unlisten());
      void stopScenePreviews(workspace, slug).catch(() => {});
    };
  }, [feed, workspace, slug]);

  // Before the document itself reaches the player (usePlayer sends it in a later effect), so it never plays what a
  // scene looked like before the change.
  useEffect(() => {
    if (timeline && compositionId) feed.document(timeline, compositionId);
  }, [feed, timeline, compositionId]);
  useEffect(() => feed.setActive(active), [feed, active]);
  useEffect(() => feed.setPlaying(playing), [feed, playing]);

  return feed;
}
