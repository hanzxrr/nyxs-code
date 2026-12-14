import { memo, useEffect, useState } from "react";
import { ImageLightbox } from "@/components/ImageLightbox";
import { useTranslations } from "@/lib/i18n";
import { copyText } from "@/lib/rich/copyText";
import { drawMermaid, type DiagramPicture } from "@/lib/rich/mermaid";
import { useThemeVersion } from "@/lib/rich/themeVersion";
import { CodeBlock } from "../markdown";
import { CardAction, CopyAction } from "./CardAction";
import { CardSkeleton } from "./CardSkeleton";

/** A ```mermaid block, drawn as the diagram it describes. One with an error shows its code. */
export const MermaidCard = memo(function MermaidCard({ code, closed }: { code: string; closed: boolean }) {
  const t = useTranslations().richBlocks;
  const tx = useTranslations().messageExtra;
  const theme = useThemeVersion();
  const [picture, setPicture] = useState<DiagramPicture | null>(null);
  const [failed, setFailed] = useState(false);
  const [asCode, setAsCode] = useState(false);
  const [large, setLarge] = useState(false);

  useEffect(() => {
    if (!closed) return;
    let alive = true;
    drawMermaid(code).then(
      (p) => {
        if (!alive) return;
        setPicture(p);
        setFailed(false);
      },
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [code, closed, theme]);

  if (failed) {
    return (
      <div className="my-3">
        <p className="text-[13px] text-text-400">{t.diagramFailed}</p>
        <CodeBlock lang="mermaid" content={code} />
      </div>
    );
  }
  if (!closed || !picture) return <CardSkeleton kind="diagram" label={t.drawing} />;
  return (
    <div className="my-3 w-full overflow-hidden rounded-[8px] border border-bg-300 bg-bg-100">
      <div className="flex items-center justify-end gap-0.5 px-1.5 pt-1.5">
        {asCode ? (
          <CopyAction label={tx.copy} copy={() => copyText(code)} />
        ) : (
          <CardAction icon="Expand" label={t.enlarge} onClick={() => setLarge(true)} />
        )}
        <CardAction icon={asCode ? "Diagram" : "Code"} label={asCode ? t.showDiagram : t.showCode} onClick={() => setAsCode((c) => !c)} />
      </div>
      {asCode ? (
        <pre className="px-4 pb-4 font-mono text-[13px] leading-relaxed text-text-200 whitespace-pre-wrap [overflow-wrap:anywhere]">{code}</pre>
      ) : (
        <button type="button" onClick={() => setLarge(true)} aria-label={t.enlarge} className="block w-full cursor-zoom-in px-4 pb-4">
          <img src={picture.src} alt={t.diagram} width={picture.width} height={picture.height} className="mx-auto h-auto max-w-full" />
        </button>
      )}
      {large && <ImageLightbox src={enlarged(picture)} alt={t.diagram} onClose={() => setLarge(false)} />}
    </div>
  );
});

/** The same drawing at twice its size, for the viewer (which only ever shrinks a picture). */
function enlarged({ src, width, height }: DiagramPicture): string {
  return src
    .replace(encodeURIComponent(`width="${width}"`), encodeURIComponent(`width="${width * 2}"`))
    .replace(encodeURIComponent(`height="${height}"`), encodeURIComponent(`height="${height * 2}"`));
}
