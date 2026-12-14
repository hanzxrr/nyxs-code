import { useEffect, useState } from "react";
import { pageInfo } from "@/lib/rich/pageInfo";
import { cn } from "@/lib/utils";

/** The photo of a place or a dish: its own address, or the one its page shows of itself. Takes no
 *  room when there is none. */
export function PagePhoto({ image, page, alt, className }: { image?: string; page?: string; alt: string; className: string }) {
  const [fromPage, setFromPage] = useState<string | null | undefined>(undefined);
  const [broken, setBroken] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const own = image && broken !== image ? image : undefined;
  useEffect(() => {
    if (own || !page) return;
    let alive = true;
    void pageInfo(page).then((p) => alive && setFromPage(p.image ?? null));
    return () => {
      alive = false;
    };
  }, [own, page]);
  const src = own ?? (fromPage && fromPage !== broken ? fromPage : undefined);
  const waiting = !src && !!page && fromPage === undefined;
  if (!src && !waiting) return null;
  return (
    <span className={cn("block shrink-0 overflow-hidden bg-bg-200", waiting && "animate-pulse", className)}>
      {src && (
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          onLoad={() => setShown(true)}
          onError={() => setBroken(src)}
          className={cn("h-full w-full object-cover transition-opacity duration-300", shown ? "opacity-100" : "opacity-0")}
        />
      )}
    </span>
  );
}
