import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, MapPin } from "lucide-react";
import { ImageLightbox } from "@/components/ImageLightbox";
import { useTranslations } from "@/lib/i18n";
import { morePhotos, placePhoto } from "@/lib/rich/placePhoto";
import type { Place } from "@/lib/rich/places";
import { downloadImage } from "@/lib/saveImage";
import { cn } from "@/lib/utils";

const ARROW = "absolute top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-[8px] bg-bg-0 text-text-200 opacity-0 shadow-md transition-opacity hover:bg-bg-200 focus-visible:opacity-100 group-hover/photos:opacity-100";

/** The photos of the place open, one at a time; a click opens them large. */
export function PlacePhotos({ place, className }: { place: Place; className: string }) {
  const t = useTranslations().richBlocks;
  const tx = useTranslations().messageExtra;
  const [found, setFound] = useState<string[] | null>(place.image ? [place.image] : null);
  const [broken, setBroken] = useState<string[]>([]);
  const [shown, setShown] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const [large, setLarge] = useState(false);
  useEffect(() => {
    let alive = true;
    const add = (photos: string[]) => alive && setFound((f) => [...new Set([...(f ?? []), ...photos])]);
    void placePhoto(place).then((p) => add(p ? [p] : []));
    void morePhotos(place).then(add);
    return () => {
      alive = false;
    };
  }, [place]);

  const photos = found?.filter((p) => !broken.includes(p)) ?? [];
  const now = Math.min(at, photos.length - 1);
  const src = photos[now];
  if (!src) {
    return (
      <span className={cn("block shrink-0", found ? "relative bg-bg-200" : "bone", className)}>
        {found && <MapPin className="absolute left-1/2 top-1/2 h-6 w-6 -translate-x-1/2 -translate-y-1/2 text-text-500" strokeWidth={1.75} aria-hidden />}
      </span>
    );
  }
  return (
    <div className={cn("group/photos relative shrink-0 overflow-hidden", shown ? "bg-bg-200" : "bone", className)}>
      <button type="button" onClick={() => setLarge(true)} aria-label={tx.openImage} className="block h-full w-full cursor-zoom-in">
        <img
          src={src}
          alt={place.name}
          referrerPolicy="no-referrer"
          onLoad={() => setShown(src)}
          onError={() => setBroken((b) => [...b, src])}
          className={cn("relative h-full w-full object-cover transition-opacity duration-300", shown === src ? "opacity-100" : "opacity-0")}
        />
      </button>
      {photos.length > 1 && (
        <>
          {now > 0 && (
            <button type="button" onClick={() => setAt(now - 1)} aria-label={t.previousImage} className={cn(ARROW, "left-2")}>
              <ChevronLeft className="h-4 w-4" />
            </button>
          )}
          {now < photos.length - 1 && (
            <button type="button" onClick={() => setAt(now + 1)} aria-label={t.nextImage} className={cn(ARROW, "right-2")}>
              <ChevronRight className="h-4 w-4" />
            </button>
          )}
          <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center gap-1.5 bg-gradient-to-t from-black/35 to-transparent pb-2.5 pt-6">
            {photos.map((p, i) => (
              <span key={p} className={cn("h-1.5 w-1.5 rounded-full", i === now ? "bg-white" : "bg-white/50")} />
            ))}
          </span>
        </>
      )}
      {large && (
        <ImageLightbox
          src={src}
          alt={place.name}
          onClose={() => setLarge(false)}
          series={{ at: now, total: photos.length, onMove: setAt, onSave: () => void downloadImage(src, src, place.name).catch((e) => console.error("saving the image failed", e)) }}
        />
      )}
    </div>
  );
}
