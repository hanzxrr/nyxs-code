import { memo, useEffect, useRef } from "react";
import { PREVIEW_ORIGIN } from "@/lib/previewWebview";
import { useUserTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { boardSrc } from "@/lib/artifacts/design/designStore";
import { boardFrames } from "@/lib/artifacts/design/frames";
import type { ArtboardItem } from "@/lib/artifacts/design/model";

/** An artboard on the canvas: its page in a frame with the editor's engine, at its size (the
 *  canvas's zoom scales it). The frame is given its tool, so a page being played answers clicks
 *  itself; `inert` turns its pointer off while another tool draws over it. */
export const ArtboardFrame = memo(function ArtboardFrame({
  artifactId,
  item,
  nonce,
  tool,
  inert,
  frameKey = item.id,
}: {
  artifactId: string;
  item: ArtboardItem;
  nonce: number;
  tool: "select" | "play" | "none";
  inert: boolean;
  /** The map key it registers under (another frame of the same board uses its own). */
  frameKey?: string;
}) {
  const ref = useRef<HTMLIFrameElement>(null);
  const { mode } = useUserTheme();
  useEffect(() => {
    const f = ref.current;
    if (!f) return;
    boardFrames.set(frameKey, f);
    return () => {
      if (boardFrames.get(frameKey) === f) boardFrames.delete(frameKey);
    };
  }, [frameKey]);
  // The engine's tool, sent again whenever the frame loads.
  const sendTool = () => ref.current?.contentWindow?.postMessage({ source: "nyxs-design", id: 0, cmd: "tool", tool: tool === "none" ? "create" : tool }, "*");
  useEffect(sendTool);
  return (
    <iframe
      ref={ref}
      src={boardSrc(PREVIEW_ORIGIN, artifactId, item.source === "main" ? "main" : item.id, nonce)}
      aria-label={item.title}
      sandbox="allow-scripts allow-forms"
      onLoad={sendTool}
      className={cn("block h-full w-full border-0 bg-white", inert && "pointer-events-none")}
      style={{ colorScheme: mode, borderRadius: item.radius ? item.radius : undefined }}
    />
  );
});
