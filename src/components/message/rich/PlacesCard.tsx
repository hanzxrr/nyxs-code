import { memo, useEffect, useMemo, useState } from "react";
import { ChevronLeft, Globe, MapPin, Phone, Star } from "lucide-react";
import { getLanguage, useTranslations } from "@/lib/i18n";
import { openChatLink, openExternalUrl } from "@/lib/openExternal";
import { locate } from "@/lib/rich/geocode";
import { siteName } from "@/lib/rich/links";
import { directionsUrl, parsePlaces, type LngLat, type Place } from "@/lib/rich/places";
import { cn } from "@/lib/utils";
import { CodeBlock } from "../markdown";
import { PRIMARY, SECONDARY } from "./buttons";
import { Drawing } from "./Drawing";
import { PagePhoto } from "./PagePhoto";
import { PlacesMap } from "./PlacesMap";
import { Segments } from "./Segments";

function Facts({ place }: { place: Place }) {
  const { rating, reviews, type } = place;
  if (!rating && !type) return null;
  const locale = getLanguage();
  return (
    <span className="flex min-w-0 items-center gap-1 text-[12px] leading-4 text-text-400">
      {rating && (
        <span className="flex shrink-0 items-center gap-1 text-text-300">
          {new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(rating)}
          <Star className="h-3 w-3 fill-current" aria-hidden />
          {reviews && `(${new Intl.NumberFormat(locale, { notation: reviews >= 10_000 ? "compact" : "standard" }).format(reviews)})`}
        </span>
      )}
      {rating && type && <span aria-hidden>·</span>}
      {type && <span className="truncate">{type}</span>}
    </span>
  );
}

function Links({ place }: { place: Place }) {
  const t = useTranslations().richBlocks;
  const { url } = place;
  return (
    <div className="flex flex-wrap gap-1.5 pt-1">
      <button type="button" onClick={() => openExternalUrl(directionsUrl(place))} className={PRIMARY}>
        {t.directions}
      </button>
      {url && (
        <button type="button" onClick={() => openChatLink(url)} aria-label={`${t.website}: ${siteName(url)}`} className={SECONDARY}>
          <Globe className="h-3.5 w-3.5" aria-hidden />
          {t.website}
        </button>
      )}
    </div>
  );
}

/** The place picked on the map, in place of the list. */
function Detail({ place, onBack }: { place: Place; onBack: () => void }) {
  const t = useTranslations().richBlocks;
  const line = "flex gap-1.5 text-[12px] leading-4 text-text-400";
  return (
    <div className="flex h-full max-h-[inherit] flex-col overflow-y-auto custom-scrollbar">
      <button type="button" onClick={onBack} className="flex shrink-0 items-center gap-1 px-3 py-2 text-[12px] text-text-400 transition-colors hover:text-text-100">
        <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
        {t.backToList}
      </button>
      <PagePhoto image={place.image} page={place.url} alt={place.name} className="mx-3 h-32 rounded-[6px]" />
      <div className="flex flex-col gap-2 p-3">
        <div className="flex flex-col gap-0.5">
          <p className="text-[14px] font-medium leading-5 text-text-100">{place.name}</p>
          <Facts place={place} />
        </div>
        {place.text && <p className="text-[13px] leading-[19px] text-text-300">{place.text}</p>}
        {place.tips.length > 0 && <p className="text-[12px] leading-4 text-text-400">{place.tips.join("  ·  ")}</p>}
        {place.address && (
          <p className={line}>
            <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
            {place.address}
          </p>
        )}
        {place.phone && (
          <p className={line}>
            <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden />
            {place.phone}
          </p>
        )}
        <Links place={place} />
      </div>
    </div>
  );
}

function PlaceCards({ places }: { places: Place[] }) {
  return (
    <div className="grid gap-2 p-2 @min-[34rem]:grid-cols-2 @min-[60rem]:grid-cols-3">
      {places.map((p, i) => (
        <div key={i} className="flex flex-col overflow-hidden rounded-[6px] border border-bg-300 bg-bg-100">
          <PagePhoto image={p.image} page={p.url} alt={p.name} className="h-40" />
          <div className="flex flex-1 flex-col gap-1.5 p-3">
            <p className="text-[14px] font-medium leading-5 text-text-100">{p.name}</p>
            <Facts place={p} />
            {p.text && <p className="text-[13px] leading-[19px] text-text-300">{p.text}</p>}
            {p.tips.length > 0 && <p className="text-[12px] leading-4 text-text-400">{p.tips.join("  ·  ")}</p>}
            <div className="mt-auto">
              <Links place={p} />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** A ```places block: the places on a map with their list, or as cards with their photos. */
export const PlacesCard = memo(function PlacesCard({ source, closed }: { source: string; closed: boolean }) {
  const t = useTranslations().richBlocks;
  const data = useMemo(() => (closed ? parsePlaces(source) : null), [source, closed]);
  const mappable = !!data?.places.some((p) => p.at || p.address);
  const [view, setView] = useState<"map" | "cards">("map");
  const [spots, setSpots] = useState<(LngLat | null)[]>([]);
  const [active, setActive] = useState(-1);
  const onMap = mappable && view === "map";

  useEffect(() => {
    if (!data || !onMap) return;
    let alive = true;
    const count = data.places.length;
    data.places.forEach((p, i) => {
      void locate(p).then((at) => {
        if (alive && at) setSpots((s) => Array.from({ length: count }, (_, k) => (k === i ? at : (s[k] ?? null))));
      });
    });
    return () => {
      alive = false;
    };
  }, [data, onMap]);

  if (!closed) return <Drawing label={t.drawing} />;
  if (!data) return <CodeBlock lang="json" content={source} />;
  const { places, title } = data;
  const picked = places[active];

  return (
    <div className="@container my-3 w-full overflow-hidden rounded-[8px] border border-bg-300 bg-bg-0">
      {(title || mappable) && (
        <div className="flex min-h-11 items-center justify-between gap-3 border-b border-bg-300 py-2 pl-4 pr-2">
          <p className="min-w-0 truncate text-[14px] font-medium text-text-100">{title}</p>
          {mappable && (
            <Segments
              value={view}
              onChange={setView}
              label={t.view}
              options={[
                { value: "map", label: t.map },
                { value: "cards", label: t.cards },
              ]}
            />
          )}
        </div>
      )}
      {onMap ? (
        <div className="flex flex-col @min-[34rem]:h-[420px] @min-[34rem]:flex-row">
          <div className="h-[260px] min-w-0 bg-bg-200 @min-[34rem]:h-full @min-[34rem]:flex-1">
            <PlacesMap places={places} spots={spots} active={active} onPick={setActive} />
          </div>
          <div className={cn("w-full shrink-0 border-t border-bg-300 @min-[34rem]:max-h-[420px] @min-[34rem]:w-[272px] @min-[34rem]:border-l @min-[34rem]:border-t-0", !picked && "max-h-[320px]")}>
            {picked ? (
              <Detail key={active} place={picked} onBack={() => setActive(-1)} />
            ) : (
              <ol className="max-h-[inherit] overflow-y-auto p-1.5 custom-scrollbar">
                {places.map((p, i) => (
                  <li key={i}>
                    <button type="button" onClick={() => setActive(i)} className="flex w-full items-start gap-2.5 rounded-[6px] p-2 text-left transition-colors hover:bg-bg-200">
                      <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-bg-200 text-[11px] font-semibold text-text-300">{i + 1}</span>
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="text-[13px] font-medium leading-[18px] text-text-100">{p.name}</span>
                        <Facts place={p} />
                        {p.text && <span className="line-clamp-2 text-[12px] leading-4 text-text-400">{p.text}</span>}
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      ) : (
        <PlaceCards places={places} />
      )}
    </div>
  );
});
