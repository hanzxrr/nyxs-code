import { memo, useEffect, useRef, useState } from "react";
import { PREVIEW_ORIGIN } from "@/lib/previewWebview";
import { useUserTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { boardSrc } from "@/lib/artifacts/design/designStore";
import { boardFrames } from "@/lib/artifacts/design/frames";
import { ask } from "@/lib/artifacts/design/boardBridge";
import { useTranslations } from "@/lib/i18n";
import { radiusCss, type ArtboardItem } from "@/lib/artifacts/design/model";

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
  const t = useTranslations().design;
  // A load whose page has no engine (an error page, a file that couldn't be read) says so, with
  // a way to try again.
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const f = ref.current;
    if (!f) return;
    boardFrames.set(frameKey, f);
    return () => {
      if (boardFrames.get(frameKey) === f) boardFrames.delete(frameKey);
    };
  }, [frameKey, retry]);
  // The engine's tool, sent again whenever the frame loads.
  const sendTool = () => ref.current?.contentWindow?.postMessage({ source: "nyxs-design", id: 0, cmd: "tool", tool: tool === "none" ? "create" : tool }, "*");
  useEffect(sendTool);
  const loaded = () => {
    sendTool();
    const f = ref.current;
    void ask<boolean>(f, "ping").then((ok) => {
      if (ref.current === f) setFailed(ok !== true);
    });
  };
  return (
    <>
      <iframe
        ref={ref}
        key={retry}
        src={boardSrc(PREVIEW_ORIGIN, artifactId, item.source === "main" ? "main" : item.id, nonce + retry * 1000)}
        aria-label={item.title}
        sandbox="allow-scripts allow-forms"
        onLoad={loaded}
        className={cn("block h-full w-full border-0", item.frameless ? "bg-transparent" : "bg-white", inert && "pointer-events-none")}
        style={{ colorScheme: mode, borderRadius: radiusCss(item.radius) }}
      />
      {failed && (
        <div role="alert" className="pointer-events-auto absolute inset-0 flex flex-col items-center justify-center gap-3 bg-bg-100 p-6 text-center">
          <p className="max-w-[320px] text-[13px] text-text-300">{t.artboardLoadFailed}</p>
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => {
              setFailed(false);
              setRetry((r) => r + 1);
            }}
            className="flex h-8 items-center rounded-[6px] border border-bg-300 bg-bg-0 px-3 text-[13px] text-text-100 hover:bg-bg-200"
          >
            {t.retry}
          </button>
        </div>
      )}
    </>
  );
});
