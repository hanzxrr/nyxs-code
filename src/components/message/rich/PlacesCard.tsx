import { memo, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, Globe, MapPin, Phone, Star } from "lucide-react";
import { ClaudeIcon } from "@/components/ui/ClaudeIcon";
import { Dialog } from "@/components/ui/dialog";
import { getLanguage, useTranslations } from "@/lib/i18n";
import { openChatLink, openExternalUrl } from "@/lib/openExternal";
import { locate } from "@/lib/rich/geocode";
import { siteName } from "@/lib/rich/links";
import { directionsUrl, parsePlaces, type LngLat, type Place } from "@/lib/rich/places";
import { cn } from "@/lib/utils";
import { CodeBlock } from "../markdown";
import { PRIMARY, SECONDARY } from "./buttons";
import { CardSkeleton } from "./CardSkeleton";
import { PlacePhoto } from "./PlacePhoto";
import { PlacesMap } from "./PlacesMap";
import { Segments } from "./Segments";

function Facts({ place }: { place: Place }) {
  const { rating, reviews, type } = place;
  if (!rating && !type) return null;
  const locale = getLanguage();
  return (
    <span className="flex min-w-0 items-center gap-1 text-[13px] leading-[18px] text-text-400">
      {rating && (
        <span className="flex shrink-0 items-center gap-1">
          {new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(rating)}
          <Star className="h-3 w-3 fill-current" aria-hidden />
          {reviews && `(${new Intl.NumberFormat(locale).format(reviews)})`}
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
  const line = "flex gap-1.5 text-[13px] leading-[18px] text-text-400";
  return (
    <div className="min-h-0 animate-fade-in overflow-y-auto [scrollbar-width:none]">
      <button type="button" onClick={onBack} className="flex w-full items-center gap-1 px-3 py-2.5 text-[13px] text-text-400 transition-colors hover:text-text-100">
        <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
        {t.backToList}
      </button>
      <PlacePhoto place={place} collapse className="mx-3 h-36 rounded-[6px]" />
      <div className="flex flex-col gap-2 p-3">
        <div className="flex flex-col gap-0.5">
          <p className="text-[15px] font-medium leading-5 text-text-100">{place.name}</p>
          <Facts place={place} />
        </div>
        {place.text && <p className="text-[13px] leading-[19px] text-text-300">{place.text}</p>}
        {place.tips.length > 0 && <p className="text-[13px] leading-[18px] text-text-400">{place.tips.join("  ·  ")}</p>}
        {place.address && (
          <p className={line}>
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            {place.address}
          </p>
        )}
        {place.phone && (
          <p className={line}>
            <Phone className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            {place.phone}
          </p>
        )}
        <Links place={place} />
      </div>
    </div>
  );
}

/** The places over the map, each with its photo; the last one in sight fades out. */
function PlaceList({ title, places, onPick }: { title?: string; places: Place[]; onPick: (i: number) => void }) {
  const numbered = !places.every((p) => p.rating);
  return (
    <div className="min-h-0 overflow-y-auto px-4 pb-5 [mask-image:linear-gradient(to_bottom,black_calc(100%-32px),transparent)] [scrollbar-width:none]">
      {title && <p className="pt-3.5 text-[14px] font-semibold leading-5 text-text-100">{title}</p>}
      <ol>
        {places.map((p, i) => (
          <li key={i} className={cn(i > 0 && "border-t border-bg-200")}>
            <button type="button" onClick={() => onPick(i)} className="group/place flex w-full items-start gap-3 py-3 text-left">
              <span className="relative shrink-0">
                <PlacePhoto place={p} className="h-14 w-14 rounded-[6px]" />
                {numbered && (
                  <span className="absolute -left-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-[6px] bg-bg-0 px-1 text-[11px] font-semibold text-text-200 shadow-md">{i + 1}</span>
                )}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-[14px] font-medium leading-5 text-text-100 group-hover/place:underline">{p.name}</span>
                <Facts place={p} />
                {p.text && <span className="mt-0.5 line-clamp-2 text-[13px] leading-[17px] text-text-400">{p.text}</span>}
              </span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

function PlaceCards({ places }: { places: Place[] }) {
  return (
    <div className="grid gap-2 p-2 @min-[34rem]:grid-cols-2 @min-[60rem]:grid-cols-3">
      {places.map((p, i) => (
        <div key={i} className="flex flex-col overflow-hidden rounded-[6px] border border-bg-300 bg-bg-100">
          <PlacePhoto place={p} className="h-44" />
          <div className="flex flex-1 flex-col gap-1.5 p-3">
            <p className="text-[14px] font-medium leading-5 text-text-100">{p.name}</p>
            <Facts place={p} />
            {p.text && <p className="text-[13px] leading-[19px] text-text-300">{p.text}</p>}
            {p.tips.length > 0 && <p className="text-[13px] leading-[18px] text-text-400">{p.tips.join("  ·  ")}</p>}
            <div className="mt-auto">
              <Links place={p} />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** From this width the list floats over the map; below it goes under it. */
const WIDE = 544;
const PANEL = 280;
const CORNER = "absolute top-2 z-10 grid h-8 w-8 place-items-center rounded-[8px] bg-bg-0 text-text-200 shadow-md transition-colors hover:bg-bg-200";

/** The map with its list over it, in the chat or opened large. */
function MapView({ title, places, spots, onExpand, large = false }: { title?: string; places: Place[]; spots: (LngLat | null)[]; onExpand?: () => void; large?: boolean }) {
  const t = useTranslations().richBlocks;
  const [active, setActive] = useState(-1);
  const box = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(true);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const watch = new ResizeObserver(([e]) => setWide(e.contentRect.width >= WIDE));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const picked = places[active];
  return (
    <div ref={box} className={cn("relative flex flex-col", large ? "h-full" : wide && "h-[450px]")}>
      <div className={cn("relative", wide || large ? "min-h-0 flex-1" : "h-[280px]")}>
        <PlacesMap places={places} spots={spots} active={active} onPick={setActive} large={large} panel={wide ? PANEL + 8 : 0} />
        {onExpand && (
          <button type="button" onClick={onExpand} aria-label={t.enlarge} className={cn(CORNER, wide ? "right-[296px]" : "right-2")}>
            <ClaudeIcon name="Expand" className="h-4 w-4" />
          </button>
        )}
      </div>
      <div
        className={cn(
          "flex flex-col bg-bg-0",
          wide ? "absolute right-2 top-2 z-10 max-h-[calc(100%-2.25rem)] w-[280px] overflow-hidden rounded-[8px] shadow-lg" : "max-h-[360px] border-t border-bg-300",
        )}
      >
        {picked ? <Detail key={active} place={picked} onBack={() => setActive(-1)} /> : <PlaceList title={title} places={places} onPick={setActive} />}
      </div>
    </div>
  );
}

/** A ```places block: the places on a map with their list, or as cards with their photos. */
export const PlacesCard = memo(function PlacesCard({ source, closed }: { source: string; closed: boolean }) {
  const t = useTranslations().richBlocks;
  const data = useMemo(() => (closed ? parsePlaces(source) : null), [source, closed]);
  const mappable = !!data?.places.some((p) => p.at || p.address);
  const [view, setView] = useState<"map" | "cards">("map");
  const [large, setLarge] = useState(false);
  const [spots, setSpots] = useState<(LngLat | null)[]>([]);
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

  if (!closed) return <CardSkeleton kind="places" label={t.drawing} />;
  if (!data) return <CodeBlock lang="json" content={source} />;
  const { places, title } = data;
  const switcher = (
    <Segments
      value={view}
      onChange={setView}
      label={t.view}
      options={[
        { value: "map", label: t.map },
        { value: "cards", label: t.cards },
      ]}
    />
  );

  return (
    <div className="@container relative my-3 w-full overflow-hidden rounded-[8px] border border-bg-300 bg-bg-0">
      {onMap ? (
        <>
          <MapView title={title} places={places} spots={spots} onExpand={() => setLarge(true)} />
          <div className="absolute left-2 top-2 z-10 rounded-[8px] shadow-md">{switcher}</div>
        </>
      ) : (
        <>
          {(title || mappable) && (
            <div className="flex min-h-11 items-center justify-between gap-3 pl-3 pr-2 pt-2">
              <p className="min-w-0 truncate text-[14px] font-semibold text-text-100">{title}</p>
              {mappable && switcher}
            </div>
          )}
          <PlaceCards places={places} />
        </>
      )}
      {large && (
        <Dialog open onClose={() => setLarge(false)} label={title ?? t.map} className="h-[86vh] w-[min(94vw,1400px)] max-w-none overflow-hidden p-0">
          <MapView large title={title} places={places} spots={spots} />
          <button type="button" data-dialog-close onClick={() => setLarge(false)} aria-label={t.close} className={cn(CORNER, "left-2")}>
            <ClaudeIcon name="X" className="h-4 w-4" />
          </button>
        </Dialog>
      )}
    </div>
  );
});
