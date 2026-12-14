import { useEffect, useState } from "react";
import { MapPin } from "lucide-react";
import { placePhoto } from "@/lib/rich/placePhoto";
import type { Place } from "@/lib/rich/places";
import { cn } from "@/lib/utils";

/** The photo of a place, sweeping while it is looked for. Without one its room stays, with a pin,
 *  so the cards beside it line up; `collapse` gives the room back instead. */
export function PlacePhoto({ place, className, collapse = false }: { place: Place; className: string; collapse?: boolean }) {
  const [found, setFound] = useState<string | null | undefined>(undefined);
  const [broken, setBroken] = useState<string[]>([]);
  const [shown, setShown] = useState(false);
  const own = place.image && !broken.includes(place.image) ? place.image : undefined;
  useEffect(() => {
    if (own) return;
    let alive = true;
    void placePhoto(place).then((p) => alive && setFound(p));
    return () => {
      alive = false;
    };
  }, [own, place]);
  const src = own ?? (found && !broken.includes(found) ? found : undefined);
  const none = !src && found !== undefined;
  if (none && collapse) return null;
  return (
    <span className={cn("relative block shrink-0 overflow-hidden", shown || none ? "bg-bg-200" : "bone", className)}>
      {none && <MapPin className="absolute left-1/2 top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 text-text-500" strokeWidth={1.75} aria-hidden />}
      {src && (
        <img
          src={src}
          alt=""
          referrerPolicy="no-referrer"
          onLoad={() => setShown(true)}
          onError={() => {
            setShown(false);
            setBroken((b) => [...b, src]);
          }}
          className={cn("relative h-full w-full object-cover transition-opacity duration-300", shown ? "opacity-100" : "opacity-0")}
        />
      )}
    </span>
  );
}
