import { useCallback, useEffect, useRef, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { assetFrame } from "@/lib/video/videoApi";
import type { Asset } from "@/lib/video/timelineSchema";

/** The asset's own picture at a moment, for scrubbing a card without adding it. Requests are
 *  rounded to a quarter second (so the cache answers most of them) and only one is in flight:
 *  moving on always asks for the newest spot instead of queueing every pixel. */
export function useAssetPreview(workspace: string, slug: string, asset: Asset) {
  const [url, setUrl] = useState<string | null>(null);
  const flow = useRef({ busy: false, next: null as number | null, alive: true });
  useEffect(() => {
    const f = flow.current;
    f.alive = true;
    return () => {
      f.alive = false;
    };
  }, []);

  const request = useCallback(
    (secs: number) => {
      const f = flow.current;
      f.next = secs;
      if (f.busy) return;
      const pump = () => {
        if (!f.alive || f.next === null) {
          f.busy = false;
          return;
        }
        const at = f.next;
        f.next = null;
        f.busy = true;
        assetFrame(workspace, slug, asset.id, Math.round(at * 4) / 4)
          .then((path) => {
            if (f.alive) setUrl(convertFileSrc(path));
          })
          .catch(() => undefined)
          .finally(pump);
      };
      pump();
    },
    [workspace, slug, asset.id],
  );

  const reset = useCallback(() => setUrl(null), []);
  return { url, request, reset };
}
