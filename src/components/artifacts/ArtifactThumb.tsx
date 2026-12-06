import { useEffect, useRef, useState } from "react";
import { artifactSrc, artifactThumbSrc } from "@/lib/artifacts/artifactStore";
import type { Artifact } from "@/lib/artifacts/types";
import { cn } from "@/lib/utils";
import { useUserTheme } from "@/lib/theme";

/** The size the page is laid out at (the card's 2:1) before it's scaled into the card. */
const PAGE_WIDTH = 1280;

/** A card's picture of the artifact: the one taken when it was last open, else the page itself,
 *  scaled down and still, once the card scrolls into view. */
export function ArtifactThumb({ artifact, className }: { artifact: Artifact; className?: string }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  const [scale, setScale] = useState(0);
  const [imgFailed, setImgFailed] = useState(false);
  const useImage = artifact.thumb && !imgFailed;
  const { mode } = useUserTheme();

  useEffect(() => {
    const box = boxRef.current;
    if (!box || useImage) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setSeen(true);
    });
    io.observe(box);
    const ro = new ResizeObserver(() => setScale(box.clientWidth / PAGE_WIDTH));
    ro.observe(box);
    return () => {
      io.disconnect();
      ro.disconnect();
    };
  }, [useImage]);

  return (
    <div ref={boxRef} className={cn("relative overflow-hidden bg-bg-200", className)} data-testid="artifact-thumb">
      {useImage ? (
        <img
          src={artifactThumbSrc(artifact)}
          alt=""
          draggable={false}
          onError={() => setImgFailed(true)}
          className="pointer-events-none size-full select-none object-cover object-top"
        />
      ) : (
        seen &&
        scale > 0 && (
          <iframe
            src={artifactSrc(artifact)}
            title=""
            aria-hidden
            tabIndex={-1}
            sandbox="allow-scripts"
            loading="lazy"
            className="pointer-events-none absolute left-0 top-0 origin-top-left border-0 bg-white"
            style={{ width: PAGE_WIDTH, height: PAGE_WIDTH / 2, transform: `scale(${scale})`, colorScheme: mode }}
          />
        )
      )}
    </div>
  );
}
