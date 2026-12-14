import { memo, useState } from "react";
import { ImageOff } from "lucide-react";
import { ImageLightbox } from "@/components/ImageLightbox";
import { useTranslations } from "@/lib/i18n";
import type { GalleryImage } from "@/lib/rich/gallery";
import { publicPage, siteName } from "@/lib/rich/links";
import { downloadImage } from "@/lib/saveImage";
import { useImageSource } from "@/lib/useImageSource";
import { cn } from "@/lib/utils";

/** The pictures the mosaic shows; the rest wait behind a "+N" on the last one. */
const SHOWN = 5;

/** Where each picture goes in a 4 by 2 mosaic, by how many it shows: the first one is the large one. */
const LAYOUTS: Record<number, string[]> = {
  2: ["col-span-2 row-span-2", "col-span-2 row-span-2"],
  3: ["col-span-2 row-span-2", "col-span-2", "col-span-2"],
  4: ["col-span-2 row-span-2", "col-span-2", "", ""],
  5: ["col-span-2 row-span-2", "", "", "", ""],
};

function Tile({ image, more, whole, className, onOpen }: { image: GalleryImage; more: number; whole: boolean; className: string; onOpen: () => void }) {
  const t = useTranslations().messageExtra;
  const source = useImageSource(image.src);
  const [shown, setShown] = useState(false);
  const [broken, setBroken] = useState(false);
  const page = publicPage(image.src);
  // The site, not the server its pictures come from.
  const site = page && siteName(page.href).replace(/^(?:thumb|upload|images?|img|static|media|cdn)\d*\.(?=.*\.)/, "");
  const failed = broken || source.state === "failed";
  const url = source.state === "ready" && !broken ? source.url : null;
  return (
    <button
      type="button"
      disabled={!url}
      onClick={onOpen}
      aria-label={image.alt ? `${t.openImage}: ${image.alt}` : t.openImage}
      className={cn("relative min-h-0 min-w-0 overflow-hidden bg-bg-200 enabled:cursor-zoom-in", !shown && !failed && "bone", className)}
    >
      {url && (
        <img
          src={url}
          alt={image.alt}
          referrerPolicy="no-referrer"
          onLoad={() => setShown(true)}
          onError={() => setBroken(true)}
          className={cn("absolute inset-0 h-full w-full transition-opacity duration-300", whole ? "object-contain" : "object-cover", shown ? "opacity-100" : "opacity-0")}
        />
      )}
      {failed && (
        <span className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 px-2 text-[12px] leading-4 text-text-400">
          <ImageOff className="h-4 w-4 shrink-0" aria-hidden />
          <span className="line-clamp-2 text-center">{image.alt || t.imageUnavailable}</span>
        </span>
      )}
      {shown && !more && site && <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/60 to-transparent px-2.5 pb-1.5 pt-6 text-right text-[12px] leading-4 text-white">{site}</span>}
      {more > 0 && <span className="absolute inset-0 grid place-items-center bg-black/50 text-[20px] font-medium text-white">+{more}</span>}
    </button>
  );
}

/** The picture open over the app. A local file is read here too, so going on from one to the next
 *  works for those behind the "+N". */
function Viewer({ images, at, onMove, onClose }: { images: GalleryImage[]; at: number; onMove: (i: number) => void; onClose: () => void }) {
  const { src, alt } = images[at];
  const source = useImageSource(src);
  const url = source.state === "ready" ? source.url : null;
  return (
    <ImageLightbox
      src={url ?? ""}
      alt={alt}
      onClose={onClose}
      series={{ at, total: images.length, onMove, onSave: url ? () => void downloadImage(url, src, alt).catch((e) => console.error("saving the image failed", e)) : undefined }}
    />
  );
}

/** Several pictures together in a reply: a mosaic (two are shown whole, to compare them), and each one large with the ones around it. */
export const ImageGallery = memo(function ImageGallery({ images }: { images: GalleryImage[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const tiles = images.slice(0, SHOWN);
  return (
    <div className="my-3">
      <div className={cn("grid max-h-[480px] w-full grid-cols-4 grid-rows-2 gap-1 overflow-hidden rounded-[8px]", tiles.length === 2 ? "aspect-[3/1]" : "aspect-[2/1]")}>
        {tiles.map((image, i) => (
          <Tile key={i} image={image} more={i === SHOWN - 1 ? images.length - SHOWN : 0} whole={tiles.length === 2} className={LAYOUTS[tiles.length][i]} onOpen={() => setOpen(i)} />
        ))}
      </div>
      {open !== null && <Viewer images={images} at={open} onMove={setOpen} onClose={() => setOpen(null)} />}
    </div>
  );
});
