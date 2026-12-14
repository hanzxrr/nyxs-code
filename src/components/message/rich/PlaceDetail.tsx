import { ArrowLeft, ArrowRight, Globe, MapPin, Phone } from "lucide-react";
import { ClaudeIcon } from "@/components/ui/ClaudeIcon";
import { useTranslations } from "@/lib/i18n";
import { openChatLink, openExternalUrl } from "@/lib/openExternal";
import { siteName } from "@/lib/rich/links";
import { directionsUrl, type Place } from "@/lib/rich/places";
import { cn } from "@/lib/utils";
import { PRIMARY } from "./buttons";
import { PlaceFacts } from "./PlaceFacts";
import { PlacePhotos } from "./PlacePhotos";

const ICON = "grid place-items-center rounded-[6px] bg-bg-200 text-text-200 transition-colors enabled:hover:bg-bg-300 disabled:opacity-40";
const LINE = "flex items-start gap-2 text-left text-[13px] leading-[18px] text-text-300";

/** The place picked on the map, in place of the list: what to do with it first, what is known of it
 *  below, and the way to the ones around it always in sight. */
export function PlaceDetail({ place, at, total, onMove, onClose }: { place: Place; at: number; total: number; onMove: (i: number) => void; onClose: () => void }) {
  const t = useTranslations().richBlocks;
  const { url } = place;
  const notes = [place.text, ...place.tips].filter(Boolean);
  return (
    <>
      <button
        type="button"
        onClick={onClose}
        aria-label={t.backToList}
        className="absolute right-2 top-2 z-10 grid h-7 w-7 place-items-center rounded-[8px] bg-bg-0 text-text-200 shadow-md transition-colors hover:bg-bg-200"
      >
        <ClaudeIcon name="X" className="h-4 w-4" />
      </button>
      <div className="min-h-0 flex-1 animate-fade-in overflow-y-auto [scrollbar-width:none]">
        <PlacePhotos place={place} className="h-36 w-full" />
        <div className="flex flex-col gap-3 p-4">
          <div className="flex flex-col gap-0.5">
            <p className="text-[15px] font-medium leading-5 text-text-100">{place.name}</p>
            <PlaceFacts place={place} />
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => openExternalUrl(directionsUrl(place))} className={PRIMARY}>
              {t.directions}
            </button>
            {url && (
              <button type="button" onClick={() => openChatLink(url)} aria-label={t.website} className={cn(ICON, "h-7 w-7")}>
                <Globe className="h-4 w-4" aria-hidden />
              </button>
            )}
          </div>
          {notes.length > 0 && (
            <div className="flex flex-col gap-1 text-[13px] leading-[18px] text-text-200">
              <p className="text-text-400">{t.notes}</p>
              {notes.map((n, i) => (
                <p key={i}>{n}</p>
              ))}
            </div>
          )}
          {place.address && (
            <p className={LINE}>
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-400" aria-hidden />
              {place.address}
            </p>
          )}
          {place.phone && (
            <p className={LINE}>
              <Phone className="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-400" aria-hidden />
              {place.phone}
            </p>
          )}
          {url && (
            <button type="button" onClick={() => openChatLink(url)} className={cn(LINE, "hover:text-text-100 hover:underline")}>
              <Globe className="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-400" aria-hidden />
              <span className="min-w-0 truncate">{siteName(url)}</span>
            </button>
          )}
        </div>
      </div>
      {total > 1 && (
        <div className="flex shrink-0 items-center justify-between border-t border-bg-300 px-3 py-2">
          <button type="button" disabled={at === 0} onClick={() => onMove(at - 1)} aria-label={t.previousPlace} className={cn(ICON, "h-7 w-7")}>
            <ArrowLeft className="h-4 w-4" aria-hidden />
          </button>
          <span className="text-[13px] tabular-nums text-text-400">{t.placeOf.replace("{n}", String(at + 1)).replace("{total}", String(total))}</span>
          <button type="button" disabled={at === total - 1} onClick={() => onMove(at + 1)} aria-label={t.nextPlace} className={cn(ICON, "h-7 w-7")}>
            <ArrowRight className="h-4 w-4" aria-hidden />
          </button>
        </div>
      )}
    </>
  );
}
